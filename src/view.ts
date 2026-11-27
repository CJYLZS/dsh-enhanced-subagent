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
import type { ResolvedConfig } from './config.ts'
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
export function describeRoles(ctx: Context, config: ResolvedConfig, roster: SessionRoster): RoleView[] {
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
 * This is the only place a reader refreshes a measurement, so `role_list`, the
 * role panel, `role_dispatch`'s gate and compaction, and every report publish
 * the number the next reader sees.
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

/**
 * Measure the selected roles and describe the result.
 *
 * The tool and the HTTP route both go through this one function, so the panel
 * and the model cannot see two different numbers for the same state.
 *
 * @param ctx - plugin context.
 * @param config - validated configuration, for budget resolution.
 * @param roster - refreshed roster of the calling session.
 * @param roleIds - roles to measure; every slotted role when absent.
 * @param signal - cancellation for the projection reads.
 * @returns one view per defined role, in definition order, filtered to `roleIds` when given.
 */
export async function describeRolesMeasured(
  ctx: Context,
  config: ResolvedConfig,
  roster: SessionRoster,
  roleIds?: readonly string[],
  signal?: AbortSignal,
): Promise<RoleView[]> {
  for (const view of describeRoles(ctx, config, roster)) {
    if (roleIds !== undefined && !roleIds.includes(view.roleId)) continue
    const slot = view.slot
    if (slot === undefined) continue
    await refreshMeasurement(ctx, roster, view.roleId, brandSessionId(slot.childId), view.resident, signal)
  }
  const views = describeRoles(ctx, config, roster)
  return roleIds === undefined ? views : views.filter(view => roleIds.includes(view.roleId))
}

/**
 * Render one role's structured entry, as the model and the panel both read it.
 * @param view - described role.
 * @returns a JSON-safe entry.
 */
export function roleEntry(view: RoleView): Record<string, unknown> {
  const { role, slot, usage } = view
  return {
    roleId: role.roleId,
    description: role.description,
    ...role.persona === undefined ? {} : { persona: role.persona },
    ...role.model === undefined ? {} : { model: role.model },
    ...role.preset === undefined ? {} : { preset: role.preset },
    ...role.budgetTokens === undefined ? {} : { budgetLimitTokens: role.budgetTokens },
    ...role.budgetRatio === undefined ? {} : { budgetRatio: role.budgetRatio },
    ...role.maxDepth === undefined ? {} : { maxDepth: role.maxDepth },
    slot: slot === undefined
      ? null
      : {
          childId: slot.childId,
          assigned: slot.assigned,
          resident: view.resident !== undefined,
          running: view.running,
          results: view.results,
          returned: view.returned,
        },
    usage: {
      band: usage.band,
      ...usage.estimatedTokens === undefined ? {} : { estimatedTokens: usage.estimatedTokens },
      ...usage.contextWindow === undefined ? {} : { contextWindow: usage.contextWindow },
      ...usage.budgetTokens === undefined ? {} : { budgetTokens: usage.budgetTokens },
      ...usage.ratio === undefined ? {} : { ratio: usage.ratio },
    },
  }
}

/**
 * Describe the known roles for an unknown-role error.
 * @param views - described roles.
 * @returns the role ids, or a phrase when there are none.
 */
export function knownRoles(views: readonly RoleView[]): string {
  return views.length === 0 ? 'no roles defined' : `known roles: ${views.map(view => view.roleId).join(', ')}`
}
