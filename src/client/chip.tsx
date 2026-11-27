/**
 * The conversation header's role chip.
 *
 * It answers one question before a click: does this conversation have roles,
 * and how close is the worst of them to its budget? The number and the band
 * come from the same store the role panel reads, so the chip and the panel
 * cannot disagree — and the band's colour is the one band dot the panel uses.
 *
 * A conversation without roles renders nothing at all, which is why the header
 * looks untouched in every session that never used the plugin. A read that has
 * not landed yet, or one the host refused, also renders nothing: an empty
 * header is honest, an error chip is not what a header is for (the panel is
 * where that failure is explained).
 */
import type { ReactElement } from 'react'
import type { CSSProperties } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: the harness declares `sessionId` on a session slot's standard
// props, in a package this plugin does not install (see the module itself).
import type {} from './standard-props.ts'
import type { EnhancedSubagentKey } from './locales.ts'
import { bandTone, chipKey, worstBand } from './panel-model.ts'
import { useRolesSnapshot } from './use-roles.ts'

/** Injected face bound in the plugin's apply closure. */
export interface RolesChipInjected {
  /** Copy for this namespace. */
  readonly t: (key: EnhancedSubagentKey) => string
  /** Open this session's role panel in the right Sidebar's tab system. */
  readonly openTab: (sessionId: SessionId) => void
}

/** Full props of the header chip. */
export type RolesChipProps = PropsRuntime<'conversation.session.header.actions'> & RolesChipInjected

/** The chip's materials: the compact button the header's other actions use. */
const styles: Readonly<Record<string, CSSProperties>> = {
  chip: {
    display: 'inline-flex', gap: '5px', alignItems: 'center',
    border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-md)',
    background: 'var(--dsw-alias-bg-layer-3)', padding: '2px 8px', font: 'inherit',
    fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer',
  },
  dot: { display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', flex: '0 0 auto' },
  band: { color: 'var(--dsw-alias-label-tertiary)' },
}

/**
 * The session-header role chip.
 * @param props - the slot's standard session props plus the bound copy and navigation.
 * @returns the chip, or `null` when this conversation has no roles to report.
 */
export function RolesChip({ sessionId, t, openTab }: RolesChipProps): ReactElement | null {
  const snapshot = useRolesSnapshot(sessionId, true)
  if (snapshot.roles.length === 0) return null
  const band = worstBand(snapshot.roles)
  const tone = bandTone(band)
  const count = snapshot.roles.length
  return (
    <button
      type="button"
      style={styles.chip}
      aria-label={t('chipAria')
        .replace('{count}', String(count))
        .replace('{band}', t(tone.labelKey))}
      onClick={() => { openTab(sessionId) }}
    >
      <span style={{ ...styles.dot, background: tone.color }} aria-hidden="true" />
      <span>{t(chipKey(count)).replace('{count}', String(count))}</span>
      <span style={styles.band}>{t(tone.labelKey)}</span>
    </button>
  )
}
