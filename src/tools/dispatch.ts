/**
 * `role_dispatch`.
 *
 * Dispatch is where the budget decision is executed: an over-budget role is
 * refused unless the caller compacts it first or forces the assignment, so the
 * budget is a constraint rather than advice. Compaction is one parameter of
 * that same decision, not a separate call — a compaction is bookkeeping the
 * caller asked for, and a separate tool would charge the caller a whole round
 * trip to report that nothing else changed. The shared action in
 * `../actions.ts` still does the work, because the role panel compacts through
 * the host routes.
 *
 * @module dsh-enhanced-subagent/tools/dispatch
 */

import type { Context } from '@deepseek-ai/cordis'
import type { SessionId as SessionIdType } from '@deepseek-ai/dsh-session'
import { SessionId, appendPluginRecord } from '../session-api.ts'
import { compactRole } from '../actions.ts'
import type { CompactRoleResult } from '../actions.ts'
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
const DISPATCH_PARAMS = ['role', 'task', 'force', 'restart', 'compact']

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
 * Register `role_dispatch`.
 * @param ctx - plugin context with `tools`, `subagents`, `agents`, and the optional `compaction`.
 * @param deps - configuration and rosters.
 * @returns the disposers, for the caller's `ctx.effect`.
 */
export function registerDispatchTools(ctx: Context, deps: ToolDeps): (() => void)[] {
  const dispatch = toolDefinition({
    name: 'role_dispatch',
    // A cold child is woken for the compaction first, and the summary request runs after that wake.
    timeoutMs: deps.config.wakeTimeoutMs + 60_000,
    description: 'Assign work to a role. The first assignment starts the role\'s child; later assignments continue'
      + ' the same conversation, and the role card is repeated every time. Returns before the child finishes; its'
      + ' result arrives as a completion notice. An over-budget role is refused unless "force" is true.'
      + ' Pass "compact": true when this assignment shares little with the previous one while the role\'s own'
      + ' accumulation is still worth keeping: the child\'s history is condensed before it sees the task.'
      + ' That costs one summary request, discards the child\'s prompt cache, and delays this call until it finishes.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['role', 'task'],
      properties: {
        role: { type: 'string', description: 'Role id created by role_create.' },
        task: { type: 'string', description: 'The assignment, appended under the role card.' },
        force: { type: 'boolean', description: 'Dispatch even though the role is over budget.' },
        restart: { type: 'boolean', description: 'Start a fresh child and bind the role to it, keeping the old one.' },
        compact: {
          type: 'boolean',
          description: 'Condense the child\'s existing history before it sees this task. Use it when this task'
            + ' shares little with the previous one but the role\'s accumulated context is still worth keeping;'
            + ' work with nothing worth keeping belongs to subagent_once, which costs no summary.',
        },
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
      const compact = optionalBoolean('role_dispatch', input, 'compact') === true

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
      if (compact && restart) {
        // A fresh child has no history, and the old child is not the one receiving this task.
        throw new ToolInputError(
          'role_dispatch',
          'restart starts a fresh child, so there is no history to compact;'
          + ' drop compact, or omit restart to compact the existing child',
        )
      }

      // Compaction comes first, while the child is idle and this task is not yet in its
      // conversation: the summary must never be able to swallow the assignment it was for.
      let compaction: CompactRoleResult | undefined
      if (compact && existing !== undefined) {
        try {
          compaction = await compactRole(ctx, deps, agent, roleId, {
            // A cold child must be woken either way; the wake is how this task reaches it.
            resume: true,
            signal: exec.signal,
            source: 'role_dispatch',
          })
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          throw new Error(`${reason} The task was not sent.`, { cause: error })
        }
      }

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
          compaction === undefined
            ? `role "${roleId}" is over budget${numbers}; pass compact: true to condense its history first,`
              + ' or force: true to assign anyway'
            : `role "${roleId}" is still over budget${numbers} after compacting its history;`
              + ' pass force: true to assign anyway',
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
        // One result reports both halves of what this call did, so the caller is not told
        // twice that compaction finished.
        summary: compaction === undefined ? summary : `${compaction.summary} ${summary}`,
        kind,
        roleId,
        childId: String(childId),
        assigned: record.assigned,
        ...compaction === undefined ? {} : { compacted: compaction.compacted },
        ...usage.band === 'unknown' ? {} : { band: usage.band },
      }
    },
  })

  return [ctx.effect(() => ctx.tools.register(dispatch))]
}
