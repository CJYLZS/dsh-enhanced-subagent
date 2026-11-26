/**
 * One consistent view of every role in a parent session.
 *
 * The view joins the folded definition, the binding, the live/resident child,
 * the runtime counters, and the resolved usage, so the runtime-context notice,
 * `role_list`, and `role_dispatch`'s budget check all report the same numbers
 * with the same words.
 *
 * @module dsh-enhanced-subagent/view
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { SessionId as brandSessionId } from './session-api.ts'
import type { Measurement, RoleUsage } from './budget.ts'
import { resolveUsage } from './budget.ts'
import type { Config } from './config.ts'
import { measureChild } from './measure.ts'
import type { RoleRecordData, SlotRecordData } from './records.ts'
import type { SessionRoster } from './roster.ts'

/** Everything known about one role at one instant. */
export interface RoleView {
  /** Role id as addressed by the tools. */
  readonly roleId: string
  /** Stored definition. */
  readonly role: RoleRecordData
  /** Current binding, or `undefined` while the role has no child. */
  readonly slot?: SlotRecordData
  /** Live child agent, when it is resident. */
  readonly resident?: Agent
  /** Whether the resident child is inside a turn or maintenance task. */
  readonly running: boolean
  /** Assignments whose result has not been observed yet. */
  readonly pending: number
  /** Results observed since this process started. */
  readonly results: number
  /** Whether a result arrived after the latest assignment. */
  readonly returned: boolean
  /** Resolved budget, occupancy, and band. */
  readonly usage: RoleUsage
}

/**
 * Describe every role of one parent session.
 *
 * The numbers here are the most recent projection read, cached in the roster.
 * Reading the projection is asynchronous, so this synchronous view never
 * measures: tool calls await `measureChild` and store the result, and a child
 * settling refreshes the cache from the same projection source.
 *
 * @param ctx - plugin context; supplies the optional `agents` service.
 * @param config - validated configuration, for budget resolution.
 * @param roster - refreshed roster of the calling session.
 * @returns one view per defined role, in definition order.
 */
export function describeRoles(ctx: Context, config: Config, roster: SessionRoster): RoleView[] {
  const agents = ctx.get('agents')
  return roster.roles().map((role) => {
    const slot = roster.slot(role.roleId)
    const runtime = roster.runtimeOf(role.roleId)
    const resident = slot === undefined ? undefined : agents?.get(brandSessionId(slot.childId))
    // Measurement is asynchronous and single-sourced; this view reports the last read, and a
    // caller that needs a fresh number awaits `measureChild` and stores it.
    const usage = resolveUsage(role, config, roster.measurementOf(role.roleId))
    return {
      roleId: role.roleId,
      role,
      ...slot === undefined ? {} : { slot },
      ...resident === undefined ? {} : { resident },
      running: resident?.status === 'running',
      pending: runtime.pending,
      results: runtime.results,
      returned: runtime.pending === 0 && runtime.results > 0,
      usage,
    }
  })
}

/**
 * Read one role's measurement from the shared source and cache it.
 *
 * This is the only place a tool refreshes a measurement, so `role_list`,
 * `role_dispatch`'s gate, and `role_compact`'s report all publish the number the
 * next reader sees.
 *
 * @param ctx - plugin context.
 * @param roster - roster of the calling session.
 * @param roleId - role whose child is measured.
 * @param childId - durable child session id.
 * @param resident - live child agent, when it is resident.
 * @param signal - cancellation for the projection read.
 * @returns the fresh measurement, or `undefined` when no source has numbers.
 */
export async function refreshMeasurement(
  ctx: Context,
  roster: SessionRoster,
  roleId: string,
  childId: SessionId,
  resident: Agent | undefined,
  signal?: AbortSignal,
): Promise<Measurement | undefined> {
  const measurement = await measureChild(ctx, childId, resident, signal)
  if (measurement !== undefined) roster.setMeasurement(roleId, measurement)
  return measurement
}
