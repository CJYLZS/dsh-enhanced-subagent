/**
 * Measurement of a role's child context.
 *
 * Every surface reports one caliber: the cost of the child's **next** model
 * request. That is not the same as the last provider-reported sample. A
 * provider sample only changes when a request runs, while compaction only
 * changes the surface — so a sample taken before a compaction never shrinks,
 * and a budget gate reading it would keep refusing work forever after the
 * child was compacted. The next-request estimate is anchored to the last
 * sample and re-priced over the current surface, so it drops the moment the
 * surface shrinks.
 *
 * Two sources provide it, and they agree by construction:
 * - a resident child: `ctx.tokenMeter.measure(session).totalTokens`, the same
 *   value the compaction engine compares against its own threshold;
 * - a cold child: the `contextPressure` projection's `projectedTokens`, which
 *   is the same repricing served to any other reader, with `pressureTokens` as
 *   the fallback for a host that has not recorded it yet.
 *
 * Both are optional services. A deployment without them gets no numbers, never
 * a guess, and every surface then reports the state only.
 *
 * @module dsh-enhanced-subagent/measure
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionObservation } from '@deepseek-ai/dsh-session-query'
import type { TokenMeasurement } from '@deepseek-ai/dsh-token-meter'
import type { Measurement } from './budget.ts'
import type { SessionRoster } from './roster.ts'

/** The `contextPressure` projection fields this plugin reads. */
export interface ContextPressureLike {
  /** Provider-reported prompt size of the most recent request. */
  readonly pressureTokens?: number | undefined
  /** What the next request would cost after repricing the current surface. */
  readonly projectedTokens?: number | undefined
  /** Newest recorded route capacity. */
  readonly contextWindow?: number | undefined
}

/**
 * Read a measurement out of one `contextPressure` projection.
 *
 * `projectedTokens` is preferred because it follows the surface, including a
 * compaction; `pressureTokens` is only the fallback for a session whose
 * projection has no projection figure yet.
 *
 * @param projection - projection value, when the host served one.
 * @returns the measurement, or `undefined` when the projection has no numbers.
 */
export function measurementFromProjection(projection: ContextPressureLike | undefined): Measurement | undefined {
  if (projection === undefined) return undefined
  const estimatedTokens = projection.projectedTokens ?? projection.pressureTokens
  const contextWindow = projection.contextWindow
  if (estimatedTokens === undefined) {
    return contextWindow === undefined ? undefined : { contextWindow }
  }
  return {
    estimatedTokens,
    ...contextWindow === undefined ? {} : { contextWindow },
  }
}

/**
 * Read a measurement out of one live token-meter measurement.
 * @param measurement - meter output for the child's session.
 * @param contextWindow - routed capacity, when known.
 * @returns the measurement.
 */
export function measurementFromMeter(
  measurement: Pick<TokenMeasurement, 'totalTokens'>,
  contextWindow: number | undefined,
): Measurement {
  return {
    estimatedTokens: measurement.totalTokens,
    ...contextWindow === undefined ? {} : { contextWindow },
  }
}

/**
 * Measure one resident child, reusing the cached estimate while its log has not
 * moved.
 *
 * `tokenMeter.measure()` is O(surface), and prompt assembly runs the same view
 * several times per step, so the estimate is cached by the child session's
 * `seq`: any new event — including the compaction markers — invalidates it and
 * the next read recomputes.
 *
 * @param ctx - plugin context carrying the optional `tokenMeter` service.
 * @param roster - roster that owns the per-role cache.
 * @param roleId - role whose child is measured.
 * @param agent - live child agent.
 * @returns the measurement, or `undefined` when the host has no meter.
 */
export function measureResident(
  ctx: Context,
  roster: SessionRoster,
  roleId: string,
  agent: Agent,
): Measurement | undefined {
  const meter = ctx.get('tokenMeter')
  if (meter === undefined) return undefined
  const seq = Number(agent.session.seq)
  const cached = roster.cachedMeasurement(roleId, seq)
  if (cached !== undefined) return cached
  const measurement = measurementFromMeter(meter.measure(agent.session), meter.contextPressure(agent.session).contextWindow)
  roster.rememberMeasurement(roleId, measurement, seq)
  return measurement
}

/**
 * Measure one cold child without waking it.
 *
 * A missing `sessionQuery` service, an unreadable session, or a projection
 * failure all mean "no numbers": the caller still works with state, and the
 * tool that needs the child (not the measurement) reports the failure.
 *
 * @param ctx - plugin context carrying the optional `sessionQuery` service.
 * @param childId - durable child session id.
 * @param signal - cancellation for the cold read.
 * @returns the measurement, or `undefined` when it cannot be read.
 */
export async function measureCold(ctx: Context, childId: SessionId, signal?: AbortSignal): Promise<Measurement | undefined> {
  const query = ctx.get('sessionQuery')
  if (query === undefined) return undefined
  let observation: SessionObservation
  try {
    observation = await query.observeSession(childId, { projectionMode: 'all', ...signal === undefined ? {} : { signal } })
  } catch {
    // The measurement is optional; the operation that needs the child reports its own failure.
    return undefined
  }
  try {
    return measurementFromProjection(observation.projections?.values.contextPressure)
  } finally {
    observation[Symbol.dispose]()
  }
}
