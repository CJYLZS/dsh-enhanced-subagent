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
import { SessionId } from './session-api.ts'
import type { RoleUsage } from './budget.ts'
import { resolveUsage } from './budget.ts'
import type { Config } from './config.ts'
import { measureResident } from './measure.ts'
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
 * A resident child is measured synchronously here, so the numbers are fresh
 * whenever the caller (a tool call or a prompt assembly) runs; the estimate is
 * cached by the child's `seq`, so repeated assemblies cost nothing. A cold
 * child keeps the measurement cached by the last call, because reading it would
 * need an asynchronous session observation.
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
    const resident = slot === undefined ? undefined : agents?.get(SessionId(slot.childId))
    // Measuring here refreshes the seq-keyed estimate only when the child's log moved.
    if (resident !== undefined) measureResident(ctx, roster, role.roleId, resident)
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
