/**
 * The role actions the tools and the host routes share.
 *
 * Creating, updating, compacting, and removing a role is one operation with one
 * validation, one record append, and one result vocabulary. The tools are the
 * model's entrance to it and the HTTP routes are the panel's; running the same
 * code here is what keeps "the panel can write but the tool refuses" from
 * becoming a second, divergent behavior.
 *
 * @module dsh-enhanced-subagent/actions
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { CompactionResult } from '@deepseek-ai/dsh-compaction'
import type { SessionId as SessionIdType } from '@deepseek-ai/dsh-session'
import { appendPluginRecord, SessionId } from './session-api.ts'
import type { Measurement, RoleUsage } from './budget.ts'
import { formatOccupancy, resolveUsage } from './budget.ts'
import type { ResolvedConfig } from './config.ts'
import { compactionFor, hostDrainChildren, noCompactionBackendMessage, textContent } from './host.ts'
import { IdleEdgeCompactionError, compactOnIdleEdge, idleEdgeLostError, isIdleClaimFailure } from './idle-compact.ts'
import { REMOVED_RECORD, ROLE_RECORD } from './records.ts'
import type { RoleRecordData } from './records.ts'
import type { RolePatch } from './role-fields.ts'
import { mergeRolePatch, readRoleCreate } from './role-fields.ts'
import type { RosterStore } from './roster.ts'
import { describeRoles, knownRoles, refreshMeasurement, roleEntry } from './view.ts'
import { ToolInputError } from './args.ts'

/** What every shared action reads from the plugin. */
export interface ActionDeps {
  /** Validated plugin configuration. */
  readonly config: ResolvedConfig
  /** Per-session rosters. */
  readonly roster: RosterStore
}

/** Outcome of `role_create`, as the tool reports it. */
export interface SaveRoleResult {
  /** Model-facing summary. */
  readonly summary: string
  /** Role that was written. */
  readonly roleId: string
  /** Whether the role did not exist before. */
  readonly created: boolean
  /** Whether the role already existed and was overwritten. */
  readonly updated: boolean
  /** Roles the session now defines. */
  readonly roles: number
  /** Bound child, when the role has one. */
  readonly childId?: string
}

/** Outcome of one update, as the route reports it. */
export interface UpdateRoleResult {
  /** The updated role, rendered like every other view. */
  readonly role: Record<string, unknown>
  /** Roles the session still defines. */
  readonly roles: number
}

/** Outcome of one compaction, as both entrances report it. */
export interface CompactRoleResult {
  /** Model-facing summary. */
  readonly summary: string
  /** Compacted role. */
  readonly roleId: string
  /** Its child session. */
  readonly childId: string
  /** Whether a compaction request ran (`false` when there was nothing to compact). */
  readonly compacted: boolean
  /** Whether the child had to be woken first. */
  readonly wokeChild: boolean
  /** Band after the compaction, when measurable. */
  readonly band?: RoleUsage['band']
  /** Estimated next-request cost after the compaction. */
  readonly estimatedTokens?: number
  /** Routed context window. */
  readonly contextWindow?: number
  /** Resolved budget. */
  readonly budgetTokens?: number
}

/** Outcome of one role removal. */
export interface RemoveRoleResult {
  /** Model-facing summary. */
  readonly summary: string
  /** Removed role id. */
  readonly roleId: string
  /** Always true; the result exists only after the tombstone was appended. */
  readonly removed: true
  /** Whether the caller asked to stop the child. */
  readonly stopped: boolean
  /** Whether the host released the child's activation. */
  readonly released: boolean
  /** Roles the session now defines. */
  readonly roles: number
  /** Bound child, when the role had one. */
  readonly childId?: string
}


/**
 * Create or overwrite one role, keeping its child binding.
 * @param deps - configuration and rosters.
 * @param agent - owning parent agent.
 * @param args - raw `role_create` arguments.
 * @returns the model-facing result.
 * @throws {ToolInputError} when a field is invalid or the session is at `maxRoles`.
 */
export function saveRole(deps: ActionDeps, agent: Agent, args: unknown): SaveRoleResult {
  const fields = readRoleCreate('role_create', args)

  const roster = deps.roster.stateOf(agent.session)
  const existing = roster.role(fields.roleId)
  if (existing === undefined && roster.roleIds().length >= deps.config.maxRoles) {
    throw new ToolInputError(
      'role_create',
      `this session already defines the maximum of ${deps.config.maxRoles} roles; delete one before creating another`,
    )
  }
  const now = Date.now()
  const data: RoleRecordData = {
    roleId: fields.roleId,
    description: fields.description,
    ...fields.persona === undefined ? {} : { persona: fields.persona },
    ...fields.model === undefined ? {} : { model: fields.model },
    ...fields.preset === undefined ? {} : { preset: fields.preset },
    ...fields.budgetTokens === undefined ? {} : { budgetTokens: fields.budgetTokens },
    ...fields.budgetRatio === undefined ? {} : { budgetRatio: fields.budgetRatio },
    ...fields.maxDepth === undefined ? {} : { maxDepth: fields.maxDepth },
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }
  appendPluginRecord(agent.session, ROLE_RECORD, data)
  roster.refresh()
  const slot = roster.slot(fields.roleId)
  const summary = existing === undefined
    ? `Created role "${fields.roleId}".${slot === undefined ? ' Call role_dispatch to start its child.' : ` Its child ${slot.childId} stays bound.`}`
    : `Updated role "${fields.roleId}".${slot === undefined ? ' It has no child yet.' : ` Its child ${slot.childId} stays bound.`}`
  return {
    summary,
    roleId: fields.roleId,
    created: existing === undefined,
    updated: existing !== undefined,
    roles: roster.roleIds().length,
    ...slot === undefined ? {} : { childId: slot.childId },
  }
}

/**
 * Merge one patch into the stored definition of an existing role.
 * @param ctx - plugin context, for the latest measurements the returned view carries.
 * @param deps - configuration and rosters.
 * @param agent - owning parent agent.
 * @param roleId - role to update.
 * @param patch - validated patch.
 * @returns the updated role, rendered like every other view.
 * @throws {ToolInputError} when the session defines no such role.
 */
export function updateRole(
  ctx: Context,
  deps: ActionDeps,
  agent: Agent,
  roleId: string,
  patch: RolePatch,
): UpdateRoleResult {
  const roster = deps.roster.stateOf(agent.session)
  const views = describeRoles(ctx, deps.config, roster)
  const view = views.find(candidate => candidate.roleId === roleId)
  if (view === undefined) throw new ToolInputError('roles/update', `unknown role "${roleId}"; ${knownRoles(views)}`)

  const data = mergeRolePatch(view.role, patch, Date.now())
  appendPluginRecord(agent.session, ROLE_RECORD, data)
  roster.refresh()
  const updated = describeRoles(ctx, deps.config, roster).find(candidate => candidate.roleId === roleId)
  // The record was appended and folded by this call, so the role cannot be missing.
  if (updated === undefined) throw new Error(`roles/update: role "${roleId}" disappeared after its definition was appended`)
  return { role: roleEntry(updated), roles: roster.roleIds().length }
}

/**
 * Maintenance message sent to wake a cold child for compaction.
 * @param roleId - role being compacted.
 * @returns the prompt text.
 */
function maintenancePrompt(roleId: string): string {
  return `Maintenance for role ${roleId}: do not start or continue any work.`
    + ' Reply with one short acknowledgement and stop; the parent compacts this conversation as soon as it is idle.'
}

/** What one compaction request carries besides its target. */
export interface CompactRoleOptions {
  /** Wake a cold child for one maintenance turn so it can be compacted. */
  readonly resume: boolean
  /** Caller cancellation. */
  readonly signal: AbortSignal
  /** Prefix every failure with the entrance that asked: `role_dispatch` or `roles/compact`. */
  readonly source: string
}

/**
 * Compact one role's child on the caller's decision, between assignments.
 *
 * A resident idle child is compacted directly. A cold child is refused unless
 * `resume` is set, and then woken for one maintenance turn: on hosts that
 * release a child between turns, that idle edge is the only moment a live Agent
 * exists. The acknowledgement that wake produces is not a result.
 *
 * @param ctx - plugin context carrying `subagents`, `agents`, and the optional compaction services.
 * @param deps - configuration and rosters.
 * @param agent - owning parent agent.
 * @param roleId - role whose child is compacted.
 * @param options - entrance name, wake permission, and cancellation.
 * @returns what was compacted and the usage after it.
 */
export async function compactRole(
  ctx: Context,
  deps: ActionDeps,
  agent: Agent,
  roleId: string,
  options: CompactRoleOptions,
): Promise<CompactRoleResult> {
  const { resume, signal, source } = options
  const roster = deps.roster.stateOf(agent.session)
  const views = describeRoles(ctx, deps.config, roster)
  const view = views.find(candidate => candidate.roleId === roleId)
  if (view === undefined) {
    throw new ToolInputError(
      source,
      `unknown role "${roleId}"; ${views.length === 0 ? 'no roles are defined in this session' : `known roles: ${views.map(candidate => candidate.roleId).join(', ')}`}`,
    )
  }
  if (view.slot === undefined) {
    throw new ToolInputError(
      source,
      `role "${roleId}" has no child yet; assign work with role_dispatch first, then compact between its assignments`,
    )
  }
  const childId = SessionId(view.slot.childId)
  const childKey = String(childId)
  if (view.resident !== undefined && view.running) {
    throw new Error(`${source}: role "${roleId}" is still running its current assignment; compaction happens`
      + ' between assignments, not in the middle of one')
  }

  let wokeChild = false
  let result: CompactionResult | null
  let compactedAgent: Agent
  if (view.resident !== undefined) {
    // Resident and idle: claim its idle phase and compact directly.
    const engine = compactionFor(ctx, view.resident)
    if (engine === undefined) throw new Error(noCompactionBackendMessage(roleId))
    try {
      result = await engine.compactNow(view.resident, signal)
    } catch (error) {
      throw isIdleClaimFailure(error)
        ? idleEdgeLostError(source, roleId, childKey, error)
        : new IdleEdgeCompactionError(source, roleId, childKey, error)
    }
    compactedAgent = view.resident
  } else {
    if (!resume) {
      throw new ToolInputError(
        source,
        `role "${roleId}" is cold: child ${childId} has no live agent, and compaction needs one.`
        + ' Either assign work with role_dispatch, or ask for the wake explicitly'
        + ' (that costs one summary request plus one acknowledgement turn)',
      )
    }
    wokeChild = true
    // The acknowledgement this wake produces is maintenance, not a result: mark it before the
    // session can go idle so the settlement listener does not report work that never ran.
    roster.beginMaintenance(roleId)
    try {
      // Subscribe first: the idle edge can arrive while the wake message is still in flight, and the
      // compaction must be started inside that event handler to win the child's idle phase.
      const cancelled = new AbortController()
      const edge = compactOnIdleEdge<Agent>({
        source,
        roleId,
        childId: childKey,
        timeoutMs: deps.config.wakeTimeoutMs,
        signal: AbortSignal.any([signal, cancelled.signal]),
        watch: handler => ctx.on('agent/status', (payload) => {
          handler({ agent: payload.agent, agentId: String(payload.agent.id), status: payload.status })
        }),
        // Resolve from the Agent that just went idle: a web or desktop composition mounts
        // compaction inside the agent preset, so the host context has no backend to offer.
        compact: (idleAgent) => {
          const engine = compactionFor(ctx, idleAgent)
          if (engine === undefined) throw new Error(noCompactionBackendMessage(roleId))
          return engine.compactNow(idleAgent, signal)
        },
      })
      try {
        await ctx.subagents.sendMessage(agent, childId, textContent(maintenancePrompt(roleId)), { signal })
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        cancelled.abort(new Error(reason))
        // The wake failed, so the pending edge promise is superseded; keep it from surfacing as unhandled.
        void edge.catch(() => {})
        throw new Error(`${source}: could not wake child ${childId} of role "${roleId}" for compaction: ${reason}`)
      }
      const outcome = await edge
      result = outcome.result
      compactedAgent = outcome.agent
    } finally {
      roster.endMaintenance(roleId)
    }
  }

  // Read the shrunken surface through the shared source, so the number this call reports is
  // exactly what the next `role_list` (and the gate) will read. The Agent still holds the
  // session even after the maintenance slot is released.
  const measured: Measurement | undefined = await refreshMeasurement(
    ctx,
    roster,
    roleId,
    childId,
    compactedAgent,
    signal,
  )
  const after = resolveUsage(view.role, deps.config, measured ?? roster.measurementOf(roleId))
  const numbers = after.budgetTokens === undefined ? '' : ` Context ${formatOccupancy(after)}.`
  const summary = result === null
    ? `Nothing to compact for role "${roleId}" (child ${childId}).${numbers}`
    : `${wokeChild ? `Woke child ${childId} and compacted` : 'Compacted'} role "${roleId}".${numbers}`
  return {
    summary,
    roleId,
    childId: String(childId),
    compacted: result !== null,
    wokeChild,
    ...after.band === 'unknown' ? {} : { band: after.band },
    ...after.estimatedTokens === undefined ? {} : { estimatedTokens: after.estimatedTokens },
    ...after.contextWindow === undefined ? {} : { contextWindow: after.contextWindow },
    ...after.budgetTokens === undefined ? {} : { budgetTokens: after.budgetTokens },
  }
}

/**
 * Render the removal summary, naming what happened to the child and what was kept.
 * @param outcome - what the removal observed.
 * @returns the model-facing summary.
 */
function deleteSummary(outcome: {
  readonly roleId: string
  readonly childId: SessionIdType | undefined
  readonly requestedStop: boolean
  readonly resident: boolean
  readonly stopped: boolean
  readonly released: boolean
  readonly stopNote: string
}): string {
  const { roleId, childId, requestedStop, resident, stopped, released, stopNote } = outcome
  if (!requestedStop) {
    return `Removed role "${roleId}".${childId === undefined ? '' : ` Its child session ${childId} was not stopped and its history is kept.`}`
  }
  if (childId === undefined) return `Removed role "${roleId}". It had no child to stop.`
  if (!resident) return `Removed role "${roleId}". Its child ${childId} was cold, so nothing was interrupted; its history is kept.`
  if (!stopped) return `Removed role "${roleId}". Its child ${childId} is kept, and its current work was not stopped.${stopNote}`
  if (released) return `Removed role "${roleId}". Interrupted and released its child ${childId}; the child session is kept.`
  return `Removed role "${roleId}". Interrupted its child ${childId}; this host cannot release one child alone,`
    + ' so it stays resident, and the child session is kept.'
}

/**
 * Forget one role: append its tombstone and release its binding.
 *
 * The child session is never deleted, and a running child keeps working unless
 * the caller asks to stop it.
 *
 * @param ctx - plugin context carrying `agents` and `subagents`.
 * @param deps - configuration and rosters.
 * @param agent - owning parent agent.
 * @param roleId - role to forget.
 * @param stop - interrupt the child and release its live activation first.
 * @returns the model-facing result.
 * @throws {ToolInputError} when the session defines no such role.
 */
export async function removeRole(
  ctx: Context,
  deps: ActionDeps,
  agent: Agent,
  roleId: string,
  stop: boolean,
): Promise<RemoveRoleResult> {
  const roster = deps.roster.stateOf(agent.session)
  const views = describeRoles(ctx, deps.config, roster)
  const view = views.find(candidate => candidate.roleId === roleId)
  if (view === undefined) throw new ToolInputError('role_delete', `unknown role "${roleId}"; ${knownRoles(views)}`)

  let stopped = false
  let released = false
  let stopNote = ''
  const childId = view.slot === undefined ? undefined : SessionId(view.slot.childId)
  if (stop && childId !== undefined && view.resident !== undefined) {
    try {
      ctx.subagents.interrupt(childId, { kind: 'ancestor', agent })
      stopped = true
      const drain = hostDrainChildren(ctx.subagents)
      if (drain !== undefined) {
        await drain.call(ctx.subagents, agent, [childId])
        released = true
      }
    } catch (error) {
      // A stale binding must not make the role impossible to forget; the tombstone still follows.
      const reason = error instanceof Error ? error.message : String(error)
      stopNote = ` Stopping its child failed: ${reason}.`
    }
  }
  appendPluginRecord(agent.session, REMOVED_RECORD, { roleId, removedAt: Date.now() })
  roster.refresh()
  roster.forget(roleId)

  const summary = deleteSummary({
    roleId,
    childId,
    requestedStop: stop,
    resident: view.resident !== undefined,
    stopped,
    released,
    stopNote,
  })
  return {
    summary,
    roleId,
    removed: true,
    stopped,
    released,
    roles: roster.roleIds().length,
    ...childId === undefined ? {} : { childId },
  }
}
