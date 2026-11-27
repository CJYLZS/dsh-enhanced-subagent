/**
 * The 角色 tab of the right Sidebar.
 *
 * One row per role the conversation defines, and one expanded row to edit a
 * role's own fields. The panel never dispatches work: delegating stays with the
 * model, so a person and the model cannot both push assignments at one child.
 *
 * Numbers come from the host's own view (`role_list`'s), through the shared
 * store the header chip also reads, so the two surfaces never show two
 * readings. A write goes to the route, and the table is re-read in the same
 * interaction that wrote it rather than up to one poll later.
 *
 * Which band a reading is, whether a role is running, idle, or cold, and what a
 * field's text means are decided in `panel-model.ts`; this file only turns
 * those answers into controls. That split is why the tests can reach the
 * decisions without a React renderer.
 */
import { useEffect, useState, type CSSProperties, type ReactElement } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
// Type-only: the harness declares `sessionId` on a session slot's standard
// props, in a package this plugin does not install (see the module itself).
import type {} from './standard-props.ts'
import type { EnhancedSubagentKey } from './locales.ts'
import {
  BUDGET_RATIO_MAX,
  BUDGET_RATIO_MIN,
  MAX_DEPTH_MAX,
  ROLE_FIELDS,
  ROLE_FIELD_COPY,
  bandOf,
  bandTone,
  budgetFormsClash,
  canCompact,
  compactWakesChild,
  deleteOffersStop,
  fieldSource,
  fieldSourceKey,
  fieldText,
  patchKeyOf,
  readFieldInput,
  resultsKey,
  resultsOf,
  shortId,
  statusLabelKey,
  statusOf,
  usageLabel,
  type FieldInput,
  type RoleEntry,
  type RoleField,
} from './panel-model.ts'
import { refresh, sendAction } from './roles-store.ts'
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

/** The materials this panel draws with, matching the settings page. */
const styles: Readonly<Record<string, CSSProperties>> = {
  page: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px', minWidth: 0 },
  intro: { margin: 0, fontSize: '12px', lineHeight: 1.6, color: 'var(--dsw-alias-label-tertiary)' },
  list: { display: 'flex', flexDirection: 'column', gap: '8px', margin: 0, padding: 0, listStyle: 'none' },
  rowCard: {
    display: 'flex', flexDirection: 'column', gap: '6px',
    border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-md)', padding: '10px 12px',
  },
  rowTop: { display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'space-between' },
  expand: {
    display: 'flex', gap: '6px', alignItems: 'baseline', minWidth: 0, flex: '1 1 auto',
    border: 'none', background: 'none', padding: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer',
  },
  chevron: { fontSize: '10px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  roleName: {
    fontSize: '13px', fontWeight: 500, lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
  },
  rowActions: { display: 'flex', gap: '8px', flex: '0 0 auto' },
  action: {
    border: 'none', background: 'none', padding: 0, font: 'inherit',
    fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer',
  },
  danger: {
    border: 'none', background: 'none', padding: 0, font: 'inherit',
    fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-state-error-primary)', cursor: 'pointer',
  },
  description: {
    margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)',
    overflowWrap: 'anywhere',
  },
  meta: { display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center' },
  metaItem: {
    display: 'inline-flex', gap: '4px', alignItems: 'center',
    fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)',
  },
  dot: { display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', flex: '0 0 auto' },
  band: { color: 'var(--dsw-alias-label-secondary)' },
  editor: {
    display: 'flex', flexDirection: 'column', gap: '10px',
    borderTop: '0.5px solid var(--dsw-alias-border-l2)', paddingTop: '10px',
  },
  editorHint: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  field: { display: 'flex', flexDirection: 'column', gap: '3px' },
  fieldHead: { display: 'flex', gap: '8px', alignItems: 'baseline', justifyContent: 'space-between' },
  fieldLabel: { fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)' },
  inherited: { fontSize: '11px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  overridden: { fontSize: '11px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
  input: {
    boxSizing: 'border-box', width: '100%', padding: '6px 10px', font: 'inherit', fontSize: '12px', lineHeight: 1.5,
    border: '0.5px solid var(--dsw-alias-border-l4)', borderRadius: 'var(--dsw-radius-md)',
    background: 'var(--dsw-alias-bg-layer-3)', color: 'var(--dsw-alias-label-primary)',
  },
  hint: { margin: 0, fontSize: '11px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  note: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
  confirm: {
    display: 'flex', flexDirection: 'column', gap: '6px',
    border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-md)', padding: '8px 10px',
  },
  confirmText: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
  confirmActions: { display: 'flex', gap: '12px', alignItems: 'center' },
  check: {
    display: 'flex', gap: '6px', alignItems: 'center',
    fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)',
  },
  failed: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-state-error-primary)', overflowWrap: 'anywhere' },
}

/** One editable field: the control, its source marker, and its own draft. */
function Field(props: {
  readonly t: (key: EnhancedSubagentKey) => string
  readonly role: RoleEntry
  readonly field: RoleField
  readonly busy: boolean
  readonly onCommit: (input: FieldInput) => void
}): ReactElement {
  const { t, role, field, busy, onCommit } = props
  const copy = ROLE_FIELD_COPY[field]
  const stored = fieldText(role, field)
  const [draft, setDraft] = useState(stored)
  const [invalid, setInvalid] = useState(false)
  // The text this control already submitted. Enter commits and then disables the
  // input while the write settles, and a disabled input loses focus — so the blur
  // commits again, and with the re-read still in flight the second commit sees the
  // old `stored` and would write the same value a second time.
  const [sent, setSent] = useState<string | undefined>(undefined)
  // The host is the source of truth: a re-read that returns a different value
  // (a normalisation, or another writer) replaces the draft, and a re-read that
  // returns the same one leaves what the user is typing alone.
  useEffect(() => {
    setDraft(stored)
    setInvalid(false)
  }, [stored])
  const source = fieldSource(role, field)

  /** Write the draft, or report that this field cannot hold it. */
  const commit = (): void => {
    // One submission per text: the blur that follows Enter is the same edit.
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

  const head = (
    <div style={styles.fieldHead}>
      <span style={styles.fieldLabel}>{t(copy.label)}</span>
      <span style={source === 'overridden' ? styles.overridden : styles.inherited}>
        {t(fieldSourceKey(source))}
      </span>
    </div>
  )

  return (
    <div style={styles.field}>
      {head}
      {field === 'persona'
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
            type={field === 'model' || field === 'preset' ? 'text' : 'number'}
            {...field === 'model' || field === 'preset' ? {} : { min: minimumOf(field), max: maximumOf(field) }}
            step={field === 'budgetRatio' ? 0.01 : 1}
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
        )}
      {copy.hint === undefined ? null : <span style={styles.hint}>{t(copy.hint)}</span>}
      {invalid ? <span style={styles.failed}>{t('roleInvalidValue')}</span> : null}
    </div>
  )
}

/** The lowest whole number one numeric field accepts. */
function minimumOf(field: RoleField): number {
  return field === 'budgetRatio' ? BUDGET_RATIO_MIN : field === 'maxDepth' ? 0 : 1
}

/** The highest number one numeric field accepts, as the control should offer it. */
function maximumOf(field: RoleField): number | undefined {
  if (field === 'budgetRatio') return BUDGET_RATIO_MAX
  if (field === 'maxDepth') return MAX_DEPTH_MAX
  return undefined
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

  /** Compact one role, waking a cold child only when asked to. */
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

  /** The inline strip that asks before a cold compaction or a deletion. */
  const confirmStrip = (role: RoleEntry, pending: Confirmation): ReactElement => (
    <div style={styles.confirm}>
      <p style={styles.confirmText}>
        {pending.kind === 'compact'
          ? t('roleCompactColdConfirm')
          : t('roleDeleteConfirm').replace('{role}', role.roleId)}
      </p>
      {pending.kind === 'delete' && deleteOffersStop(role)
        ? (
          <label style={styles.check}>
            <input
              type="checkbox"
              checked={pending.stop}
              onChange={(event) => { setConfirmation({ ...pending, stop: event.target.checked }) }}
            />
            <span>{t('roleDeleteStop')}</span>
          </label>
        )
        : null}
      <div style={styles.confirmActions}>
        <button
          type="button"
          style={pending.kind === 'delete' ? styles.danger : styles.action}
          disabled={busy === role.roleId}
          onClick={() => {
            setConfirmation(undefined)
            if (pending.kind === 'compact') compact(role, true)
            else remove(role, pending.stop)
          }}
        >
          {t('roleConfirm')}
        </button>
        <button type="button" style={styles.action} onClick={() => { setConfirmation(undefined) }}>
          {t('roleCancel')}
        </button>
      </div>
    </div>
  )

  /** One role's row. */
  const row = (role: RoleEntry): ReactElement => {
    const open = expanded === role.roleId
    const status = statusOf(role)
    const tone = bandTone(bandOf(role))
    const pending = confirmation?.roleId === role.roleId ? confirmation : undefined
    const disabled = busy === role.roleId
    const results = resultsOf(role)
    return (
      <li key={role.roleId} style={styles.rowCard}>
        <div style={styles.rowTop}>
          <button
            type="button"
            style={styles.expand}
            aria-expanded={open}
            aria-label={t(open ? 'roleCollapse' : 'roleExpand').replace('{role}', role.roleId)}
            onClick={() => {
              setExpanded(open ? undefined : role.roleId)
              setConfirmation(undefined)
            }}
          >
            <span style={styles.chevron} aria-hidden="true">{open ? '▾' : '▸'}</span>
            <span style={styles.roleName}>{role.roleId}</span>
          </button>
          <span style={styles.rowActions}>
            <button
              type="button"
              style={styles.action}
              disabled={disabled || !canCompact(role)}
              aria-label={t('roleCompactRole').replace('{role}', role.roleId)}
              title={role.slot === null
                ? t('roleCompactNoChild')
                : status === 'running' ? t('roleCompactRunning') : undefined}
              onClick={() => {
                if (compactWakesChild(role)) setConfirmation({ roleId: role.roleId, kind: 'compact', stop: false })
                else compact(role, false)
              }}
            >
              {t('roleCompact')}
            </button>
            <button
              type="button"
              style={styles.action}
              disabled={disabled}
              aria-label={t('roleDeleteRole').replace('{role}', role.roleId)}
              onClick={() => { setConfirmation({ roleId: role.roleId, kind: 'delete', stop: false }) }}
            >
              {t('roleDelete')}
            </button>
          </span>
        </div>

        <p style={styles.description}>{role.description}</p>

        <div style={styles.meta}>
          <span style={styles.metaItem}>
            {role.slot === null ? t('roleNoChild') : shortId(role.slot.childId)}
          </span>
          <span style={styles.metaItem}>{t(statusLabelKey(status))}</span>
          <span style={styles.metaItem}>
            <span style={{ ...styles.dot, background: tone.color }} aria-hidden="true" />
            <span>{usageLabel(role.usage)}</span>
            <span style={styles.band}>{t(tone.labelKey)}</span>
          </span>
          <span style={styles.metaItem}>
            {t(resultsKey(results)).replace('{count}', String(results))}
          </span>
        </div>

        {open
          ? (
            <div style={styles.editor}>
              <p style={styles.editorHint}>{t('roleEditHint')}</p>
              {ROLE_FIELDS.map(field => (
                <Field
                  key={field}
                  t={t}
                  role={role}
                  field={field}
                  busy={disabled}
                  onCommit={(input) => { writeField(role, field, input) }}
                />
              ))}
              {budgetFormsClash(role) ? <p style={styles.note}>{t('roleBudgetBothSet')}</p> : null}
            </div>
          )
          : null}

        {pending === undefined ? null : confirmStrip(role, pending)}
      </li>
    )
  }

  return (
    <div style={styles.page}>
      <p style={styles.intro}>{t('panelIntro')}</p>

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
        ? <ul style={styles.list}>{snapshot.roles.map(row)}</ul>
        : snapshot.status === 'loading' || snapshot.status === 'idle'
          ? <p style={styles.intro}>{t('panelLoading')}</p>
          : snapshot.status === 'error'
            ? null
            : <p style={styles.intro}>{t('panelEmpty')}</p>}

      {snapshot.status === 'error'
        ? (
          <button
            type="button"
            style={styles.action}
            onClick={() => { void refresh(sessionId) }}
          >
            {t('panelRetry')}
          </button>
        )
        : null}
    </div>
  )
}
