/**
 * The session-scope standard props, as the harness declares them.
 *
 * A session-scope Slot component receives the current session's identity as the
 * standard prop `sessionId` (with `useSession`, `useProjection`, and `useAccess`
 * beside it). That merge belongs to `@deepseek-ai/dsh-client-ui-session`, which
 * the harness's own UI packages depend on but this plugin does not: without it
 * this program would see an empty standard kit, and a header entry — whose only
 * owner props are a `children?: never` marker — would have no way to name the
 * session it was rendered for.
 *
 * So the one member this plugin reads is declared here, type-only, with the
 * same branded `SessionId` the harness uses. It is a statement of an existing
 * runtime fact rather than an invention: `packages/client/ui-jobs`' header
 * action, for instance, destructures `sessionId` from exactly these props. If
 * this package ever gains `@deepseek-ai/dsh-client-ui-session` as a dev
 * dependency, the two declarations are identical and merge.
 */
import type { SessionId } from '@deepseek-ai/dsh-session/types'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SessionStandardProps {
    /** Current Session identity. */
    sessionId: SessionId
  }
}
