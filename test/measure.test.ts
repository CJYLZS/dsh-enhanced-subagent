import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { measurementFromMeter, measurementFromProjection } from '../src/measure.ts'
import { SessionRoster } from '../src/roster.ts'
import type { Session } from '@deepseek-ai/dsh-session'

function fakeRoster(): SessionRoster {
  // Only the measurement cache is exercised; the fold never reads this stub.
  const session = { id: 'parent-session', seq: 0, snapshotEvents: () => [] }
  return new SessionRoster(session as unknown as Session)
}

describe('cold projection measurement', () => {
  it('prefers the next-request projection over the last provider sample', () => {
    assert.deepEqual(
      measurementFromProjection({ pressureTokens: 240_000, projectedTokens: 90_000, contextWindow: 1_000_000 }),
      { estimatedTokens: 90_000, contextWindow: 1_000_000 },
    )
  })

  it('falls back to the provider sample when no projection figure exists', () => {
    assert.deepEqual(
      measurementFromProjection({ pressureTokens: 240_000, contextWindow: 1_000_000 }),
      { estimatedTokens: 240_000, contextWindow: 1_000_000 },
    )
    assert.deepEqual(
      measurementFromProjection({ pressureTokens: 240_000 }),
      { estimatedTokens: 240_000 },
    )
  })

  it('keeps a known window even when no token figure exists', () => {
    assert.deepEqual(measurementFromProjection({ contextWindow: 1_000_000 }), { contextWindow: 1_000_000 })
    assert.equal(measurementFromProjection({}), undefined)
    assert.equal(measurementFromProjection(undefined), undefined)
  })
})

describe('resident measurement', () => {
  it('reports the meter total as the next-request estimate', () => {
    assert.deepEqual(
      measurementFromMeter({ totalTokens: 123_456 }, 1_000_000),
      { estimatedTokens: 123_456, contextWindow: 1_000_000 },
    )
    assert.deepEqual(measurementFromMeter({ totalTokens: 0 }, undefined), { estimatedTokens: 0 })
  })

  it('reuses the estimate until the child log moves', () => {
    const roster = fakeRoster()
    assert.equal(roster.cachedMeasurement('reviewer', 12), undefined)
    roster.rememberMeasurement('reviewer', { estimatedTokens: 9_000, contextWindow: 1_000_000 }, 12)
    assert.deepEqual(roster.cachedMeasurement('reviewer', 12), { estimatedTokens: 9_000, contextWindow: 1_000_000 })
    // A new event (including a compaction marker) makes the cached figure stale.
    assert.equal(roster.cachedMeasurement('reviewer', 13), undefined)
    assert.deepEqual(roster.measurementOf('reviewer'), { estimatedTokens: 9_000, contextWindow: 1_000_000 })
  })

  it('reports nothing until something measured the slot', () => {
    const roster = fakeRoster()
    assert.deepEqual(roster.measurementOf('reviewer'), {})
  })

  it('forgets the estimate when it is replaced by a cold read', () => {
    const roster = fakeRoster()
    roster.rememberMeasurement('reviewer', { estimatedTokens: 9_000 }, 12)
    roster.setMeasurement('reviewer', { estimatedTokens: 2_000, contextWindow: 1_000_000 })
    assert.equal(roster.cachedMeasurement('reviewer', 12), undefined)
    assert.deepEqual(roster.measurementOf('reviewer'), { estimatedTokens: 2_000, contextWindow: 1_000_000 })
  })
})
