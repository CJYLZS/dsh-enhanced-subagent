/**
 * Everything the role panel and the session-header chip decide, as data.
 *
 * The two surfaces draw one store's snapshot, so the decisions they share live
 * here instead of in either component: what a usage reading says, which band a
 * role is in and what colour and words that band carries, whether a role is
 * running, resident-idle, or cold, and whether a field the user is editing is
 * inherited or overridden. The component files turn these answers into
 * controls; this module imports no React, so Node's type-stripping test runner
 * can reach every branch.
 *
 * The wire shape mirrors what the host route sends (`roleEntry()` in
 * `src/view.ts`), field for field. It is re-declared rather than imported: the
 * client half may import `@deepseek-ai/*` only as types, and the host module
 * that produces this JSON drags the whole host graph in with it.
 */
// The one formatter every surface prints tokens with. It is a host module, but
// it pulls nothing with it (its own imports are type-only), so the client bundle
// inlines the same few lines `role_list` uses instead of growing a second scale.
import { MAX_RENDERED_PERCENT, formatTokens as hostFormatTokens } from '../budget.ts'
import type { EnhancedSubagentKey } from './locales.ts'

/** Usage band of one role, exactly as the host classifies it. */
export type RoleBand = 'quiet' | 'watch' | 'approaching' | 'over' | 'unknown'

/** The value shown when a reading has no number to report. */
export const UNKNOWN_VALUE = '—'

/** One role's occupancy, as the host resolved it. */
export interface RoleUsageEntry {
  /** Classification against the resolved budget; `unknown` when nothing is measurable. */
  readonly band: RoleBand
  /** Estimated cost of the child's next request, when measurable. */
  readonly estimatedTokens?: number
  /** Routed context window, when known. */
  readonly contextWindow?: number
  /** Resolved budget the estimate is compared against, when resolvable. */
  readonly budgetTokens?: number
  /** Occupancy share of the budget, when computable. */
  readonly ratio?: number
}

/** One role's child binding, as the host reports it. */
export interface RoleSlotEntry {
  /** Durable child session id. */
  readonly childId: string
  /** Assignments dispatched so far. */
  readonly assigned: number
  /** Whether the child currently has a live Agent. */
  readonly resident: boolean
  /** Whether the resident child is inside a turn or maintenance task. */
  readonly running: boolean
  /** Results observed since this process started. */
  readonly results: number
  /** Whether a result arrived after the latest assignment. */
  readonly returned: boolean
}

/**
 * One role, as the panel and the chip read it.
 *
 * A field being present is the whole test for "overridden": the host omits a
 * role field that is not set, so an empty `persona` never arrives as `''`.
 */
export interface RoleEntry {
  /** Role id as the tools address it. */
  readonly roleId: string
  /** One-line purpose. */
  readonly description: string
  /** Persona lines repeated in every role card, when the role carries its own. */
  readonly persona?: string
  /** `provider/model` route, when the role pins one. */
  readonly model?: string
  /** Agent preset id, when the role pins one. */
  readonly preset?: string
  /** Absolute budget in tokens, when the role carries its own (wins over the ratio). */
  readonly budgetLimitTokens?: number
  /** Budget share of the routed window, when the role carries its own. */
  readonly budgetRatio?: number
  /** Delegation-depth cap, when the role carries its own. */
  readonly maxDepth?: number
  /** Child binding, or `null` while no child exists. */
  readonly slot: RoleSlotEntry | null
  /** Occupancy and band. */
  readonly usage: RoleUsageEntry
}

/** What a role is doing right now. */
export type RoleStatus = 'running' | 'idle' | 'cold'

/** The colour and words one band carries. */
export interface BandTone {
  /** The `--dsw-*` token the band dot paints with. */
  readonly color: string
  /** Copy key of the band's name. */
  readonly labelKey: EnhancedSubagentKey
}

/**
 * Band → presentation.
 *
 * The band names are the vocabulary `role_list` and the runtime notice use, so
 * the panel never invents a second word for the same state. The colours go from
 * quiet (muted) through watch (soft warning) to over (error); `unknown` borrows
 * the muted ink because it is the absence of a reading, not a good one.
 */
const BAND_TONES: Record<RoleBand, BandTone> = {
  quiet: { color: 'var(--dsw-alias-label-tertiary)', labelKey: 'bandQuiet' },
  watch: { color: 'var(--dsw-alias-state-warn-secondary)', labelKey: 'bandWatch' },
  approaching: { color: 'var(--dsw-alias-state-warn-primary)', labelKey: 'bandApproaching' },
  over: { color: 'var(--dsw-alias-state-error-primary)', labelKey: 'bandOver' },
  unknown: { color: 'var(--dsw-alias-label-tertiary)', labelKey: 'bandUnknown' },
}

/** Ascending severity; the chip reports the maximum over a session's roles. */
const BAND_SEVERITY: Record<RoleBand, number> = {
  unknown: 0,
  quiet: 1,
  watch: 2,
  approaching: 3,
  over: 4,
}

/** Status → copy key. */
const STATUS_KEYS: Record<RoleStatus, EnhancedSubagentKey> = {
  running: 'statusRunning',
  idle: 'statusIdle',
  cold: 'statusCold',
}

/** The status copy key for one status. */
export function statusLabelKey(status: RoleStatus): EnhancedSubagentKey {
  return STATUS_KEYS[status]
}

/** The band's colour and name. */
export function bandTone(band: RoleBand): BandTone {
  return BAND_TONES[band]
}

/** One role's band, as the host classified it. */
export function bandOf(role: RoleEntry): RoleBand {
  return role.usage.band
}

/** What the role is doing: inside a turn, resident and waiting, or without a live child. */
export function statusOf(role: RoleEntry): RoleStatus {
  if (role.slot === null) return 'cold'
  if (role.slot.running) return 'running'
  return role.slot.resident ? 'idle' : 'cold'
}

/** Results this role's child has returned in this process. */
export function resultsOf(role: RoleEntry): number {
  return role.slot === null ? 0 : role.slot.results
}

/**
 * The worst band among a set of roles.
 * @param roles - roles of one session.
 * @returns the highest severity present; `unknown` for no roles.
 */
export function worstBand(roles: readonly RoleEntry[]): RoleBand {
  let worst: RoleBand = 'unknown'
  for (const role of roles) {
    const band = bandOf(role)
    if (BAND_SEVERITY[band] > BAND_SEVERITY[worst]) worst = band
  }
  return worst
}

/** The first eight characters of a child session id, as the panel shows it. */
export function shortId(childId: string): string {
  return childId.slice(0, 8)
}

/**
 * Render a token count with the host's own formatter, guarded for wire values.
 *
 * The panel must print the very reading `role_list` and the runtime notice print
 * — whole thousands and all — or a reader comparing the two finds one
 * measurement at two scales. The guard is the only thing added here: a number
 * the route could not have meant has no reading to show.
 * @param tokens - token count.
 * @returns the short form, e.g. `241k`, `900`, or `—` for a value that is not a count.
 */
export function formatTokens(tokens: number): string {
  return Number.isFinite(tokens) && tokens >= 0 ? hostFormatTokens(tokens) : UNKNOWN_VALUE
}

/** The host's bound on a rendered share, re-exported so both surfaces clamp alike. */
export { MAX_RENDERED_PERCENT }

/**
 * The share a ratio stands for, as the panel prints it.
 * @param ratio - occupancy share, when the host computed one.
 * @returns e.g. `4%`, or `>999%` past the readable bound.
 */
export function percentOf(ratio: number): string {
  const percent = Math.round(ratio * 100)
  if (!Number.isFinite(percent) || percent < 0) return UNKNOWN_VALUE
  return percent > MAX_RENDERED_PERCENT ? `>${MAX_RENDERED_PERCENT}%` : `${percent}%`
}

/**
 * One role's usage reading.
 *
 * Three readings degrade in order, and each one says what it is:
 * - estimate and budget → `18.2k/500k (4%)`
 * - estimate and a window but no budget → `18.2k/40k` (no share: the budget is
 *   what a share would be a share of)
 * - estimate alone → `18.2k`, and no reading at all → `—`.
 * @param usage - the role's resolved usage.
 * @returns the reading, never empty.
 */
export function usageLabel(usage: RoleUsageEntry): string {
  const estimated = usage.estimatedTokens
  if (estimated === undefined) return UNKNOWN_VALUE
  const estimate = formatTokens(estimated)
  const denominator = usage.budgetTokens ?? usage.contextWindow
  if (denominator === undefined) return estimate
  const pair = `${estimate}/${formatTokens(denominator)}`
  if (usage.budgetTokens === undefined) return pair
  const ratio = usage.ratio ?? (usage.budgetTokens > 0 ? estimated / usage.budgetTokens : 0)
  return `${pair} (${percentOf(ratio)})`
}

/** The copy key for a result count; English needs the singular, Chinese does not. */
export function resultsKey(count: number): EnhancedSubagentKey {
  return count === 1 ? 'roleResultsOne' : 'roleResultsOther'
}

/** The copy key for the chip's role count. */
export function chipKey(count: number): EnhancedSubagentKey {
  return count === 1 ? 'chipLabelOne' : 'chipLabelOther'
}

/** The role fields the panel edits, named as the wire reports them. */
export const ROLE_FIELDS = [
  'persona',
  'model',
  'preset',
  'budgetLimitTokens',
  'budgetRatio',
  'maxDepth',
] as const

/** One editable role field. */
export type RoleField = typeof ROLE_FIELDS[number]

/** Whether a field is the role's own value or the default it falls back to. */
export type FieldSource = 'inherited' | 'overridden'

/** Whether the role carries its own value for one field. */
export function fieldSource(role: RoleEntry, field: RoleField): FieldSource {
  return role[field] === undefined ? 'inherited' : 'overridden'
}

/** The copy key for one field's source marker. */
export function fieldSourceKey(source: FieldSource): EnhancedSubagentKey {
  return source === 'overridden' ? 'roleFieldOverridden' : 'roleFieldInherited'
}

/** Whether the role pins both budget forms, in which case the absolute one wins. */
export function budgetFormsClash(role: RoleEntry): boolean {
  return role.budgetLimitTokens !== undefined && role.budgetRatio !== undefined
}

/** The copy each editable field's row carries. */
export interface RoleFieldCopy {
  /** The row's label. */
  readonly label: EnhancedSubagentKey
  /** The line under it, when the label alone does not explain the field. */
  readonly hint?: EnhancedSubagentKey
}

/** Every editable field's copy, so a new field cannot arrive unlabelled. */
export const ROLE_FIELD_COPY: Record<RoleField, RoleFieldCopy> = {
  persona: { label: 'roleFieldPersona' },
  model: { label: 'roleFieldModel', hint: 'roleFieldModelHint' },
  preset: { label: 'roleFieldPreset' },
  budgetLimitTokens: { label: 'roleFieldBudgetTokens', hint: 'roleFieldBudgetTokensHint' },
  budgetRatio: { label: 'roleFieldBudgetRatio', hint: 'roleFieldBudgetRatioHint' },
  maxDepth: { label: 'roleFieldMaxDepth' },
}

/**
 * The `patch` key one field writes.
 *
 * The panel speaks the wire's field names; the patch body uses the tool's
 * names, which `readRolePatch` validates. Keeping the mapping here means the
 * component never spells a host field name itself.
 */
const PATCH_KEYS: Record<RoleField, string> = {
  persona: 'persona',
  model: 'model',
  preset: 'preset',
  budgetLimitTokens: 'budget_tokens',
  budgetRatio: 'budget_ratio',
  maxDepth: 'max_depth',
}

/** The patch key for one field. */
export function patchKeyOf(field: RoleField): string {
  return PATCH_KEYS[field]
}

/**
 * The lowest and highest ratio the settings form offers, mirrored here so the
 * batch control can stop at the same bounds.
 *
 * The host's `readRolePatch` is the authority: it accepts any ratio strictly
 * between 0 and the compaction engine's 0.8 threshold. A value inside these
 * bounds that the host still refuses is reported as a refusal, not silently
 * dropped.
 */
export const BUDGET_RATIO_MIN = 0.01

/** Highest ratio the panel's control offers; still below the engine's 0.8. */
export const BUDGET_RATIO_MAX = 0.79

/** Highest delegation-depth cap the host accepts. */
export const MAX_DEPTH_MAX = 64

/** What an edited field means for the role. */
export type FieldInput =
  | { readonly kind: 'clear' }
  | { readonly kind: 'set'; readonly value: string | number }
  | { readonly kind: 'invalid' }

/** The text one stored field shows. */
export function fieldText(role: RoleEntry, field: RoleField): string {
  const value = role[field]
  return value === undefined ? '' : String(value)
}

/**
 * Read what a field's text means, using the bounds the host's own reader
 * enforces (`src/role-fields.ts`): an integer budget of at least one, a ratio
 * strictly between zero and the engine threshold, and a depth cap up to 64.
 * An empty field is a clear, which the route encodes as `null`.
 * @param field - the field being edited.
 * @param text - the control's current text.
 * @returns what to write, or that the text is not a value this field accepts.
 */
export function readFieldInput(field: RoleField, text: string): FieldInput {
  const trimmed = text.trim()
  if (trimmed === '') return { kind: 'clear' }
  switch (field) {
    case 'persona':
    case 'model':
    case 'preset':
      return { kind: 'set', value: trimmed }
    case 'budgetLimitTokens': {
      const value = Number(trimmed)
      return Number.isSafeInteger(value) && value >= 1
        ? { kind: 'set', value }
        : { kind: 'invalid' }
    }
    case 'budgetRatio': {
      const value = Number(trimmed)
      return Number.isFinite(value) && value > 0 && value < 0.8
        ? { kind: 'set', value }
        : { kind: 'invalid' }
    }
    case 'maxDepth': {
      const value = Number(trimmed)
      return Number.isSafeInteger(value) && value >= 0 && value <= MAX_DEPTH_MAX
        ? { kind: 'set', value }
        : { kind: 'invalid' }
    }
  }
  // The switch covers `RoleField` exhaustively; this is the fence for a value
  // that reached the panel from outside its own union.
  return { kind: 'invalid' }
}

/** Whether the panel may offer compaction for a role. */
export function canCompact(role: RoleEntry): boolean {
  // A role without a child has nothing to compact, and the host refuses before
  // it would consider `resume`; a running child must not be compacted mid-task.
  return role.slot !== null && !role.slot.running
}

/** Whether compaction of this role has to wake a cold child first. */
export function compactWakesChild(role: RoleEntry): boolean {
  return statusOf(role) === 'cold'
}

/** Whether deleting this role offers to stop a child that is running right now. */
export function deleteOffersStop(role: RoleEntry): boolean {
  return statusOf(role) === 'running'
}

/** Whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** One optional string field, refusing a present value of another type. */
function optionalText(record: Record<string, unknown>, key: string, roleId: string): string | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new Error(`role ${roleId} has a non-string ${key}`)
  return value
}

/** One optional finite number field, refusing a present value of another type. */
function optionalNumber(record: Record<string, unknown>, key: string, roleId: string): number | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`role ${roleId} has a non-numeric ${key}`)
  }
  return value
}

/** One band name, defaulting to `unknown` for a name this build does not know. */
function readBand(value: unknown): RoleBand {
  return value === 'quiet' || value === 'watch' || value === 'approaching' || value === 'over'
    ? value
    : 'unknown'
}

/** One usage block, tolerant of a host that measures less than this build reads. */
function readUsage(raw: unknown, roleId: string): RoleUsageEntry {
  if (!isRecord(raw)) throw new Error(`role ${roleId} has no usage block`)
  const estimatedTokens = optionalNumber(raw, 'estimatedTokens', roleId)
  const contextWindow = optionalNumber(raw, 'contextWindow', roleId)
  const budgetTokens = optionalNumber(raw, 'budgetTokens', roleId)
  const ratio = optionalNumber(raw, 'ratio', roleId)
  return {
    band: readBand(raw.band),
    ...estimatedTokens === undefined ? {} : { estimatedTokens },
    ...contextWindow === undefined ? {} : { contextWindow },
    ...budgetTokens === undefined ? {} : { budgetTokens },
    ...ratio === undefined ? {} : { ratio },
  }
}

/** One child binding, or `null` when the role has no child. */
function readSlot(raw: unknown, roleId: string): RoleSlotEntry | null {
  if (raw === null || raw === undefined) return null
  if (!isRecord(raw)) throw new Error(`role ${roleId} has a malformed slot`)
  const childId = raw.childId
  if (typeof childId !== 'string' || childId === '') throw new Error(`role ${roleId} has a slot without a childId`)
  const count = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0
  return {
    childId,
    assigned: count(raw.assigned),
    resident: raw.resident === true,
    running: raw.running === true,
    results: count(raw.results),
    returned: raw.returned === true,
  }
}

/**
 * Read one role entry from the route's JSON.
 * @param raw - one element of the `roles` array.
 * @returns the validated entry.
 * @throws {Error} when the entry is not a role, so a broken host is visible.
 */
export function readRoleEntry(raw: unknown): RoleEntry {
  if (!isRecord(raw)) throw new Error('a role entry is not a JSON object')
  const roleId = raw.roleId
  const description = raw.description
  if (typeof roleId !== 'string' || roleId === '') throw new Error('a role entry has no roleId')
  if (typeof description !== 'string') throw new Error(`role ${roleId} has no description`)
  const persona = optionalText(raw, 'persona', roleId)
  const model = optionalText(raw, 'model', roleId)
  const preset = optionalText(raw, 'preset', roleId)
  const budgetLimitTokens = optionalNumber(raw, 'budgetLimitTokens', roleId)
  const budgetRatio = optionalNumber(raw, 'budgetRatio', roleId)
  const maxDepth = optionalNumber(raw, 'maxDepth', roleId)
  return {
    roleId,
    description,
    ...persona === undefined ? {} : { persona },
    ...model === undefined ? {} : { model },
    ...preset === undefined ? {} : { preset },
    ...budgetLimitTokens === undefined ? {} : { budgetLimitTokens },
    ...budgetRatio === undefined ? {} : { budgetRatio },
    ...maxDepth === undefined ? {} : { maxDepth },
    slot: readSlot(raw.slot, roleId),
    usage: readUsage(raw.usage, roleId),
  }
}

/**
 * Read the role list route's body.
 * @param payload - the parsed response.
 * @returns every role, in definition order.
 * @throws {Error} when the body is not `{ roles: [...] }`.
 */
export function readRoleList(payload: unknown): readonly RoleEntry[] {
  if (!isRecord(payload) || !Array.isArray(payload.roles)) {
    throw new Error('the role list response has no roles array')
  }
  return payload.roles.map(readRoleEntry)
}
