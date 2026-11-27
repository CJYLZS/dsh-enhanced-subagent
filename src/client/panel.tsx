/**
 * The 角色 tab of the right Sidebar.
 *
 * One 40px row per role the conversation defines, and one expanded row to see
 * and edit a role's own settings. The panel never dispatches work: delegating
 * stays with the model, so a person and the model cannot both push assignments
 * at one child.
 *
 * The row is deliberately small. It answers three questions — who, is it
 * working, how full is it — with a disclosure arrow, a glyph, a name, and a
 * percentage. Everything else (the description, the child session, the result
 * count, the actions) waits behind the expansion, because a list of four roles
 * has to fit on one screen and a reader should not have to learn a state
 * machine to skim it.
 *
 * Every value the settings fields accept comes from a control: the model and
 * the preset are lists the host reports, the budget is a choice of form plus one
 * number, and the depth cap is a small integer. A role's own value is the only
 * text a person can still type — the persona (and, on a deployment with no
 * catalogues, the model and preset routes, which is where the fallback says so).
 *
 * Numbers come from the host's own view (`role_list`'s), through the shared
 * store the header chip also reads, so the two surfaces never show two
 * readings. A write goes to the route, and the table is re-read in the same
 * interaction that wrote it rather than up to one poll later.
 *
 * Which activity a role is in, what a usage reading says on a row, how the
 * budget is edited and how a catalogue becomes choices are decided in
 * `panel-model.ts`; this file only turns those answers into controls. That split
 * is why the tests can reach the decisions without a React renderer.
 */
import { useEffect, useState, type CSSProperties, type ReactElement } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
// Type-only: the harness declares `sessionId` on a session slot's standard
// props, in a package this plugin does not install (see the module itself).
import type {} from './standard-props.ts'
import type { EnhancedSubagentKey } from './locales.ts'
import {
  ROLE_FIELD_COPY,
  UNKNOWN_VALUE,
  activityLabelKey,
  activityOf,
  bandOf,
  budgetFormsClash,
  budgetPatchOf,
  budgetModeOf,
  canCompact,
  compactWakesChild,
  deleteOffersStop,
  fieldSource,
  fieldSourceKey,
  fieldText,
  modelChoices,
  patchKeyOf,
  percentTextOf,
  presetChoices,
  readFieldInput,
  resultsKey,
  resultsOf,
  rowUsage,
  shortId,
  usageLabel,
  type BudgetMode,
  type Choice,
  type FieldInput,
  type RoleEntry,
  type RoleField,
  type RoleOptions,
} from './panel-model.ts'
import { loadOptions, refresh, sendAction } from './roles-store.ts'
import { useRolesSnapshot } from './use-roles.ts'

/** Injected face bound in the plugin's apply closure. */
export interface RolesPanelInjected {
  /** Copy for this namespace. */
  readonly t: (key: EnhancedSubagentKey) => string
}

/** Full props of the role panel body. */
export type RolesPanelProps = PropsRuntime<'sidebar.right.pane.tab'> & RolesPanelInjected

/** What the panel is asking the user to confirm before it writes. */
interface Confirmation {
  /** Role the confirmation belongs to. */
  readonly roleId: string
  /** Which write waits for it. */
  readonly kind: 'compact' | 'delete'
  /** Whether deleting also stops a running child. */
  readonly stop: boolean
}

/**
 * The materials this panel draws with.
 *
 * A row is a line, not a card: no border, 40px, a hover wash and `radius-md`.
 * The only rule left in the panel separates the expanded editor from the row it
 * belongs to.
 */
const styles: Readonly<Record<string, CSSProperties>> = {
  page: { display: 'flex', flexDirection: 'column', gap: '4px', padding: '12px', minWidth: 0 },
  intro: { margin: 0, fontSize: '12px', lineHeight: 1.6, color: 'var(--dsw-alias-label-tertiary)' },
  list: { display: 'flex', flexDirection: 'column', margin: 0, padding: 0, listStyle: 'none' },
  row: {
    display: 'flex', alignItems: 'center', gap: '8px', boxSizing: 'border-box', width: '100%',
    minHeight: '40px', padding: '4px 6px', border: 0, borderRadius: 'var(--dsw-radius-md)',
    background: 'transparent', font: 'inherit', textAlign: 'left',
    color: 'var(--dsw-alias-label-primary)', cursor: 'pointer',
  },
  chevron: { flex: '0 0 auto', fontSize: '10px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  glyph: {
    display: 'inline-flex', flex: '0 0 auto', alignItems: 'center', justifyContent: 'center',
    width: '14px', height: '14px',
  },
  dot: { display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%' },
  hollow: {
    display: 'inline-block', boxSizing: 'border-box', width: '6px', height: '6px',
    borderRadius: '50%', border: '0.5px solid var(--dsw-alias-border-l4)',
  },
  spinning: { display: 'inline-block', color: 'var(--dsw-alias-label-secondary)' },
  name: {
    flex: '1 1 auto', minWidth: 0, fontSize: '13px', fontWeight: 500, lineHeight: 1.5,
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
  },
  usage: {
    flex: '0 0 auto', fontSize: '12px', lineHeight: 1.5, textAlign: 'right', whiteSpace: 'nowrap',
    color: 'var(--dsw-alias-label-tertiary)', fontVariantNumeric: 'tabular-nums',
  },
  rowAction: {
    flex: '0 0 auto', border: 0, background: 'none', padding: 0, font: 'inherit',
    fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer',
  },
  detail: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '2px 6px 12px 28px' },
  description: {
    margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)',
    overflowWrap: 'anywhere',
  },
  fact: {
    display: 'flex', flexWrap: 'wrap', gap: '2px 6px', margin: 0, fontSize: '12px', lineHeight: 1.5,
    color: 'var(--dsw-alias-label-tertiary)', fontVariantNumeric: 'tabular-nums',
  },
  separator: { color: 'var(--dsw-alias-label-tertiary)' },
  over: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-state-error-primary)' },
  actions: { display: 'flex', gap: '12px', alignItems: 'center', justifyContent: 'flex-end' },
  action: {
    border: 0, background: 'none', padding: 0, font: 'inherit', fontSize: '12px', lineHeight: 1.5,
    color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer',
  },
  danger: {
    border: 0, background: 'none', padding: 0, font: 'inherit', fontSize: '12px', lineHeight: 1.5,
    color: 'var(--dsw-alias-state-error-primary)', cursor: 'pointer',
  },
  editor: {
    display: 'flex', flexDirection: 'column', gap: '10px',
    borderTop: '0.5px solid var(--dsw-alias-border-l2)', paddingTop: '10px',
  },
  editorHint: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  field: { display: 'flex', flexDirection: 'column', gap: '3px' },
  fieldHead: { display: 'flex', gap: '8px', alignItems: 'baseline', justifyContent: 'space-between' },
  fieldLabel: { fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)' },
  fieldMeta: { display: 'inline-flex', gap: '8px', alignItems: 'baseline', flex: '0 0 auto' },
  inherited: { fontSize: '11px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  overridden: { fontSize: '11px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
  reset: {
    border: 0, background: 'none', padding: 0, font: 'inherit', fontSize: '11px', lineHeight: 1.5,
    color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer', textDecoration: 'underline',
  },
  input: {
    boxSizing: 'border-box', width: '100%', padding: '6px 10px', font: 'inherit', fontSize: '12px',
    lineHeight: 1.5, border: '0.5px solid var(--dsw-alias-border-l4)', borderRadius: 'var(--dsw-radius-md)',
    background: 'var(--dsw-alias-bg-layer-3)', color: 'var(--dsw-alias-label-primary)',
  },
  numberRow: { display: 'flex', gap: '6px', alignItems: 'center' },
  suffix: { fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  choices: { display: 'flex', flexDirection: 'column', gap: '2px' },
  choice: {
    display: 'flex', gap: '6px', alignItems: 'center', fontSize: '12px', lineHeight: 1.5,
    color: 'var(--dsw-alias-label-primary)',
  },
  hint: { margin: 0, fontSize: '11px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  note: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
  confirm: {
    display: 'flex', flexDirection: 'column', gap: '6px', borderRadius: 'var(--dsw-radius-md)',
    border: '0.5px solid var(--dsw-alias-border-l2)', padding: '8px 10px',
  },
  confirmText: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
  confirmActions: { display: 'flex', gap: '12px', alignItems: 'center' },
  check: {
    display: 'flex', gap: '6px', alignItems: 'center', fontSize: '12px', lineHeight: 1.5,
    color: 'var(--dsw-alias-label-primary)',
  },
  failed: {
    margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-state-error-primary)',
    overflowWrap: 'anywhere',
  },
}

/** One glyph size for every state the row can be in. */
const GLYPH_SIZE = 12

/**
 * The row's activity glyph: a spinner while the child is inside a turn, a
 * filled dot for a resident-but-idle child, and a hollow dot when there is no
 * live agent at all.
 *
 * The three shapes are the host's own vocabulary (`StateDot`'s ongoing/idle
 * states, plus the hollow variant this plugin needs for "no child right now").
 * The words behind them live in the row's accessible name.
 * @param props.activity - what the role is doing.
 * @param props.motion - whether the page allows the spinner to turn.
 * @returns the glyph.
 */
function ActivityGlyph({ activity, motion }: {
  readonly activity: ReturnType<typeof activityOf>
  readonly motion: boolean
}): ReactElement {
  if (activity === 'dormant') return <span style={styles.hollow} aria-hidden="true" />
  if (activity === 'idle') {
    return <span style={{ ...styles.dot, background: 'var(--dsw-alias-label-tertiary)' }} aria-hidden="true" />
  }
  return (
    <svg
      width={GLYPH_SIZE}
      height={GLYPH_SIZE}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={styles.spinning}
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
        <path d="M 12 3 A 9 9 0 0 1 21 12" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </g>
    </svg>
  )
}

/** Whether this page asks for reduced motion, when it can be asked at all. */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/**
 * The label row of one field: its name, whether it is overridden, and the way
 * back to the default.
 *
 * The reset button only exists while there is something to reset, which is what
 * makes "leave it empty to inherit" a rule a person never has to remember.
 */
function FieldHead(props: {
  readonly t: (key: EnhancedSubagentKey) => string
  readonly label: EnhancedSubagentKey
  readonly source: 'inherited' | 'overridden'
  readonly busy: boolean
  readonly onReset: () => void
}): ReactElement {
  const { t, label, source, busy, onReset } = props
  return (
    <div style={styles.fieldHead}>
      <span style={styles.fieldLabel}>{t(label)}</span>
      <span style={styles.fieldMeta}>
        <span style={source === 'overridden' ? styles.overridden : styles.inherited}>
          {t(fieldSourceKey(source))}
        </span>
        {source === 'overridden'
          ? (
            <button type="button" style={styles.reset} disabled={busy} onClick={onReset}>
              {t('roleReset')}
            </button>
          )
          : null}
      </span>
    </div>
  )
}

/** The hint and the validation line under one control. */
function FieldFoot(props: {
  readonly t: (key: EnhancedSubagentKey) => string
  readonly hint?: EnhancedSubagentKey | undefined
  readonly invalid: boolean
  readonly note?: string | undefined
}): ReactElement | null {
  const { t, hint, invalid, note } = props
  if (hint === undefined && !invalid && note === undefined) return null
  return (
    <>
      {hint === undefined ? null : <span style={styles.hint}>{t(hint)}</span>}
      {note === undefined ? null : <span style={styles.hint}>{note}</span>}
      {invalid ? <span style={styles.failed}>{t('roleInvalidValue')}</span> : null}
    </>
  )
}

/**
 * One free-text field: the persona, the depth cap, and the model/preset routes
 * on a deployment that serves no catalogue for them.
 *
 * The draft is local so a half-typed number is not a write; the host stays the
 * source of truth, so a re-read that returns a different value replaces it.
 */
function TextField(props: {
  readonly t: (key: EnhancedSubagentKey) => string
  readonly role: RoleEntry
  readonly field: RoleField
  readonly busy: boolean
  readonly multiline: boolean
  readonly stored: string
  readonly note?: string | undefined
  readonly onCommit: (input: FieldInput) => void
}): ReactElement {
  const { t, role, field, busy, multiline, stored, note, onCommit } = props
  const copy = ROLE_FIELD_COPY[field]
  const [draft, setDraft] = useState(stored)
  const [invalid, setInvalid] = useState(false)
  // The text this control already submitted. Enter commits and then disables the
  // input while the write settles, and a disabled input loses focus — so the blur
  // commits again, and with the re-read still in flight the second commit sees the
  // old `stored` and would write the same value a second time.
  const [sent, setSent] = useState<string | undefined>(undefined)
  useEffect(() => {
    setDraft(stored)
    setInvalid(false)
    setSent(undefined)
  }, [stored])
  const source = fieldSource(role, field)

  /** Write the draft, or report that this field cannot hold it. */
  const commit = (): void => {
    if (sent === draft) return
    if (draft === stored) {
      setInvalid(false)
      return
    }
    const input = readFieldInput(field, draft)
    if (input.kind === 'invalid') {
      setInvalid(true)
      return
    }
    setInvalid(false)
    setSent(draft)
    onCommit(input)
  }

  const control = multiline
    ? (
      <textarea
        style={styles.input}
        aria-label={t(copy.label)}
        rows={3}
        disabled={busy}
        value={draft}
        onChange={(event) => { setDraft(event.target.value) }}
        onBlur={commit}
      />
    )
    : (
      <input
        style={styles.input}
        aria-label={t(copy.label)}
        type="text"
        inputMode={field === 'model' || field === 'preset' || field === 'persona' ? undefined : 'numeric'}
        disabled={busy}
        value={draft}
        onChange={(event) => { setDraft(event.target.value) }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          }
        }}
      />
    )

  return (
    <div style={styles.field}>
      <FieldHead
        t={t}
        label={copy.label}
        source={source}
        busy={busy}
        onReset={() => { onCommit({ kind: 'clear' }) }}
      />
      {control}
      <FieldFoot t={t} hint={copy.hint} invalid={invalid} note={note} />
    </div>
  )
}

/**
 * The choices one `<select>` shows, grouped when the catalogue said how.
 *
 * A native select is the host's own control for a finite list (the settings
 * form reaches for one whenever a field has choices), and an `<optgroup>` is
 * how it shows two providers' models without inventing a second column.
 * @param props.t - copy for this namespace.
 * @param props.label - the control's accessible name.
 * @param props.value - the current value, or `''` for "follow the default".
 * @param props.choices - every choice, in catalogue order.
 * @param props.busy - whether a write is in flight.
 * @param props.onPick - called with the chosen value; `''` means clear.
 * @returns the select.
 */
function ChoiceSelect(props: {
  readonly t: (key: EnhancedSubagentKey) => string
  readonly label: EnhancedSubagentKey
  readonly value: string
  readonly choices: readonly Choice[]
  readonly busy: boolean
  readonly onPick: (value: string) => void
}): ReactElement {
  const { t, label, value, choices, busy, onPick } = props
  /** Choices in group order, with the ungrouped ones first. */
  const grouped: { group: string | undefined; options: Choice[] }[] = []
  for (const choice of choices) {
    const last = grouped.find(entry => entry.group === choice.group)
    if (last === undefined) grouped.push({ group: choice.group, options: [choice] })
    else last.options.push(choice)
  }
  return (
    <select
      style={styles.input}
      aria-label={t(label)}
      disabled={busy}
      value={value}
      onChange={(event) => { onPick(event.target.value) }}
    >
      <option value="">{t('rolePickDefault')}</option>
      {grouped.map((entry) => entry.group === undefined
        ? entry.options.map(choice => (
          <option key={choice.value} value={choice.value} title={choice.description} disabled={choice.disabled === true}>
            {choice.label}
          </option>
        ))
        : (
          <optgroup key={entry.group} label={entry.group}>
            {entry.options.map(choice => (
              <option key={choice.value} value={choice.value} title={choice.description} disabled={choice.disabled === true}>
                {choice.label}
              </option>
            ))}
          </optgroup>
        ))}
    </select>
  )
}

/** The one field whose value is a choice of form rather than a number. */
function BudgetField(props: {
  readonly t: (key: EnhancedSubagentKey) => string
  readonly role: RoleEntry
  readonly busy: boolean
  readonly onMode: (mode: BudgetMode) => void
  readonly onCommit: (field: RoleField, input: FieldInput) => void
  readonly onReset: () => void
}): ReactElement {
  const { t, role, busy, onMode, onCommit, onReset } = props
  // Which form the user is filling in. Switching to the empty form writes two
  // nulls (that is what makes a role carry one budget and not two), so the
  // stored shape alone cannot remember the choice: without this, the radio would
  // spring back to "share" the moment the re-read lands on a role with no budget
  // at all.
  const [chosen, setChosen] = useState<BudgetMode | undefined>(undefined)
  const mode = chosen ?? budgetModeOf(role)
  const field: RoleField = mode === 'tokens' ? 'budgetLimitTokens' : 'budgetRatio'
  const stored = mode === 'tokens' ? fieldText(role, 'budgetLimitTokens') : percentTextOf(role.budgetRatio)
  const copy = ROLE_FIELD_COPY[field]
  const [draft, setDraft] = useState(stored)
  const [invalid, setInvalid] = useState(false)
  const [sent, setSent] = useState<string | undefined>(undefined)
  useEffect(() => {
    setDraft(stored)
    setInvalid(false)
    setSent(undefined)
  }, [stored])
  const overridden = role.budgetRatio !== undefined || role.budgetLimitTokens !== undefined

  /** Write the number, or report that this field cannot hold it. */
  const commit = (): void => {
    if (sent === draft) return
    if (draft === stored) {
      setInvalid(false)
      return
    }
    const input = readFieldInput(field, draft)
    if (input.kind === 'invalid') {
      setInvalid(true)
      return
    }
    setInvalid(false)
    setSent(draft)
    onCommit(field, input)
  }

  /** Both forms side by side would be two answers to one question; radios pick one. */
  const radio = (option: BudgetMode, label: EnhancedSubagentKey): ReactElement => (
    <label style={styles.choice}>
      <input
        type="radio"
        name={`budget-form-${role.roleId}`}
        checked={mode === option}
        disabled={busy}
        onChange={() => {
          setChosen(option)
          onMode(option)
        }}
      />
      <span>{t(label)}</span>
    </label>
  )

  return (
    <div style={styles.field}>
      <FieldHead
        t={t}
        label="roleBudgetMode"
        source={overridden ? 'overridden' : 'inherited'}
        busy={busy}
        onReset={() => {
          // Reset means "use the default", which also puts the form back to the
          // one a role with no budget of its own is read as.
          setChosen(undefined)
          onReset()
        }}
      />
      <div style={styles.choices}>
        {radio('ratio', 'roleBudgetModeRatio')}
        {radio('tokens', 'roleBudgetModeTokens')}
      </div>
      <div style={styles.numberRow}>
        <input
          style={styles.input}
          aria-label={t(copy.label)}
          type="text"
          inputMode="numeric"
          disabled={busy}
          value={draft}
          onChange={(event) => { setDraft(event.target.value) }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commit()
            }
          }}
        />
        {mode === 'ratio' ? <span style={styles.suffix}>%</span> : null}
      </div>
      <FieldFoot t={t} hint={copy.hint} invalid={invalid} />
    </div>
  )
}

/**
 * One role: the collapsed line, and behind it everything a person came for.
 */
function RoleRow(props: {
  readonly t: (key: EnhancedSubagentKey) => string
  readonly role: RoleEntry
  readonly open: boolean
  readonly busy: boolean
  readonly options: RoleOptions
  readonly confirmation: Confirmation | undefined
  readonly onToggle: () => void
  readonly onWrite: (field: RoleField, input: FieldInput) => void
  readonly onBudgetMode: (mode: BudgetMode) => void
  readonly onResetBudget: () => void
  readonly onPick: (field: RoleField, value: string) => void
  readonly onCompact: () => void
  readonly onDelete: () => void
  readonly onConfirm: (confirmation: Confirmation | undefined) => void
}): ReactElement {
  const {
    t, role, open, busy, options, confirmation, onToggle, onWrite, onBudgetMode,
    onResetBudget, onPick, onCompact, onDelete, onConfirm,
  } = props
  const [hovered, setHovered] = useState(false)
  const activity = activityOf(role)
  const usage = rowUsage(role.usage)
  const over = bandOf(role) === 'over'
  const results = resultsOf(role)
  // One request per session decides both lists; an empty one is the same state as
  // a deployment that serves none, so both fall back to the text control.
  const presets = presetChoices(options.presets, role.preset, t)
  const models = modelChoices(options.models, role.model)
  const rowLabel = t('roleRowAria')
    .replace('{role}', role.roleId)
    .replace('{state}', t(activityLabelKey(activity)))
    .replace('{usage}', usage)
  const roleId = role.roleId

  return (
    <li>
      {/* The whole line is the disclosure, so the row is a control with a
          keyboard path rather than a div with a click handler. */}
      <div
        role="button"
        tabIndex={0}
        style={{ ...styles.row, background: hovered ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent' }}
        aria-expanded={open}
        aria-label={rowLabel}
        onPointerEnter={() => { setHovered(true) }}
        onPointerLeave={() => { setHovered(false) }}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          onToggle()
        }}
      >
        <span style={styles.chevron} aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span style={styles.glyph}>
          <ActivityGlyph activity={activity} motion={!prefersReducedMotion()} />
        </span>
        <span style={styles.name}>{roleId}</span>
        {/* Over budget is the one state whose next step appears on the row: the
            compaction it names is what makes the next dispatch possible. */}
        {over && canCompact(role)
          ? (
            <button
              type="button"
              style={styles.rowAction}
              disabled={busy}
              aria-label={t('roleCompactRole').replace('{role}', roleId)}
              onClick={(event) => {
                event.stopPropagation()
                onCompact()
              }}
            >
              {t('roleCompact')}
            </button>
          )
          : null}
        <span style={styles.usage} title={usage === UNKNOWN_VALUE ? t('roleUsageNone') : usageLabel(role.usage)}>
          {usage}
        </span>
      </div>

      {open
        ? (
          <div style={styles.detail}>
            <p style={styles.description}>{role.description}</p>
            {/* One line of facts, separator dots and all: the two absolute
                readings, the child it belongs to, and what has come back. */}
            <p style={styles.fact}>
              <span>{usageLabel(role.usage)}</span>
              {role.slot === null
                ? null
                : (
                  <>
                    <span style={styles.separator} aria-hidden="true">·</span>
                    <span>{t('roleDetailChild').replace('{id}', shortId(role.slot.childId))}</span>
                  </>
                )}
              <span style={styles.separator} aria-hidden="true">·</span>
              <span>{t(resultsKey(results)).replace('{count}', String(results))}</span>
            </p>
            {over ? <p style={styles.over}>{t('roleOverNote')}</p> : null}

            <div style={styles.editor}>
              <p style={styles.editorHint}>{t('roleEditHint')}</p>

              <TextField
                t={t}
                role={role}
                field="persona"
                busy={busy}
                multiline
                stored={fieldText(role, 'persona')}
                onCommit={(input) => { onWrite('persona', input) }}
              />

              {presets.length === 0
                ? (
                  <TextField
                    t={t}
                    role={role}
                    field="preset"
                    busy={busy}
                    multiline={false}
                    stored={fieldText(role, 'preset')}
                    note={t('roleFieldPresetCatalogUnavailable')}
                    onCommit={(input) => { onWrite('preset', input) }}
                  />
                )
                : (
                  <div style={styles.field}>
                    <FieldHead
                      t={t}
                      label="roleFieldPreset"
                      source={fieldSource(role, 'preset')}
                      busy={busy}
                      onReset={() => { onWrite('preset', { kind: 'clear' }) }}
                    />
                    <ChoiceSelect
                      t={t}
                      label="roleFieldPreset"
                      value={role.preset ?? ''}
                      choices={presets}
                      busy={busy}
                      onPick={(value) => { onPick('preset', value) }}
                    />
                  </div>
                )}

              {models.length === 0
                ? (
                  <TextField
                    t={t}
                    role={role}
                    field="model"
                    busy={busy}
                    multiline={false}
                    stored={fieldText(role, 'model')}
                    note={t('roleFieldModelCatalogUnavailable')}
                    onCommit={(input) => { onWrite('model', input) }}
                  />
                )
                : (
                  <div style={styles.field}>
                    <FieldHead
                      t={t}
                      label="roleFieldModel"
                      source={fieldSource(role, 'model')}
                      busy={busy}
                      onReset={() => { onWrite('model', { kind: 'clear' }) }}
                    />
                    <ChoiceSelect
                      t={t}
                      label="roleFieldModel"
                      value={role.model ?? ''}
                      choices={models}
                      busy={busy}
                      onPick={(value) => { onPick('model', value) }}
                    />
                    {/* A route applies at the next start, not to a child that is
                        already talking to a model; saying so here keeps that from
                        reading as a defect. */}
                    <span style={styles.hint}>{t('roleFieldModelHint')}</span>
                  </div>
                )}

              <BudgetField
                t={t}
                role={role}
                busy={busy}
                onMode={onBudgetMode}
                onCommit={(field, input) => { onWrite(field, input) }}
                onReset={onResetBudget}
              />

              <TextField
                t={t}
                role={role}
                field="maxDepth"
                busy={busy}
                multiline={false}
                stored={fieldText(role, 'maxDepth')}
                onCommit={(input) => { onWrite('maxDepth', input) }}
              />

              {budgetFormsClash(role) ? <p style={styles.note}>{t('roleBudgetBothSet')}</p> : null}
            </div>

            <div style={styles.actions}>
              <button
                type="button"
                style={styles.action}
                disabled={busy || !canCompact(role)}
                aria-label={t('roleCompactRole').replace('{role}', roleId)}
                title={role.slot === null
                  ? t('roleCompactNoChild')
                  : activity === 'running' ? t('roleCompactRunning') : undefined}
                onClick={onCompact}
              >
                {t('roleCompact')}
              </button>
              <button
                type="button"
                style={styles.action}
                disabled={busy}
                aria-label={t('roleDeleteRole').replace('{role}', roleId)}
                onClick={onDelete}
              >
                {t('roleDelete')}
              </button>
            </div>
          </div>
        )
        : null}

      {confirmation === undefined
        ? null
        : (
          <div style={styles.detail}>
            <div style={styles.confirm}>
              <p style={styles.confirmText}>
                {confirmation.kind === 'compact'
                  ? t('roleCompactColdConfirm')
                  : t('roleDeleteConfirm').replace('{role}', roleId)}
              </p>
              {confirmation.kind === 'delete' && deleteOffersStop(role)
                ? (
                  <label style={styles.check}>
                    <input
                      type="checkbox"
                      checked={confirmation.stop}
                      onChange={(event) => { onConfirm({ ...confirmation, stop: event.target.checked }) }}
                    />
                    <span>{t('roleDeleteStop')}</span>
                  </label>
                )
                : null}
              <div style={styles.confirmActions}>
                <button
                  type="button"
                  style={confirmation.kind === 'delete' ? styles.danger : styles.action}
                  disabled={busy}
                  onClick={() => { onConfirm(confirmation) }}
                >
                  {t('roleConfirm')}
                </button>
                <button type="button" style={styles.action} onClick={() => { onConfirm(undefined) }}>
                  {t('roleCancel')}
                </button>
              </div>
            </div>
          </div>
        )}
    </li>
  )
}

/**
 * The 角色 tab body.
 * @param props - the tab's standard props plus the bound copy.
 * @returns the panel.
 */
export function RolesPanel({ sessionId, useTabInfo, t }: RolesPanelProps): ReactElement {
  const { tab } = useTabInfo()
  // A kept-mounted body stops polling while the column hides it; the header chip
  // keeps the same session current whenever it is on screen.
  const snapshot = useRolesSnapshot(sessionId, tab.visible)
  const [expanded, setExpanded] = useState<string | undefined>(undefined)
  const [confirmation, setConfirmation] = useState<Confirmation | undefined>(undefined)
  const [busy, setBusy] = useState<string | undefined>(undefined)
  const [actionError, setActionError] = useState<string | undefined>(undefined)
  const [options, setOptions] = useState<RoleOptions>({})

  // The catalogues are read once, when a row first opens, and cached per
  // session: they are the deployment's declarations and do not move while the
  // page lives. A failed read leaves them absent, which is the same state as a
  // deployment that serves no such catalogue — the text control still works.
  useEffect(() => {
    if (expanded === undefined) return
    let cancelled = false
    void loadOptions(sessionId).then((loaded) => {
      if (!cancelled) setOptions(loaded)
    })
    return () => { cancelled = true }
  }, [expanded, sessionId])

  /**
   * Run one write, keep the control it came from disabled until it settles, and
   * report a refusal instead of dropping it.
   * @param roleId - role the write addresses.
   * @param operation - the write plus the re-read that follows it.
   */
  const run = (roleId: string, operation: () => Promise<void>): void => {
    setActionError(undefined)
    setBusy(roleId)
    void operation()
      .catch((error: unknown) => {
        setActionError(error instanceof Error ? error.message : String(error))
      })
      .finally(() => {
        setBusy(current => current === roleId ? undefined : current)
      })
  }

  /** Write one field, re-reading the table in the same interaction. */
  const writeField = (role: RoleEntry, field: RoleField, input: FieldInput): void => {
    if (input.kind === 'invalid') return
    run(role.roleId, async () => {
      await sendAction('update', {
        session: sessionId,
        roleId: role.roleId,
        patch: { [patchKeyOf(field)]: input.kind === 'clear' ? null : input.value },
      })
      await refresh(sessionId)
    })
  }

  /** Send one patch of raw wire keys, re-reading the table in the same interaction. */
  const writePatch = (role: RoleEntry, patch: Record<string, unknown>): void => {
    run(role.roleId, async () => {
      await sendAction('update', { session: sessionId, roleId: role.roleId, patch })
      await refresh(sessionId)
    })
  }

  /** Compact one role, waking a dormant child only when asked to. */
  const compact = (role: RoleEntry, resume: boolean): void => {
    run(role.roleId, async () => {
      await sendAction('compact', { session: sessionId, roleId: role.roleId, resume })
      await refresh(sessionId)
    })
  }

  /** Forget one role, leaving its child running unless asked to stop it. */
  const remove = (role: RoleEntry, stop: boolean): void => {
    run(role.roleId, async () => {
      await sendAction('delete', { session: sessionId, roleId: role.roleId, stop })
      await refresh(sessionId)
    })
  }

  /** Ask before a write that does something a person cannot take back cheaply. */
  const askCompact = (role: RoleEntry): void => {
    if (compactWakesChild(role)) setConfirmation({ roleId: role.roleId, kind: 'compact', stop: false })
    else compact(role, false)
  }

  return (
    <div style={styles.page}>
      {actionError === undefined
        ? null
        : <p style={styles.failed}>{t('panelActionFailed').replace('{error}', actionError)}</p>}
      {snapshot.status === 'error'
        ? (
          <p style={styles.failed}>
            {t('panelLoadFailed').replace('{error}', snapshot.error ?? '')}
          </p>
        )
        : null}

      {snapshot.roles.length > 0
        ? (
          <ul style={styles.list}>
            {snapshot.roles.map(role => (
              <RoleRow
                key={role.roleId}
                t={t}
                role={role}
                open={expanded === role.roleId}
                busy={busy === role.roleId}
                options={options}
                confirmation={confirmation?.roleId === role.roleId ? confirmation : undefined}
                onToggle={() => {
                  setExpanded(current => current === role.roleId ? undefined : role.roleId)
                  setConfirmation(undefined)
                }}
                onWrite={(field, input) => { writeField(role, field, input) }}
                onBudgetMode={(mode) => {
                  // One gesture, two keys: the form that was not picked is
                  // cleared, so a role never carries both a share and a cap.
                  writePatch(role, budgetPatchOf(
                    mode,
                    mode === 'tokens' ? role.budgetLimitTokens ?? null : role.budgetRatio ?? null,
                  ))
                }}
                onResetBudget={() => { writePatch(role, budgetPatchOf(budgetModeOf(role), null)) }}
                onPick={(field, value) => {
                  writeField(role, field, value === '' ? { kind: 'clear' } : { kind: 'set', value })
                }}
                onCompact={() => { askCompact(role) }}
                onDelete={() => { setConfirmation({ roleId: role.roleId, kind: 'delete', stop: false }) }}
                onConfirm={(pending) => {
                  setConfirmation(undefined)
                  if (pending === undefined) return
                  if (pending.kind === 'compact') compact(role, true)
                  else remove(role, pending.stop)
                }}
              />
            ))}
          </ul>
        )
        : snapshot.status === 'loading' || snapshot.status === 'idle'
          ? <p style={styles.intro}>{t('panelLoading')}</p>
          : snapshot.status === 'error'
            ? null
            : (
              <>
                <p style={styles.intro}>{t('panelEmpty')}</p>
                <p style={styles.intro}>{t('panelEmptyHint')}</p>
              </>
            )}

      {snapshot.status === 'error'
        ? (
          <button type="button" style={styles.action} onClick={() => { void refresh(sessionId) }}>
            {t('panelRetry')}
          </button>
        )
        : null}
    </div>
  )
}
