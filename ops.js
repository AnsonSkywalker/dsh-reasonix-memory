/**
 * One operation, three callers: slash commands, agent tools, and the settings
 * route all go through these functions. Every write is serialized through `queue`.
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  archiveFact, assertInside, escapePromptText, listArchived, listFacts,
  listRevisions, normalizeType, readFact, rebuildIndex, recoverFactFromArchive,
  restoreRevision, resolveActivation, saveFact,
} from './store.js'
import { readState, resolveStateConfig, STATE_DEFAULTS } from './config.js'

let queue = Promise.resolve()

const NEW_FACT_WINDOW_MS = 14 * 86_400_000

/** A fact is "new" for 14 days after creation with no verification. */
function awaitingReview(fact) {
  const created = new Date(fact.created_at ?? 0).getTime()
  if (!Number.isFinite(created) || created === 0) return false
  if (fact.last_verified_at) return false
  return Date.now() - created < NEW_FACT_WINDOW_MS
}

/** Serialize an async operation so no two writes interleave. */
export function serialize(operation) {
  const result = queue.then(operation, operation)
  queue = result.then(() => undefined, () => undefined)
  return result
}

/** Build a snapshot view for the settings page. */
export function catalog(dataDir, lastRecall = {}) {
  const { facts, unreadable } = listFacts(dataDir)
  const usedNames = new Set((lastRecall?.hits ?? []).map(hit => hit.fact?.id || hit.fact?.name))
  const config = readState(dataDir).config
  return {
    ok: true,
    // `facts` is the shared recall snapshot shape; `memories` is the UI alias.
    facts: facts.map(fact => ({
      ...fact,
      activation: resolveActivation(fact),
    })),
    memories: facts.map(fact => ({
      name: fact.name,
      id: fact.id,
      title: fact.title || fact.name,
      description: fact.description || '',
      body: fact.body || '',
      type: fact.type,
      scope: fact.scope,
      activation: resolveActivation(fact),
      explicitActivation: fact.activation || '',
      revision: fact.revision,
      createdAt: fact.created_at,
      updatedAt: fact.updated_at,
      expiresAt: fact.expires_at,
      importance: fact.importance || 2,
      // Reasonix marks a fact "new" while it is recent and never reviewed.
      // Confirming (verify) renews last_verified_at and clears the badge.
      new: awaitingReview(fact),
      usedLastTurn: usedNames.has(fact.id) || usedNames.has(fact.name),
      why: (lastRecall?.hits ?? []).find(hit => (hit.fact?.id || hit.fact?.name) === fact.id
        || (hit.fact?.id || hit.fact?.name) === fact.name)?.reason || '',
    })),
    unreadable,
    recallQuery: lastRecall?.query || '',
    recallHits: (lastRecall?.hits ?? []).length,
    config,
    counts: {
      pinned: facts.filter(fact => resolveActivation(fact) === 'pinned').length,
      relevant: facts.filter(fact => resolveActivation(fact) !== 'pinned').length,
    },
  }
}

/** Save or update one fact. */
export function remember(dataDir, input, options = {}) {
  return serialize(() => {
    const fact = saveFact(dataDir, input, options)
    return {
      ok: true,
      fact: { id: fact.id, name: fact.name, revision: fact.revision, activation: resolveActivation(fact) },
      text: `Saved ${fact.name} (revision ${fact.revision})`,
    }
  })
}

/** Read one fact verbatim. */
export function read(dataDir, reference) {
  const fact = readFact(dataDir, reference)
  return fact === undefined
    ? { ok: false, code: 'NOT_FOUND', error: `memory not found: ${reference}` }
    : { ok: true, fact }
}

/** Flip a fact between pinned and relevant. */
export function setActivation(dataDir, reference, activation) {
  return serialize(() => {
    const fact = readFact(dataDir, reference)
    if (fact === undefined) return { ok: false, code: 'NOT_FOUND', error: `memory not found: ${reference}` }
    const saved = saveFact(dataDir, {
      id: fact.id, name: fact.name, title: fact.title, description: fact.description,
      body: fact.body, type: fact.type, scope: fact.scope, activation,
      keywords: fact.keywords, galaxy: fact.galaxy, importance: fact.importance,
      created_at: fact.created_at, last_verified_at: fact.last_verified_at,
      expires_at: fact.expires_at, subject_key: fact.subject_key, volatility: fact.volatility,
    })
    return { ok: true, fact: { name: saved.name, revision: saved.revision, activation: resolveActivation(saved) } }
  })
}

/** Renew a fact's freshness clock. */
export function verify(dataDir, reference) {
  return serialize(() => {
    const fact = readFact(dataDir, reference)
    if (fact === undefined) return { ok: false, code: 'NOT_FOUND', error: `memory not found: ${reference}` }
    const saved = saveFact(dataDir, {
      id: fact.id, name: fact.name, title: fact.title, description: fact.description,
      body: fact.body, type: fact.type, scope: fact.scope, activation: fact.activation,
      keywords: fact.keywords, galaxy: fact.galaxy, importance: fact.importance,
      created_at: fact.created_at, expires_at: fact.expires_at,
      subject_key: fact.subject_key, volatility: fact.volatility,
      last_verified_at: new Date().toISOString(),
    })
    return { ok: true, fact: { name: saved.name, revision: saved.revision }, text: `${saved.name} verified; revision ${saved.revision}` }
  })
}

/** Archive a fact instead of deleting it. */
export function forget(dataDir, reference) {
  return serialize(() => {
    const path = archiveFact(dataDir, reference)
    return path === undefined
      ? { ok: false, code: 'NOT_FOUND', error: `memory not found: ${reference}` }
      : { ok: true, path }
  })
}

/** List revisions and archived copies. */
export function history(dataDir, reference) {
  return {
    ok: true,
    revisions: listRevisions(dataDir, reference),
    archived: listArchived(dataDir).map(fact => ({
      name: fact.name, title: fact.title, description: fact.description,
      id: fact.id, path: fact.archivePath,
    })),
  }
}

/** Restore a historical revision as a new revision. */
export function restore(dataDir, reference, revision) {
  return serialize(() => {
    const fact = restoreRevision(dataDir, reference, Number(revision))
    return { ok: true, fact: { name: fact.name, revision: fact.revision } }
  })
}

/** Restore an archived file as a new revision. */
export function recover(dataDir, archivePath) {
  return serialize(() => {
    try {
      const saved = recoverFactFromArchive(dataDir, archivePath)
      return { ok: true, fact: { name: saved.name, revision: saved.revision } }
    } catch (error) {
      return { ok: false, code: 'RECOVER_FAILED', error: String(error?.message ?? error) }
    }
  })
}

/** Persist user preferences after validation. */
export function updateConfig(dataDir, patch) {
  return serialize(() => {
    const current = readState(dataDir).config
    const next = { ...current, ...(patch && typeof patch === 'object' ? patch : {}) }
    const { config, warnings } = validateState(next)
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(dataDir, 'state.json'), `${JSON.stringify(config, null, 2)}\n`, 'utf8')
    return { ok: true, config, warnings, text: '已保存 / Saved' }
  })
}

/** Import a read-only Reasonix global store by copying into the plugin store. */
export function importMemory(dataDir, sourceDir) {
  return serialize(() => {
    let imported = 0
    for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md') || entry.name === 'MEMORY.md') continue
      const target = assertInside(dataDir, entry.name)
      if (existsSync(target)) continue
      copyFileSync(join(sourceDir, entry.name), target)
      imported += 1
    }
    rebuildIndex(dataDir)
    return { ok: true, imported, text: `Imported ${imported} entries` }
  })
}

function validateState(next) {
  return resolveStateConfig(next)
}

/** Render the pinned block for the current snapshot. */
export function pinnedText(dataDir, config) {
  try {
    const { facts } = listFacts(dataDir)
    let pinned = facts.filter(fact => resolveActivation(fact) === 'pinned')
    // Most-recently updated first, as Reasonix `pinnedGuidance` does.
    pinned = pinned.sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')))
    if (pinned.length === 0) return ''
    let block = '# Memory\n\n## Pinned preferences and feedback\n\n'
    block += 'Facts the user pinned to be always available. Apply them when relevant. The current user request and more specific standing instructions take precedence, and factual details may be stale.\n'
    let used = 0
    const budget = Number(config?.pinnedBudgetChars) || 0
    let omitted = 0
    for (const fact of pinned) {
      const body = String(fact.body ?? '').trim()
      if (budget > 0 && used + body.length > budget) { omitted += 1; continue }
      used += body.length
      block += `\n### ${escapePromptText(fact.title || fact.name)} (${fact.scope || 'global'}/${normalizeType(fact.type)})\n\n${escapePromptText(body)}\n`
    }
    if (omitted > 0) block += `\n- ${omitted} pinned fact(s) omitted by the pinned budget.\n`
    return block.trim()
  } catch (error) {
    return `<!-- memory read failed: ${error?.message ?? error} -->`
  }
}
