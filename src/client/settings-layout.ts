/**
 * The shape of the 角色 settings page, as data.
 *
 * The page is one form with two tiers. The first is what changes a delegation
 * straight away: how the official `subagent` tool is treated, and how much of
 * the model window a role may fill. The second already has a working default and
 * only gets touched when something is unusual: the two usage bands, how many
 * roles a conversation may define, and how long a wake may wait. The second tier
 * is folded away, so the fold carries a count of what has been changed inside it.
 *
 * The tables here are the single source of that shape: the component renders
 * the groups in the declared order, and TypeScript refuses to build a component
 * that has no control for a placed field. Adding a field to the configuration
 * therefore cannot silently leave the page with a control that never renders, or
 * with a field the user can no longer reach.
 *
 * One placement is deliberately never rendered: `provider` names the registered
 * subagent backend, which a profile's composition row decides. It stays in the
 * table so the table is total over the schema — a new configuration field is
 * always accounted for, and the tests fail until it is placed somewhere.
 *
 * It is a plain `.ts` module because the section itself is a `.tsx`, which no
 * test can import: Node strips types, not JSX. Everything here is free of React,
 * so the page's decisions — which budget field is in force, how many hidden
 * values the user changed, how seconds become milliseconds — are testable alone.
 */
import type { EnhancedSubagentKey } from './locales.ts'

/**
 * The configuration fields the settings page edits.
 *
 * Mirrors the volatile half of the configuration schema; `test/settings-layout.test.ts`
 * fails when the two drift apart.
 */
export interface EnhancedSubagentSettingsView {
  readonly provider: string
  readonly officialSubagent: 'guide' | 'allow'
  readonly budgetRatio: number
  readonly budgetTokens?: number
  readonly watchRatio: number
  readonly approachRatio: number
  readonly maxRoles: number
  readonly wakeTimeoutMs: number
}

/** The block the page always shows, above the fold. */
export const VISIBLE_GROUP = 'everyday'

/**
 * The blocks inside the fold, in page order.
 *
 * This list is the page's structure, not a hint: a group missing from it would
 * have its fields placed but never rendered, which the tests reject.
 */
export const ADVANCED_GROUPS = ['bands', 'limits'] as const

/** One block inside the fold. */
export type AdvancedGroup = typeof ADVANCED_GROUPS[number]

/**
 * The block the page never renders.
 *
 * A control here would offer a global default that the composition row sets
 * anyway, and a value written from the page would be overwritten on the next
 * load — a setting that looks editable and is not.
 */
export const DEPLOYMENT_GROUP = 'deployment'

/** Every block of the page; `everyday` is the visible tier. */
export type SettingsGroup = typeof VISIBLE_GROUP | AdvancedGroup | typeof DEPLOYMENT_GROUP

/** One field's place on the page. */
export interface FieldPlacement {
  /** The configuration field this placement renders. */
  readonly field: keyof EnhancedSubagentSettingsView
  /** The block it belongs to. */
  readonly group: SettingsGroup
}

/**
 * Every editable field, in the order the page renders it.
 *
 * The set is exactly the volatile half of the configuration schema — the fields
 * the loader lets the settings page write. A field with no placement renders
 * nowhere and is invisible to the user, which is why the reconciliation test
 * compares this list against the schema itself.
 */
export const FIELD_PLACEMENTS: readonly FieldPlacement[] = [
  { field: 'officialSubagent', group: VISIBLE_GROUP },
  { field: 'budgetRatio', group: VISIBLE_GROUP },
  { field: 'budgetTokens', group: VISIBLE_GROUP },
  { field: 'watchRatio', group: 'bands' },
  { field: 'approachRatio', group: 'bands' },
  { field: 'maxRoles', group: 'limits' },
  { field: 'wakeTimeoutMs', group: 'limits' },
  { field: 'provider', group: DEPLOYMENT_GROUP },
]

/** The label and hint one field's row renders. */
export interface FieldCopy {
  /** The row's visible label. */
  readonly label: EnhancedSubagentKey
  /** The line under it, when the label alone does not explain the field. */
  readonly hint?: EnhancedSubagentKey
}

/**
 * Copy for every placed field.
 *
 * A total record, so a new field cannot appear unlabelled. A field whose
 * explanation depends on another field's value has no fixed `hint` here; see
 * {@link hintKeyFor}.
 */
export const FIELD_COPY: Record<keyof EnhancedSubagentSettingsView, FieldCopy> = {
  officialSubagent: { label: 'settingsOfficialSubagent' },
  budgetRatio: { label: 'settingsBudgetRatio' },
  budgetTokens: { label: 'settingsBudgetTokens', hint: 'settingsBudgetTokensHint' },
  watchRatio: { label: 'settingsWatchRatio', hint: 'settingsWatchRatioHint' },
  approachRatio: { label: 'settingsApproachRatio', hint: 'settingsApproachRatioHint' },
  maxRoles: { label: 'settingsMaxRoles', hint: 'settingsMaxRolesHint' },
  wakeTimeoutMs: { label: 'settingsWakeTimeout', hint: 'settingsWakeTimeoutHint' },
  // Never rendered (see {@link DEPLOYMENT_GROUP}); the copy exists so the table
  // stays total, and so the field is described wherever it is looked up.
  provider: { label: 'settingsDeploymentProvider', hint: 'settingsDeploymentProviderHint' },
}

/** The heading and one-line explanation of a block inside the fold. */
export const GROUP_COPY: Record<AdvancedGroup, { readonly title: EnhancedSubagentKey; readonly hint: EnhancedSubagentKey }> = {
  bands: { title: 'settingsGroupBands', hint: 'settingsGroupBandsHint' },
  limits: { title: 'settingsGroupLimits', hint: 'settingsGroupLimitsHint' },
}

/**
 * The placements of one block, in page order.
 * @param group - the block to render.
 * @returns its fields, in the order they are declared.
 */
export function placementsIn(group: SettingsGroup): readonly FieldPlacement[] {
  return FIELD_PLACEMENTS.filter(placement => placement.group === group)
}

/** The fields above the fold, in page order. */
export function visiblePlacements(): readonly FieldPlacement[] {
  return placementsIn(VISIBLE_GROUP)
}

/** The fields behind the fold, in page order. */
export function foldedPlacements(): readonly FieldPlacement[] {
  return ADVANCED_GROUPS.flatMap(group => placementsIn(group))
}

/**
 * The fields the page renders at all.
 *
 * What "restore defaults" covers: a cleared deployment value would be a write
 * the page never showed the user.
 */
export function renderedPlacements(): readonly FieldPlacement[] {
  return [...visiblePlacements(), ...foldedPlacements()]
}

/**
 * The fields "restore defaults" clears.
 * @returns one field name per rendered placement.
 */
export function restoreFields(): readonly (keyof EnhancedSubagentSettingsView)[] {
  return renderedPlacements().map(placement => placement.field)
}

/**
 * How many of these fields the user layer holds.
 *
 * A field is overridden when the user layer names it, not when its value
 * differs: an override that happens to equal the composed default still pins the
 * field, and comparing values could not see that.
 * @param user - the user's own settings layer, as the form reports it.
 * @param placements - the fields to look at.
 * @returns the number of them the user has overridden.
 */
export function overriddenCount(
  user: Record<string, unknown>,
  placements: readonly FieldPlacement[],
): number {
  return placements.filter(placement => Object.hasOwn(user, placement.field)).length
}

/**
 * How many fields on the whole page the user has overridden.
 * @param user - the user's own settings layer, as the form reports it.
 * @returns the count across both tiers.
 */
export function pageOverridden(user: Record<string, unknown>): number {
  return overriddenCount(user, renderedPlacements())
}

/**
 * The line the fold shows while closed.
 *
 * The fold hides its fields' controls, so a change made inside it would
 * otherwise be invisible from the collapsed page.
 * @param t - copy for this namespace.
 * @param overridden - how many hidden fields the user has changed.
 * @returns the summary, mentioning them when there are any.
 */
export function advancedSummary(t: (key: EnhancedSubagentKey) => string, overridden: number): string {
  const title = t('settingsAdvanced')
  if (overridden === 0) return title
  return `${title} · ${t('settingsAdvancedOverridden').replace('{count}', String(overridden))}`
}

/** Which of the two budget fields is in force. */
export type BudgetField = 'ratio' | 'tokens'

/**
 * Which budget field decides a role's cap.
 *
 * The two fields answer one question, so the page must not present them as two
 * independent knobs: when an absolute cap is set, the ratio row says it is not
 * in force rather than asking the same question a second time.
 * @param value - the current section.
 * @returns `tokens` when an absolute budget is configured, `ratio` otherwise.
 */
export function budgetFieldInForce(value: EnhancedSubagentSettingsView): BudgetField {
  return value.budgetTokens === undefined ? 'ratio' : 'tokens'
}

/**
 * The hint the ratio row carries.
 * @param value - the current section.
 * @returns the ratio's explanation, or the reason it has no effect.
 */
export function ratioHintKey(value: EnhancedSubagentSettingsView): EnhancedSubagentKey {
  return budgetFieldInForce(value) === 'tokens' ? 'settingsBudgetRatioInactive' : 'settingsBudgetRatioHint'
}

/**
 * The one-line consequence of an official-tool mode.
 * @param mode - the configured mode.
 * @returns the sentence the mode row shows under its radios.
 */
export function consequenceOf(mode: EnhancedSubagentSettingsView['officialSubagent']): EnhancedSubagentKey {
  return mode === 'guide' ? 'settingsOfficialGuideConsequence' : 'settingsOfficialAllowConsequence'
}

/**
 * The hint one placed field's row carries.
 *
 * Two fields explain themselves through another field's value: the ratio says
 * whether it is in force, and the official-tool row states what the selected
 * mode does. Both answers belong to the page's decisions, so they are answered
 * here rather than inside the component.
 * @param field - the placed field.
 * @param value - the current section.
 * @returns the copy key for its hint, or `undefined` when the label suffices.
 */
export function hintKeyFor(
  field: keyof EnhancedSubagentSettingsView,
  value: EnhancedSubagentSettingsView,
): EnhancedSubagentKey | undefined {
  if (field === 'officialSubagent') return consequenceOf(value.officialSubagent)
  if (field === 'budgetRatio') return ratioHintKey(value)
  return FIELD_COPY[field].hint
}

/**
 * A number typed into a numeric field.
 *
 * An empty field is no value at all, not zero: writing zero for a field the user
 * is still clearing would send a value the host rejects.
 * @param text - the input's current text.
 * @returns the number, or `undefined` when the field holds no readable number.
 */
export function numberFrom(text: string): number | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : undefined
}

/**
 * A whole number typed into a numeric field.
 * @param text - the input's current text.
 * @returns the integer, or `undefined` when the field holds no readable integer.
 */
export function integerFrom(text: string): number | undefined {
  const value = numberFrom(text)
  return value !== undefined && Number.isSafeInteger(value) ? value : undefined
}

/**
 * The fields the page shows as a percentage of a whole.
 *
 * The configuration stores these as shares (`0.5`), because that is what the
 * budget arithmetic and the host's own bounds are written in. A person reads a
 * percentage: a row labelled `预算比例（%）` that held `0.5` would be a label
 * lying about its own control, and expecting the reader to divide by a hundred
 * is exactly the sort of conversion this page exists to avoid.
 */
export const PERCENT_FIELDS = ['budgetRatio', 'watchRatio', 'approachRatio'] as const

/** One field the page shows as a percentage. */
export type PercentField = typeof PERCENT_FIELDS[number]

/** Whether a field's control prints a percentage. */
export function isPercentField(field: keyof EnhancedSubagentSettingsView): field is PercentField {
  return (PERCENT_FIELDS as readonly string[]).includes(field)
}

/**
 * The percent one stored share shows.
 * @param ratio - the configured share.
 * @returns the whole percent the input holds.
 */
export function percentOfRatio(ratio: number): number {
  return Math.round(ratio * 100)
}

/**
 * The share a typed percent stands for.
 *
 * An empty or unreadable field is no value at all, which is what keeps a
 * half-cleared input from writing `0` over a working default.
 * @param text - the input's current text.
 * @returns the share, or `undefined` when the text is not a number.
 */
export function ratioOfPercent(text: string): number | undefined {
  const percent = numberFrom(text)
  return percent === undefined ? undefined : percent / 100
}

/**
 * The wake timeout in the unit the page shows.
 * @param milliseconds - the stored value.
 * @returns the same duration in seconds.
 */
export function secondsOf(milliseconds: number): number {
  return milliseconds / 1000
}

/**
 * The wake timeout in the unit the configuration stores.
 *
 * Rounded, because the schema requires a whole number of milliseconds and a
 * browser's step-less arithmetic can land on `119999.99999999999`.
 * @param seconds - the value the page shows.
 * @returns the same duration in milliseconds.
 */
export function millisecondsOf(seconds: number): number {
  return Math.round(seconds * 1000)
}
