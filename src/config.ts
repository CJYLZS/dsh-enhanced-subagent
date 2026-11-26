/**
 * Deployment configuration and its load-time validation.
 *
 * The plugin deliberately exports no `Config` schema: a schemastery copy would
 * be a second definition of the same keys, and the settings shell rebuilds
 * schemas by JSON round-tripping them (see `AGENTS.md`). `apply()` therefore
 * validates the raw loader value here and every unknown key or out-of-range
 * value fails loud instead of being ignored.
 *
 * @module dsh-enhanced-subagent/config
 */

/** How the official `subagent` tool is treated while a session has roles. */
export type OfficialSubagentMode = 'guide' | 'allow'

/**
 * Validated plugin configuration.
 *
 * Absent optional fields mean "not configured"; they are never defaulted
 * implicitly at a call site, only through {@link resolveConfig}.
 */
export interface Config {
  /** Registered subagent backend that starts a role's first child. */
  readonly provider: string
  /** Share of the routed model window used as a role's budget. */
  readonly budgetRatio: number
  /** Absolute default budget in tokens; wins over {@link budgetRatio}. */
  readonly budgetTokens?: number
  /** Occupancy share of the budget that enters the `watch` band. */
  readonly watchRatio: number
  /** Occupancy share of the budget that enters the `approaching` band. */
  readonly approachRatio: number
  /** Refuse the official `subagent` tool (`guide`) or only advise (`allow`). */
  readonly officialSubagent: OfficialSubagentMode
  /** Maximum number of roles one parent session may define. */
  readonly maxRoles: number
  /** Upper bound for `role_compact`'s wait for a woken child to go idle. */
  readonly wakeTimeoutMs: number
}

/**
 * The compaction engine's default `thresholdRatio`.
 *
 * A role budget at or above this hands the decision back to the engine, which
 * compacts at its own step boundary without asking this plugin. The engine's
 * threshold is per provider/model and invisible here, so the default is the
 * only shared reference point; deployments that raised it should set an
 * absolute `budgetTokens` instead of a larger ratio.
 */
export const ENGINE_DEFAULT_THRESHOLD_RATIO = 0.8

/** Documentation-facing defaults; {@link resolveConfig} applies them. */
export const DEFAULT_CONFIG: Readonly<Config> = {
  provider: 'spawn',
  budgetRatio: 0.5,
  watchRatio: 0.75,
  approachRatio: 0.9,
  officialSubagent: 'guide',
  maxRoles: 32,
  wakeTimeoutMs: 120_000,
}

/** Every accepted configuration key, for unknown-key diagnostics. */
export const CONFIG_KEYS: readonly string[] = [
  'provider',
  'budgetRatio',
  'budgetTokens',
  'watchRatio',
  'approachRatio',
  'officialSubagent',
  'maxRoles',
  'wakeTimeoutMs',
]

/** Lower bound for `wakeTimeoutMs`: below this a wake has no chance to finish. */
const WAKE_TIMEOUT_MIN_MS = 1_000

/** Upper bound for `wakeTimeoutMs`, so one tool call cannot block a turn for long. */
const WAKE_TIMEOUT_MAX_MS = 600_000

/** Raised when the loader supplies a configuration the plugin cannot honor. */
export class ConfigError extends Error {
  /** @param message - operator-facing explanation naming the offending key. */
  constructor(message: string) {
    super(`dsh-enhanced-subagent: ${message}`)
    this.name = 'ConfigError'
  }
}

/** Whether a value is a plain record, the only shape a loaded config may have. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read a finite number, or fail naming the key and the received value. */
function numberAt(raw: Record<string, unknown>, key: string, fallback: number): number {
  const value = raw[key]
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ConfigError(`"${key}" must be a finite number, received ${JSON.stringify(value)}`)
  }
  return value
}

/** Read a safe non-negative integer, or fail naming the key and the received value. */
function integerAt(raw: Record<string, unknown>, key: string, fallback: number): number {
  const value = raw[key]
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new ConfigError(`"${key}" must be a safe integer, received ${JSON.stringify(value)}`)
  }
  return value
}

/**
 * Validate one loader-supplied configuration.
 *
 * Unknown keys, wrong types, and out-of-range values all throw: silently
 * skipping a key would leave the deployment believing a bound is in force when
 * it is not.
 *
 * @param raw - `ctx` loader config; `undefined` selects every default.
 * @returns the resolved configuration.
 * @throws {ConfigError} when any key is unknown, mistyped, or out of range.
 */
export function resolveConfig(raw: unknown): Config {
  if (raw === undefined || raw === null) return { ...DEFAULT_CONFIG }
  if (!isRecord(raw)) {
    throw new ConfigError(`config must be a mapping of keys to values, received ${JSON.stringify(raw)}`)
  }
  const unknown = Object.keys(raw).filter(key => !CONFIG_KEYS.includes(key))
  if (unknown.length > 0) {
    throw new ConfigError(
      `unknown config ${unknown.length === 1 ? 'key' : 'keys'} ${unknown.map(key => JSON.stringify(key)).join(', ')};`
      + ` accepted keys are ${CONFIG_KEYS.join(', ')}`,
    )
  }

  const provider = raw.provider ?? DEFAULT_CONFIG.provider
  if (typeof provider !== 'string' || provider.trim() === '') {
    throw new ConfigError(`"provider" must be a non-empty string, received ${JSON.stringify(raw.provider)}`)
  }

  const budgetRatio = numberAt(raw, 'budgetRatio', DEFAULT_CONFIG.budgetRatio)
  if (!(budgetRatio > 0 && budgetRatio < ENGINE_DEFAULT_THRESHOLD_RATIO)) {
    throw new ConfigError(
      `"budgetRatio" must be greater than 0 and below the compaction engine's default`
      + ` thresholdRatio ${ENGINE_DEFAULT_THRESHOLD_RATIO} so this plugin compacts before the engine does;`
      + ` received ${budgetRatio}. Raised engine thresholds should set an absolute "budgetTokens" instead`,
    )
  }

  const budgetTokens = raw.budgetTokens
  if (budgetTokens !== undefined && (typeof budgetTokens !== 'number' || !Number.isSafeInteger(budgetTokens) || budgetTokens < 1)) {
    throw new ConfigError(`"budgetTokens" must be a positive safe integer, received ${JSON.stringify(budgetTokens)}`)
  }

  const watchRatio = numberAt(raw, 'watchRatio', DEFAULT_CONFIG.watchRatio)
  if (!(watchRatio > 0 && watchRatio < 1)) {
    throw new ConfigError(`"watchRatio" must be greater than 0 and below 1, received ${watchRatio}`)
  }
  const approachRatio = numberAt(raw, 'approachRatio', DEFAULT_CONFIG.approachRatio)
  if (!(approachRatio > 0 && approachRatio < 1)) {
    throw new ConfigError(`"approachRatio" must be greater than 0 and below 1, received ${approachRatio}`)
  }
  if (approachRatio <= watchRatio) {
    throw new ConfigError(
      `"approachRatio" (${approachRatio}) must be greater than "watchRatio" (${watchRatio});`
      + ' otherwise the approaching band can never be reached',
    )
  }

  const officialSubagent = raw.officialSubagent ?? DEFAULT_CONFIG.officialSubagent
  if (officialSubagent !== 'guide' && officialSubagent !== 'allow') {
    throw new ConfigError(`"officialSubagent" must be "guide" or "allow", received ${JSON.stringify(raw.officialSubagent)}`)
  }

  const maxRoles = integerAt(raw, 'maxRoles', DEFAULT_CONFIG.maxRoles)
  if (maxRoles < 1) {
    throw new ConfigError(`"maxRoles" must be at least 1, received ${maxRoles}`)
  }

  const wakeTimeoutMs = integerAt(raw, 'wakeTimeoutMs', DEFAULT_CONFIG.wakeTimeoutMs)
  if (wakeTimeoutMs < WAKE_TIMEOUT_MIN_MS || wakeTimeoutMs > WAKE_TIMEOUT_MAX_MS) {
    throw new ConfigError(
      `"wakeTimeoutMs" must be between ${WAKE_TIMEOUT_MIN_MS} and ${WAKE_TIMEOUT_MAX_MS}, received ${wakeTimeoutMs}`,
    )
  }

  return {
    provider,
    budgetRatio,
    ...budgetTokens === undefined ? {} : { budgetTokens },
    watchRatio,
    approachRatio,
    officialSubagent,
    maxRoles,
    wakeTimeoutMs,
  }
}
