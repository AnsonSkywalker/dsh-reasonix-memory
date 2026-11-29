import { test } from 'node:test'
import assert from 'node:assert/strict'

// The client half is a classic-script factory. Materialize it with stubs and
// assert the slot registration and its initial store snapshot.
const registrations = []
globalThis.window = {
  __ModuleLoader__: { load(registration) { registrations.push(registration) } },
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}
const noop = () => {}
const reactStub = {
  createElement: () => null,
  useState: initial => [typeof initial === 'function' ? initial() : initial, noop],
  useEffect: noop,
  useRef: () => ({ current: null }),
  useMemo: factory => factory(),
  useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  useId: () => ':test:',
}
const reactDomStub = { createPortal: value => value }

await import('../client.js')

test('the client registers one settings.section factory', () => {
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0].id, 'dsh-reasonix-memory')
  const plugin = registrations[0].factory(name => {
    if (name === 'react') return reactStub
    if (name === 'react-dom') return reactDomStub
    throw new Error('unexpected require: ' + name)
  })
  const sections = []
  plugin.apply({
    effect: () => noop,
    locale: { register: noop, bind: () => key => key },
    slots: {
      inject: (_key, register) => sections.push(register()),
      register: options => options,
    },
  })
  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'settings.section')
  assert.equal(sections[0].id, 'reasonix-memory')
})

test('the initial snapshot is non-null and has a status field', () => {
  const plugin = registrations[0].factory(name => (name === 'react' ? reactStub : reactDomStub))
  const state = plugin.__reasonixTest.snapshot()
  assert.ok(state, 'the snapshot must be non-null before the first GET resolves')
  assert.equal(state.status, 'loading')
  assert.ok(Array.isArray(state.memories))
  assert.ok(state.counts)
})
