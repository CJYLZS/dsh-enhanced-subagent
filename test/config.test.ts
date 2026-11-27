import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import Schema from '@deepseek-ai/schemastery'
import { Config, ConfigError, CONFIG_KEYS, DEFAULT_CONFIG, ENGINE_DEFAULT_THRESHOLD_RATIO, resolveConfig } from '../src/config.ts'

/** A stand-in for the loader's volatile reference, writable the way the settings shell writes it. */
function volatile<T>(initial: T) {
  let current = initial
  return {
    get: () => current,
    set: (next: T) => { current = next },
  }
}

/** Every key as the loader hands it over: one live reference per field. */
function loaderConfig() {
  return {
    provider: volatile('spawn'),
    budgetRatio: volatile(0.5),
    budgetTokens: volatile<number | undefined>(undefined),
    watchRatio: volatile(0.75),
    approachRatio: volatile(0.9),
    officialSubagent: volatile<'guide' | 'allow'>('guide'),
    maxRoles: volatile(32),
    wakeTimeoutMs: volatile(120_000),
  }
}

describe('config validation', () => {
  it('applies every default when nothing is configured', () => {
    assert.deepEqual(resolveConfig(undefined), { ...DEFAULT_CONFIG })
    assert.deepEqual(resolveConfig(null), { ...DEFAULT_CONFIG })
  })

  it('keeps configured values and fills the rest', () => {
    assert.deepEqual(resolveConfig({ provider: 'spawn', maxRoles: 4 }), {
      ...DEFAULT_CONFIG,
      provider: 'spawn',
      maxRoles: 4,
    })
  })

  it('accepts an absolute budget', () => {
    assert.equal(resolveConfig({ budgetTokens: 250_000 }).budgetTokens, 250_000)
  })

  it('fails loud on an unknown key', () => {
    assert.throws(() => resolveConfig({ budgetRatio: 0.4, extra: true }), ConfigError)
    assert.throws(() => resolveConfig({ extra: true }), /unknown config key "extra"/u)
    assert.throws(() => resolveConfig({ a: 1, b: 2 }), /unknown config keys "a", "b"/u)
  })

  it('rejects a config that is not a mapping', () => {
    assert.throws(() => resolveConfig([1, 2]), /must be a mapping/u)
    assert.throws(() => resolveConfig('spawn'), /must be a mapping/u)
  })

  it('rejects a blank provider', () => {
    assert.throws(() => resolveConfig({ provider: '' }), /"provider"/u)
    assert.throws(() => resolveConfig({ provider: 7 }), /"provider"/u)
  })

  it('keeps the budget ratio strictly below the engine threshold', () => {
    assert.throws(() => resolveConfig({ budgetRatio: 0 }), /"budgetRatio"/u)
    assert.throws(() => resolveConfig({ budgetRatio: ENGINE_DEFAULT_THRESHOLD_RATIO }), /"budgetRatio"/u)
    assert.throws(() => resolveConfig({ budgetRatio: 0.9 }), /"budgetRatio"/u)
    assert.throws(() => resolveConfig({ budgetRatio: Number.NaN }), /"budgetRatio"/u)
    assert.throws(() => resolveConfig({ budgetRatio: 'half' }), /"budgetRatio"/u)
    assert.equal(resolveConfig({ budgetRatio: 0.79 }).budgetRatio, 0.79)
  })

  it('rejects a non-positive absolute budget', () => {
    assert.throws(() => resolveConfig({ budgetTokens: 0 }), /"budgetTokens"/u)
    assert.throws(() => resolveConfig({ budgetTokens: 1.5 }), /"budgetTokens"/u)
  })

  it('orders the two band thresholds', () => {
    assert.throws(() => resolveConfig({ watchRatio: 0 }), /"watchRatio"/u)
    assert.throws(() => resolveConfig({ watchRatio: 1 }), /"watchRatio"/u)
    assert.throws(() => resolveConfig({ approachRatio: 1 }), /"approachRatio"/u)
    assert.throws(() => resolveConfig({ watchRatio: 0.9, approachRatio: 0.9 }), /greater than "watchRatio"/u)
  })

  it('rejects an unknown official-tool mode', () => {
    assert.throws(() => resolveConfig({ officialSubagent: 'block' }), /"officialSubagent"/u)
    assert.equal(resolveConfig({ officialSubagent: 'allow' }).officialSubagent, 'allow')
  })

  it('bounds the role count and the wake timeout', () => {
    assert.throws(() => resolveConfig({ maxRoles: 0 }), /"maxRoles"/u)
    assert.throws(() => resolveConfig({ maxRoles: 2.5 }), /"maxRoles"/u)
    assert.throws(() => resolveConfig({ wakeTimeoutMs: 10 }), /"wakeTimeoutMs"/u)
    assert.throws(() => resolveConfig({ wakeTimeoutMs: 3_600_000 }), /"wakeTimeoutMs"/u)
    assert.equal(resolveConfig({ wakeTimeoutMs: 5_000 }).wakeTimeoutMs, 5_000)
  })
})

describe('settings schema', () => {
  it('survives the settings shell JSON round trip with every field still volatile', () => {
    // The shell rehydrates the schema this way; a transform or check callback would
    // travel as source text and lose every module-level name it referenced.
    const rehydrated = new Schema(JSON.parse(JSON.stringify(Config)) as never)
    const fields = Object.entries(rehydrated.dict ?? {})
    assert.deepEqual(fields.map(([key]) => key).sort(), [...CONFIG_KEYS].sort())
    for (const [key, field] of fields) {
      assert.equal(field.meta.volatile, true, key)
      assert.equal(field.callback, undefined, key)
    }
  })

  it('keeps the defaults in one place and leaves the absolute budget unset', () => {
    for (const [key, field] of Object.entries(Config.dict ?? {})) {
      if (key === 'budgetTokens') {
        // Absent is "not configured", not a sentinel number the form has to guess at.
        assert.equal(field.meta.default, undefined)
        continue
      }
      assert.equal(field.meta.default, DEFAULT_CONFIG[key as keyof typeof DEFAULT_CONFIG], key)
    }
  })

  it('resolves the schema output the loader hands to apply', () => {
    const parsed = Config({ budgetRatio: 0.6 })
    const config = resolveConfig(parsed)
    assert.equal(config.budgetRatio, 0.6)
    assert.equal(config.maxRoles, DEFAULT_CONFIG.maxRoles)
    assert.equal(config.budgetTokens, undefined)
  })

  it('rejects a value outside a field range before it reaches the plugin', () => {
    assert.throws(() => Config({ budgetRatio: 0.8 }), /budgetRatio/u)
    assert.throws(() => Config({ watchRatio: 2 }), /watchRatio/u)
    assert.throws(() => Config({ maxRoles: 0 }), /maxRoles/u)
    assert.throws(() => Config({ wakeTimeoutMs: 10 }), /wakeTimeoutMs/u)
  })
})

describe('live configuration', () => {
  it('reads the loader references on every access', () => {
    const raw = loaderConfig()
    const config = resolveConfig(raw)
    assert.equal(config.budgetRatio, 0.5)
    raw.budgetRatio.set(0.7)
    assert.equal(config.budgetRatio, 0.7)
    assert.equal(config.budgetTokens, undefined)
    raw.budgetTokens.set(250_000)
    assert.equal(config.budgetTokens, 250_000)
    raw.budgetTokens.set(undefined)
    assert.equal(config.budgetTokens, undefined)
    raw.maxRoles.set(4)
    assert.equal(config.maxRoles, 4)
    raw.officialSubagent.set('allow')
    assert.equal(config.officialSubagent, 'allow')
  })

  it('fails loud when a live edit breaks a cross-field rule', () => {
    const raw = loaderConfig()
    const config = resolveConfig(raw)
    raw.watchRatio.set(0.95)
    assert.throws(() => config.watchRatio, ConfigError)
    raw.watchRatio.set(0.75)
    assert.equal(config.watchRatio, 0.75)
    raw.provider.set(' ')
    assert.throws(() => config.provider, /"provider"/u)
  })

  it('validates the live values at load, not only on first use', () => {
    assert.throws(
      () => resolveConfig({ ...loaderConfig(), approachRatio: volatile(0.7) }),
      /greater than "watchRatio"/u,
    )
  })
})
