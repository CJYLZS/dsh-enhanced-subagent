/**
 * Result tracking for role children.
 *
 * The stable anchor of the budget notice is "a result arrived": the notice text
 * only changes when a role's child finished a turn or its band changed. A child
 * going idle is that signal, and it is also the last moment its own usage can be
 * read synchronously, so the measurement is taken here rather than on the next
 * parent request.
 *
 * Activation-level lifecycle events are not enough: a resident role keeps one
 * activation across many assignments, so `subagent/end` fires once per child,
 * not once per result. The measurement itself is read from the projection, the
 * same source every other surface uses.
 *
 * @module dsh-enhanced-subagent/results
 */

import type { Context } from '@deepseek-ai/cordis'
import { measureChild } from './measure.ts'
import type { RosterStore } from './roster.ts'

/**
 * Subscribe to child settlements and record them against their roles.
 * @param ctx - plugin context with the `agents` service event vocabulary.
 * @param roster - per-session rosters.
 */
export function trackResults(ctx: Context, roster: RosterStore): void {
  ctx.effect(() => ctx.on('agent/status', (payload) => {
    if (payload.status !== 'idle') return
    const childKey = String(payload.agent.id)
    for (const state of roster.cached()) {
      for (const role of state.roles()) {
        if (state.slot(role.roleId)?.childId !== childKey) continue
        const agent = payload.agent
        // A maintenance wake ends on the same idle edge, but it answered the plugin's
        // own prompt: the measurement is useful, a "result returned" is not.
        if (!state.isUnderMaintenance(role.roleId)) state.noteResult(role.roleId, undefined)
        // The projection read is asynchronous; cache it when it lands so the next assembly
        // and `role_list` report the same source. A rejection is a missing number, not a failure.
        void measureChild(ctx, agent.id, agent)
          .then(measurement => {
            if (measurement !== undefined) state.setMeasurement(role.roleId, measurement)
          })
          .catch(() => {})
        return
      }
    }
  }))
}
