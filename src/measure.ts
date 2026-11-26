/**
 * Measurement of a role's child context.
 *
 * A resident child is measured synchronously through `ctx.tokenMeter`, which
 * reads committed usage and the routed capacity without a model call. A cold
 * child is read through `ctx.sessionQuery.observeSession`, which restores an
 * exact cut without waking the child and is released before returning.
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
import type { Measurement } from './budget.ts'

/**
 * Measure one live child.
 * @param ctx - plugin context carrying the optional `tokenMeter` service.
 * @param agent - live child agent.
 * @returns the measurement, or `undefined` when the host has no meter.
 */
export function measureLive(ctx: Context, agent: Agent): Measurement | undefined {
  const meter = ctx.get('tokenMeter')
  if (meter === undefined) return undefined
  const pressure = meter.contextPressure(agent.session)
  return {
    ...pressure.pressureTokens === undefined ? {} : { pressureTokens: pressure.pressureTokens },
    ...pressure.contextWindow === undefined ? {} : { contextWindow: pressure.contextWindow },
  }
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
    const pressure = observation.projections?.values.contextPressure
    if (pressure === undefined) return undefined
    return {
      ...pressure.pressureTokens === undefined ? {} : { pressureTokens: pressure.pressureTokens },
      ...pressure.contextWindow === undefined ? {} : { contextWindow: pressure.contextWindow },
    }
  } finally {
    observation[Symbol.dispose]()
  }
}

/**
 * Measure whichever form of the child currently exists.
 * @param ctx - plugin context.
 * @param childId - durable child session id.
 * @param resident - live agent for that id, when it is resident.
 * @param signal - cancellation for the cold read.
 * @returns the measurement, or `undefined` when none is available.
 */
export async function measureChild(
  ctx: Context,
  childId: SessionId,
  resident: Agent | undefined,
  signal?: AbortSignal,
): Promise<Measurement | undefined> {
  if (resident !== undefined) {
    const live = measureLive(ctx, resident)
    if (live !== undefined) return live
  }
  return measureCold(ctx, childId, signal)
}
