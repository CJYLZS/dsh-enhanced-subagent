/**
 * Model-facing prompt contributions.
 *
 * Two contributions, both zero-cost for sessions without roles:
 * a fixed section describing how to use roles, and a runtime-context line per
 * role that has something to report (a result arrived, or its context entered
 * a band).
 *
 * @module dsh-enhanced-subagent/prompt
 */

import type { Context } from '@deepseek-ai/cordis'
import { renderNotice } from './budget.ts'
import type { NoticeRole } from './budget.ts'
import { renderRoleSection } from './card.ts'
import type { ResolvedConfig } from './config.ts'
import type { RosterStore } from './roster.ts'
import { describeRoles } from './view.ts'

/**
 * Order of the roles section: `SECTION_ORDERS.TOOL_SUBAGENT` (2800) plus one,
 * so it follows the delegation tool sections.
 *
 * The numbers are literals because they come from
 * `packages/core/system-prompt/src/index.ts` in the harness repository, whose
 * order accessors are repository-internal; an external plugin must not depend
 * on that type.
 */
export const ROLE_SECTION_ORDER = 2801

/**
 * Order of the budget context: `CONTEXT_ORDERS.SUBAGENT_DELEGATION` (120) plus
 * one, so it follows the official delegation context. Same source and same
 * reason as {@link ROLE_SECTION_ORDER}.
 */
export const BUDGET_CONTEXT_ORDER = 121

/** What the prompt contributions read. */
export interface PromptDeps {
  /** Validated configuration. */
  readonly config: ResolvedConfig
  /** Per-session rosters. */
  readonly roster: RosterStore
}

/**
 * Map role views onto the notice renderer's input.
 * @param views - described roles of the calling session.
 * @returns notice inputs in definition order.
 */
export function noticeRoles(views: ReturnType<typeof describeRoles>): NoticeRole[] {
  return views.map(view => ({
    roleId: view.roleId,
    usage: view.usage,
    results: view.results,
    returned: view.returned,
    resident: view.resident !== undefined,
    running: view.running,
  }))
}

/**
 * Register the roles section and the budget context.
 * @param ctx - plugin context with the `systemPrompt` service.
 * @param deps - configuration and rosters.
 */
export function registerPrompt(ctx: Context, deps: PromptDeps): void {
  ctx.effect(() => [
    ctx.systemPrompt.section({
      name: 'enhanced-subagent:roles',
      order: ROLE_SECTION_ORDER,
      text: (context) => {
        const agent = context.agent
        if (agent === undefined) return ''
        const roster = deps.roster.stateOf(agent.session)
        return renderRoleSection(roster.roleIds())
      },
    }),
    ctx.systemPrompt.context({
      name: 'enhanced-subagent:budget',
      order: BUDGET_CONTEXT_ORDER,
      text: (context) => {
        const agent = context.agent
        if (agent === undefined) return ''
        const roster = deps.roster.stateOf(agent.session)
        if (!roster.hasRoles()) return ''
        return renderNotice(noticeRoles(describeRoles(ctx, deps.config, roster)))
      },
    }),
  ])
}
