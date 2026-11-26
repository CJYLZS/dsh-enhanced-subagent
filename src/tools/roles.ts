/**
 * `role_create`, `role_list`, and `role_delete`.
 *
 * Creating a role appends one upsert record and keeps any existing binding;
 * listing reads the fold and reports the same numbers the notice does; deleting
 * appends a tombstone, keeps the child session, and only stops the child when
 * the caller asks for it.
 *
 * @module dsh-enhanced-subagent/tools/roles
 */

import type { Context } from '@deepseek-ai/cordis'
import type { SessionId as SessionIdType } from '@deepseek-ai/dsh-session'
import { SessionId, appendPluginRecord } from '../session-api.ts'
import { ENGINE_DEFAULT_THRESHOLD_RATIO } from '../config.ts'
import { formatOccupancy } from '../budget.ts'
import { roleIdProblem, splitRoute } from '../card.ts'
import { hostDrainChildren } from '../host.ts'
import { REMOVED_RECORD, ROLE_RECORD } from '../records.ts'
import type { RoleRecordData } from '../records.ts'
import type { RoleView } from '../view.ts'
import { describeRoles, refreshMeasurement } from '../view.ts'
import {
  ToolInputError,
  optionalInteger,
  optionalNumber,
  optionalString,
  readObject,
  rejectUnknownKeys,
  requireString,
  optionalBoolean,
} from './args.ts'
import { toolDefinition } from './definition.ts'
import type { ToolDeps } from './definition.ts'

/** Parameter names of `role_create`. */
const CREATE_PARAMS = ['id', 'description', 'persona', 'model', 'preset', 'budget_tokens', 'budget_ratio', 'max_depth']

/** Parameter names of `role_list`. */
const LIST_PARAMS = ['role']

/** Parameter names of `role_delete`. */
const DELETE_PARAMS = ['role', 'stop']

/**
 * Render one role's structured entry for `role_list`.
 * @param view - described role.
 * @returns a JSON-safe entry.
 */
function roleEntry(view: RoleView): Record<string, unknown> {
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
 * Render one line of the human-readable role list.
 * @param view - described role.
 * @returns one line without a trailing newline.
 */
function roleLine(view: RoleView): string {
  const head = `role ${view.roleId} — ${view.role.description}`
  if (view.slot === undefined) return `${head} (no child yet)`
  const state = view.resident === undefined ? 'cold' : view.running ? 'running' : 'resident, idle'
  const usage = view.usage.band === 'unknown'
    ? 'no measurement'
    : view.usage.band === 'over'
      ? `${formatOccupancy(view.usage)}, over budget`
      : `${formatOccupancy(view.usage)}, ${view.usage.band}`
  return `${head} (child ${view.slot.childId}, ${state}, ${usage})`
}

/**
 * Describe the known roles for an unknown-role error.
 * @param views - described roles.
 * @returns the role ids, or a phrase when there are none.
 */
function knownRoles(views: readonly RoleView[]): string {
  return views.length === 0 ? 'no roles defined' : `known roles: ${views.map(view => view.roleId).join(', ')}`
}


/** Outcome of one role removal, for the model-facing summary. */
interface DeleteOutcome {
  /** Removed role id. */
  readonly roleId: string
  /** Bound child, when the role had one. */
  readonly childId?: SessionIdType | undefined
  /** Whether the caller asked to stop the child. */
  readonly requestedStop: boolean
  /** Whether the child had a live agent at removal time. */
  readonly resident: boolean
  /** Whether its work was interrupted. */
  readonly stopped: boolean
  /** Whether the host released its activation. */
  readonly released: boolean
  /** Extra sentence when stopping failed. */
  readonly stopNote: string
}

/**
 * Render the removal summary, naming what happened to the child and what was kept.
 * @param outcome - what the removal observed.
 * @returns the model-facing summary.
 */
function deleteSummary(outcome: DeleteOutcome): string {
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
 * Register `role_create`, `role_list`, and `role_delete`.
 * @param ctx - plugin context with `tools`, `subagents`, and `agents`.
 * @param deps - configuration and rosters.
 * @returns the disposers, for the caller's `ctx.effect`.
 */
export function registerRoleTools(ctx: Context, deps: ToolDeps): (() => void)[] {
  const create = toolDefinition({
    name: 'role_create',
    description: 'Create or update a reusable subagent role, addressed by name on every later assignment.'
      + ' An update keeps the role\'s existing child. Use one role per kind of recurring work; role_dispatch starts'
      + ' the child, role_list reports its budget, role_compact compacts it, role_delete forgets it.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'description'],
      properties: {
        id: {
          type: 'string',
          description: 'Role id: 1-32 lower-case letters, digits, or hyphens starting with a letter, not "lead".',
        },
        description: { type: 'string', description: 'One line saying what this role is for.' },
        persona: { type: 'string', description: 'Optional persona repeated in every role card sent to the child.' },
        model: {
          type: 'string',
          description: 'Optional child route: "provider/model" or a bare model id that keeps the parent provider.',
        },
        preset: { type: 'string', description: 'Optional agent preset id for the child.' },
        budget_tokens: { type: 'integer', description: 'Optional absolute context budget in tokens.' },
        budget_ratio: {
          type: 'number',
          description: 'Optional budget share of the routed context window; below 0.8 so this plugin acts before'
            + ' the compaction engine.',
        },
        max_depth: { type: 'integer', description: 'Optional absolute delegation-depth cap for the child.' },
      },
    },
    execute: (args, exec) => {
      const agent = exec.agent
      if (agent === undefined) throw new Error('role_create requires an owning agent session')
      const input = readObject('role_create', args)
      rejectUnknownKeys('role_create', input, CREATE_PARAMS)
      const roleId = requireString('role_create', input, 'id')
      const idProblem = roleIdProblem(roleId)
      if (idProblem !== undefined) throw new ToolInputError('role_create', idProblem)
      const description = requireString('role_create', input, 'description')
      const persona = optionalString('role_create', input, 'persona')
      const model = optionalString('role_create', input, 'model')
      if (model !== undefined && splitRoute(model) === undefined) {
        throw new ToolInputError('role_create', `"model" must be "provider/model" or a model id, received ${JSON.stringify(model)}`)
      }
      const preset = optionalString('role_create', input, 'preset')
      const budgetTokens = optionalInteger('role_create', input, 'budget_tokens', 1, Number.MAX_SAFE_INTEGER)
      const budgetRatio = optionalNumber('role_create', input, 'budget_ratio', 0, ENGINE_DEFAULT_THRESHOLD_RATIO)
      const maxDepth = optionalInteger('role_create', input, 'max_depth', 0, 64)

      const roster = deps.roster.stateOf(agent.session)
      const existing = roster.role(roleId)
      if (existing === undefined && roster.roleIds().length >= deps.config.maxRoles) {
        throw new ToolInputError(
          'role_create',
          `this session already defines the maximum of ${deps.config.maxRoles} roles; delete one before creating another`,
        )
      }
      const now = Date.now()
      const data: RoleRecordData = {
        roleId,
        description,
        ...persona === undefined ? {} : { persona },
        ...model === undefined ? {} : { model },
        ...preset === undefined ? {} : { preset },
        ...budgetTokens === undefined ? {} : { budgetTokens },
        ...budgetRatio === undefined ? {} : { budgetRatio },
        ...maxDepth === undefined ? {} : { maxDepth },
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      appendPluginRecord(agent.session, ROLE_RECORD, data)
      roster.refresh()
      const slot = roster.slot(roleId)
      const summary = existing === undefined
        ? `Created role "${roleId}".${slot === undefined ? ' Call role_dispatch to start its child.' : ` Its child ${slot.childId} stays bound.`}`
        : `Updated role "${roleId}".${slot === undefined ? ' It has no child yet.' : ` Its child ${slot.childId} stays bound.`}`
      return Promise.resolve({
        summary,
        roleId,
        created: existing === undefined,
        updated: existing !== undefined,
        roles: roster.roleIds().length,
        ...slot === undefined ? {} : { childId: slot.childId },
      })
    },
  })

  const list = toolDefinition({
    name: 'role_list',
    description: 'List this session\'s roles with their child, measured usage, and budget band.'
      + ' Pass "role" for one role with a freshly read measurement.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        role: { type: 'string', description: 'Optional role id to report in full.' },
      },
    },
    execute: async (args, exec) => {
      const agent = exec.agent
      if (agent === undefined) throw new Error('role_list requires an owning agent session')
      const input = readObject('role_list', args)
      rejectUnknownKeys('role_list', input, LIST_PARAMS)
      const roleId = optionalString('role_list', input, 'role')
      const roster = deps.roster.stateOf(agent.session)
      const views = describeRoles(ctx, deps.config, roster)
      if (roleId !== undefined && !views.some(view => view.roleId === roleId)) {
        throw new ToolInputError('role_list', `unknown role "${roleId}"; ${knownRoles(views)}`)
      }
      // One source for every reader: read each slotted child's projection (live or prepared, never
      // waking it) and publish it, so this list, the gate, and the notice agree.
      for (const view of views) {
        if (roleId !== undefined && view.roleId !== roleId) continue
        const slot = view.slot
        if (slot === undefined) continue
        await refreshMeasurement(ctx, roster, view.roleId, SessionId(slot.childId), view.resident, exec.signal)
      }
      const reported = roleId === undefined ? describeRoles(ctx, deps.config, roster) : describeRoles(ctx, deps.config, roster).filter(view => view.roleId === roleId)
      const entries = reported.map(roleEntry)
      const lines = reported.map(roleLine)
      const summary = lines.length === 0 ? 'No roles are defined in this session.' : lines.join('\n')
      const single = roleId === undefined ? undefined : entries[0]
      return {
        summary,
        roles: entries,
        ...single === undefined ? {} : { role: single },
      }
    },
  })

  const remove = toolDefinition({
    name: 'role_delete',
    description: 'Forget a role. The child session is kept (its history stays available to the workspace),'
      + ' and a running child keeps working unless "stop" is true.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['role'],
      properties: {
        role: { type: 'string', description: 'Role id to forget.' },
        stop: { type: 'boolean', description: 'Interrupt the child and release its live activation first.' },
      },
    },
    execute: async (args, exec) => {
      const agent = exec.agent
      if (agent === undefined) throw new Error('role_delete requires an owning agent session')
      const input = readObject('role_delete', args)
      rejectUnknownKeys('role_delete', input, DELETE_PARAMS)
      const roleId = requireString('role_delete', input, 'role')
      const stop = optionalBoolean('role_delete', input, 'stop') === true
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
    },
  })

  return [
    ctx.effect(() => ctx.tools.register(create)),
    ctx.effect(() => ctx.tools.register(list)),
    ctx.effect(() => ctx.tools.register(remove)),
  ]
}
