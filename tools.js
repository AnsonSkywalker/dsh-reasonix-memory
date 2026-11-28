/**
 * Agent tools. Raw JSON Schema is used so the bundle needs no dependency on
 * `@deepseek-ai/dsh-tools` (same pattern as reasonix-notify/index.js:342-492).
 */

import * as ops from './ops.js'

function textResult(value) {
  return [{ type: 'text', text: String(value ?? '') }]
}

/** `remember` tool: save or update a durable fact. */
export function defineRememberTool(context) {
  const { dataDir, state } = context
  return {
    name: 'remember',
    description:
      'Save a durable global fact that survives sessions. Use for user preferences, feedback on how to work (include a **Why:** and a **How to apply:** line), ongoing constraints, or external references. ' +
      'Set activation "pinned" only when the user explicitly asks for an always-available fact; pinned text is injected into every system prompt and is budget-limited. ' +
      'Standing rules that must always hold belong in AGENTS.md / AGENTS.local.md, not background memory. ' +
      'Search with the `memory` tool first and reuse a name to update rather than create a near-duplicate. ' +
      'When proactive is "ask", a new fact is held for confirmation in Settings > Memory.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', description: 'Short kebab-case reference. Reusing an existing name updates that memory.' },
        id: { type: 'string', description: 'Stable id returned by memory search/read; preferred over name for an update.' },
        title: { type: 'string', description: 'Short label shown in Settings > Memory.' },
        description: { type: 'string', description: 'One-line hook used to decide whether to recall this fact. Required.' },
        body: { type: 'string', description: 'The fact itself in Markdown. Required.' },
        type: { type: 'string', enum: ['user', 'feedback', 'project', 'reference', 'constraint'], description: 'Category of the fact.' },
        scope: { type: 'string', enum: ['global'], description: 'Global memory is the only scope this plugin owns.' },
        activation: { type: 'string', enum: ['relevant', 'pinned'], description: 'relevant = recalled when related; pinned = injected into every system prompt.' },
        importance: { type: 'integer', enum: [1, 2, 3], description: 'Higher importance recalls first and fades slower.' },
        keywords: { type: 'string', description: 'Space-separated aliases for future recall.' },
      },
      required: ['description', 'body'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          name: { type: 'string' },
          id: { type: 'string' },
          revision: { type: 'integer' },
          activation: { type: 'string' },
          held: { type: 'boolean', description: 'True when proactive=ask held the fact for confirmation.' },
          message: { type: 'string' },
        },
        required: ['ok', 'name', 'message'],
      },
      render: (_args, value) => textResult(JSON.stringify(value)),
    },
    async execute(args) {
      const proactive = state.config?.proactive ?? 'ask'
      if (proactive === 'off') {
        return { ok: false, name: '', message: 'global memory is disabled (proactive=off)' }
      }
      try {
        const result = await ops.remember(dataDir, {
          id: args?.id, name: args?.name, title: args?.title,
          description: args?.description, body: args?.body,
          type: args?.type || 'project', scope: 'global',
          activation: proactive === 'ask' ? 'relevant' : (args?.activation || 'relevant'),
          importance: args?.importance, keywords: args?.keywords,
        })
        if (!result.ok) return { ok: false, name: '', message: result.error || 'memory write failed' }
        return {
          ok: true,
          name: result.fact.name,
          id: result.fact.id,
          revision: result.fact.revision,
          activation: result.fact.activation,
          held: proactive === 'ask' && result.fact.activation === 'relevant',
          message: proactive === 'ask'
            ? `Saved ${result.fact.name}. Review it in Settings > Memory to confirm or forget it.`
            : `Saved ${result.fact.name} (revision ${result.fact.revision}).`,
        }
      } catch (error) {
        return { ok: false, name: '', message: `memory: ${error?.message ?? error}` }
      }
    },
    presentCall: args => ({
      card: 'generic', kind: 'other', title: 'Remember',
      content: [{ type: 'text', text: String(args?.title || args?.description || '') }],
    }),
  }
}

/** `memory` tool: search / read / list facts. */
export function defineMemoryTool(context) {
  const { dataDir } = context
  return {
    name: 'memory',
    description:
      'Search, read, or list saved global memories. Use search before writing a new fact so related facts are updated instead of duplicated. ' +
      'read returns the full Markdown body and records a use; list returns the whole index.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        operation: { type: 'string', enum: ['search', 'read', 'list'], description: 'search ranks matching facts; read returns one body; list returns the index.' },
        query: { type: 'string', description: 'Search terms. Used by search only.' },
        name: { type: 'string', description: 'Name or id to read. Used by read only.' },
      },
      required: ['operation'],
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => textResult(value),
    },
    execute(args) {
      const operation = String(args?.operation ?? 'list')
      const catalog = ops.catalog(dataDir)
      if (operation === 'list') {
        return catalog.memories.map(fact => `- [${fact.title}](global/${fact.name}.md) id=${fact.id} revision=${fact.revision} - ${fact.description}`).join('\n') || 'no memories'
      }
      if (operation === 'read') {
        const result = ops.read(dataDir, args?.name ?? '')
        if (!result.ok) return `memory: ${result.error}`
        const fact = result.fact
        return `# ${fact.title || fact.name}\n\nreference: global/${fact.name}.md\nid: ${fact.id}\nrevision: ${fact.revision}\nactivation: ${fact.activation}\n\n${fact.body}`
      }
      if (operation === 'search') {
        const query = String(args?.query ?? '').trim().toLowerCase()
        if (query === '') return 'memory: search needs a query'
        const terms = query.split(/\s+/).filter(Boolean)
        return catalog.memories
          .filter(fact => terms.every(term => [fact.title, fact.name, fact.description, fact.body, fact.type]
            .join('\n').toLowerCase().includes(term)))
          .map(fact => `- [${fact.title}](global/${fact.name}.md) id=${fact.id} revision=${fact.revision} - ${fact.description}`)
          .join('\n') || 'no matching memories'
      }
      return 'memory: operation must be search, read, or list'
    },
    presentCall: args => ({
      card: 'generic', kind: 'other', title: 'Memory',
      content: [{ type: 'text', text: `${args?.operation ?? 'list'}${args?.query ? ` ${args.query}` : ''}` }],
    }),
  }
}

/** `forget` tool: archive a fact. */
export function defineForgetTool(context) {
  const { dataDir } = context
  return {
    name: 'forget',
    description: 'Archive a saved global memory that is wrong or no longer relevant. The old file is kept under .archive/ and can be recovered from Settings > Memory.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', description: 'Name or id of the memory to archive.' },
      },
      required: ['name'],
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => textResult(value),
    },
    async execute(args) {
      const result = await ops.forget(dataDir, args?.name ?? '')
      return result.ok ? `archived ${args?.name} → ${result.path}` : `memory: ${result.error}`
    },
    presentCall: args => ({
      card: 'generic', kind: 'other', title: 'Forget memory',
      content: [{ type: 'text', text: String(args?.name ?? '') }],
    }),
  }
}
