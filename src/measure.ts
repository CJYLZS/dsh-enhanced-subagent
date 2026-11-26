/**
 * Measurement of a role's child context.
 *
 * One caliber and one source: every surface reports the child's **next-request
 * estimate**, read from the `contextPressure` projection's `projectedTokens`.
 * The projection answers for a live or a prepared session alike ("live or
 * prepared"), so the resident path, the cold path, the budget gate, the
 * automatic notice, `role_list`, and `role_compact`'s own report all see the
 * same number for the same state. That is what makes a successful compaction
 * show up as the same drop everywhere instead of two near-identical figures.
 *
 * The next-request estimate — not the provider sample (`pressureTokens`) — is
 * also what closes the budget loop: a sample only changes when a request runs,
 * while compaction only rewrites the surface, so a gate reading the sample
 * would keep refusing work forever after the child was compacted.
 *
 * `ctx.tokenMeter.measure(session).totalTokens` remains as the fallback for a
 * deployment whose profile has no `sessionQuery` service (or whose projection
 * carries no figure). It is the same question answered from the live session,
 * which is only possible while a resident Agent exists.
 *
 * Neither service is required: a deployment with both missing gets no numbers,
 * never a guess, and every surface then reports the state only.
 *
 * @module dsh-enhanced-subagent/measure
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionObservation } from '@deepseek-ai/dsh-session-query'
import type { TokenMeasurement } from '@deepseek-ai/dsh-token-meter'
import type { Measurement } from './budget.ts'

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
 * compaction; `pressureTokens` is only the fallback for a projection that has
 * no repriced figure yet.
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
 * Read one exact session's `contextPressure` projection without waking it.
 *
 * The observation is released before returning, so no lease outlives the read.
 *
 * @param ctx - plugin context carrying the optional `sessionQuery` service.
 * @param childId - durable child session id.
 * @param signal - cancellation for the read.
 * @returns the measurement, or `undefined` when the projection is unavailable.
 */
export async function readProjectionMeasurement(
  ctx: Context,
  childId: SessionId,
  signal?: AbortSignal,
): Promise<Measurement | undefined> {
  const query = ctx.get('sessionQuery')
  if (query === undefined) return undefined
  let observation: SessionObservation
  try {
    observation = await query.observeSession(childId, { projectionMode: 'all', ...signal === undefined ? {} : { signal } })
  } catch {
    // A missing or unreadable projection is a missing number, not a failed tool call.
    return undefined
  }
  try {
    return measurementFromProjection(observation.projections?.values.contextPressure)
  } finally {
    observation[Symbol.dispose]()
  }
}

/**
 * Read the measurement of one child, projection first.
 *
 * The projection is authoritative for every child state. The live meter is only
 * consulted when the projection yields nothing and a resident Agent exists —
 * the deployment has no `sessionQuery`, or its projection carried no figure yet.
 *
 * @param ctx - plugin context carrying the optional `sessionQuery` and `tokenMeter` services.
 * @param childId - durable child session id.
 * @param resident - live child agent, when it is resident.
 * @param signal - cancellation for the projection read.
 * @returns the measurement, or `undefined` when neither source has numbers.
 */
export async function measureChild(
  ctx: Context,
  childId: SessionId,
  resident: Agent | undefined,
  signal?: AbortSignal,
): Promise<Measurement | undefined> {
  const projected = await readProjectionMeasurement(ctx, childId, signal)
  if (projected !== undefined && projected.estimatedTokens !== undefined) return projected
  if (resident === undefined) return projected
  const meter = ctx.get('tokenMeter')
  if (meter === undefined) return projected
  const measurement = measurementFromMeter(meter.measure(resident.session), meter.contextPressure(resident.session).contextWindow)
  return measurement
}
