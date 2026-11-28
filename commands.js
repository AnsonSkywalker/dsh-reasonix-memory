/**
 * Human slash commands. Registered on the Host `commands` service, so they
 * appear in the Web `/` menu without any Client code and never enter model
 * history (dsh-commands README:12, 123).
 */

import * as ops from './ops.js'

/** Render the usage text for /memory. */
export function memoryUsage() {
  return 'usage: /memory [list|recall|pin <id-or-name>|unpin <id-or-name>|verify <id-or-name>|revisions <id-or-name>|restore <id-or-name> <revision>|archived|recover <archive-path>]'
}

/**
 * Parse `/remember <note>` exactly like Reasonix `RememberCommandNote`.
 * `/remember` with an empty note is still recognized; the handler reports it.
 */
export function parseRemember(line) {
  const trimmed = String(line ?? '').trim()
  if (trimmed === '/remember') return { ok: true, note: '' }
  if (trimmed.startsWith('/remember ') || trimmed.startsWith('/remember\t')) {
    return { ok: true, note: trimmed.slice('/remember'.length).trim() }
  }
  return { ok: false }
}

/** Parse `/forget <name>` / `/memory ...` subcommands. */
function splitCommand(line) {
  const trimmed = String(line ?? '').trim()
  const match = /^\/([a-z][a-z0-9_-]*)(?=$|[\t\n\r ])/u.exec(trimmed)
  if (match === null) return undefined
  return { name: match[1], rest: trimmed.slice(match[0].length).trim() }
}

/** Format one catalog row for terminal-style output. */
function formatRow(fact, usedNames) {
  const marker = usedNames.has(fact.id || fact.name) ? ' *' : ''
  return `- ${fact.title || fact.name} [${fact.scope}/${fact.type}/${fact.activation}${marker}] ${fact.description}`
}

/** Build the three CommandDefinitions bound to one data directory. */
export function defineCommands(context) {
  const { dataDir, state } = context
  const lastRecall = () => state.lastRecall
  const usedNames = () => new Set((lastRecall()?.hits ?? []).map(hit => hit.fact?.id || hit.fact?.name))

  const remember = {
    name: 'remember',
    description: 'Save a durable global memory. Use /remember --pin <text> for an always-on instruction.',
    input: { hint: '<text> | --pin <text>' },
    async handler({ rawInput }) {
      const parsed = parseRemember(rawInput)
      if (!parsed.ok) return { kind: 'error', text: 'usage: /remember [--pin] <text>' }
      if (parsed.note === '') return { kind: 'error', text: 'nothing to remember' }
      let pin = false
      let note = parsed.note
      if (note.startsWith('--pin ') || note.startsWith('--pin\t')) {
        pin = true
        note = note.slice('--pin'.length).trim()
      }
      if (note === '') return { kind: 'error', text: 'nothing to remember' }
      try {
        const result = await ops.remember(dataDir, {
          name: note.slice(0, 40),
          title: note.slice(0, 60),
          description: note.slice(0, 160),
          body: note,
          type: 'feedback',
          scope: 'global',
          activation: pin ? 'pinned' : 'relevant',
        })
        if (!result.ok) return { kind: 'error', text: result.error || 'memory write failed' }
        return { kind: 'success', text: `已记住 ${result.fact.name} (revision ${result.fact.revision}, ${result.fact.activation})` }
      } catch (error) {
        return { kind: 'error', text: `memory: ${error?.message ?? error}` }
      }
    },
  }

  const forget = {
    name: 'forget',
    description: 'Archive a global memory instead of deleting it.',
    input: { hint: '<id-or-name>' },
    async handler({ rawInput }) {
      const reference = String(rawInput ?? '').trim()
      if (reference === '') return { kind: 'error', text: 'usage: /forget <id-or-name>' }
      const result = await ops.forget(dataDir, reference)
      return result.ok
        ? { kind: 'success', text: `已归档 ${reference} → ${result.path}` }
        : { kind: 'error', text: result.error || 'memory not found' }
    },
  }

  const memory = {
    name: 'memory',
    description: 'Inspect and manage global memories.',
    input: { hint: '<list|recall|pin|unpin|verify|revisions|restore|archived|recover>' },
    async handler({ rawInput }) {
      const line = String(rawInput ?? '')
      const parts = splitCommand(`/memory ${line}`)
      const args = (parts?.rest ?? '').split(/\s+/).filter(Boolean)
      const sub = (args.shift() ?? 'list').toLowerCase()
      const catalog = ops.catalog(dataDir, lastRecall())
      const used = usedNames()
      try {
        switch (sub) {
          case '':
          case 'list':
          case 'summary':
            return {
              kind: 'success',
              text: [
                `始终生效：${catalog.counts.pinned} 条`,
                `相关时启用：${catalog.counts.relevant} 条`,
                '',
                ...catalog.memories.map(fact => formatRow(fact, used)),
              ].join('\n'),
            }
          case 'recall': {
            const recall = lastRecall()
            if (!recall || recall.hits.length === 0) return { kind: 'success', text: recall?.suppressed || 'no recall this turn' }
            return { kind: 'success', text: recall.hits.map(hit => formatRow({ ...hit.fact, activation: 'relevant' }, used)).join('\n') }
          }
          case 'pin':
          case 'unpin': {
            const reference = args.join(' ')
            if (reference === '') return { kind: 'error', text: `usage: /memory ${sub} <id-or-name>` }
            const result = await ops.setActivation(dataDir, reference, sub === 'pin' ? 'pinned' : 'relevant')
            return result.ok
              ? { kind: 'success', text: `${result.fact.name} is now ${result.fact.activation} (revision ${result.fact.revision})` }
              : { kind: 'error', text: result.error || 'memory not found' }
          }
          case 'verify': {
            const reference = args.join(' ')
            if (reference === '') return { kind: 'error', text: 'usage: /memory verify <id-or-name>' }
            const result = await ops.verify(dataDir, reference)
            return result.ok
              ? { kind: 'success', text: `${result.fact.name} verified; revision ${result.fact.revision}` }
              : { kind: 'error', text: result.error || 'memory not found' }
          }
          case 'revisions':
          case 'archived':
          case 'archives': {
            const result = ops.history(dataDir, args.join(' '))
            const lines = sub === 'revisions'
              ? result.revisions.map(row => `revision ${row.revision}: ${row.path}`)
              : result.archived.map(row => `${row.path}: ${row.title || row.name}`)
            return { kind: 'success', text: lines.length === 0 ? 'no entries' : lines.join('\n') }
          }
          case 'restore': {
            const [reference, revision, ...rest] = args
            if (!reference || !revision || rest.length > 0) return { kind: 'error', text: 'usage: /memory restore <id-or-name> <revision>' }
            const result = await ops.restore(dataDir, reference, revision)
            return result.ok
              ? { kind: 'success', text: `restored ${result.fact.name} as revision ${result.fact.revision}` }
              : { kind: 'error', text: result.error || 'restore failed' }
          }
          case 'recover': {
            const archivePath = args.join(' ')
            if (archivePath === '') return { kind: 'error', text: 'usage: /memory recover <archive-path>' }
            const result = await ops.recover(dataDir, archivePath)
            return result.ok
              ? { kind: 'success', text: `recovered ${result.fact.name} as revision ${result.fact.revision}` }
              : { kind: 'error', text: result.error || 'recover failed' }
          }
          case 'subjects':
            return { kind: 'success', text: [...new Set(catalog.memories.map(fact => `${fact.type}/${fact.scope}`))].sort().join('\n') }
          case 'instructions':
            return { kind: 'success', text: 'Project instructions are stored in AGENTS.local.md and loaded by DSH; use /remember for global memory.' }
          default:
            return { kind: 'error', text: `unknown /memory subcommand ${sub}\n${memoryUsage()}` }
        }
      } catch (error) {
        return { kind: 'error', text: `memory: ${error?.message ?? error}` }
      }
    },
  }

  return [remember, forget, memory]
}
