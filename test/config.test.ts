import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ConfigError, DEFAULT_CONFIG, ENGINE_DEFAULT_THRESHOLD_RATIO, resolveConfig } from '../src/config.ts'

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
