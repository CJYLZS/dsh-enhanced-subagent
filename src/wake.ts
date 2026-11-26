/**
 * Waiting for a woken child to go idle.
 *
 * `role_compact` may wake a cold child so a live Agent exists to compact. The
 * wait is the one path that can block for long, so it is bounded by
 * `wakeTimeoutMs`, observes the caller's cancellation, and reports a timeout
 * instead of hanging a turn.
 *
 * @module dsh-enhanced-subagent/wake
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'

/** Poll interval while waiting for the child to settle. */
const POLL_INTERVAL_MS = 100

/**
 * How long an idle child is accepted before any turn was observed.
 *
 * The wake message may be rejected or consumed before a turn opens; waiting
 * longer than this would turn a rejected message into a timeout.
 */
const IDLE_GRACE_MS = 3_000

/** Raised when a woken child does not settle inside `wakeTimeoutMs`. */
export class WakeTimeoutError extends Error {
  /**
   * @param childId - child that did not settle.
   * @param timeoutMs - the configured bound.
   */
  constructor(childId: SessionId, timeoutMs: number) {
    super(`role_compact waited ${timeoutMs} ms for child ${childId} to go idle; `
      + 'it is still working, so its context was not compacted')
    this.name = 'WakeTimeoutError'
  }
}

/**
 * Sleep for one interval, or reject as soon as the signal aborts.
 * @param ms - interval length.
 * @param signal - cancellation.
 * @returns nothing after the interval.
 */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'))
      return
    }
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'))
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Wait until a woken child is live and idle.
 *
 * The child is cold before the wake, so its Agent appears asynchronously; a
 * child that never runs is accepted as idle after a short grace, because the
 * maintenance message may have been rejected without a turn.
 *
 * @param ctx - plugin context with the `agents` service.
 * @param childId - durable child session id.
 * @param signal - caller cancellation (the tool's `exec.signal`).
 * @param timeoutMs - upper bound for the whole wait.
 * @returns the idle live child.
 * @throws {WakeTimeoutError} when the bound expires while the child is working.
 * @throws the caller's cancellation reason when `signal` aborts.
 */
export async function waitForChildIdle(
  ctx: Context,
  childId: SessionId,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<Agent> {
  const startedAt = Date.now()
  const deadline = startedAt + timeoutMs
  const combined = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
  let sawRunning = false
  for (;;) {
    const agent = ctx.get('agents')?.get(childId)
    if (agent !== undefined) {
      if (agent.status === 'running') {
        sawRunning = true
      } else if (sawRunning || Date.now() - startedAt >= IDLE_GRACE_MS) {
        return agent
      }
    }
    if (Date.now() >= deadline) throw new WakeTimeoutError(childId, timeoutMs)
    try {
      await sleep(POLL_INTERVAL_MS, combined)
    } catch (error) {
      // The combined signal aborts for either reason: the caller's cancellation
      // is theirs to see, while our own deadline must not surface as a DOMException.
      if (signal.aborted) throw error
      throw new WakeTimeoutError(childId, timeoutMs)
    }
  }
}
