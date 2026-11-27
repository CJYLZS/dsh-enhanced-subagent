/**
 * Deployment configuration: the settings schema and the live resolved view.
 *
 * {@link Config} is the schemastery schema the loader validates with and the
 * settings shell renders. It carries ranges only: the shell rebuilds schemas by
 * JSON round-tripping them, so a `transform` or a `.check()` callback would
 * lose every module-level name it referenced. Cross-field rules therefore live
 * in {@link resolveConfig}, which keeps failing loud with {@link ConfigError}.
 *
 * Every schema field is volatile: the loader hands the plugin a stable
 * reference that the settings page rewrites in place. {@link resolveConfig}
 * returns a wrapper whose fields read those references on every access, so a
 * settings edit reaches the next call without remounting the plugin, and every
 * call site keeps writing `config.budgetRatio`.
 *
 * @module dsh-enhanced-subagent/config
 */

import z from '@deepseek-ai/schemastery'

/** How the official `subagent` tool is treated while a session has roles. */
export type OfficialSubagentMode = 'guide' | 'allow'

/**
 * Resolved plugin configuration.
 *
 * Absent optional fields mean "not configured"; they are never defaulted
 * implicitly at a call site, only through {@link resolveConfig}.
 */
export interface ResolvedConfig {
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
export const DEFAULT_CONFIG: Readonly<ResolvedConfig> = {
  provider: 'spawn',
  budgetRatio: 0.5,
  watchRatio: 0.75,
  approachRatio: 0.9,
  officialSubagent: 'guide',
  maxRoles: 32,
  wakeTimeoutMs: 120_000,
}

/** Every accepted configuration key, for unknown-key diagnostics. */
export const CONFIG_KEYS = [
  'provider',
  'budgetRatio',
  'budgetTokens',
  'watchRatio',
  'approachRatio',
  'officialSubagent',
  'maxRoles',
  'wakeTimeoutMs',
] as const

/** One accepted configuration key. */
export type ConfigKey = typeof CONFIG_KEYS[number]

/** Lower bound the settings form offers for `budgetRatio`. */
const BUDGET_RATIO_MIN = 0.01

/** Upper bound the settings form offers for `budgetRatio`; still below the engine's 0.8. */
const BUDGET_RATIO_MAX = 0.79

/** Lower bound for `wakeTimeoutMs`: below this a wake has no chance to finish. */
const WAKE_TIMEOUT_MIN_MS = 1_000

/** Upper bound for `wakeTimeoutMs`, so one tool call cannot block a turn for long. */
const WAKE_TIMEOUT_MAX_MS = 600_000

/**
 * Schema for {@link ResolvedConfig}, as the loader and the settings shell read it.
 *
 * A volatile field is what puts it on the settings page and what points the
 * loader at the reference it rewrites in place. Only types, defaults, and
 * inclusive bounds live here: `watchRatio` and `approachRatio` cannot express
 * their open interval, and the ordering between them is not a per-field
 * constraint, so both stay in {@link resolveConfig}.
 */
export const Config = z.object({
  provider: z.string().min(1).default(DEFAULT_CONFIG.provider).volatile(),
  budgetRatio: z.number()
    .min(BUDGET_RATIO_MIN)
    .max(BUDGET_RATIO_MAX)
    .step(0.01)
    .default(DEFAULT_CONFIG.budgetRatio)
    .volatile(),
  // No default: an absent absolute budget is "not configured", which the empty
  // settings field writes back as absence rather than as a sentinel number.
  budgetTokens: z.number().min(1).max(Number.MAX_SAFE_INTEGER).step(1).volatile(),
  watchRatio: z.number().min(0).max(1).default(DEFAULT_CONFIG.watchRatio).volatile(),
  approachRatio: z.number().min(0).max(1).default(DEFAULT_CONFIG.approachRatio).volatile(),
  officialSubagent: z.union([z.const('guide'), z.const('allow')])
    .default(DEFAULT_CONFIG.officialSubagent)
    .volatile(),
  maxRoles: z.number().min(1).step(1).default(DEFAULT_CONFIG.maxRoles).volatile(),
  wakeTimeoutMs: z.number()
    .min(WAKE_TIMEOUT_MIN_MS)
    .max(WAKE_TIMEOUT_MAX_MS)
    .step(1)
    .default(DEFAULT_CONFIG.wakeTimeoutMs)
    .volatile(),
})

/** Raised when the loader supplies a configuration the plugin cannot honor. */
export class ConfigError extends Error {
  /** @param message - operator-facing explanation naming the offending key. */
  constructor(message: string) {
    super(`dsh-enhanced-subagent: ${message}`)
    this.name = 'ConfigError'
  }
}

/**
 * The loader's live reference protocol.
 *
 * Matched structurally rather than by import: the reference is created by
 * whichever schemastery copy resolved the schema, and what identifies it is the
 * `get()` protocol, not a class from this module graph.
 */
interface LiveField<T> {
  /** @returns the current immutable snapshot. */
  get(): T
}

/** Whether a value is a live configuration reference rather than a plain value. */
function isLiveField(value: unknown): value is LiveField<unknown> {
  return typeof value === 'object' && value !== null && typeof (value as { get?: unknown }).get === 'function'
}

/** Read one field: a live reference is consulted on every call, a plain value is fixed. */
function readerOf(raw: Record<string, unknown>, key: ConfigKey): () => unknown {
  const value = raw[key]
  if (isLiveField(value)) return () => value.get()
  return () => value
}

/** One getter per configuration key, each reading the loader's current value. */
type ConfigReaders = Record<ConfigKey, () => unknown>

/**
 * Read every field through its reader.
 * @param raw - loader-supplied configuration object.
 * @returns the getters.
 */
function readersOf(raw: Record<string, unknown>): ConfigReaders {
  return {
    provider: readerOf(raw, 'provider'),
    budgetRatio: readerOf(raw, 'budgetRatio'),
    budgetTokens: readerOf(raw, 'budgetTokens'),
    watchRatio: readerOf(raw, 'watchRatio'),
    approachRatio: readerOf(raw, 'approachRatio'),
    officialSubagent: readerOf(raw, 'officialSubagent'),
    maxRoles: readerOf(raw, 'maxRoles'),
    wakeTimeoutMs: readerOf(raw, 'wakeTimeoutMs'),
  }
}

/** Whether a value is a plain record, the only shape a loaded config may have. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read a finite number, or fail naming the key and the received value. */
function numberAt(read: () => unknown, key: ConfigKey, fallback: number): number {
  const value = read()
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ConfigError(`"${key}" must be a finite number, received ${JSON.stringify(value)}`)
  }
  return value
}

/** Read a safe integer, or fail naming the key and the received value. */
function integerAt(read: () => unknown, key: ConfigKey, fallback: number): number {
  const value = read()
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new ConfigError(`"${key}" must be a safe integer, received ${JSON.stringify(value)}`)
  }
  return value
}

/**
 * Validate one configuration and return its current values.
 *
 * Unknown keys, wrong types, and out-of-range values all throw: silently
 * skipping a key would leave the deployment believing a bound is in force when
 * it is not. The schema covers per-field ranges; the checks that cannot be a
 * schema field — the ordering of the two band thresholds and the budget versus
 * the engine threshold — are enforced here.
 *
 * @param read - one getter per key, reading the current value.
 * @returns the validated configuration.
 * @throws {ConfigError} when any value is out of range or the thresholds are inconsistent.
 */
function readConfig(read: ConfigReaders): ResolvedConfig {
  const provider = read.provider() ?? DEFAULT_CONFIG.provider
  if (typeof provider !== 'string' || provider.trim() === '') {
    throw new ConfigError(`"provider" must be a non-empty string, received ${JSON.stringify(provider)}`)
  }

  const budgetRatio = numberAt(read.budgetRatio, 'budgetRatio', DEFAULT_CONFIG.budgetRatio)
  if (!(budgetRatio > 0 && budgetRatio < ENGINE_DEFAULT_THRESHOLD_RATIO)) {
    throw new ConfigError(
      `"budgetRatio" must be greater than 0 and below the compaction engine's default`
      + ` thresholdRatio ${ENGINE_DEFAULT_THRESHOLD_RATIO} so this plugin compacts before the engine does;`
      + ` received ${budgetRatio}. Raised engine thresholds should set an absolute "budgetTokens" instead`,
    )
  }

  const budgetTokens = read.budgetTokens()
  if (budgetTokens !== undefined && (typeof budgetTokens !== 'number' || !Number.isSafeInteger(budgetTokens) || budgetTokens < 1)) {
    throw new ConfigError(`"budgetTokens" must be a positive safe integer, received ${JSON.stringify(budgetTokens)}`)
  }

  const watchRatio = numberAt(read.watchRatio, 'watchRatio', DEFAULT_CONFIG.watchRatio)
  if (!(watchRatio > 0 && watchRatio < 1)) {
    throw new ConfigError(`"watchRatio" must be greater than 0 and below 1, received ${watchRatio}`)
  }
  const approachRatio = numberAt(read.approachRatio, 'approachRatio', DEFAULT_CONFIG.approachRatio)
  if (!(approachRatio > 0 && approachRatio < 1)) {
    throw new ConfigError(`"approachRatio" must be greater than 0 and below 1, received ${approachRatio}`)
  }
  if (approachRatio <= watchRatio) {
    throw new ConfigError(
      `"approachRatio" (${approachRatio}) must be greater than "watchRatio" (${watchRatio});`
      + ' otherwise the approaching band can never be reached',
    )
  }

  const configuredMode = read.officialSubagent()
  const officialSubagent = configuredMode ?? DEFAULT_CONFIG.officialSubagent
  if (officialSubagent !== 'guide' && officialSubagent !== 'allow') {
    throw new ConfigError(`"officialSubagent" must be "guide" or "allow", received ${JSON.stringify(configuredMode)}`)
  }

  const maxRoles = integerAt(read.maxRoles, 'maxRoles', DEFAULT_CONFIG.maxRoles)
  if (maxRoles < 1) {
    throw new ConfigError(`"maxRoles" must be at least 1, received ${maxRoles}`)
  }

  const wakeTimeoutMs = integerAt(read.wakeTimeoutMs, 'wakeTimeoutMs', DEFAULT_CONFIG.wakeTimeoutMs)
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

/** A configuration whose optional fields may still be removed while it is built. */
type MutableConfig = { -readonly [K in keyof ResolvedConfig]: ResolvedConfig[K] }

/**
 * Build the live configuration view.
 *
 * Every field is an enumerable getter over {@link readConfig}, so one edit in
 * the settings page changes the next call without remounting the plugin, and
 * an inconsistent edit fails loud instead of silently inverting a band.
 *
 * @param read - one getter per key, reading the loader's current value.
 * @param present - keys the returned object must carry; absent optional keys are left out.
 * @returns the live configuration.
 */
function liveConfig(read: ConfigReaders, present: readonly ConfigKey[]): ResolvedConfig {
  const config: MutableConfig = {
    get provider() { return readConfig(read).provider },
    get budgetRatio() { return readConfig(read).budgetRatio },
    get watchRatio() { return readConfig(read).watchRatio },
    get approachRatio() { return readConfig(read).approachRatio },
    get officialSubagent() { return readConfig(read).officialSubagent },
    get maxRoles() { return readConfig(read).maxRoles },
    get wakeTimeoutMs() { return readConfig(read).wakeTimeoutMs },
  }
  if (present.includes('budgetTokens')) {
    Object.defineProperty(config, 'budgetTokens', {
      enumerable: true,
      configurable: true,
      get: () => readConfig(read).budgetTokens,
    })
  }
  return config
}

/**
 * Validate one loader-supplied configuration and return its live view.
 *
 * The loader hands `apply` the schema's output, whose fields are volatile
 * references; a caller that passes a plain object (a test, or another plugin
 * invoking this one directly) gets the same validation and a fixed view.
 * `undefined` and `null` select every default, which is what a profile with no
 * configuration row supplies.
 *
 * @param raw - `ctx` loader config; `undefined` selects every default.
 * @returns the resolved configuration, reading live when the input held references.
 * @throws {ConfigError} when any key is unknown, mistyped, or out of range.
 */
export function resolveConfig(raw: unknown): ResolvedConfig {
  if (raw === undefined || raw === null) return { ...DEFAULT_CONFIG }
  if (!isRecord(raw)) {
    throw new ConfigError(`config must be a mapping of keys to values, received ${JSON.stringify(raw)}`)
  }
  const unknown = Object.keys(raw).filter(key => !(CONFIG_KEYS as readonly string[]).includes(key))
  if (unknown.length > 0) {
    throw new ConfigError(
      `unknown config ${unknown.length === 1 ? 'key' : 'keys'} ${unknown.map(key => JSON.stringify(key)).join(', ')};`
      + ` accepted keys are ${CONFIG_KEYS.join(', ')}`,
    )
  }

  const readers = readersOf(raw)
  // Fail at load, not at the first use: a deployment must learn about a bad bound while it starts.
  readConfig(readers)
  // A key that has a default is always part of the view; an optional key is only
  // there when the loader supplied it (the schema's output always does).
  const present = CONFIG_KEYS.filter(key => Object.hasOwn(DEFAULT_CONFIG, key) || Object.hasOwn(raw, key))
  return liveConfig(readers, present)
}
