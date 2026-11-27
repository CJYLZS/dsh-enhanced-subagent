/**
 * `role_create`, `role_list`, and `role_delete`.
 *
 * Each tool is a thin entrance to the shared action in `../actions.ts`:
 * creating a role appends one upsert record and keeps any existing binding;
 * listing reads the fold and reports the same numbers the notice and the role
 * panel do; deleting appends a tombstone, keeps the child session, and only
 * stops the child when the caller asks for it.
 *
 * @module dsh-enhanced-subagent/tools/roles
 */

import type { Context } from '@deepseek-ai/cordis'
import { formatOccupancy } from '../budget.ts'
import { removeRole, saveRole } from '../actions.ts'
import type { RoleView } from '../view.ts'
import { describeRoles, describeRolesMeasured, knownRoles, roleEntry } from '../view.ts'
import {
  ToolInputError,
  optionalBoolean,
  optionalString,
  readObject,
  rejectUnknownKeys,
  requireString,
} from '../args.ts'
import { toolDefinition } from './definition.ts'
import type { ToolDeps } from './definition.ts'

/** Parameter names of `role_list`. */
const LIST_PARAMS = ['role']

/** Parameter names of `role_delete`. */
const DELETE_PARAMS = ['role', 'stop']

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
      + ' the child and can compact its history first, role_list reports its budget, role_delete forgets it.',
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
      return Promise.resolve(saveRole(deps, agent, args))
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
      // waking it) and publish it, so this list, the panel, the gate, and the notice agree.
      const reported = await describeRolesMeasured(
        ctx,
        deps.config,
        roster,
        roleId === undefined ? undefined : [roleId],
        exec.signal,
      )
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
      return removeRole(ctx, deps, agent, roleId, stop)
    },
  })

  return [
    ctx.effect(() => ctx.tools.register(create)),
    ctx.effect(() => ctx.tools.register(list)),
    ctx.effect(() => ctx.tools.register(remove)),
  ]
}
