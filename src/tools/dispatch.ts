/**
 * `role_dispatch` and `role_compact`.
 *
 * Dispatch is where the budget decision is executed: an over-budget role is
 * refused unless the caller forces it, so the budget is a constraint rather
 * than advice. Compaction delegates to the shared action in `../actions.ts`,
 * which the role panel calls through the host routes as well.
 *
 * @module dsh-enhanced-subagent/tools/dispatch
 */

import type { Context } from '@deepseek-ai/cordis'
import type { SessionId as SessionIdType } from '@deepseek-ai/dsh-session'
import { SessionId, appendPluginRecord } from '../session-api.ts'
import { compactRole } from '../actions.ts'
import { formatOccupancy, resolveUsage } from '../budget.ts'
import { renderRoleCard, splitRoute } from '../card.ts'
import type { ToolDeps } from './definition.ts'
import { toolDefinition } from './definition.ts'
import { refreshMeasurement } from '../view.ts'
import { SLOT_RECORD } from '../records.ts'
import type { SlotRecordData } from '../records.ts'
import { describeRoles } from '../view.ts'
import { startChild } from '../activation.ts'
import { textContent } from '../host.ts'
import {
  ToolInputError,
  optionalBoolean,
  readObject,
  rejectUnknownKeys,
  requireString,
} from '../args.ts'

/** Parameter names of `role_dispatch`. */
const DISPATCH_PARAMS = ['role', 'task', 'force', 'restart']

/** Parameter names of `role_compact`. */
const COMPACT_PARAMS = ['role', 'resume']

/**
 * Build the model override for one stored route.
 * @param model - stored `provider/model` reference, when the role has one.
 * @returns an `agentOptions` fragment, or an empty object.
 */
function routeOptions(model: string | undefined): { agentOptions?: { provider?: string; model: string } } {
  if (model === undefined) return {}
  const route = splitRoute(model)
  if (route === undefined) return {}
  return {
    agentOptions: {
      ...route.provider === undefined ? {} : { provider: route.provider },
      model: route.model,
    },
  }
}

/**
 * Register `role_dispatch` and `role_compact`.
 * @param ctx - plugin context with `tools`, `subagents`, `agents`, and the optional `compaction`.
 * @param deps - configuration and rosters.
 * @returns the disposers, for the caller's `ctx.effect`.
 */
export function registerDispatchTools(ctx: Context, deps: ToolDeps): (() => void)[] {
  const dispatch = toolDefinition({
    name: 'role_dispatch',
    description: 'Assign work to a role. The first assignment starts the role\'s child; later assignments continue'
      + ' the same conversation, and the role card is repeated every time. Returns before the child finishes; its'
      + ' result arrives as a completion notice. An over-budget role is refused unless "force" is true.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['role', 'task'],
      properties: {
        role: { type: 'string', description: 'Role id created by role_create.' },
        task: { type: 'string', description: 'The assignment, appended under the role card.' },
        force: { type: 'boolean', description: 'Dispatch even though the role is over budget.' },
        restart: { type: 'boolean', description: 'Start a fresh child and bind the role to it, keeping the old one.' },
      },
    },
    execute: async (args, exec) => {
      const agent = exec.agent
      if (agent === undefined) throw new Error('role_dispatch requires an owning agent session')
      const input = readObject('role_dispatch', args)
      rejectUnknownKeys('role_dispatch', input, DISPATCH_PARAMS)
      const roleId = requireString('role_dispatch', input, 'role')
      const task = requireString('role_dispatch', input, 'task')
      const force = optionalBoolean('role_dispatch', input, 'force') === true
      const restart = optionalBoolean('role_dispatch', input, 'restart') === true

      const roster = deps.roster.stateOf(agent.session)
      const views = describeRoles(ctx, deps.config, roster)
      const view = views.find(candidate => candidate.roleId === roleId)
      if (view === undefined) {
        throw new ToolInputError(
          'role_dispatch',
          `unknown role "${roleId}"; ${views.length === 0 ? 'no roles are defined in this session' : `known roles: ${views.map(candidate => candidate.roleId).join(', ')}`}`,
        )
      }

      const existing = restart ? undefined : view.slot
      let measurement = roster.measurementOf(roleId)
      if (existing !== undefined) {
        const fresh = await refreshMeasurement(ctx, roster, roleId, SessionId(existing.childId), view.resident, exec.signal)
        measurement = fresh ?? measurement
      }
      const usage = resolveUsage(view.role, deps.config, measurement)
      if (existing !== undefined && usage.band === 'over' && !force) {
        const numbers = usage.budgetTokens === undefined ? '' : ` (${formatOccupancy(usage)})`
        throw new ToolInputError(
          'role_dispatch',
          `role "${roleId}" is over budget${numbers}; compact it with role_compact({ role: "${roleId}" })`
          + ' between assignments, or pass force: true to assign anyway',
        )
      }

      const card = renderRoleCard(view.role, task)
      const content = textContent(card)
      let childId: SessionIdType
      let kind: 'started' | 'reused'
      if (existing !== undefined) {
        childId = SessionId(existing.childId)
        try {
          await ctx.subagents.sendMessage(agent, childId, content, { signal: exec.signal })
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          throw new Error(`role_dispatch could not reach the child of role "${roleId}" (${childId}): ${reason}.`
            + ' Pass restart: true to start a fresh child for this role')
        }
        kind = 'reused'
      } else {
        const started = await startChild(ctx, {
          provider: deps.config.provider,
          label: `role:${roleId}`,
          prompt: content,
          parent: agent,
          signal: exec.signal,
          ...routeOptions(view.role.model),
          ...view.role.preset === undefined ? {} : { agentPreset: view.role.preset },
          ...view.role.maxDepth === undefined ? {} : { maxDepth: view.role.maxDepth },
        })
        childId = started.childId
        kind = 'started'
      }

      const now = Date.now()
      // The binding no longer carries a measurement: the reported figure is a
      // next-request estimate that goes stale with the surface, so persisting it
      // would make an old number look current after a reload.
      const record: SlotRecordData = {
        roleId,
        childId: String(childId),
        assigned: (roster.slot(roleId)?.assigned ?? 0) + 1,
        createdAt: roster.slot(roleId)?.createdAt ?? now,
        updatedAt: now,
      }
      appendPluginRecord(agent.session, SLOT_RECORD, record)
      roster.refresh()
      roster.noteDispatch(roleId)

      const summary = kind === 'started'
        ? `Started role "${roleId}" in child ${childId}. Its result arrives as a completion notice.`
        : `Reused role "${roleId}" (child ${childId}). Its result arrives as a completion notice.`
      return {
        summary,
        kind,
        roleId,
        childId: String(childId),
        assigned: record.assigned,
        ...usage.band === 'unknown' ? {} : { band: usage.band },
      }
    },
  })

  const compact = toolDefinition({
    name: 'role_compact',
    // The wake wait is bounded by configuration; this deadline covers the summary request after it.
    timeoutMs: deps.config.wakeTimeoutMs + 60_000,
    description: 'Compact one role\'s child context on your decision, between assignments. A resident idle child'
      + ' is compacted directly; a cold child is refused unless "resume" is true, which wakes it and compacts it the'
      + ' moment that maintenance turn goes idle (on hosts that release a child between turns, that edge is the only'
      + ' moment a live agent exists). Compaction costs a real model request and discards the child\'s prompt cache.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['role'],
      properties: {
        role: { type: 'string', description: 'Role id whose child context is compacted.' },
        resume: { type: 'boolean', description: 'Wake a cold child first so it can be compacted.' },
      },
    },
    execute: async (args, exec) => {
      const agent = exec.agent
      if (agent === undefined) throw new Error('role_compact requires an owning agent session')
      const input = readObject('role_compact', args)
      rejectUnknownKeys('role_compact', input, COMPACT_PARAMS)
      const roleId = requireString('role_compact', input, 'role')
      const resume = optionalBoolean('role_compact', input, 'resume') === true
      return compactRole(ctx, deps, agent, roleId, resume, exec.signal)
    },
  })

  return [
    ctx.effect(() => ctx.tools.register(dispatch)),
    ctx.effect(() => ctx.tools.register(compact)),
  ]
}
