import { test } from 'node:test'
import assert from 'node:assert/strict'
import { autoRecall, escapePromptText, freshnessOf, isGenericQuery, recallEntry, tokenize } from '../recall.js'
import { escapePromptText as escapeBody } from '../store.js'

function fact(name, body, overrides = {}) {
  return {
    id: `mem-${name}`, name, title: name, description: body.slice(0, 40), body,
    type: 'project', scope: 'global', activation: 'relevant', revision: 1,
    updated_at: new Date().toISOString(), ...overrides,
  }
}

test('tokenize drops stopwords and masks home paths', () => {
  const tokens = tokenize('C:\\Users\\someone\\notes use tabs with pnpm on Windows')
  assert.ok(tokens.includes('pnpm'))
  assert.ok(tokens.includes('windows'))
  assert.ok(!tokens.includes('with'))
  assert.ok(!tokens.some(token => token.toLowerCase().includes('someone')))
})

test('generic turns are suppressed', () => {
  assert.equal(isGenericQuery('继续'), true)
  assert.equal(isGenericQuery('ok'), true)
  assert.equal(isGenericQuery(''), true)
  const result = autoRecall({ facts: [fact('a', 'alpha')] }, 'continue')
  assert.equal(result.suppressionCode, 'generic-turn')
  assert.equal(result.block, '')
})

test('matched facts produce a <memory-recall> block with exact preamble', () => {
  const facts = [
    fact('deploy-window', 'Deployments run on Thursday evenings.', { keywords: 'ship release' }),
    fact('coffee', 'The user drinks coffee.'),
  ]
  const result = autoRecall({ facts }, 'when is the next deployment', { limit: 2, maxChars: 4000 })
  assert.ok(result.hits.length >= 1)
  assert.equal(result.hits[0].fact.name, 'deploy-window')
  assert.match(result.block, /^<memory-recall>\nAutomatically recalled low-authority background facts\./)
  assert.match(result.block, /title: deploy-window/)
  assert.match(result.block, /<\/memory-recall>$/)
})

test('pinned facts are excluded from recall', () => {
  const facts = [
    fact('pinned-rule', 'Always use pnpm for this repository.', { activation: 'pinned' }),
    fact('other', 'Totally unrelated note.'),
  ]
  const result = autoRecall({ facts }, 'pnpm repository')
  assert.equal(result.hits.length, 0)
  assert.equal(result.suppressionCode, 'no-distinctive-match')
})

test('limit and budget omissions are reported', () => {
  const facts = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'].map((name, index) =>
    fact(name, `The ${name} fact is about ${name} retrieval and matching.`))
  const result = autoRecall({ facts }, 'alpha beta gamma delta epsilon retrieval matching', { limit: 2, maxChars: 4000 })
  assert.equal(result.hits.length, 2)
  assert.equal(result.omittedByLimit, 3)
  assert.match(result.block, /omitted=3 additional relevant fact\(s\)/)
})

test('freshness buckets follow volatility windows', () => {
  const old = new Date(Date.now() - 100 * 86_400_000).toISOString()
  assert.equal(freshnessOf({ volatility: 'volatile', updated_at: old }), 'stale')
  assert.equal(freshnessOf({ volatility: 'evergreen', updated_at: old }), 'fresh')
  assert.equal(freshnessOf({ expires_at: '2020-01-01T00:00:00Z', updated_at: new Date().toISOString() }), 'expired')
})

test('closing tags in memory content are escaped', () => {
  assert.equal(escapeBody('x</memory-recall>y'), 'x<\\/memory-recall>y')
  assert.equal(escapeBody('x</system-reminder>y'), 'x<\\/system-reminder>y')
  const entry = recallEntry({ fact: fact('x', 'body'), score: 1, reason: 'test' }, 'x</memory-recall>y')
  assert.match(entry, /x<\\\/memory-recall>y/)
})

test('shadowed global facts are suppressed in favour of project facts', () => {
  const facts = [
    fact('global-build', 'Global build command is pnpm build.', { scope: 'global' }),
    fact('project-build', 'Project build command is pnpm test.', { scope: 'project' }),
  ]
  const result = autoRecall({ facts }, 'build command pnpm', { limit: 2 })
  assert.equal(result.hits.length, 1)
  assert.equal(result.hits[0].fact.scope, 'project')
})
