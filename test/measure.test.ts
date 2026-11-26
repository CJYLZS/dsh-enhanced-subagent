import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ContextPressureLike } from '../src/measure.ts'
import { measureChild, measurementFromMeter, measurementFromProjection } from '../src/measure.ts'

/** A projection value as `contextPressure` serves it. */
function projection(pressure: ContextPressureLike) {
  let disposed = 0
  const observation = {
    projections: { values: { contextPressure: pressure } },
    [Symbol.dispose]() {
      disposed += 1
    },
  }
  return { observation, disposed: () => disposed }
}

function stubContext(services: { sessionQuery?: unknown, tokenMeter?: unknown }) {
  const table: Record<string, unknown> = {
    ...services.sessionQuery === undefined ? {} : { sessionQuery: services.sessionQuery },
    ...services.tokenMeter === undefined ? {} : { tokenMeter: services.tokenMeter },
  }
  return { get: (name: string) => table[name] }
}

/** A resident child whose only use here is producing a session for the meter. */
const residentAgent = { session: { id: 'child-1' } }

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
    assert.deepEqual(measurementFromProjection({ pressureTokens: 240_000 }), { estimatedTokens: 240_000 })
  })

  it('keeps a known window even when no token figure exists', () => {
    assert.deepEqual(measurementFromProjection({ contextWindow: 1_000_000 }), { contextWindow: 1_000_000 })
    assert.equal(measurementFromProjection({}), undefined)
    assert.equal(measurementFromProjection(undefined), undefined)
  })
})

describe('live meter measurement', () => {
  it('reports the meter total as the next-request estimate', () => {
    assert.deepEqual(
      measurementFromMeter({ totalTokens: 123_456 }, 1_000_000),
      { estimatedTokens: 123_456, contextWindow: 1_000_000 },
    )
    assert.deepEqual(measurementFromMeter({ totalTokens: 0 }, undefined), { estimatedTokens: 0 })
  })
})

describe('single measurement source', () => {
  it('reads the projection for a resident child when the service is mounted', async () => {
    const { observation, disposed } = projection({ projectedTokens: 7_000, contextWindow: 1_000_000 })
    const ctx = stubContext({
      sessionQuery: { observeSession: async () => observation },
      tokenMeter: { measure: () => ({ totalTokens: 8_000 }), contextPressure: () => ({ contextWindow: 1_000_000 }) },
    })
    const measurement = await measureChild(ctx as never, 'child-1' as never, residentAgent as never)
    assert.deepEqual(measurement, { estimatedTokens: 7_000, contextWindow: 1_000_000 })
    assert.equal(disposed(), 1)
  })

  it('falls back to the live meter without a session query service', async () => {
    const ctx = stubContext({
      tokenMeter: { measure: () => ({ totalTokens: 8_000 }), contextPressure: () => ({ contextWindow: 1_000_000 }) },
    })
    const measurement = await measureChild(ctx as never, 'child-1' as never, residentAgent as never)
    assert.deepEqual(measurement, { estimatedTokens: 8_000, contextWindow: 1_000_000 })
  })

  it('falls back to the live meter when an unreadable projection has no numbers', async () => {
    const { observation } = projection({ contextWindow: 1_000_000 })
    const ctx = stubContext({
      sessionQuery: { observeSession: async () => observation },
      tokenMeter: { measure: () => ({ totalTokens: 8_000 }), contextPressure: () => ({ contextWindow: 1_000_000 }) },
    })
    assert.deepEqual(
      await measureChild(ctx as never, 'child-1' as never, residentAgent as never),
      { estimatedTokens: 8_000, contextWindow: 1_000_000 },
    )
  })

  it('falls back to the live meter when the projection read throws', async () => {
    const ctx = stubContext({
      sessionQuery: { observeSession: async () => { throw new Error('not persisted') } },
      tokenMeter: { measure: () => ({ totalTokens: 8_000 }), contextPressure: () => ({ contextWindow: 1_000_000 }) },
    })
    assert.deepEqual(
      await measureChild(ctx as never, 'child-1' as never, residentAgent as never),
      { estimatedTokens: 8_000, contextWindow: 1_000_000 },
    )
  })

  it('reports nothing for a cold child without a session query service', async () => {
    const ctx = stubContext({})
    assert.equal(await measureChild(ctx as never, 'child-1' as never, undefined), undefined)
  })
})
