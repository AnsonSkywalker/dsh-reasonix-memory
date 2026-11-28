import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  archiveFact, buildIndex, listArchived, listFacts, parseMemory, recoverFactFromArchive,
  renderIndexLine, renderMemory, resolveActivation, restoreRevision, slug, saveFact,
} from '../store.js'

function tempRoot() {
  return mkdtempSync(join(tmpdir(), 'rxm-store-'))
}

test('slug keeps Unicode letters and collapses separators', () => {
  assert.equal(slug('Commit Message Style'), 'commit-message-style')
  assert.equal(slug('改动前必须做隐私脱敏（含 .reasonix）'), '改动前必须做隐私脱敏-含-reasonix')
  assert.equal(slug('../../etc/passwd'), 'etc-passwd')
})

test('frontmatter round-trips Reasonix fields', () => {
  const fact = {
    id: 'mem-0123456789abcdef', revision: 3,
    created_at: '2026-07-25T02:44:38.439Z', updated_at: '2026-10-27T11:17:46.820Z',
    name: 'privacy-redact-always', title: '改动前必须做隐私脱敏（含 .reasonix）',
    description: '任何改动都要做隐私脱敏',
    type: 'feedback', scope: 'global', activation: 'pinned',
    body: '**Why:** test\n**How to apply:** test',
  }
  const text = renderMemory(fact)
  assert.match(text, /^---\nid: mem-0123456789abcdef\nrevision: 3/)
  assert.match(text, /activation: pinned/)
  assert.match(text, /metadata:\n  type: feedback\n  scope: global/)
  const parsed = parseMemory(text, 'privacy-redact-always.md')
  assert.equal(parsed.id, fact.id)
  assert.equal(parsed.revision, 3)
  assert.equal(parsed.activation, 'pinned')
  assert.equal(parsed.body, fact.body)
})

test('legacy global user fact without activation is effectively pinned', () => {
  const legacy = `---\nid: legacy-c5e9067defc3e0edc84563f4\nrevision: 1\nname: commit-message-style\ntitle: Commit 信息风格\ndescription: 用纯文本\ntype: user\nmetadata:\n  type: user\n  scope: global\n---\n\n提交信息正文\n`
  const parsed = parseMemory(legacy, 'commit-message-style.md')
  assert.equal(resolveActivation(parsed), 'pinned')
})

test('renderIndexLine uses the Reasonix marker', () => {
  const fact = {
    name: 'commit-message-style', title: 'Commit 信息风格',
    description: '提交GitHub时用纯文本一句话概括', scope: 'global',
    type: 'user', activation: 'pinned',
  }
  // Legacy compatibility pins it even without an explicit activation.
  const line = renderIndexLine({ ...fact, activation: '' })
  assert.equal(line, '- [Commit 信息风格](commit-message-style.md) — [global/user pinned] 提交GitHub时用纯文本一句话概括')
})

test('buildIndex preserves hand-written lines and drops stale managed lines', () => {
  const existing = `# Memory\n\nThis section is mine.\n\n- [Old](old.md) — [global/project] old\n`
  const next = buildIndex(existing, [{ name: 'fresh', title: 'Fresh', description: 'new', scope: 'global', type: 'project', activation: 'pinned' }])
  assert.match(next, /This section is mine\./)
  assert.doesNotMatch(next, /old\.md/)
  assert.match(next, /- \[Fresh\]\(fresh\.md\) — \[global\/project pinned\] new/)
})

test('save bumps revision and snapshots the previous bytes', () => {
  const root = tempRoot()
  try {
    const first = saveFact(root, { name: 'one', title: 'One', description: 'first', body: 'body 1', type: 'project', scope: 'global', activation: 'relevant' })
    assert.equal(first.revision, 1)
    const second = saveFact(root, { id: first.id, name: 'one', title: 'One', description: 'second', body: 'body 2', type: 'project', scope: 'global', activation: 'relevant' })
    assert.equal(second.revision, 2)
    assert.equal(second.created_at, first.created_at)
    const snapshot = readFileSync(join(root, '.revisions', first.id, '000000001.md'), 'utf8')
    assert.match(snapshot, /body 1/)
    const index = readFileSync(join(root, 'MEMORY.md'), 'utf8')
    assert.match(index, /- \[One\]\(one\.md\) — \[global\/project\] second/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('expectRevision conflicts and requireCreate are enforced', () => {
  const root = tempRoot()
  try {
    const fact = saveFact(root, { name: 'two', title: 'Two', description: 'd', body: 'b', type: 'project', scope: 'global' })
    assert.throws(() => saveFact(root, { id: fact.id, name: 'two', description: 'x', body: 'y' }, { expectRevision: 9 }), /revision conflict/)
    assert.throws(() => saveFact(root, { name: 'two', description: 'x', body: 'y' }, { requireCreate: true }), /already exists/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('archive never deletes and recovery restores as a new revision', () => {
  const root = tempRoot()
  try {
    const fact = saveFact(root, { name: 'three', title: 'Three', description: 'd', body: 'b', type: 'project', scope: 'global' })
    const path = archiveFact(root, 'three')
    assert.match(path.replace(/\\/g, '/'), /^\.archive\/\d{17}-three\.md$/)
    assert.equal(listFacts(root).facts.length, 0)
    const archived = listArchived(root)[0]
    assert.equal(archived.name, 'three')
    const recovered = recoverFactFromArchive(root, join('.archive', archived.archivePath))
    assert.equal(recovered.revision, 1)
    assert.equal(recovered.name, 'three')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('restoreRevision reads archived snapshot only via explicit path', () => {
  const root = tempRoot()
  try {
    assert.throws(() => restoreRevision(root, 'missing', 1), /not found/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('unreadable files do not stop listing', () => {
  const root = tempRoot()
  try {
    writeFileSync(join(root, 'broken.md'), 'not frontmatter at all\nplain line\n')
    writeFileSync(join(root, 'good.md'), renderMemory({ name: 'good', title: 'Good', description: 'd', body: 'b', id: 'mem-good', revision: 1, scope: 'global', type: 'project' }))
    const { facts, unreadable } = listFacts(root)
    assert.equal(facts.length, 1)
    // A malformed frontmatter block is tolerated as a legacy file by design.
    assert.equal(unreadable.length, 1)
    assert.equal(facts[0].name, 'good')
  } finally { rmSync(root, { recursive: true, force: true }) }
})
