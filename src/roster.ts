/**
 * Per-parent-session roster state: the seq fold of this plugin's records plus
 * the runtime counters and measurements that never enter the log.
 *
 * The fold is incremental (only events appended since the previous read are
 * consumed), and it is the only read path: no workspace file, no durable
 * snapshot. Runtime state — outstanding assignments, observed results, latest
 * measurement — is process-local by design; a reload loses counters but not
 * the roles or the bindings.
 *
 * @module dsh-enhanced-subagent/roster
 */

import { pluginRecordOf } from './session-api.ts'
import type { Session, SessionId, SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { Measurement } from './budget.ts'
import { RosterFold, ownRecordEntry } from './records.ts'
import type { RoleRecordData, SlotRecordData } from './records.ts'

/** Process-local state of one role binding. */
export interface SlotRuntime {
  /** Assignments dispatched whose result has not been observed yet. */
  pending: number
  /** Results observed for this binding since this process started. */
  results: number
  /** Latest measured next-request estimate of the child's context. */
  measurement: Measurement | undefined
  /**
   * Child-session `seq` that {@link measurement} was taken at, when it came from
   * the live estimate; a later event makes it stale and forces a re-measure.
   */
  measuredSeq: number | undefined
}

/** How many parent sessions keep folded state in memory at once. */
const MAX_CACHED_SESSIONS = 64

/**
 * Folded roster of one parent session.
 *
 * One instance follows one `Session` object; a resumed session is a new object
 * with the same id, and {@link attach} resets the fold for it rather than
 * reusing a watermark that belongs to the previous log.
 */
export class SessionRoster {
  /** Durable id of the parent session. */
  readonly sessionId: SessionId
  /** Last read/use time, for cache eviction. */
  lastUsed = 0

  private session: Session
  private readonly fold = new RosterFold()
  private readonly runtime = new Map<string, SlotRuntime>()
  private foldedTo = 0

  /**
   * @param session - live parent session whose log holds the records.
   */
  constructor(session: Session) {
    this.session = session
    this.sessionId = session.id
  }

  /** Bind this roster to the exact session object currently serving the id. */
  attach(session: Session): void {
    if (session === this.session) return
    this.session = session
    this.fold.clear()
    this.runtime.clear()
    this.foldedTo = 0
  }

  /** Fold events appended since the previous read. */
  refresh(): void {
    const end = this.session.seq
    if (Number(end) <= this.foldedTo) return
    const events = this.session.snapshotEvents(this.foldedTo as SessionLogOffset, end)
    for (const event of events) {
      const record = pluginRecordOf(event)
      if (record === undefined) continue
      const entry = ownRecordEntry(record)
      if (entry === undefined) continue
      this.fold.apply(entry)
    }
    this.foldedTo = Number(end)
    for (const roleId of [...this.runtime.keys()]) {
      if (!this.fold.snapshot().roles.has(roleId)) this.runtime.delete(roleId)
    }
  }

  /** Role ids in definition order. */
  roleIds(): string[] {
    return [...this.fold.snapshot().roles.keys()]
  }

  /**
   * Read one role definition.
   * @param roleId - role id.
   * @returns the definition, or `undefined` when this session has no such role.
   */
  role(roleId: string): RoleRecordData | undefined {
    return this.fold.snapshot().roles.get(roleId)
  }

  /** Every role definition in definition order. */
  roles(): RoleRecordData[] {
    return [...this.fold.snapshot().roles.values()]
  }

  /** Every slot binding in definition order. */
  slots(): SlotRecordData[] {
    return [...this.fold.snapshot().slots.values()]
  }

  /**
   * Read one slot binding.
   * @param roleId - role id.
   * @returns the binding, or `undefined` while the role has no child.
   */
  slot(roleId: string): SlotRecordData | undefined {
    return this.fold.snapshot().slots.get(roleId)
  }

  /** Whether this session defines at least one role. */
  hasRoles(): boolean {
    return this.fold.snapshot().roles.size > 0
  }

  /** Number of stored payloads the fold rejected. */
  get rejectedRecords(): number {
    return this.fold.rejected
  }

  /**
   * Read one slot's runtime state, creating an empty one on first use.
   * @param roleId - role id.
   * @returns mutable runtime state owned by this roster.
   */
  runtimeOf(roleId: string): SlotRuntime {
    const existing = this.runtime.get(roleId)
    if (existing !== undefined) return existing
    const created: SlotRuntime = { pending: 0, results: 0, measurement: undefined, measuredSeq: undefined }
    this.runtime.set(roleId, created)
    return created
  }

  /**
   * Record one assignment.
   * @param roleId - role that received the assignment.
   */
  noteDispatch(roleId: string): void {
    const runtime = this.runtimeOf(roleId)
    runtime.pending += 1
  }

  /**
   * Record one observed result and its measurement.
   * @param roleId - role whose child settled.
   * @param measurement - measurement taken at settle time, when any.
   */
  noteResult(roleId: string, measurement: Measurement | undefined): void {
    const runtime = this.runtimeOf(roleId)
    if (runtime.pending > 0) runtime.pending -= 1
    runtime.results += 1
    if (measurement !== undefined) this.setMeasurement(roleId, measurement)
  }

  /**
   * Replace the cached measurement of one slot.
   * @param roleId - role id.
   * @param measurement - latest measurement.
   */
  setMeasurement(roleId: string, measurement: Measurement): void {
    const runtime = this.runtimeOf(roleId)
    runtime.measurement = measurement
    runtime.measuredSeq = undefined
  }

  /**
   * Record one measurement taken from the live child at a known log position.
   * @param roleId - role id.
   * @param measurement - measurement of the child's next request.
   * @param seq - child session seq the measurement reflects.
   */
  rememberMeasurement(roleId: string, measurement: Measurement, seq: number): void {
    const runtime = this.runtimeOf(roleId)
    runtime.measurement = measurement
    runtime.measuredSeq = seq
  }

  /**
   * Read the measurement when it was taken at exactly this log position.
   * @param roleId - role id.
   * @param seq - current child session seq.
   * @returns the cached measurement, or `undefined` when it is stale or absent.
   */
  cachedMeasurement(roleId: string, seq: number): Measurement | undefined {
    const runtime = this.runtimeOf(roleId)
    return runtime.measuredSeq === seq ? runtime.measurement : undefined
  }

  /**
   * Read the latest measurement recorded for one slot.
   *
   * Only measurements taken in this process are reported: the numbers persisted
   * with the binding came from an earlier release and a different caliber, so
   * mixing them in would silently change what a band means. A slot without a
   * fresh measurement reports `unknown` until it is measured again.
   * @param roleId - role id.
   * @returns the latest measurement, or an empty one.
   */
  measurementOf(roleId: string): Measurement {
    return this.runtimeOf(roleId).measurement ?? {}
  }

  /**
   * Record that the fold no longer contains one role.
   * @param roleId - removed role id.
   */
  forget(roleId: string): void {
    this.runtime.delete(roleId)
  }
}

/**
 * Bounded cache of rosters, one per parent session.
 *
 * Sessions are independent: a child's roster is simply empty, so a session
 * without roles costs one empty fold and then nothing.
 */
export class RosterStore {
  private readonly rosters = new Map<string, SessionRoster>()
  private clock = 0

  /**
   * Read or create the roster of one session and fold its new events.
   * @param session - exact live session owned by the calling agent.
   * @returns the refreshed roster.
   */
  stateOf(session: Session): SessionRoster {
    this.clock += 1
    const key = String(session.id)
    let roster = this.rosters.get(key)
    if (roster === undefined) {
      roster = new SessionRoster(session)
      this.rosters.set(key, roster)
      this.evict()
    } else {
      roster.attach(session)
    }
    roster.lastUsed = this.clock
    roster.refresh()
    return roster
  }

  /**
   * Read an already-known roster without creating one.
   * @param sessionId - parent session id.
   * @returns the roster, or `undefined` when this process has none for it.
   */
  peek(sessionId: SessionId): SessionRoster | undefined {
    return this.rosters.get(String(sessionId))
  }

  /** Every cached roster, most recently used last. */
  cached(): SessionRoster[] {
    return [...this.rosters.values()]
  }

  /** Drop the least recently used rosters above the cache bound. */
  private evict(): void {
    if (this.rosters.size <= MAX_CACHED_SESSIONS) return
    const oldest = [...this.rosters.entries()].sort((left, right) => left[1].lastUsed - right[1].lastUsed)
    for (const [key] of oldest.slice(0, this.rosters.size - MAX_CACHED_SESSIONS)) this.rosters.delete(key)
  }
}
