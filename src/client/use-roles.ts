/**
 * The one subscription both client surfaces share.
 *
 * The panel and the chip read the same store, so they also leave it the same
 * way: a `useSyncExternalStore` binding over `roles-store.ts`, with an
 * `enabled` flag so a mounted-but-hidden panel (the tab type keeps its body
 * mounted) does not keep a poll alive on its own. The chip is always enabled:
 * it has to know the role count to decide whether it renders at all.
 *
 * The snapshot the store returns is reference-stable between changes, which is
 * what lets the two surfaces re-render on a new reading and stay still
 * otherwise.
 */
import { useCallback, useSyncExternalStore } from 'react'
import type { RolesSnapshot } from './roles-store.ts'
import { getSnapshot, subscribe } from './roles-store.ts'

/**
 * Watch one session's role table.
 * @param sessionId - the session whose table is shown.
 * @param enabled - whether this reader needs the table kept fresh right now.
 * @returns the latest snapshot.
 */
export function useRolesSnapshot(sessionId: string, enabled: boolean): RolesSnapshot {
  const bind = useCallback(
    (listener: () => void) => enabled ? subscribe(sessionId, listener) : () => {},
    [sessionId, enabled],
  )
  return useSyncExternalStore(bind, () => getSnapshot(sessionId))
}
