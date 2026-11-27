/**
 * One polling read of a session's roles, shared by the panel and the chip.
 *
 * The panel cannot derive a role table from the session log: occupancy is a
 * runtime measurement, and the host owns it. This store therefore reads the
 * plugin's own HTTP route — the same views `role_list` reports — and hands both
 * client surfaces one snapshot, so the chip's count and the panel's rows can
 * never disagree.
 *
 * Reading is opt-in and reference-counted: nothing polls until something
 * subscribes, the first subscriber starts one immediate read followed by a
 * 1.5s interval, and the last one to leave stops the timer. The snapshot is
 * kept afterwards, because `getSnapshot` has to return a stable reference
 * between changes and a remount reads the last known table before the next
 * read lands.
 *
 * A failed read is a state, not an absence: the snapshot keeps the last table
 * and gains `status: 'error'` with the message, so the panel can say the host
 * refused or the network failed while still showing what it last knew. The chip
 * treats a failed read as "nothing to show" and stays out of the header.
 */
import { readRoleList, readRoleOptions, type RoleEntry, type RoleOptions } from './panel-model.ts'

/**
 * The host path this store reads and writes.
 *
 * Spelled again rather than imported from `src/routes.ts`: the client half
 * imports nothing from the host half at runtime, and pulling that module in
 * would drag the whole host graph into the browser bundle. `test/panel-model.test.ts`
 * reconciles the two spellings.
 */
export const ROLES_PATH = '/dsh-enhanced-subagent/roles'

/**
 * The host path the panel reads the host's catalogues from.
 *
 * A second prefix on the host side, never `/roles/options`: everything below
 * `/roles/` is a write action. Reconciled against `src/routes.ts` by the same
 * test that checks {@link ROLES_PATH}.
 */
export const OPTIONS_PATH = '/dsh-enhanced-subagent/options'


/** How often an open panel re-reads the role table. */
export const POLL_INTERVAL_MS = 1500

/** Where one session's role table stands. */
export type RolesStatus = 'idle' | 'loading' | 'ready' | 'error'

/** Everything the two surfaces render from. */
export interface RolesSnapshot {
  /** Session the table belongs to. */
  readonly sessionId: string
  /** State of the latest read. */
  readonly status: RolesStatus
  /** Last table the host reported; empty before the first successful read. */
  readonly roles: readonly RoleEntry[]
  /** Why the latest read failed, when it did. */
  readonly error?: string
  /** Clock time of the last successful read. */
  readonly readAt?: number
}

/** One session's reading state. */
interface Entry {
  /** Reference-stable until something changes. */
  snapshot: RolesSnapshot
  /** Everyone currently watching this session. */
  listeners: Set<() => void>
  /** The poll timer, while at least one listener remains. */
  timer: ReturnType<typeof setInterval> | undefined
  /** Whether a request is already out, so a poll tick cannot pile up behind it. */
  inFlight: boolean
}

/** Sessions watched at least once during this page's life. */
const entries = new Map<string, Entry>()

/** The state a session has before anything is read. */
function initial(sessionId: string): RolesSnapshot {
  return { sessionId, status: 'idle', roles: [] }
}

/** The entry for one session, created on first use. */
function entryOf(sessionId: string): Entry {
  const existing = entries.get(sessionId)
  if (existing !== undefined) return existing
  const created: Entry = { snapshot: initial(sessionId), listeners: new Set(), timer: undefined, inFlight: false }
  entries.set(sessionId, created)
  return created
}

/**
 * Replace one session's snapshot and wake its listeners.
 *
 * The snapshot object only changes when its content does, which is what keeps
 * `getSnapshot` a legal `useSyncExternalStore` source.
 * @param entry - the session's state.
 * @param next - the state after this change.
 */
function publish(entry: Entry, next: RolesSnapshot): void {
  entry.snapshot = next
  for (const listener of [...entry.listeners]) listener()
}

/** The message a refused or failed read carries. */
function messageOf(value: unknown, fallback: string): string {
  if (typeof value === 'object' && value !== null && 'error' in value) {
    const error = (value as { error?: unknown }).error
    if (typeof error === 'string' && error !== '') return error
  }
  return fallback
}

/**
 * Read one session's roles once.
 *
 * A request already in flight absorbs this one: the caller wants the newest
 * table, and the outstanding request will produce it.
 * @param sessionId - the session whose table is read.
 * @returns a promise resolving once the read settled.
 */
async function load(sessionId: string): Promise<void> {
  const entry = entryOf(sessionId)
  if (entry.inFlight) return
  entry.inFlight = true
  if (entry.snapshot.status === 'idle') publish(entry, { ...entry.snapshot, status: 'loading' })
  try {
    const response = await fetch(`${ROLES_PATH}?session=${encodeURIComponent(sessionId)}`, {
      headers: { Accept: 'application/json' },
      // A polled read must never be the previous answer.
      cache: 'no-store',
    })
    const payload: unknown = await response.json().catch(() => undefined)
    if (!response.ok) {
      throw new Error(messageOf(payload, `${response.status} ${response.statusText}`))
    }
    const roles = readRoleList(payload)
    publish(entry, { sessionId, status: 'ready', roles, readAt: Date.now() })
  } catch (error) {
    publish(entry, {
      ...entry.snapshot,
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
    })
  } finally {
    entry.inFlight = false
  }
}

/**
 * The current snapshot of one session's role table.
 * @param sessionId - the session to read.
 * @returns a reference-stable snapshot until the table or its state changes.
 */
export function getSnapshot(sessionId: string): RolesSnapshot {
  return entryOf(sessionId).snapshot
}

/**
 * Watch one session's role table.
 *
 * The first subscriber starts the poll; the last one to leave stops it. The
 * returned disposer is idempotent.
 * @param sessionId - the session to watch.
 * @param listener - called synchronously after every snapshot change.
 * @returns the unsubscribe function.
 */
export function subscribe(sessionId: string, listener: () => void): () => void {
  const entry = entryOf(sessionId)
  entry.listeners.add(listener)
  if (entry.listeners.size === 1) {
    // Show the reader that a read is coming instead of an empty table.
    void load(sessionId)
    entry.timer = setInterval(() => { void load(sessionId) }, POLL_INTERVAL_MS)
  }
  return () => {
    if (!entry.listeners.delete(listener)) return
    if (entry.listeners.size > 0) return
    if (entry.timer !== undefined) clearInterval(entry.timer)
    entry.timer = undefined
  }
}

/**
 * Read the table again now, whether or not anyone is watching.
 *
 * Every write goes through this so a change is visible in the same interaction
 * that made it, instead of up to one poll interval later.
 * @param sessionId - the session to re-read.
 * @returns a promise resolving once the read settled.
 */
export function refresh(sessionId: string): Promise<void> {
  return load(sessionId)
}

/**
 * The catalogues one session's panel has already read.
 *
 * Keyed by session and holding the promise, so two rows expanded in a row share
 * one request. The catalogues do not change while a page lives (they are the
 * deployment's declarations), which is why nothing re-reads them after a write.
 */
const optionReads = new Map<string, Promise<RoleOptions>>()

/**
 * Read the host's model and preset catalogues, once per session.
 *
 * A failure is not cached: the field falls back to its text control for now,
 * and expanding a row again asks once more. Nothing here throws, because the
 * panel must stay usable when a catalogue is not.
 * @param sessionId - the session whose panel is asking.
 * @returns whichever catalogues the host could report.
 */
export function loadOptions(sessionId: string): Promise<RoleOptions> {
  const existing = optionReads.get(sessionId)
  if (existing !== undefined) return existing
  const read = (async (): Promise<RoleOptions> => {
    try {
      const response = await fetch(`${OPTIONS_PATH}?session=${encodeURIComponent(sessionId)}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      })
      const payload: unknown = await response.json().catch(() => undefined)
      if (!response.ok) throw new Error(messageOf(payload, `${response.status} ${response.statusText}`))
      return readRoleOptions(payload)
    } catch {
      // Forget the attempt so the next expansion can retry, and answer "no
      // list" so the field keeps the control that always works.
      optionReads.delete(sessionId)
      return {}
    }
  })()
  optionReads.set(sessionId, read)
  return read
}

/** The write actions the route accepts. */
export type RoleAction = 'update' | 'compact' | 'delete'

/**
 * Send one write and report a refusal.
 *
 * The body is built by the caller from the same field names the tools use; the
 * host validates it against the one reader the tools share, so a value the
 * panel can send is a value `role_create` would have accepted.
 * @param action - the route action to call.
 * @param body - the JSON body, including `session` and `roleId`.
 * @returns a promise resolving to the host's answer.
 * @throws {Error} with the host's message when it refuses.
 */
export async function sendAction(action: RoleAction, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(`${ROLES_PATH}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  const payload: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    throw new Error(messageOf(payload, `${response.status} ${response.statusText}`))
  }
  if (typeof payload === 'object' && payload !== null && (payload as { ok?: unknown }).ok !== true) {
    throw new Error(messageOf(payload, 'the host did not accept that change'))
  }
  return typeof payload === 'object' && payload !== null ? payload as Record<string, unknown> : {}
}
