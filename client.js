/**
 * Client half: a Settings > Memory page that mirrors Reasonix's memory panel.
 *
 * Two groups by trigger timing (pinned = "in every turn", relevant = "recalled
 * when relevant"), one-line rows with an expandable detail body, and a green
 * dot for facts actually used in the previous turn. All data comes from the
 * plugin's authenticated local route; no Harness Client package is imported.
 */

window.__ModuleLoader__.load({
  id: 'dsh-reasonix-memory',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const NS = 'reasonix-memory'
    const ROUTE = '/dsh-reasonix/memory'

    const ZH = {
      'nav': '记忆',
      'title': '全局记忆',
      'subtitle': 'agent 自动记录的内容：未经配置，但会据此执行。此处按触发时机分组，并标出上一轮实际使用的条目。',
      'pinned': '始终生效',
      'relevant': '相关时启用',
      'pinnedHint': '每轮均写入提示词，等同于长期指令。',
      'relevantHint': '只在相关提问时检索，不占用每轮提示词。',
      'count': '{n} 条',
      'add': '添加记忆',
      'addTitle': '新记忆',
      'addHint': '一行说明与正文即可保存为全局记忆。',
      'addButton': '保存记忆',
      'addPin': '每轮常驻',
      'cancel': '取消',
      'usedLastTurn': '上一轮已使用',
      'lastSearch': '上一轮以「{q}」为线索检索了一次记忆 · {used}',
      'usedN': '命中 {n} 条',
      'usedNone': '未命中任何条目',
      'empty': '暂无记录。',
      'emptyGroup': '这一组还没有记忆。',
      'hint': '如需手动记录，请在输入框中使用 /remember 命令。',
      'expand': '展开详情',
      'collapse': '收起详情',
      'why': '上一轮因「{why}」被检索到',
      'revision': '第 {n} 版',
      'scope': '范围',
      'type': '类型',
      'activation': '生效时机',
      'appliesPinned': '每轮常驻',
      'appliesRelevant': '相关时启用',
      'updated': '更新于 {time}',
      'confirm': '确认这条记忆',
      'new': '新的',
      'forget': '忘掉',
      'verify': '重新确认',
      'pin': '设为每轮常驻',
      'unpin': '改为相关时启用',
      'restore': '恢复此版本',
      'revisions': '历史版本',
      'noRevisions': '仅有当前版本。',
      'recover': '恢复归档',
      'toProject': '转为项目记忆',
      'toProjectHint': '项目记忆应写进工作区的 AGENTS.local.md（由 DSH 自动加载），插件不会替你改动工作区文件。',
      'proactiveTitle': '模型主动记事',
      'proactiveHint': '看到值得长期记的事时怎么办',
      'proactiveOff': '不记',
      'proactiveAsk': '先问我',
      'proactiveAuto': '直接记',
      'budgetTitle': '记忆成本',
      'pinnedBudget': '常驻预算（字符）',
      'pinnedBudgetHint': '每轮写入系统提示词的常驻记忆总字符上限；填 0 表示不限制。',
      'recallLimit': '每轮召回条数',
      'recallLimitHint': '自动召回一次最多注入多少条相关记忆。',
      'recallMax': '召回字符上限',
      'recallMaxHint': '每轮自动召回内容的总字符上限。',
      'settingsCount': '{n} 项',
      'save': '保存设置',
      'saved': '已保存',
      'saving': '保存中…',
      'loading': '正在读取记忆…',
      'error': '无法读取记忆',
      'retry': '重试',
      'actionFailed': '操作失败',
      'savedFact': '已记住',
      'unreadable': '这些记忆无法读取',
      'close': '关闭',
      'colon': '：',
      'listSeparator': '、',
    }

    const EN = {
      'nav': 'Memory',
      'title': 'Global memory',
      'subtitle': 'What the agent records on its own. Grouped by when it applies, with the entries actually used in the previous turn marked.',
      'pinned': 'In every turn',
      'relevant': 'Recalled when relevant',
      'pinnedHint': 'Written into the prompt every turn, like a standing instruction.',
      'relevantHint': 'Retrieved only for related questions, without a per-turn cost.',
      'count': '{n} entries',
      'add': 'Add memory',
      'addTitle': 'New memory',
      'addHint': 'A one-line hook and a body are enough to save a global memory.',
      'addButton': 'Save memory',
      'addPin': 'Always on',
      'cancel': 'Cancel',
      'usedLastTurn': 'Used last turn',
      'lastSearch': 'Last turn searched memory from “{q}” · {used}',
      'usedN': '{n} of them used',
      'usedNone': 'none of them used',
      'empty': 'No entries yet.',
      'emptyGroup': 'No entries in this group yet.',
      'hint': 'To write one yourself, use /remember in the composer.',
      'expand': 'Show details',
      'collapse': 'Hide details',
      'why': 'Surfaced last turn because of “{why}”',
      'revision': 'Revision {n}',
      'scope': 'Scope',
      'type': 'Type',
      'activation': 'When it applies',
      'appliesPinned': 'In every turn',
      'appliesRelevant': 'Recalled when relevant',
      'updated': 'Updated {time}',
      'confirm': 'Confirm this memory',
      'new': 'New',
      'forget': 'Forget',
      'verify': 'Verify again',
      'pin': 'Make it always-on',
      'unpin': 'Make it recall-only',
      'restore': 'Restore this revision',
      'revisions': 'Revision history',
      'noRevisions': 'Only the current revision exists.',
      'recover': 'Recover archive',
      'toProject': 'Move to project memory',
      'toProjectHint': 'Project memory belongs in the workspace AGENTS.local.md, which DSH loads automatically. The plugin never edits your workspace files.',
      'proactiveTitle': 'Model remembers on its own',
      'proactiveHint': 'What to do when something is worth keeping',
      'proactiveOff': 'Never',
      'proactiveAsk': 'Ask me',
      'proactiveAuto': 'Just remember',
      'budgetTitle': 'Memory cost',
      'pinnedBudget': 'Pinned budget (chars)',
      'pinnedBudgetHint': 'Maximum total characters of always-on memory written into the system prompt each turn; 0 means unlimited.',
      'recallLimit': 'Recalled entries per turn',
      'recallLimitHint': 'Maximum number of relevant memories injected by one automatic recall.',
      'recallMax': 'Recall character budget',
      'recallMaxHint': 'Total character budget for automatic recall in one turn.',
      'settingsCount': '{n} settings',
      'save': 'Save settings',
      'saved': 'Saved',
      'saving': 'Saving…',
      'loading': 'Loading memory…',
      'error': 'Memory could not be read',
      'retry': 'Retry',
      'actionFailed': 'Action failed',
      'savedFact': 'Saved',
      'unreadable': 'These memories could not be read',
      'close': 'Close',
      'colon': ': ',
      'listSeparator': ', ',
    }

    const STYLE_ID = 'dsh-reasonix-memory/page.css'
    const S = {
      page: 'rxm-page',
      head: 'rxm-head',
      title: 'rxm-title',
      subtitle: 'rxm-subtitle',
      recall: 'rxm-recall',
      groups: 'rxm-groups',
      group: 'rxm-group',
      groupHead: 'rxm-group-head',
      groupTitle: 'rxm-group-title',
      groupCount: 'rxm-group-count',
      groupHint: 'rxm-group-hint',
      list: 'rxm-list',
      row: 'rxm-row',
      rowMain: 'rxm-row-main',
      dot: 'rxm-dot',
      rowTitle: 'rxm-row-title',
      rowDesc: 'rxm-row-desc',
      badge: 'rxm-badge',
      chevron: 'rxm-chevron',
      detail: 'rxm-detail',
      body: 'rxm-body',
      facts: 'rxm-facts',
      fact: 'rxm-fact',
      factKey: 'rxm-fact-key',
      actions: 'rxm-actions',
      button: 'rxm-button',
      danger: 'rxm-danger',
      note: 'rxm-note',
      warn: 'rxm-warn',
      loading: 'rxm-loading',
      error: 'rxm-error',
      addPanel: 'rxm-add',
      addRow: 'rxm-add-row',
      textarea: 'rxm-textarea',
      checkbox: 'rxm-checkbox',
      config: 'rxm-config',
      configHead: 'rxm-config-head',
      configTitle: 'rxm-config-title',
      configRow: 'rxm-config-row',
      configText: 'rxm-config-text',
      configLabel: 'rxm-config-label',
      configDesc: 'rxm-config-desc',
      configControl: 'rxm-config-control',
      input: 'rxm-input',
      select: 'rxm-select',
      revisions: 'rxm-revisions',
      revision: 'rxm-revision',
    }

    const CSS = `
.${S.page}{display:flex;flex-direction:column;gap:16px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}
.${S.head}{display:flex;flex-direction:column;gap:4px}
.${S.title}{font-size:18px;font-weight:600;line-height:26px;color:var(--dsw-alias-label-primary)}
.${S.subtitle}{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.${S.recall},{S.note}{margin:0;padding:8px 12px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.${S.groups}{display:flex;flex-direction:column;gap:20px}
.${S.groupHead}{display:flex;align-items:baseline;gap:8px;padding-bottom:6px;border-bottom:0.5px solid var(--dsw-alias-border-l2)}
.${S.groupTitle}{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary)}
.${S.groupCount}{font-size:12px;color:var(--dsw-alias-label-tertiary)}
.${S.groupHint}{flex:1;text-align:right;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.${S.list}{display:flex;flex-direction:column}
.${S.row}{border-bottom:0.5px solid var(--dsw-alias-border-l2)}
.${S.rowMain}{display:flex;align-items:center;gap:8px;width:100%;min-height:40px;padding:6px 4px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.${S.rowMain}:hover{background:var(--dsw-alias-interactive-bg-hover)}
.${S.rowMain}:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.${S.dot}{width:6px;height:6px;flex:none;border-radius:50%;background:var(--dsw-alias-state-success-primary)}
.${S.rowTitle}{font-weight:500;color:var(--dsw-alias-label-primary)}
.${S.rowDesc}{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary)}
.${S.badge}{padding:0 6px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-2);font-size:11px;color:var(--dsw-alias-label-tertiary)}
.${S.chevron}{flex:none;color:var(--dsw-alias-label-tertiary)}
.${S.detail}{display:flex;flex-direction:column;gap:10px;padding:4px 12px 14px}
.${S.body}{margin:0;padding:10px 12px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary)}
.${S.facts}{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:4px 16px}
.${S.fact}{font-size:12px;color:var(--dsw-alias-label-secondary)}
.${S.factKey}{margin-right:6px;color:var(--dsw-alias-label-tertiary)}
.${S.actions}{display:flex;flex-wrap:wrap;gap:6px}
.${S.button}{display:inline-flex;align-items:center;height:28px;padding:0 10px;border:0;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer}
.${S.button}:hover{background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover))}
.${S.button}:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.${S.button}:disabled{opacity:.5;cursor:default}
.${S.danger}{color:var(--dsw-alias-state-error-primary)}
.${S.loading},{S.error},{S.warn}{padding:12px;border-radius:var(--dsw-radius-md);color:var(--dsw-alias-label-tertiary)}
.${S.error},{S.warn}{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-warn-primary)}
.${S.addPanel}{display:flex;flex-direction:column;gap:8px;padding:12px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md)}
.${S.addRow}{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.${S.textarea}{width:100%;box-sizing:border-box;min-height:64px;padding:8px 10px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;resize:vertical}
.${S.textarea}:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.${S.checkbox}{accent-color:var(--dsw-alias-brand-primary)}
.${S.config}{display:flex;flex-direction:column}
.${S.configHead}{display:flex;align-items:baseline;gap:8px;padding-bottom:6px;border-bottom:0.5px solid var(--dsw-alias-border-l2)}
.${S.configTitle}{font-size:14px;font-weight:600;line-height:20px;color:var(--dsw-alias-label-primary)}
.${S.configRow}{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:16px 0;border-bottom:0.5px solid var(--dsw-alias-border-l2)}
.${S.configText}{min-width:0;flex:1}
.${S.configLabel}{display:block;font-size:14px;line-height:20px;color:var(--dsw-alias-label-primary)}
.${S.configDesc}{margin-top:4px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.${S.configControl}{flex:none;display:flex;align-items:center;gap:8px}
.${S.input},{S.select}{height:28px;min-width:88px;box-sizing:border-box;padding:0 8px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;font-variant-numeric:tabular-nums;text-align:right}
.${S.input}:focus-visible,.${S.select}:focus-visible{outline:2px solid var(--dsw-alias-focus-ring,var(--dsw-alias-brand-primary));outline-offset:1px}
@media (max-width:767px){.${S.configRow}{gap:12px}.${S.configDesc}{display:none}}
.${S.revisions}{display:flex;flex-direction:column;gap:4px;padding-left:12px}
.${S.revision}{font-size:12px;color:var(--dsw-alias-label-tertiary)}
`

    function installStyles() {
      for (const old of document.querySelectorAll('style[data-plugin-css="' + STYLE_ID + '"]')) old.remove()
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-reasonix-memory'
      tag.dataset.pluginCss = STYLE_ID
      tag.textContent = CSS
      document.head.appendChild(tag)
      return () => { tag.remove() }
    }

    // ---------------------------------------------------------------------
    // Data store: one snapshot shared by the page and its actions.
    // ---------------------------------------------------------------------

    // A non-null initial snapshot is required: useSyncExternalStore hands it
    // straight to the component, which reads `state.status` on first render.
    let snapshot = {
      status: 'loading', memories: [], facts: [], unreadable: [],
      config: undefined, counts: { pinned: 0, relevant: 0 },
      recallQuery: '', recallHits: 0,
    }
    const listeners = new Set()
    function publish(next) {
      snapshot = next
      for (const listener of listeners) listener()
    }
    function patchSnapshot(partial) {
      publish({ ...(snapshot ?? {}), ...partial })
    }
    const store = {
      subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
      getSnapshot() { return snapshot },
    }

    async function request(method, payload) {
      const options = { method, credentials: 'same-origin', cache: 'no-store' }
      if (payload !== undefined) {
        options.headers = { 'content-type': 'application/json' }
        options.body = JSON.stringify(payload)
      }
      const response = await fetch(ROUTE + (method === 'GET' ? `?t=${Date.now()}` : ''), options)
      let body
      try { body = await response.json() } catch { body = { ok: false, error: `HTTP ${response.status}` } }
      if (response.status === 401 || response.status === 403) body = { ok: false, code: 'AUTH', error: '未通过本地鉴权 / not authenticated' }
      return body
    }

    let flash = null
    async function load() {
      patchSnapshot({ status: 'loading' })
      try {
        const data = await request('GET')
        if (data.ok !== true) throw new Error(data.error || 'request failed')
        publish({ ...data, status: 'ready', error: null, flash })
      } catch (error) {
        publish({ status: 'error', error: String(error?.message ?? error), flash })
      }
    }

    function setFlash(kind, text) {
      flash = text ? { kind, text } : null
      patchSnapshot({ flash })
    }

    async function act(t, payload, after) {
      let result
      try {
        result = await request('POST', payload)
        if (result.ok !== true) throw new Error(result.error || t('actionFailed'))
      } catch (error) {
        setFlash('error', `${t('actionFailed')}: ${error?.message ?? error}`)
        return
      }
      if (after) after(result)
      await load()
      if (result.text) setFlash(result.warnings?.length ? 'warn' : 'info', result.text)
      if (result.warnings?.length) {
        setFlash('warn', `${result.text || ''} ${result.warnings.join('; ')}`.trim())
      }
    }

    // ---------------------------------------------------------------------
    // Components
    // ---------------------------------------------------------------------

    function formatCount(t, n) { return t('count', { n }) }

    function FactRow({ fact, t, locale }) {
      const [open, setOpen] = React.useState(false)
      const [history, setHistory] = React.useState(null)
      const active = fact.activation === 'pinned'
      const detailId = React.useId()
      const time = fact.updatedAt
        ? new Date(fact.updatedAt).toLocaleString(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        : ''
      const toggleHistory = async () => {
        if (history !== null) { setHistory(null); return }
        const result = await request('POST', { action: 'history', name: fact.name })
        setHistory(result.ok ? result : { revisions: [], archived: [] })
      }
      return h('div', { className: S.row },
        h('button', {
          type: 'button', className: S.rowMain,
          'aria-expanded': open, 'aria-controls': detailId,
          onClick: () => setOpen(value => !value),
        },
          fact.usedLastTurn ? h('i', { className: S.dot, title: t('usedLastTurn'), 'aria-label': t('usedLastTurn') }) : null,
          h('span', { className: S.rowTitle }, fact.title || fact.name),
          h('span', { className: S.rowDesc }, fact.description || ''),
          fact.new ? h('span', { className: S.badge }, t('new')) : null,
          fact.revision && fact.revision > 1 ? h('span', { className: S.badge }, t('revision', { n: fact.revision })) : null,
          h('span', { className: S.chevron, 'aria-hidden': true }, open ? '▾' : '▸')),
        open ? h('div', { className: S.detail, id: detailId },
          h('pre', { className: S.body }, fact.body || ''),
          h('div', { className: S.facts },
            h('div', { className: S.fact }, h('span', { className: S.factKey }, `${t('type')}${t('colon')}`), fact.type),
            h('div', { className: S.fact }, h('span', { className: S.factKey }, `${t('scope')}${t('colon')}`), fact.scope),
            h('div', { className: S.fact }, h('span', { className: S.factKey }, `${t('activation')}${t('colon')}`),
              t(active ? 'appliesPinned' : 'appliesRelevant')),
            time ? h('div', { className: S.fact }, h('span', { className: S.factKey }, `${t('updated')}`), time) : null,
            fact.why ? h('div', { className: S.fact }, t('why', { why: fact.why })) : null),
          h('div', { className: S.actions },
            h('button', {
              type: 'button', className: S.button,
              onClick: () => void act(t, { action: active ? 'unpin' : 'pin', name: fact.name }),
            }, t(active ? 'unpin' : 'pin')),
            h('button', {
              type: 'button', className: S.button,
              onClick: () => void act(t, { action: 'verify', name: fact.name }),
            }, fact.new ? t('confirm') : t('verify')),
            h('button', {
              type: 'button', className: S.button,
              onClick: () => void act(t, {
                action: 'project-memory',
                text: fact.body || fact.description,
              }, result => setFlash('info', result.text || '')),
            }, t('toProject')),
            h('button', {
              type: 'button', className: S.button,
              onClick: () => void toggleHistory(),
            }, history === null ? t('revisions') : t('collapse')),
            h('button', {
              type: 'button', className: `${S.button} ${S.danger}`,
              onClick: () => void act(t, { action: 'forget', name: fact.name }),
            }, t('forget'))),
          history ? h('div', { className: S.revisions },
            ...(history.revisions ?? []).map(row => h('div', { key: row.path, className: S.revision },
              t('revision', { n: row.revision }),
              h('button', {
                type: 'button', className: S.button,
                onClick: () => void act(t, { action: 'restore', name: fact.name, revision: row.revision }),
              }, t('restore')))),
            (history.revisions ?? []).length === 0 ? h('div', { className: S.revision }, t('noRevisions')) : null,
            ...(history.archived ?? []).map(row => h('div', { key: row.path, className: S.revision },
              row.path,
              h('button', {
                type: 'button', className: S.button,
                onClick: () => void act(t, { action: 'recover', path: row.path }),
              }, t('recover'))))) : null,
          h('p', { className: S.note }, t('toProjectHint'))) : null)
    }

    function Group({ title, hint, facts, t, locale }) {
      return h('section', { className: S.group },
        h('div', { className: S.groupHead },
          h('b', { className: S.groupTitle }, title),
          h('span', { className: S.groupCount }, formatCount(t, facts.length)),
          h('span', { className: S.groupHint }, hint)),
        h('div', { className: S.list },
          ...(facts.length === 0
            ? [h('div', { key: 'empty', className: S.note }, t('emptyGroup'))]
            : facts.map(fact => h(FactRow, { key: fact.id || fact.name, fact, t, locale })))))
    }

    function ConfigPanel({ value, t, dirty, onChange, onSave, saving }) {
      // Each row mirrors DSH's settings rows: title + description on the left,
      // a right-aligned control on the right, separated by hairline borders.
      const row = (key, label, desc, control) => h('div', { key, className: S.configRow },
        h('div', { className: S.configText },
          h('label', { className: S.configLabel, htmlFor: `rxm-${key}` }, t(label)),
          h('div', { className: S.configDesc }, t(desc))),
        h('div', { className: S.configControl }, control))
      const numbers = [
        ['pinnedBudgetChars', 'pinnedBudget', 'pinnedBudgetHint', 0, 1_000_000],
        ['recallLimit', 'recallLimit', 'recallLimitHint', 1, 20],
        ['recallMaxChars', 'recallMax', 'recallMaxHint', 100, 100_000],
      ]
      return h('div', { className: S.config },
        h('div', { className: S.configHead },
          h('b', { className: S.configTitle }, t('budgetTitle')),
          h('span', { className: S.groupCount }, t('settingsCount', { n: numbers.length + 1 }))),
        row('proactive', 'proactiveTitle', 'proactiveHint',
          h('select', {
            id: 'rxm-proactive', className: S.select,
            value: value.proactive,
            onChange: event => onChange({ proactive: event.target.value }),
          },
            h('option', { value: 'off' }, t('proactiveOff')),
            h('option', { value: 'ask' }, t('proactiveAsk')),
            h('option', { value: 'auto' }, t('proactiveAuto')))),
        ...numbers.map(([key, label, desc, min, max]) =>
          row(key, label, desc,
            h('input', {
              id: `rxm-${key}`, className: S.input, type: 'number', min, max,
              value: value[key],
              onChange: event => onChange({ [key]: Number(event.target.value) }),
            }))),
        h('div', { className: S.actions },
          h('button', {
            type: 'button', className: S.button, disabled: !dirty || saving,
            onClick: () => void onSave(),
          }, saving ? t('saving') : t('save'))))
    }

    function AddMemory({ t }) {
      const [open, setOpen] = React.useState(false)
      const [title, setTitle] = React.useState('')
      const [body, setBody] = React.useState('')
      const [pin, setPin] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const submit = async () => {
        const text = body.trim()
        if (text === '') return
        setBusy(true)
        await act(t, {
          action: 'remember',
          fact: {
            name: (title.trim() || text).slice(0, 40),
            title: title.trim() || text.slice(0, 60),
            description: text.slice(0, 160),
            body: text,
            type: 'project',
            scope: 'global',
            activation: pin ? 'pinned' : 'relevant',
          },
        }, () => { setTitle(''); setBody(''); setPin(false); setOpen(false) })
        setBusy(false)
      }
      if (!open) {
        return h('div', { className: S.actions },
          h('button', { type: 'button', className: S.button, onClick: () => setOpen(true) }, t('add')))
      }
      return h('div', { className: S.addPanel },
        h('b', null, t('addTitle')),
        h('span', { className: S.note }, t('addHint')),
        h('input', {
          className: S.input, style: { width: '100%' }, value: title,
          placeholder: t('addTitle'), 'aria-label': t('addTitle'),
          onChange: event => setTitle(event.target.value),
        }),
        h('textarea', {
          className: S.textarea, value: body, placeholder: t('content'), 'aria-label': t('content'),
          onChange: event => setBody(event.target.value),
        }),
        h('div', { className: S.addRow },
          h('label', { className: S.configLabel },
            h('input', {
              type: 'checkbox', className: S.checkbox, checked: pin,
              onChange: event => setPin(event.target.checked),
            }), ' ', t('addPin')),
          h('button', {
            type: 'button', className: S.button, disabled: busy || body.trim() === '',
            onClick: () => void submit(),
          }, t('addButton')),
          h('button', { type: 'button', className: S.button, onClick: () => setOpen(false) }, t('cancel'))))
    }

    const FALLBACK_STATE = {
      status: 'loading', memories: [], facts: [], unreadable: [],
      config: undefined, counts: { pinned: 0, relevant: 0 },
      recallQuery: '', recallHits: 0,
    }

    function MemoryPage({ close, t }) {
      // Defense in depth: a null snapshot must never crash the slot entry.
      const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot) ?? FALLBACK_STATE
      const [draft, setDraft] = React.useState(null)
      const [saving, setSaving] = React.useState(false)
      let locale = 'zh'
      try {
        const active = ctx?.locale?.getSnapshot?.().active
        if (typeof active === 'string' && active !== '') locale = active
      } catch { /* default locale */ }

      React.useEffect(() => { void load() }, [])
      React.useEffect(() => {
        if (state.status === 'ready' && state.config && draft === null) setDraft({ ...state.config })
      }, [state.status, state.config, draft])

      const config = draft ?? state.config ?? { proactive: 'ask', pinnedBudgetChars: 4000, recallLimit: 4, recallMaxChars: 2400 }
      const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(state.config)
      const saveConfig = async () => {
        setSaving(true)
        await act(t, { action: 'config', config: draft }, () => setDraft(null))
        setSaving(false)
      }
      const pinned = (state.memories ?? []).filter(fact => fact.activation === 'pinned')
      const relevant = (state.memories ?? []).filter(fact => fact.activation !== 'pinned')

      if (state.status === 'loading' || state.status === undefined) {
        return h('div', { className: S.loading }, t('loading'))
      }
      if (state.status === 'error') {
        return h('div', { className: S.error, role: 'alert' },
          t('error'), t('colon'), state.error,
          h('button', { type: 'button', className: S.button, onClick: () => void load() }, t('retry')))
      }

      return h('div', { className: S.page, style: { paddingTop: '4px' } },
        h('div', { className: S.head },
          h('b', { className: S.title }, t('title')),
          h('span', { className: S.subtitle }, t('subtitle'))),
        state.recallQuery ? h('p', { className: S.recall },
          t('lastSearch', { q: state.recallQuery, used: state.recallHits > 0 ? t('usedN', { n: state.recallHits }) : t('usedNone') })) : null,
        state.flash ? h('p', {
          className: state.flash.kind === 'error' ? S.warn : S.note,
          role: 'status',
        }, state.flash.text) : null,
        state.unreadable && state.unreadable.length > 0
          ? h('p', { className: S.warn, role: 'alert' }, t('unreadable'), t('colon'), state.unreadable.map(u => u.name).join(t('listSeparator')))
          : null,
        h(AddMemory, { t }),
        h('div', { className: S.groups },
          h(Group, { title: t('pinned'), hint: t('pinnedHint'), facts: pinned, t, locale }),
          h(Group, { title: t('relevant'), hint: t('relevantHint'), facts: relevant, t, locale })),
        h('p', { className: S.note }, t('hint')),
        h(ConfigPanel, {
          value: config, t, dirty, saving,
          onChange: patch => setDraft(current => ({ ...(current ?? config), ...patch })),
          onSave: saveConfig,
        }))
    }

    let ctx = null
    function apply(clientCtx) {
      ctx = clientCtx
      clientCtx.effect(() => clientCtx.locale.register(NS, { zh: ZH, en: EN }), 'reasonix-memory: dictionaries')
      clientCtx.effect(() => installStyles(), 'reasonix-memory: styles')
      const t = clientCtx.locale.bind(NS)
      clientCtx.slots.inject('settings.section', () => clientCtx.slots.register({
        name: 'settings.section',
        id: 'reasonix-memory',
        order: 20,
        label: () => t('nav'),
        locale: NS,
      }, props => h(MemoryPage, { ...props, t })))
    }

    const plugin = { inject: ['slots', 'locale'], apply }
    plugin.__reasonixTest = { ZH, EN, formatCount, snapshot: () => store.getSnapshot() }
    return plugin
  },
})
