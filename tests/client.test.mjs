import { test } from 'node:test'
import assert from 'node:assert/strict'

// The client half is a classic-script factory. Materialize it with stubs and
// assert the slot registration plus a first render of the registered page.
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

test('the client registers one settings.section page with a renderable component', () => {
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0].id, 'dsh-reasonix-memory')
  const plugin = registrations[0].factory(name => {
    if (name === 'react') return reactStub
    if (name === 'react-dom') return reactDomStub
    throw new Error('unexpected require: ' + name)
  })

  let captured = null
  plugin.apply({
    effect: () => noop,
    locale: { register: noop, bind: () => key => key },
    slots: {
      inject: (_key, register) => {
        // register() calls slots.register(options, Component); capture it.
        register()
        return noop
      },
      register: (options, component) => {
        captured = { options, component }
        return options
      },
    },
  })

  assert.ok(captured, 'a settings.section component must be registered')
  assert.equal(captured.options.name, 'settings.section')
  assert.equal(captured.options.id, 'reasonix-memory')

  // Render on the initial snapshot. This threw when the store started as null,
  // which blanked the entire settings page.
  assert.doesNotThrow(() => captured.component({ close: noop }))
})

test('the initial snapshot is non-null and has a status field', () => {
  const plugin = registrations[0].factory(name => (name === 'react' ? reactStub : reactDomStub))
  const state = plugin.__reasonixTest.snapshot()
  assert.ok(state, 'the snapshot must be non-null before the first GET resolves')
  assert.equal(state.status, 'loading')
  assert.ok(Array.isArray(state.memories))
  assert.ok(state.counts)
})
