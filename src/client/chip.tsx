/**
 * The conversation header's role chip.
 *
 * It answers one question before a click: does this conversation have roles,
 * and is there anything about them that changes what I do next? The count comes
 * from the same store the role panel reads, so the chip and the panel cannot
 * disagree about it.
 *
 * What it deliberately does not do is name a state. The header is a row of
 * text actions — the host's own subagent count sits in the same row — and a
 * bordered pill with a status word in it was the one control there that spoke
 * another vocabulary. So the chip reports a number and, when the session is not
 * calm, one glyph: a red dot for "over budget" (which outranks everything,
 * because it changes whether the next assignment is accepted) and a spinner for
 * "something is running". The sentence behind the glyph is the accessible name
 * and the tooltip, exactly where the host puts its own state words.
 *
 * A conversation without roles renders nothing at all, which is why the header
 * looks untouched in every session that never used the plugin. A read that has
 * not landed yet, or one the host refused, also renders nothing: an empty
 * header is honest, an error chip is not what a header is for (the panel is
 * where that failure is explained).
 */
import { useState, type CSSProperties, type ReactElement } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: the harness declares `sessionId` on a session slot's standard
// props, in a package this plugin does not install (see the module itself).
import type {} from './standard-props.ts'
import type { EnhancedSubagentKey } from './locales.ts'
import { activityOf, bandOf, chipAriaKey, chipKey, chipState } from './panel-model.ts'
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

/**
 * The chip's materials: the same text action the header's other counts use.
 *
 * No border and no fill, 12px/18px, 28px tall — the host's subagent count in
 * this row sets that bar. Colour and background are inline state, because a
 * bundle with no stylesheet has no `:hover` (see the component below).
 */
const styles: Readonly<Record<string, CSSProperties>> = {
  chip: {
    display: 'inline-flex', gap: '5px', alignItems: 'center', boxSizing: 'border-box',
    minHeight: '28px', maxWidth: '100%', minWidth: 0,
    border: 0, borderRadius: 'var(--dsw-radius-md)', background: 'transparent',
    padding: '3px 6px', font: 'inherit', fontSize: '12px', lineHeight: '1.5',
    cursor: 'pointer',
  },
  label: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  over: {
    display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%',
    background: 'var(--dsw-alias-state-error-primary)', flex: '0 0 auto',
  },
  running: { display: 'inline-block', flex: '0 0 auto', color: 'var(--dsw-alias-label-secondary)' },
}

/** Whether this page asks for reduced motion, when it can be asked at all. */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/**
 * The "something is running" glyph: a 12px arc, turning unless the page asked
 * for less motion.
 *
 * SMIL rather than a CSS animation because the bundle ships no stylesheet, so
 * there is nowhere to declare `@keyframes`. The arc alone still reads as a
 * spinner's track-to-head shape when motion is off, which is why the static
 * fallback is this glyph and not nothing.
 * @param props.motion - whether to animate.
 * @returns the glyph.
 */
function RunningGlyph({ motion }: { readonly motion: boolean }): ReactElement {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={styles.running}
    >
      <g>
        {motion
          ? (
            <animateTransform
              attributeName="transform"
              type="rotate"
              from="0 12 12"
              to="360 12 12"
              dur="1s"
              repeatCount="indefinite"
            />
          )
          : null}
        <path
          d="M 12 3 A 9 9 0 0 1 21 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}

/**
 * The session-header role chip.
 * @param props - the slot's standard session props plus the bound copy and navigation.
 * @returns the chip, or `null` when this conversation has no roles to report.
 */
export function RolesChip({ sessionId, t, openTab }: RolesChipProps): ReactElement | null {
  const snapshot = useRolesSnapshot(sessionId, true)
  // Inline styles have no `:hover` and no `:focus-visible`, so the two states a
  // stylesheet would express are two pieces of state here. The host's own chip
  // lifts its ink on both, and fills the background on hover.
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const state = chipState(snapshot.roles)
  if (state === null) return null
  const roles = snapshot.roles
  const count = roles.length
  const running = roles.filter(role => activityOf(role) === 'running').length
  const over = roles.filter(role => bandOf(role) === 'over').length
  // One sentence, used as both the accessible name and the tooltip: the words a
  // glyph would otherwise make a reader invent.
  const sentence = t(chipAriaKey(state))
    .replace('{count}', String(count))
    .replace('{running}', String(running))
    .replace('{over}', String(over))
  const lit = hovered || focused
  return (
    <button
      type="button"
      style={{
        ...styles.chip,
        color: lit ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-tertiary)',
        background: hovered ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent',
      }}
      title={sentence}
      aria-label={sentence}
      onPointerEnter={() => { setHovered(true) }}
      onPointerLeave={() => { setHovered(false) }}
      onFocus={() => { setFocused(true) }}
      onBlur={() => { setFocused(false) }}
      onClick={() => { openTab(sessionId) }}
    >
      {state === 'over'
        ? <span style={styles.over} aria-hidden="true" />
        : state === 'running'
          ? <RunningGlyph motion={!prefersReducedMotion()} />
          : null}
      <span style={styles.label}>{t(chipKey(count)).replace('{count}', String(count))}</span>
    </button>
  )
}
