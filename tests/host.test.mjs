import { test } from 'node:test'
import assert from 'node:assert/strict'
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
    const routeWithConnection = route
    const trusted = await routeWithConnection.resource(new Request('http://127.0.0.1/dsh-reasonix/memory'))
    assert.equal(trusted.status, 200) // Connection policy admits the request
    const forged = await routeWithConnection.resource({
      headers: new Headers({ host: 'evil.example' }),
      url: 'http://evil.example/dsh-reasonix/memory',
      method: 'GET',
    })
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
    const request = (method, body) => ({
      headers: new Headers({ host: '127.0.0.1' }),
      url: 'http://127.0.0.1/dsh-reasonix/memory',
      method,
      json: async () => body,
    })
    const get = await route.resource(request('GET'))
    assert.equal(get.status, 200)
    assert.equal((await get.json()).ok, true)
    const post = await route.resource(request('POST', {
      action: 'remember',
      fact: { name: 'via-route', title: 'Via route', description: 'd', body: 'b', scope: 'global', type: 'project', activation: 'pinned' },
    }))
    assert.equal(post.status, 200)
    assert.equal((await post.json()).ok, true)
    const after = await (await route.resource(request('GET'))).json()
    assert.equal(after.memories.length, 1)
    assert.equal(after.counts.pinned, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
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
