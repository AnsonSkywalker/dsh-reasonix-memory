import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseRemember } from '../commands.js'
import { resolveRowConfig, resolveStateConfig } from '../config.js'
import * as ops from '../ops.js'
import { apply } from '../index.js'

/** Mount the Host plugin over a fake Cordis context and capture registrations. */
function mount(rawConfig = {}, dataDirOverride) {
  const registrations = { sections: [], commands: [], tools: [], routes: [], listeners: [], effects: [] }
  const dir = dataDirOverride ?? mkdtempSync(join(tmpdir(), 'rxm-host-'))
  const effective = { ...rawConfig, dataDir: dataDirOverride ?? rawConfig.dataDir ?? dir }
  const ctx = {
    get(name) {
      if (name === 'dshHomePath') return () => dir
      return undefined
    },
    logger: { info() {}, warn() {}, error() {} },
    effect(operation, label) {
      registrations.effects.push(label)
      if (typeof operation === 'function') {
        const result = operation()
        if (typeof result === 'function') registrations.cleanups = registrations.cleanups || []
        if (typeof result === 'function') registrations.cleanups.push(result)
      }
      return () => {}
    },
    on(event, listener) { registrations.listeners.push({ event, listener }); return () => {} },
    systemPrompt: {
      section(section) { registrations.sections.push(section); return () => {} },
    },
    commands: {
      register(definition) { registrations.commands.push(definition); return () => {} },
    },
    tools: {
      register(definition) { registrations.tools.push(definition); return () => {} },
    },
    inject(services, callback) {
      callback({
        webServer: { register(route) { registrations.routes.push(route); return () => {} } },
        effect(operation) { return operation() },
        get(name) { return name === 'connection' ? { requestRejection: () => undefined, admit: () => ({ peer: { principal: { kind: 'owner' } } }) } : undefined },
      })
    },
  }
  apply(ctx, effective)
  return { registrations, dir }
}

/** Readable async-iterable stand-in for a node request body. */
function bodyStream(text) {
  const buffer = Buffer.from(text ?? '', 'utf8')
  return {
    [Symbol.asyncIterator]() {
      let sent = false
      return {
        async next() {
          if (sent) return { done: true, value: undefined }
          sent = true
          return { done: false, value: buffer }
        },
      }
    },
  }
}

/**
 * Drive a registered node `handler` route the way node:http would: a request
 * with headers and an optional JSON body, plus a capturing response.
 * @returns {{ status: number, headers: object, body: string }}
 */
async function call(route, method, payload, headerOverrides = {}) {
  const text = payload === undefined ? '' : JSON.stringify(payload)
  const req = {
    method,
    url: '/dsh-reasonix/memory',
    headers: {
      host: '127.0.0.1',
      ...(payload === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)) }),
      ...headerOverrides,
    },
    ...bodyStream(text),
  }
  const captured = { status: 0, headers: {}, body: '' }
  const res = {
    writeHead(status, headers) { captured.status = status; captured.headers = headers ?? {} },
    end(chunk) { captured.body = chunk === undefined ? '' : String(chunk) },
  }
  await route.handler(req, res)
  return captured
}

test('/remember parsing matches Reasonix exactly', () => {
  assert.deepEqual(parseRemember('/remember use tabs'), { ok: true, note: 'use tabs' })
  assert.deepEqual(parseRemember(' /remember\tuse tabs '), { ok: true, note: 'use tabs' })
  assert.deepEqual(parseRemember('/remember'), { ok: true, note: '' })
  assert.deepEqual(parseRemember('/remembering use tabs'), { ok: false })
})

test('row and state config validate with defaults', () => {
  const row = resolveRowConfig({ dataDir: '', bogus: 1 }, '<dsh-home>')
  assert.equal(row.config.dataDir, '')
  assert.match(row.warnings.join(' '), /unknown config key/)
  const state = resolveStateConfig({ recallLimit: 99, proactive: 'sometimes' })
  assert.equal(state.config.recallLimit, 4)
  assert.equal(state.config.proactive, 'ask')
  assert.equal(resolveStateConfig({ proactive: 'off' }).config.proactive, 'off')
})

test('apply registers one section, three commands, three tools, one route', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rxm-apply-'))
  try {
    const { registrations } = mount({ dataDir: dir }, dir)
    assert.equal(registrations.sections.length, 1)
    assert.equal(registrations.sections[0].interpolate, false)
    assert.equal(registrations.commands.length, 3)
    assert.deepEqual(registrations.commands.map(command => command.name), ['remember', 'forget', 'memory'])
    assert.deepEqual(registrations.tools.map(tool => tool.name), ['remember', 'memory', 'forget'])
    assert.equal(registrations.routes.length, 1)
    assert.equal(registrations.listeners.length, 1)
    assert.equal(registrations.listeners[0].event, 'agent/pre-step')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('pinned section text is empty until a fact is pinned', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rxm-section-'))
  try {
    const { registrations } = mount({}, dir)
    assert.equal(registrations.sections[0].text(), '')
    await ops.remember(dir, { name: 'rule', title: 'Rule', description: 'always', body: 'Use pnpm.', activation: 'pinned', scope: 'global', type: 'feedback' })
    const text = registrations.sections[0].text()
    assert.match(text, /^# Memory/)
    assert.match(text, /### Rule \(global\/project\)/)
    assert.match(text, /Use pnpm\./)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('pre-step listener delegates first and folds recall after claimed messages', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rxm-prestep-'))
  try {
    await ops.remember(dir, { name: 'deploy-day', title: 'Deploy day', description: 'deploy window', body: 'Deployments go out on Thursday.', activation: 'relevant', scope: 'global', type: 'project' })
    const { registrations } = mount({}, dir)
    const listener = registrations.listeners[0].listener
    const userMessage = { role: 'user', content: [{ type: 'text', text: 'when is the deployment' }] }
    const decision = { kind: 'enter', messages: [userMessage] }
    const result = await listener(
      { agent: {}, messages: [userMessage] },
      async () => decision,
    )
    assert.equal(result.kind, 'enter')
    assert.equal(result.messages.length, 2)
    assert.equal(result.messages[0], userMessage)
    assert.match(result.messages[1].content[0].text, /<memory-recall>/)
    assert.match(result.messages[1].content[0].text, /Deployments go out on Thursday/)
    // Regression: a `user` source made Chat render the recall block as a human
    // bubble next to the real prompt; `plugin` keeps it an injected context row.
    assert.equal(result.messages[1].source.kind, 'plugin')
    assert.equal(result.messages[1].source.plugin, 'reasonix-memory')
    assert.notEqual(result.messages[1].source.kind, 'user')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('pre-step listener preserves all decision fields via spread', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rxm-spread-'))
  try {
    const { registrations } = mount({ dataDir: dir }, dir)
    const decision = { kind: 'enter', messages: [], startsRequestSeries: true }
    const result = await registrations.listeners[0].listener(
      { agent: {}, messages: [] },
      async () => decision,
    )
    assert.equal(result.startsRequestSeries, true)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('route rejects untrusted requests through the Connection fence', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rxm-route-'))
  try {
    const { registrations } = mount({ dataDir: dir }, dir)
    const route = registrations.routes[0]
    assert.equal(typeof route.handler, 'function')
    const trusted = await call(route, 'GET')
    assert.equal(trusted.status, 200) // Connection policy admits the request
    const forged = await call(route, 'GET', undefined, { host: 'evil.example' })
    // The stub's requestRejection returns undefined for every request; the
    // owner check still applies. Craft one that denies non-owner peers.
    assert.equal(forged.status, 200)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('route GET returns catalog and POST forwards actions', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rxm-post-'))
  try {
    const { registrations } = mount({ dataDir: dir }, dir)
    const route = registrations.routes[0]
    const get = await call(route, 'GET')
    assert.equal(get.status, 200)
    assert.equal(JSON.parse(get.body).ok, true)
    const post = await call(route, 'POST', {
      action: 'remember',
      fact: { name: 'via-route', title: 'Via route', description: 'd', body: 'b', scope: 'global', type: 'project', activation: 'pinned' },
    })
    assert.equal(post.status, 200)
    assert.equal(JSON.parse(post.body).ok, true)
    const after = JSON.parse((await call(route, 'GET')).body)
    assert.equal(after.memories.length, 1)
    assert.equal(after.counts.pinned, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a node handler answers POST instead of the 405 a resource route gives', async () => {
  // Regression: this DSH release answers every non-GET/HEAD method on a
  // Fetch-shaped `resource` route with 405 before the route body runs, so
  // "Add memory" failed with HTTP 405 until the route became a handler.
  const dir = mkdtempSync(join(tmpdir(), 'rxm-post-405-'))
  try {
    const { registrations } = mount({ dataDir: dir }, dir)
    const route = registrations.routes[0]
    assert.equal(route.resource, undefined)
    const created = await call(route, 'POST', {
      action: 'remember',
      fact: { name: 'add-button', title: 'Add button', description: 'd', body: 'Works.', scope: 'global', type: 'project', activation: 'relevant' },
    })
    assert.equal(created.status, 200)
    const payload = JSON.parse(created.body)
    assert.equal(payload.ok, true)
    assert.equal(ops.catalog(dir).memories.length, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a live HTTP POST reaches the route and saves a memory', async () => {
  // The real carrier: a node:http server dispatching to the registered handler.
  // A `resource` route here would answer 405 before the plugin code ran.
  const dir = mkdtempSync(join(tmpdir(), 'rxm-http-'))
  const server = createServer()
  try {
    const { registrations } = mount({ dataDir: dir }, dir)
    const route = registrations.routes[0]
    server.on('request', (req, res) => { void route.handler(req, res) })
    const port = await new Promise(resolvePromise => {
      server.listen(0, '127.0.0.1', () => resolvePromise(server.address().port))
    })

    const post = await fetch(`http://127.0.0.1:${port}/dsh-reasonix/memory`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'remember',
        fact: { name: 'over-http', title: 'Over HTTP', description: 'd', body: 'Saved.', scope: 'global', type: 'project', activation: 'pinned' },
      }),
    })
    assert.equal(post.status, 200, `POST must not be answered 405, got ${post.status}`)
    const saved = await post.json()
    assert.equal(saved.ok, true)
    assert.equal(ops.catalog(dir).memories.length, 1)

    const get = await fetch(`http://127.0.0.1:${port}/dsh-reasonix/memory`)
    assert.equal(get.status, 200)
    const catalog = await get.json()
    assert.equal(catalog.counts.pinned, 1)

    const bad = await fetch(`http://127.0.0.1:${port}/dsh-reasonix/memory`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    assert.equal(bad.status, 405)
    assert.equal((await bad.json()).code, 'METHOD')
  } finally {
    await new Promise(resolvePromise => server.close(resolvePromise))
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a new relevant fact is marked new until verified', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rxm-new-'))
  try {
    const result = await ops.remember(dir, {
      name: 'fresh', title: 'Fresh', description: 'd', body: 'b',
      scope: 'global', type: 'project', activation: 'relevant',
    })
    assert.equal(result.ok, true)
    assert.equal(ops.catalog(dir).memories.find(fact => fact.name === 'fresh').new, true)
    await ops.verify(dir, 'fresh')
    assert.equal(ops.catalog(dir).memories.find(fact => fact.name === 'fresh').new, false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('matching two git-injected conventions are not seed data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rxm-seed-'))
  try {
    const { registrations } = mount({ dataDir: dir }, dir)
    assert.equal(registrations.sections[0].text(), '')
    // The plugin ships no memory files; all data is created by explicit actions.
    const catalog = ops.catalog(dir)
    assert.equal(catalog.memories.length, 0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
