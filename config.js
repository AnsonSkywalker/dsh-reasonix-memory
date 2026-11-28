/**
 * Row-config and user-preference validation.
 *
 * Deployment keys live in the Loader row's `config` (validated here rather than
 * through a Schemastery export). Tunable memory keys live in `state.json` in
 * the plugin's own data directory and are edited through the Client settings
 * page; validation is shared so both paths agree.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** Loader row defaults. */
export const ROW_DEFAULTS = {
  dataDir: '',
  importPath: '',
}

/** User-tunable defaults, mirroring Reasonix `[memory]` values. */
export const STATE_DEFAULTS = {
  // 0 means unbounded (Reasonix `PinnedBudgetOff`).
  pinnedBudgetChars: 4000,
  recallLimit: 4,
  recallMaxChars: 2400,
  // 'off' | 'ask' | 'auto'
  proactive: 'ask',
}

const PROACTIVE = new Set(['off', 'ask', 'auto'])

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Validate an object against numeric bounds.
 * @param {unknown} raw
 * @param {{ config: object, warnings: string[] }} target
 */
function readNumbers(raw, target, keys) {
  for (const [key, min, max] of keys) {
    if (!isRecord(raw) || raw[key] === undefined) continue
    const value = raw[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      target.warnings.push(`config key "${key}" must be a number from ${min} through ${max}; using ${String(target.config[key])}`)
      continue
    }
    target.config[key] = Math.round(value)
  }
}

/** Validate the Loader row config, keeping defaults for omitted/invalid keys. */
export function resolveRowConfig(raw, home = process.env.DSH_HOME || '') {
  const warnings = []
  const config = { ...ROW_DEFAULTS }
  if (raw === undefined || raw === null) return { config, warnings }
  if (!isRecord(raw)) {
    warnings.push('config must be an object; using defaults')
    return { config, warnings }
  }
  for (const key of Object.keys(raw)) {
    if (!(key in ROW_DEFAULTS)) warnings.push(`unknown config key "${key}" ignored`)
  }
  for (const key of ['dataDir', 'importPath']) {
    const value = raw[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || value.trim() === '') {
      if (value !== '') warnings.push(`config key "${key}" must be a string; using the default`)
      continue
    }
    config[key] = value.trim()
  }
  if (config.dataDir !== '' && !config.dataDir.startsWith('~') && !resolve(config.dataDir)) {
    warnings.push('config key "dataDir" is not resolvable; using the default')
    config.dataDir = ''
  }
  return { config, warnings }
}

/** Validate user-tunable preferences, keeping defaults for omitted/invalid keys. */
export function resolveStateConfig(raw) {
  const warnings = []
  const config = { ...STATE_DEFAULTS }
  if (raw === undefined || raw === null) return { config, warnings }
  if (!isRecord(raw)) {
    warnings.push('state must be an object; using defaults')
    return { config, warnings }
  }
  for (const key of Object.keys(raw)) {
    if (!(key in STATE_DEFAULTS)) warnings.push(`unknown state key "${key}" ignored`)
  }
  readNumbers(raw, { config, warnings }, [
    ['pinnedBudgetChars', 0, 1_000_000],
    ['recallLimit', 1, 20],
    ['recallMaxChars', 100, 100_000],
  ])
  if (raw.proactive !== undefined) {
    if (PROACTIVE.has(String(raw.proactive).toLowerCase())) config.proactive = String(raw.proactive).toLowerCase()
    else warnings.push('state key "proactive" must be off, ask, or auto; using "ask"')
  }
  return { config, warnings }
}

/** Resolve the memory data directory: row override, then DSH home default. */
export function resolveDataDir(rowConfig, home) {
  if (rowConfig.dataDir !== '') {
    const raw = rowConfig.dataDir
    if (raw === '~' || raw.startsWith('~/') || raw.startsWith('~\\')) {
      const base = process.env.USERPROFILE || process.env.HOME || ''
      return resolve(base, raw.slice(2))
    }
    return resolve(raw)
  }
  return resolve(home || process.env.DSH_HOME || join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh'), 'reasonix-memory', 'global')
}

/** Read state.json from a data directory. */
export function readState(dataDir) {
  const file = join(dataDir, 'state.json')
  let raw
  try {
    raw = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
  } catch { raw = undefined }
  return resolveStateConfig(raw)
}
