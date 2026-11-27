/**
 * The 角色 settings section.
 *
 * Values arrive from the plugin's settings namespace — the composition entry
 * with the user's overrides resolved over it — and every control writes one
 * field back through the bound scope, so the page never holds a draft that can
 * disagree with what the next delegation reads.
 *
 * Which fields exist, where they sit, what they are called, and which of them
 * explain themselves through another field's value all come from
 * `settings-layout.ts`: this file only turns each placement into a control. That
 * split is what keeps a new configuration field from slipping onto the page
 * unlabelled or missing entirely, and it is what the tests can reach.
 *
 * The two budget fields are one question. An absolute budget wins over the
 * ratio, so the ratio row says it is not in force instead of inviting the user
 * to answer the same question twice.
 *
 * Styles are inline and every value is a `--dsw-*` token: this plugin builds its
 * client bundle outside the repository's stylesheet pipeline, so a CSS import
 * would have no owner — and a token name is the only thing between the theme and
 * a colour, which is why none is ever given a fallback.
 */
import { useCallback, useState, useSyncExternalStore, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import type { ConfigForm, SettingsSectionOwnerProps } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { EnhancedSubagentKey } from './locales.ts'
import {
  ADVANCED_GROUPS,
  FIELD_COPY,
  GROUP_COPY,
  advancedSummary,
  foldedPlacements,
  hintKeyFor,
  integerFrom,
  millisecondsOf,
  numberFrom,
  overriddenCount,
  pageOverridden,
  percentOfRatio,
  placementsIn,
  ratioOfPercent,
  restoreFields,
  secondsOf,
  visiblePlacements,
  type EnhancedSubagentSettingsView,
  type FieldPlacement,
} from './settings-layout.ts'

/** Injected face bound in the plugin's apply closure. */
export interface EnhancedSubagentSettingsInjected {
  /** The namespace form this page reads and writes. */
  readonly form: ConfigForm<EnhancedSubagentSettingsView>
  /** Copy for this namespace. */
  readonly t: (key: EnhancedSubagentKey) => string
}

/**
 * A control is missing.
 *
 * This only compiles while the caller's switch covers every field of
 * {@link EnhancedSubagentSettingsView}, so adding a configuration field fails
 * the build here until it gets a control — the runtime throw is a backstop that
 * never runs in a build that passed.
 * @param field - the field nothing renders.
 * @returns never.
 */
function unreachableField(field: never): ReactElement {
  throw new Error(`no control for ${String(field)}`)
}

/** One labelled control. */
function Row(props: {
  readonly label: string
  readonly hint: string | undefined
  readonly marker: ReactNode
  readonly children: ReactNode
}): ReactElement {
  return (
    <div style={styles.row}>
      <div style={styles.label}>
        <span style={styles.name}>{props.label}</span>
        {props.hint === undefined ? null : <span style={styles.hint}>{props.hint}</span>}
      </div>
      <div style={styles.control}>
        {props.children}
        {props.marker}
      </div>
    </div>
  )
}

/** One block inside the fold: what it covers, then its rows. */
function Block(props: {
  readonly title: string
  readonly hint: string
  readonly divided: boolean
  readonly children: ReactNode
}): ReactElement {
  // A labelled region rather than a heading: the settings panel this renders
  // into has no document outline of its own, so a heading level here would be an
  // invented one. The label is what a screen reader announces on entry.
  return (
    <section aria-label={props.title} style={props.divided ? styles.blockDivided : styles.block}>
      <div style={styles.blockTitle}>{props.title}</div>
      <p style={styles.blockHint}>{props.hint}</p>
      {props.children}
    </section>
  )
}

/** The materials this page draws with, matching the harness's own settings cards. */
const styles: Readonly<Record<string, CSSProperties>> = {
  page: { display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '720px' },
  intro: { margin: 0, fontSize: '12px', lineHeight: 1.6, color: 'var(--dsw-alias-label-tertiary)' },
  group: { display: 'flex', flexDirection: 'column', gap: '4px' },
  row: { display: 'flex', gap: '12px', alignItems: 'flex-start', justifyContent: 'space-between', padding: '10px 0' },
  label: { display: 'flex', flexDirection: 'column', gap: '2px', flex: '1 1 auto', minWidth: 0 },
  name: { fontSize: '13px', fontWeight: 500, lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)' },
  modified: { fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
  hint: { fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  control: { display: 'flex', gap: '8px', alignItems: 'center', flex: '0 0 auto' },
  number: {
    boxSizing: 'border-box', padding: '6px 12px', width: '84px', font: 'inherit', fontSize: '13px', lineHeight: 1.5,
    border: '0.5px solid var(--dsw-alias-border-l4)', borderRadius: 'var(--dsw-radius-md)',
    background: 'var(--dsw-alias-bg-layer-3)', color: 'var(--dsw-alias-label-primary)',
  },
  wide: {
    boxSizing: 'border-box', padding: '6px 12px', width: '120px', font: 'inherit', fontSize: '13px', lineHeight: 1.5,
    border: '0.5px solid var(--dsw-alias-border-l4)', borderRadius: 'var(--dsw-radius-md)',
    background: 'var(--dsw-alias-bg-layer-3)', color: 'var(--dsw-alias-label-primary)',
  },
  radios: { display: 'flex', flexDirection: 'column', gap: '6px' },
  radio: { display: 'flex', gap: '6px', alignItems: 'center', fontSize: '13px', lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)' },
  fold: { display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '0.5px solid var(--dsw-alias-border-l2)', paddingTop: '12px' },
  foldSummary: { cursor: 'pointer', fontSize: '13px', fontWeight: 500, lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)' },
  block: { display: 'flex', flexDirection: 'column', gap: '10px' },
  blockDivided: {
    display: 'flex', flexDirection: 'column', gap: '10px',
    borderTop: '0.5px solid var(--dsw-alias-border-l2)', paddingTop: '12px',
  },
  blockTitle: { margin: 0, fontSize: '13px', fontWeight: 500, lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)' },
  blockHint: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  footer: {
    display: 'flex', gap: '12px', alignItems: 'center', justifyContent: 'space-between',
    borderTop: '0.5px solid var(--dsw-alias-border-l2)', paddingTop: '12px',
  },
  restore: {
    border: 'none', background: 'none', padding: 0, font: 'inherit',
    fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer',
  },
  note: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
  failed: { margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-state-error-primary)' },
}

/**
 * The 角色 settings page.
 * @param props - section owner props plus the bound namespace face.
 * @returns the section element.
 */
export function EnhancedSubagentSettingsSection(
  props: SettingsSectionOwnerProps & EnhancedSubagentSettingsInjected,
): ReactElement {
  const { form, t } = props
  const subscribe = useCallback((listener: () => void) => form.subscribe(listener), [form])
  const snapshot = useSyncExternalStore(subscribe, () => form.getSnapshot())
  // Held above the early returns so the hook order never changes between the
  // loading, unavailable, and ready renders.
  const [saveError, setSaveError] = useState<string | undefined>(undefined)

  /** Report one write: a refusal and a transport failure both have to be visible. */
  const report = useCallback((operation: Promise<boolean>): void => {
    setSaveError(undefined)
    void operation.then((accepted) => {
      if (!accepted) setSaveError(t('settingsRejected'))
    }).catch((error: unknown) => {
      setSaveError(t('settingsSaveFailed').replace('{error}', error instanceof Error ? error.message : String(error)))
    })
  }, [setSaveError, t])

  if (snapshot.status === 'loading') return <p style={styles.intro}>{t('settingsLoading')}</p>
  const value = snapshot.value
  if (value === undefined) return <p style={styles.intro}>{t('settingsUnavailable')}</p>

  const user = typeof snapshot.user === 'object' && snapshot.user !== null
    ? snapshot.user as Record<string, unknown>
    : {}

  /**
   * Write one field.
   * @param field - the configuration field.
   * @param next - its new value.
   */
  const write = (field: keyof EnhancedSubagentSettingsView, next: unknown): void => {
    report(form.set(field, next))
  }

  /**
   * Clear every field this page shows, so each falls back to the composition
   * value. The deployment field is not cleared: the page never displayed it.
   */
  const restore = (): void => {
    report(Promise.all(restoreFields().map(field => form.unset(field))).then(results => results.every(Boolean)))
  }

  /** One numeric control's write, ignoring text that is not yet a number. */
  const writeNumber = (
    field: keyof EnhancedSubagentSettingsView,
    text: string,
    parse: (input: string) => number | undefined = numberFrom,
  ): void => {
    const next = parse(text)
    if (next !== undefined) write(field, next)
  }

  /**
   * One share's control, printed as a percentage.
   *
   * The stored value is a share (the arithmetic and the host's own bounds are
   * written in those), and the label says so in percent: `50` is half the
   * window. The fraction is the one unit the user never has to see.
   * @param field - the share being edited.
   * @param max - the highest whole percent this field accepts.
   * @returns the input.
   */
  const ratioControl = (field: 'budgetRatio' | 'watchRatio' | 'approachRatio', max: number): ReactElement => (
    <input
      style={styles.number}
      aria-label={t(FIELD_COPY[field].label)}
      type="number"
      min={1}
      max={max}
      step={1}
      value={percentOfRatio(value[field])}
      onChange={(event) => {
        const ratio = ratioOfPercent(event.target.value)
        if (ratio !== undefined) write(field, ratio)
      }}
    />
  )

  /** The control one placed field renders. */
  const control = (field: keyof EnhancedSubagentSettingsView): ReactElement | null => {
    // The row's visible label sits beside the control rather than on it, so each
    // control carries the same words as its own accessible name.
    const name = t(FIELD_COPY[field].label)
    switch (field) {
      case 'officialSubagent':
        return (
          <div style={styles.radios} role="radiogroup" aria-label={name}>
            {(['guide', 'allow'] as const).map(mode => (
              <label key={mode} style={styles.radio}>
                <input
                  type="radio"
                  name="dsh-enhanced-subagent-official"
                  checked={value.officialSubagent === mode}
                  onChange={() => { write('officialSubagent', mode) }}
                />
                <span>{t(mode === 'guide' ? 'settingsOfficialGuide' : 'settingsOfficialAllow')}</span>
              </label>
            ))}
          </div>
        )
      case 'budgetRatio':
        return ratioControl('budgetRatio', 79)
      case 'budgetTokens':
        // Empty is the configured answer, not zero: clearing the field is how a
        // user goes back to the ratio.
        return (
          <input
            style={styles.wide}
            aria-label={name}
            type="number"
            min={1}
            step={1}
            value={value.budgetTokens === undefined ? '' : String(value.budgetTokens)}
            onChange={(event) => {
              const text = event.target.value.trim()
              if (text === '') {
                report(form.unset('budgetTokens'))
                return
              }
              writeNumber('budgetTokens', text, integerFrom)
            }}
          />
        )
      case 'watchRatio':
        return ratioControl('watchRatio', 99)
      case 'approachRatio':
        return ratioControl('approachRatio', 99)
      case 'maxRoles':
        return (
          <input
            style={styles.number}
            aria-label={name}
            type="number"
            min={1}
            step={1}
            value={value.maxRoles}
            onChange={(event) => { writeNumber('maxRoles', event.target.value, integerFrom) }}
          />
        )
      case 'wakeTimeoutMs':
        // Shown in seconds because that is the unit a person reasons about; the
        // configuration stores milliseconds.
        return (
          <input
            style={styles.number}
            aria-label={name}
            type="number"
            min={1}
            max={600}
            step={1}
            value={secondsOf(value.wakeTimeoutMs)}
            onChange={(event) => {
              const seconds = integerFrom(event.target.value)
              if (seconds !== undefined) write('wakeTimeoutMs', millisecondsOf(seconds))
            }}
          />
        )
      case 'provider':
        // Placed in the deployment block, which the page never renders.
        return null
    }
    return unreachableField(field)
  }

  /** One placed field as a labelled row. */
  const placedRow = (placement: FieldPlacement): ReactElement => {
    const copy = FIELD_COPY[placement.field]
    const hint = hintKeyFor(placement.field, value)
    return (
      <Row
        label={t(copy.label)}
        hint={hint === undefined ? undefined : t(hint)}
        // Marked next to the control rather than beside the label: a pinned value
        // has to be visible even when the row's own explanation is longer than the
        // name, and the fold hides these rows entirely.
        marker={Object.hasOwn(user, placement.field)
          ? <span style={styles.modified}>{t('settingsModified')}</span>
          : null}
      >
        {control(placement.field)}
      </Row>
    )
  }

  const hiddenChanges = overriddenCount(user, foldedPlacements())
  const changed = pageOverridden(user)

  return (
    <div style={styles.page}>
      <p style={styles.intro}>{t('settingsIntro')}</p>

      {saveError === undefined ? null : <p style={styles.failed}>{saveError}</p>}

      <div style={styles.group}>
        {visiblePlacements().map(placement => placedRow(placement))}
      </div>

      <details style={styles.fold}>
        <summary style={styles.foldSummary}>{advancedSummary(t, hiddenChanges)}</summary>
        <p style={styles.note}>{t('settingsAdvancedHint')}</p>
        {ADVANCED_GROUPS.map((group, index) => (
          <Block
            key={group}
            title={t(GROUP_COPY[group].title)}
            hint={t(GROUP_COPY[group].hint)}
            divided={index > 0}
          >
            {placementsIn(group).map(placement => placedRow(placement))}
          </Block>
        ))}
      </details>

      <div style={styles.footer}>
        <p style={styles.note}>{t('settingsApplied')}</p>
        <button type="button" style={styles.restore} disabled={changed === 0} onClick={restore}>
          {t('settingsRestore')}
        </button>
      </div>
    </div>
  )
}
