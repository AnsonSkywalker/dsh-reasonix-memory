/**
 * Host half of the Reasonix-style global memory plugin.
 *
 * - `ctx.systemPrompt.section()` injects pinned fact bodies into the rendered
 *   system prompt. The text provider is re-evaluated at every `assemble()`, so
 *   edits take effect on the next model step without a restart.
 * - `agent/pre-step` folds a `<memory-recall>` user message after the claimed
 *   batch for relevant facts, and records which facts were used this turn.
 * - Slash commands, Agent tools, and one authenticated Web route expose the
 *   same operations to the human and the model.
 *
 * The two read-only source trees (Reasonix source checkout and the Reasonix
 * `%APPDATA%` memory) are never written by this plugin.
 */

import { resolveRowConfig, readState, resolveDataDir } from './config.js'
import * as ops from './ops.js'
import { autoRecall } from './recall.js'
import { defineCommands } from './commands.js'
import { defineForgetTool, defineMemoryTool, defineRememberTool } from './tools.js'
import { escapePromptText } from './store.js'

/** Unique section name; duplicate registrations throw in dsh-system-prompt. */
const SECTION_NAME = 'reasonix-memory:global'
/** After first-party guidance (DEPLOYMENT_PERSONA_SUFFIX = 10200). */
const SECTION_ORDER = 10250

function log(ctx, level, message) {
  try { ctx.logger?.[level]?.(`dsh-reasonix-memory: ${message}`) } catch { /* diagnostics never block a turn */ }
}

/**
 * Minimal message maker; avoids importing any Harness package.
 *
 * `source.kind` is `plugin`, not `user`: DSH's Chat surface renders a
 * `user`-sourced message as a real human bubble, while a `plugin` source is a
 * `context` node labelled by `plugin` and shown as injected context. Reporting
 * `user` here put the `<memory-recall>` block in the transcript as if the person
 * had typed it.
 */
function recallMessage(text) {
  let id = ''
  try {
    id = globalThis.crypto?.randomUUID?.() || `rm-${Date.now()}-${Math.random().toString(16).slice(2)}`
  } catch {
    id = `rm-${Date.now()}`
  }
  return Object.freeze({
    id,
    role: 'user',
    content: Object.freeze([{ type: 'text', text }]),
    source: Object.freeze({ kind: 'plugin', plugin: 'reasonix-memory' }),
  })
}

/** Apply DSH's shared Connection policy. Without it, fail closed. */
function isLoopbackHostname(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[/, '').replace(/\]$/, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return true
  const parts = host.split('.')
  if (parts.length !== 4 || parts[0] !== '127') return false
  return parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

/** Apply DSH's shared request policy, with a loopback-only fallback. */
function rejectionOf(connection, request) {
  const headers = request.headers
  if (connection !== null && connection !== undefined && typeof connection.requestRejection === 'function') {
    try { return connection.requestRejection({ headers }) } catch { return 403 }
  }
  // Fallback only when Connection is absent entirely; a present-but-partial
  // service still owns the policy.
  if (connection !== null && connection !== undefined) return 403
  let host
  try { host = new URL(`http://${String(headers.get('host') || '')}`).hostname } catch { return 403 }
  if (!isLoopbackHostname(host)) return 403
  if (String(headers.get('sec-fetch-site') || '').toLowerCase() === 'cross-site') return 403
  const origin = headers.get('origin')
  if (typeof origin === 'string' && origin !== '' && origin !== 'null') {
    try {
      if (new URL(origin).host.toLowerCase() !== String(headers.get('host') || '').toLowerCase()) return 403
    } catch { return 403 }
  }
  return undefined
}

/** Only the owner peer may read or write memory. */
function ownerRejection(connection, request) {
  if (connection === null || connection === undefined) {
    // No Connection: the loopback+same-origin fence in rejectionOf is the only
    // signal; do not fabricate an owner check on top of it.
    return undefined
  }
  if (typeof connection.admit !== 'function') return undefined
  try {
    const admission = connection.admit({ headers: request.headers })
    if (admission === null || admission === undefined) return 403
    if (typeof admission === 'object' && 'rejection' in admission) return admission.rejection
    const principal = admission.peer?.principal
    return principal?.kind === 'owner' ? undefined : 403
  } catch { return 403 }
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** Largest POST body this route accepts; memory facts are a few KiB at most. */
const MAX_BODY_BYTES = 1_000_000

/** Buffer a node request body with a hard size cap. */
async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('request body too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/** Copy node request headers into a Fetch `Headers`. */
function toHeaders(raw) {
  const headers = new Headers()
  for (const [name, value] of Object.entries(raw ?? {})) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      try { headers.append(name, item) } catch { /* invalid header name/value */ }
    }
  }
  return headers
}

/** Write a Fetch `Response` back to a node response; HEAD sends no body. */
async function writeResponse(res, response, headOnly = false) {
  const headers = {}
  for (const [name, value] of response.headers) headers[name] = value
  const body = Buffer.from(await response.arrayBuffer())
  res.writeHead(response.status, { ...headers, 'content-length': String(body.length) })
  res.end(headOnly ? undefined : body)
}

/**
 * Register the profile-wide Web route.
 *
 * A node `handler` is used rather than a Fetch-shaped `resource`: this DSH
 * release answers every non-GET/HEAD method on a `resource` route with 405
 * before the route body runs, which made "Add memory" (POST) fail with HTTP
 * 405. A handler owns the full exchange, so both verbs reach the plugin.
 */
function installRoute(ctx, context) {
  ctx.inject(['webServer'], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: '/dsh-reasonix/memory',
      handler: async (req, res) => {
        const headers = toHeaders(req.headers)
        const method = String(req.method || 'GET').toUpperCase()
        const target = new URL(String(req.url ?? '/'), `http://${headers.get('host') || '127.0.0.1'}`)
        // Bodies are read lazily by `json()`, so an unauthenticated request is
        // rejected by the Connection fence before its payload is buffered.
        let text
        const request = {
          method,
          url: target.href,
          headers,
          json: async () => {
            if (text === undefined) text = (await readBody(req)).toString('utf8')
            return JSON.parse(text)
          },
        }
        let response
        try {
          response = await serve(scope, context, request)
        } catch (error) {
          log(ctx, 'warn', `route failed: ${error?.message ?? error}`)
          response = jsonResponse({ ok: false, code: 'UNEXPECTED', error: String(error?.message ?? error) }, 500)
        }
        // Drain whatever the handler did not read: an unconsumed request stream
        // stalls a keep-alive connection after a 405 or an auth rejection.
        if (method !== 'GET' && method !== 'HEAD') {
          try { await readBody(req) } catch { /* already gone or too large */ }
        }
        await writeResponse(res, response, method === 'HEAD')
      },
    }))
  })
}

/**
 * Map one Fetch-shaped request to a `Response`. Shared by the HTTP handler and
 * by any in-process caller, so authentication and actions never diverge.
 * @param {{ get: Function }} scope - the context the route is mounted on.
 * @param {object} context - plugin state (`dataDir`, `state.lastRecall`).
 * @param {object} request - `method`, `url`, `headers`, and `json()`.
 */
async function serve(scope, context, request) {
  const connection = scope.get('connection')
  const rejection = rejectionOf(connection, request)
  if (rejection !== undefined) return new Response(null, { status: rejection })
  const owner = ownerRejection(connection, request)
  if (owner !== undefined) return new Response(null, { status: owner })
  const method = String(request.method || 'GET').toUpperCase()
  const dataDir = context.dataDir
  if (method === 'GET' || method === 'HEAD') {
    return jsonResponse(ops.catalog(dataDir, context.state.lastRecall))
  }
  if (method !== 'POST') {
    return jsonResponse({ ok: false, code: 'METHOD', error: 'use GET or POST' }, 405)
  }
  let body
  try { body = await request.json() } catch { return jsonResponse({ ok: false, code: 'BAD_JSON', error: 'invalid JSON body' }, 400) }
  const action = String(body?.action ?? '')
  switch (action) {
    case 'remember': {
      if (body.proactive !== undefined) await ops.updateConfig(dataDir, { proactive: body.proactive })
      return jsonResponse(await ops.remember(dataDir, body.fact ?? body, { expectRevision: body.expectRevision }))
    }
    case 'forget': return jsonResponse(await ops.forget(dataDir, body.name))
    case 'pin': return jsonResponse(await ops.setActivation(dataDir, body.name, 'pinned'))
    case 'unpin': return jsonResponse(await ops.setActivation(dataDir, body.name, 'relevant'))
    case 'verify': return jsonResponse(await ops.verify(dataDir, body.name))
    case 'restore': return jsonResponse(await ops.restore(dataDir, body.name, body.revision))
    case 'recover': return jsonResponse(await ops.recover(dataDir, body.path))
    case 'history': return jsonResponse(ops.history(dataDir, body.name))
    case 'config': return jsonResponse(await ops.updateConfig(dataDir, body.config ?? {}))
    case 'project-memory': {
      // Guidance to write AGENTS.local.md is returned verbatim; the plugin
      // never writes into the user's working tree.
      return jsonResponse({
        ok: true,
        action: 'manual',
        text: `Append this fact to <workspace>/AGENTS.local.md and ensure the file is gitignored:\n\n- ${escapePromptText(String(body.text ?? ''))}\n\nDSH refreshes workspace instructions on the next first-party fs touch or new session.`,
      })
    }
    default:
      return jsonResponse({ ok: false, code: 'UNKNOWN_ACTION', error: `unknown action: ${action}` }, 400)
  }
}

/** Register global memory capabilities. */
export function apply(ctx, rawConfig) {
  const { config: rowConfig, warnings } = resolveRowConfig(rawConfig)
  for (const warning of warnings) log(ctx, 'warn', warning)
  // A row `dataDir` is a test override in this bundle; production derives from
  // DSH home. Resolve explicitly so both paths stay predictable.
  const dataDir = rowConfig.dataDir !== ''
    ? resolveDataDir(rowConfig, '')
    : resolveDataDir({ dataDir: '' }, ctx.get('dshHomePath')?.('') || process.env.DSH_HOME || '')
  const context = { dataDir, rowConfig, state: { lastRecall: null, snapshots: new WeakMap() } }

  // Pinned facts ride the system prompt. Function text is re-evaluated on
  // every assembly (dsh-system-prompt/src/index.ts:665-673).
  ctx.effect(() => ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: SECTION_ORDER,
    interpolate: false,
    // readState is cheap (one small JSON file) and this runs once per model step.
    text: () => ops.pinnedText(dataDir, readState(dataDir).config),
  }), 'reasonix-memory: pinned section')

  // Relevant facts ride the current turn, folded in after the user's text.
  ctx.effect(() => ctx.on('agent/pre-step', async ({ agent, messages }, next) => {
    const decision = await next()
    try {
      const lastUser = [...messages].reverse().find(message => message?.role === 'user')
      const parts = Array.isArray(lastUser?.content) ? lastUser.content : []
      const query = parts.filter(part => part?.type === 'text').map(part => String(part.text ?? '')).join('\n')
      if (query.trim() === '') return decision
      const snapshot = ops.catalog(dataDir)
      const config = readState(dataDir).config
      const result = autoRecall(snapshot, query, {
        limit: config.recallLimit,
        maxChars: config.recallMaxChars,
        root: dataDir,
      })
      context.state.lastRecall = result
      if (result.block === '') return decision
      const index = decision.messages.findLastIndex(message => messages.includes(message))
      const messagesWithRecall = decision.messages.toSpliced(index + 1, 0, recallMessage(result.block))
      return { ...decision, messages: messagesWithRecall }
    } catch (error) {
      log(ctx, 'warn', `recall failed: ${error?.message ?? error}`)
      return decision
    }
  }, { global: true }), 'reasonix-memory: recall listener')

  // Human commands and Agent tools.
  ctx.effect(() => {
    const disposers = []
    for (const definition of defineCommands(context)) disposers.push(ctx.commands.register(definition))
    for (const tool of [defineRememberTool(context), defineMemoryTool(context), defineForgetTool(context)]) {
      disposers.push(ctx.tools.register(tool))
    }
    return () => { for (const dispose of disposers) { try { dispose() } catch { /* already removed */ } } }
  }, 'reasonix-memory: commands and tools')

  installRoute(ctx, context)
  log(ctx, 'info', `global memory ready at ${dataDir}`)
}

export const name = 'reasonix-memory'
export const inject = ['systemPrompt', 'commands', 'tools']
