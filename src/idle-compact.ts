/**
 * Compaction on a child's idle edge.
 *
 * A cold role child has no live Agent, and on hosts that release a child's
 * Agent when its turn ends it has one only <em>during</em> a turn — where
 * compacting is forbidden. The one usable instant is the transition to
 * `idle`, and it must be claimed synchronously: the host's own settlement
 * watcher runs on the same edge (`subagent` manager, `watchLocalSettlement`)
 * and closes the activation through `agent.runMaintenance`. Whichever caller
 * claims the idle phase first owns it; the loser is told `busy` and retries.
 *
 * So this module subscribes to `agent/status`, and the moment an `idle`
 * transition for the watched child arrives it calls `compact()` inside the
 * event handler, before its first `await`. `compactNow` claims the maintenance
 * slot synchronously and does its real work afterwards, which is what wins the
 * race against the host's settlement loop.
 *
 * Losing the race is a normal outcome, not a hang: the claim throws `busy`, and
 * the caller reports that immediately with a retry path instead of waiting for
 * a deadline that can never be met.
 *
 * @module dsh-enhanced-subagent/idle-compact
 */

import type { CompactionResult } from '@deepseek-ai/dsh-compaction'

/** One status transition of a watched child. */
export type WatchedStatus = 'idle' | 'running'

/** One `agent/status` transition, as the plugin's listener sees it. */
export interface StatusTransition<A> {
  /** The live Agent the transition belongs to. */
  readonly agent: A
  /** Durable session id of that Agent. */
  readonly agentId: string
  /** Status just entered. */
  readonly status: WatchedStatus
}

/** What one idle-edge compaction produced. */
export interface IdleCompaction<A> {
  /** The exact Agent that owned the idle phase. */
  readonly agent: A
  /** Compaction result; `null` means the session had no safe useful range. */
  readonly result: CompactionResult | null
  /** Whether a `running` transition was observed before the idle edge. */
  readonly sawRunning: boolean
}

/** Everything one idle-edge compaction needs. */
export interface IdleEdgeOptions<A> {
  /**
   * Prefix every failure with the entrance that asked for this compaction:
   * `role_dispatch` for the `compact` parameter, `roles/compact` for the panel.
   * Omitted in tests, where the body is what matters.
   */
  readonly source?: string
  /** Role id, for model-facing diagnostics. */
  readonly roleId: string
  /** Durable child session id, for filtering and diagnostics. */
  readonly childId: string
  /** Upper bound for the wait for the idle edge. */
  readonly timeoutMs: number
  /** Caller cancellation (the tool call's signal). */
  readonly signal: AbortSignal
  /**
   * Subscribe to Agent status transitions.
   * @param handler - receives every transition synchronously; the module filters by `childId`.
   * @returns the disposer.
   */
  watch(handler: (transition: StatusTransition<A>) => void): () => void
  /**
   * Start compaction for the Agent that just went idle.
   *
   * Must be called synchronously from the watch handler; it claims the idle
   * phase before returning its promise.
   * @param agent - the idle Agent.
   * @returns the compaction result.
   */
  compact(agent: A): Promise<CompactionResult | null>
}

/**
 * Raised when the idle edge was reached but the host owned the idle phase
 * first, so nothing could be compacted.
 */
export class IdleEdgeLostError extends Error {
  /** Stable class of the failure: no resident Agent was compactor-owned. */
  readonly code = 'not-resident'

  /**
   * @param source - entrance that asked for the compaction.
   * @param message - model-facing explanation with the retry path.
   * @param options - original claim failure.
   */
  constructor(source: string, message: string, options?: ErrorOptions) {
    super(`${source}: ${message}`, options)
    this.name = 'IdleEdgeLostError'
  }
}

/**
 * Raised when no idle edge arrived inside {@link IdleEdgeOptions.timeoutMs}.
 *
 * Both messages are factual about what was observed, because "it is still
 * working" is a different fact from "this host never resumed it".
 */
export class IdleEdgeTimeoutError extends Error {
  /** Whether at least one `running` transition was observed. */
  readonly sawRunning: boolean

  /**
   * @param source - entrance that asked for the compaction.
   * @param roleId - role whose child was watched.
   * @param childId - durable child session id.
   * @param timeoutMs - the configured bound that expired.
   * @param sawRunning - whether the child was seen working.
   */
  constructor(source: string, roleId: string, childId: string, timeoutMs: number, sawRunning: boolean) {
    super(sawRunning
      ? `${source}: child ${childId} of role "${roleId}" was seen working but reported no idle edge within`
        + ` ${timeoutMs} ms, so it never settled and nothing was compacted`
      : `${source}: child ${childId} of role "${roleId}" reported no status change within ${timeoutMs} ms, so this`
        + ' host never resumed it and there was no idle Agent to compact; nothing was compacted.'
        + ' Try again, or assign work first')
    this.name = 'IdleEdgeTimeoutError'
    this.sawRunning = sawRunning
  }
}

/** Raised when compaction itself failed after the idle phase was claimed. */
export class IdleEdgeCompactionError extends Error {
  /**
   * @param source - entrance that asked for the compaction.
   * @param roleId - role being compacted.
   * @param childId - durable child session id.
   * @param cause - backend failure.
   */
  constructor(source: string, roleId: string, childId: string, cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause)
    super(`${source}: compacting role "${roleId}" (child ${childId}) failed: ${detail}`, { cause })
    this.name = 'IdleEdgeCompactionError'
  }
}

/**
 * Whether a compaction failure means the idle phase was already owned.
 *
 * The compaction seam reports a lost claim as `ManualCompactionError` with code
 * `busy`; other engines may instead throw the agent's own "already has active
 * work" error. Both are checked structurally because the plugin must not import
 * the compaction package at runtime.
 * @param error - thrown or rejected value.
 * @returns whether it is a claim failure rather than a compaction failure.
 */
export function isIdleClaimFailure(error: unknown): boolean {
  if (typeof error === 'object' && error !== null) {
    const code = 'code' in error ? error.code : undefined
    if (code === 'busy') return true
  }
  const message = error instanceof Error ? error.message : ''
  return /already has active work|requires an idle agent|already active|is disposed|inactive/u.test(message)
}

/**
 * Build the model-facing message for a lost idle phase.
 * @param source - entrance that asked for the compaction.
 * @param roleId - role being compacted.
 * @param childId - durable child session id.
 * @param cause - the claim failure.
 * @returns the explanation with a retry path.
 */
export function idleEdgeLostError(source: string, roleId: string, childId: string, cause: unknown): IdleEdgeLostError {
  const detail = cause instanceof Error ? cause.message : String(cause)
  return new IdleEdgeLostError(
    source,
    `child ${childId} of role "${roleId}" went idle, but the host already owned its idle phase (${detail}),`
    + ' so nothing was compacted. Try again; a retry wakes the child again',
    { cause },
  )
}

/**
 * Wait for the watched child's idle edge and compact it in that same window.
 *
 * @param options - watch source, compaction entry point, bound, and cancellation.
 * @returns the compaction result with the Agent that produced it.
 * @throws {IdleEdgeLostError} when the idle phase was claimed by someone else.
 * @throws {IdleEdgeTimeoutError} when no idle edge arrived inside the bound.
 * @throws {IdleEdgeCompactionError} when compaction itself failed.
 * @throws the caller's cancellation reason when `signal` aborts.
 */
export function compactOnIdleEdge<A>(options: IdleEdgeOptions<A>): Promise<IdleCompaction<A>> {
  const { roleId, childId, timeoutMs, signal } = options
  const source = options.source ?? 'compaction'
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
  return new Promise<IdleCompaction<A>>((resolve, reject) => {
    let settled = false
    let sawRunning = false
    let release = (): void => {}

    const onDeadline = (): void => {
      if (settled) return
      settled = true
      release()
      if (signal.aborted) {
        reject(signal.reason instanceof Error ? signal.reason : new Error(`${source}: cancelled`))
        return
      }
      reject(new IdleEdgeTimeoutError(source, roleId, childId, timeoutMs, sawRunning))
    }

    release = options.watch((transition) => {
      if (settled) return
      // Another child's turn says nothing about this one.
      if (transition.agentId !== childId) return
      if (transition.status !== 'idle') {
        sawRunning = true
        return
      }
      const agent = transition.agent
      // Claim the edge synchronously. Anything awaited before this point would hand the
      // idle phase to the host's settlement watcher, which is waiting on the same event.
      settled = true
      deadline.removeEventListener('abort', onDeadline)
      release()
      let pending: Promise<CompactionResult | null>
      try {
        pending = options.compact(agent)
      } catch (error) {
        reject(isIdleClaimFailure(error) ? idleEdgeLostError(source, roleId, childId, error) : new IdleEdgeCompactionError(source, roleId, childId, error))
        return
      }
      pending.then(
        result => resolve({ agent, result, sawRunning }),
        (error: unknown) => reject(
          isIdleClaimFailure(error) ? idleEdgeLostError(source, roleId, childId, error) : new IdleEdgeCompactionError(source, roleId, childId, error),
        ),
      )
    })

    if (settled) {
      // A source delivered the edge while subscribing, so this disposer arrived after the claim.
      release()
      return
    }
    if (deadline.aborted) {
      onDeadline()
      return
    }
    deadline.addEventListener('abort', onDeadline, { once: true })
  })
}
