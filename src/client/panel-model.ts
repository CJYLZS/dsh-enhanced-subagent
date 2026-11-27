/**
 * Everything the role panel and the session-header chip decide, as data.
 *
 * The two surfaces draw one store's snapshot, so the decisions they share live
 * here instead of in either component: what a usage reading says in the width a
 * row has, which activity a role is in, what the header chip has to report, how
 * a role's budget is edited, and how the host's catalogues become choices. The
 * component files turn these answers into controls; this module imports no
 * React, so Node's type-stripping test runner can reach every branch.
 *
 * The wire shape mirrors what the host routes send (`roleEntry()` in
 * `src/view.ts`, `readRoleOptions()` in `src/role-options.ts`), field for field.
 * It is re-declared rather than imported: the client half may import
 * `@deepseek-ai/*` only as types, and the host modules that produce this JSON
 * drag the whole host graph in with them.
 *
 * One rule runs through all of it: the wire vocabulary stays on the wire. A
 * band name or a lifecycle name is what `role_list` reports to the model; a
 * person sees a percentage, a glyph, and a sentence about what to do next. See
 * the note `.agents/notes/implemented/feature/2026-11-27-panel-ui-align.md`.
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

/**
 * What a role is doing right now.
 *
 * Three values, and only the first two are distinguishable on screen: the
 * activity reaches a person as a glyph, and these names reach the accessible
 * name.
 */
export type RoleActivity = 'running' | 'idle' | 'dormant'

/** Activity → the word its accessible name uses. */
const ACTIVITY_KEYS: Record<RoleActivity, EnhancedSubagentKey> = {
  running: 'stateRunning',
  idle: 'stateIdle',
  dormant: 'stateDormant',
}

/** The accessible word for one activity. */
export function activityLabelKey(activity: RoleActivity): EnhancedSubagentKey {
  return ACTIVITY_KEYS[activity]
}

/** One role's band, as the host classified it. */
export function bandOf(role: RoleEntry): RoleBand {
  return role.usage.band
}

/**
 * What the role is doing: inside a turn, resident and waiting, or without a
 * live child.
 *
 * The host derives `running` from the resident agent, so `running` without
 * `resident` cannot come from it; treating that pair as dormant keeps the row
 * honest if an older or partial payload ever sends it — the row would
 * otherwise show a spinner for a child nobody can address, and hide the
 * compaction that is in fact available.
 */
export function activityOf(role: RoleEntry): RoleActivity {
  if (role.slot === null) return 'dormant'
  if (!role.slot.resident) return 'dormant'
  return role.slot.running ? 'running' : 'idle'
}

/** Results this role's child has returned in this process. */
export function resultsOf(role: RoleEntry): number {
  return role.slot === null ? 0 : role.slot.results
}

/** What the header chip has to say, in priority order. */
export type ChipState = 'over' | 'running' | 'none'

/**
 * The one thing the header chip reports about a session.
 *
 * Over budget outranks running: a session that is both still has to see the
 * state that changes what the next dispatch does. No roles at all is `null`,
 * because the chip renders nothing in that case.
 * @param roles - roles of one session.
 * @returns the state to draw, or `null` when the chip has nothing to report.
 */
export function chipState(roles: readonly RoleEntry[]): ChipState | null {
  if (roles.length === 0) return null
  if (roles.some(role => bandOf(role) === 'over')) return 'over'
  if (roles.some(role => activityOf(role) === 'running')) return 'running'
  return 'none'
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
 * One role's usage reading on a row: the share when there is one, the estimate
 * when the share is unanswerable, and a dash when nothing is measurable.
 *
 * The row has room for one number, and the share is the one that answers "how
 * close is it". Both absolute readings stay in the expanded area, where the
 * sentence `18k / 300k (80%)` is spelled out.
 * @param usage - the role's resolved usage.
 * @returns e.g. `80%`, `241k`, or `—`.
 */
export function rowUsage(usage: RoleUsageEntry): string {
  if (usage.ratio !== undefined) return percentOf(usage.ratio)
  const estimated = usage.estimatedTokens
  if (estimated === undefined) return UNKNOWN_VALUE
  return formatTokens(estimated)
}

/**
 * One role's full usage reading, for the expanded area.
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

/** The copy key for the chip's one full sentence, by what it has to report. */
export function chipAriaKey(state: ChipState): EnhancedSubagentKey {
  return state === 'over' ? 'chipAriaOver' : state === 'running' ? 'chipAriaRunning' : 'chipAria'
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

/**
 * Every editable field's copy, so a new field cannot arrive unlabelled.
 *
 * `model` and `preset` have no hint: they are lists taken from the host, and a
 * list explains itself in a way a sentence about a text field does not. The
 * budget's labels are used only by the form that shows the chosen form's one
 * number, because the two fields are never on screen at once.
 */
export const ROLE_FIELD_COPY: Record<RoleField, RoleFieldCopy> = {
  persona: { label: 'roleFieldPersona' },
  model: { label: 'roleFieldModel', hint: 'roleFieldModelHint' },
  preset: { label: 'roleFieldPreset' },
  budgetLimitTokens: { label: 'roleFieldBudgetTokens', hint: 'roleFieldBudgetTokensHint' },
  budgetRatio: { label: 'roleFieldBudgetRatio', hint: 'roleFieldBudgetRatioHint' },
  maxDepth: { label: 'roleFieldMaxDepth', hint: 'roleFieldMaxDepthHint' },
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

/** Which of the two budget forms a role's own settings use. */
export type BudgetMode = 'ratio' | 'tokens'

/**
 * Which budget form one role is set to.
 *
 * An absolute cap wins over a share (`resolveUsage` decides the same way), so a
 * role carrying both is shown on the cap. `role_create` can still produce that
 * pair; the panel path cannot, because switching the form writes both keys.
 */
export function budgetModeOf(role: RoleEntry): BudgetMode {
  return role.budgetLimitTokens === undefined ? 'ratio' : 'tokens'
}

/**
 * The patch that makes one budget form the role's own.
 *
 * Two keys, always: the chosen form's value and `null` for the other. Writing
 * only one would leave a role carrying both forms, which is the state the single
 * control exists to make unreachable.
 * @param mode - the form the user picked.
 * @param value - its value, or `null` while it is empty.
 * @returns the patch body.
 */
export function budgetPatchOf(mode: BudgetMode, value: number | null): Record<string, number | null> {
  return mode === 'tokens'
    ? { budget_tokens: value, budget_ratio: null }
    : { budget_ratio: value, budget_tokens: null }
}

/** The percent one stored share shows in the control. */
export function percentTextOf(ratio: number | undefined): string {
  return ratio === undefined ? '' : String(Math.round(ratio * 100))
}

/**
 * The lowest and highest ratio the panel's control offers, mirrored from the
 * settings form so one gesture cannot produce a value the other refuses.
 *
 * The host's `readRolePatch` is the authority: it accepts any ratio strictly
 * between 0 and the compaction engine's 0.8 threshold. A value inside these
 * bounds that the host still refuses is reported as a refusal, not silently
 * dropped.
 */
export const BUDGET_RATIO_MIN = 0.01

/** Highest ratio the panel's control offers; still below the engine's 0.8. */
export const BUDGET_RATIO_MAX = 0.79

/** The percent bounds the budget control shows, derived from the ratio bounds. */
export const BUDGET_PERCENT_MIN = Math.ceil(BUDGET_RATIO_MIN * 100)

/** Highest percent the budget control offers; the host still owns the ceiling. */
export const BUDGET_PERCENT_MAX = Math.floor(BUDGET_RATIO_MAX * 100)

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
 * enforces (`src/role-fields.ts`): an integer budget of at least one, a share
 * strictly inside the engine threshold, and a depth cap up to 64.
 *
 * The share is read as the **percent** the control shows: `50` means half the
 * window, and the ratio it returns is `0.5`. Nobody types `0.5` at a form that
 * prints `%`, and a control that accepted both would be two answers to one
 * question.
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
      const percent = Number(trimmed)
      if (!Number.isFinite(percent) || percent < BUDGET_PERCENT_MIN || percent > BUDGET_PERCENT_MAX) {
        return { kind: 'invalid' }
      }
      return { kind: 'set', value: Math.round(percent) / 100 }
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

/** Whether compaction of this role has to wake a dormant child first. */
export function compactWakesChild(role: RoleEntry): boolean {
  return activityOf(role) === 'dormant'
}

/** Whether deleting this role offers to stop a child that is running right now. */
export function deleteOffersStop(role: RoleEntry): boolean {
  return activityOf(role) === 'running'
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

/**
 * One band name, defaulting to `unknown` for a name this build does not know.
 *
 * `unknown` is the host's own word for "no comparable reading", and it is also
 * what a newer host's band degrades to here. The panel draws such a row as a
 * dash rather than a word, so the degradation costs a number, not a mystery.
 */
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

/**
 * One agent preset the deployment offers, as `GET .../options` reports it.
 *
 * The shape is the host's `AgentPresetRow`: `name`/`description` are what a
 * preset published about itself, and a shipped preset publishes neither — those
 * get their names from {@link PRESET_NAME_KEYS}.
 */
export interface AgentPresetOption {
  /** Stable preset id; also the label's fallback. */
  readonly id: string
  /** Whether a session naming no preset composes this one. */
  readonly isDefault: boolean
  /** Display name the preset published. */
  readonly name?: string
  /** One sentence on what this preset is for. */
  readonly description?: string
  /** Why this preset cannot compose a session; absent when it can. */
  readonly broken?: string
}

/** One model inside a provider's group. */
export interface ModelOption {
  /** Model id the route accepts. */
  readonly id: string
  /** Human-readable model name. */
  readonly name: string
}

/** Every model one provider route advertises. */
export interface ModelGroup {
  /** Provider route key. */
  readonly provider: string
  /** Human-readable provider name. */
  readonly providerName: string
  /** Its models, in catalogue order. */
  readonly models: readonly ModelOption[]
}

/**
 * What `GET /dsh-enhanced-subagent/options` answered.
 *
 * Each key is independently absent: a deployment may serve presets and no LLM
 * catalogue, or the reverse, and that is a normal composition rather than an
 * error. The panel reads an absent key as "no list here" and falls back to its
 * text control.
 */
export interface RoleOptions {
  /** Presets this deployment offers, when it serves the preset registry. */
  readonly presets?: readonly AgentPresetOption[]
  /** Providers and their models, when it serves the LLM runtime. */
  readonly models?: readonly ModelGroup[]
}

/** One optional string on a catalogue row; a wrong type drops the row. */
function catalogueText(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' && value !== '' ? value : undefined
}

/** Read the presets half of the options body, dropping rows it cannot use. */
function readPresetOptions(raw: unknown): readonly AgentPresetOption[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const presets: AgentPresetOption[] = []
  for (const entry of raw) {
    if (!isRecord(entry)) continue
    const id = catalogueText(entry, 'id')
    if (id === undefined) continue
    const name = catalogueText(entry, 'name')
    const description = catalogueText(entry, 'description')
    const broken = catalogueText(entry, 'broken')
    presets.push({
      id,
      isDefault: entry.isDefault === true,
      ...name === undefined ? {} : { name },
      ...description === undefined ? {} : { description },
      ...broken === undefined ? {} : { broken },
    })
  }
  return presets
}

/** Read the models half of the options body, dropping rows it cannot use. */
function readModelOptions(raw: unknown): readonly ModelGroup[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const groups: ModelGroup[] = []
  for (const entry of raw) {
    if (!isRecord(entry)) continue
    const provider = catalogueText(entry, 'provider')
    if (provider === undefined) continue
    const providerName = catalogueText(entry, 'providerName') ?? provider
    const models: ModelOption[] = []
    if (Array.isArray(entry.models)) {
      for (const model of entry.models) {
        if (!isRecord(model)) continue
        const id = catalogueText(model, 'id')
        if (id === undefined) continue
        models.push({ id, name: catalogueText(model, 'name') ?? id })
      }
    }
    if (models.length > 0) groups.push({ provider, providerName, models })
  }
  return groups
}

/**
 * Read the options route's body.
 *
 * Nothing here throws: the route is a convenience in front of a form, and a
 * catalogue the host could not produce is simply absent. A malformed body is
 * the same absence, because the alternative is a panel that cannot be used to
 * change a role at all.
 * @param payload - the parsed response, or anything else.
 * @returns whichever catalogues the body carries.
 */
export function readRoleOptions(payload: unknown): RoleOptions {
  if (!isRecord(payload)) return {}
  const presets = payload.presets === undefined ? undefined : readPresetOptions(payload.presets)
  const models = payload.models === undefined ? undefined : readModelOptions(payload.models)
  return {
    ...presets === undefined ? {} : { presets },
    ...models === undefined ? {} : { models },
  }
}

/**
 * The names of the shipped presets, which publish no name of their own.
 *
 * Only the four ids this build knows get a word. A preset the host adds later
 * shows up under its id until a copy key is added here — a degradation worth
 * naming in a comment rather than mistaking for a defect.
 */
const PRESET_NAME_KEYS: Record<string, EnhancedSubagentKey> = {
  standard: 'rolePresetStandard',
  ptc: 'rolePresetPtc',
  minimal: 'rolePresetMinimal',
  cordis: 'rolePresetCordis',
}

/** One choice a select offers. */
export interface Choice {
  /** What the control submits. */
  readonly value: string
  /** What the option prints. */
  readonly label: string
  /** The line a hover shows, when the catalogue had one. */
  readonly description?: string
  /** Whether the entry cannot be picked (a preset that failed to load). */
  readonly disabled?: boolean
  /** The `<optgroup>` this option belongs under, when the control groups. */
  readonly group?: string
}

/** The label one preset shows. */
function presetLabel(preset: AgentPresetOption, t: (key: EnhancedSubagentKey) => string): string {
  const fallback = PRESET_NAME_KEYS[preset.id]
  return preset.name ?? (fallback === undefined ? preset.id : t(fallback))
}

/**
 * The presets a role's control offers.
 *
 * Two things the catalogue cannot say on its own: a preset that failed to
 * activate is listed but not selectable (with the reason in its label), and a
 * role pinned to a preset this deployment no longer declares keeps its current
 * value as an extra option — silently jumping the role to the default would be
 * a change nobody asked for.
 * @param presets - the catalogue, or `undefined` when the deployment serves none.
 * @param current - the role's own preset, when it has one.
 * @param t - copy for this namespace.
 * @returns the choices, empty when there is no catalogue to offer.
 */
export function presetChoices(
  presets: readonly AgentPresetOption[] | undefined,
  current: string | undefined,
  t: (key: EnhancedSubagentKey) => string,
): readonly Choice[] {
  if (presets === undefined) return []
  const choices: Choice[] = presets.map((preset) => {
    const label = presetLabel(preset, t)
    return {
      value: preset.id,
      label: preset.broken === undefined ? label : `${label} · ${t('rolePresetBroken')}`,
      ...preset.description === undefined ? {} : { description: preset.description },
      ...preset.broken === undefined ? {} : { disabled: true },
    }
  })
  if (current !== undefined && !presets.some(preset => preset.id === current)) {
    choices.push({ value: current, label: current })
  }
  return choices
}

/**
 * The models a role's control offers.
 *
 * Each value is the `provider/model` route the role field stores; the label
 * carries the model's name and the route beside it, which is how the host's own
 * subagent settings present a model. A route the catalogue does not carry (the
 * provider was removed, or the role pins a bare model id) is kept as an
 * ungrouped first option instead of being dropped.
 * @param groups - the catalogue, or `undefined` when the deployment serves none.
 * @param current - the role's own route, when it has one.
 * @returns the choices, empty when there is no catalogue to offer.
 */
export function modelChoices(
  groups: readonly ModelGroup[] | undefined,
  current: string | undefined,
): readonly Choice[] {
  if (groups === undefined) return []
  const choices: Choice[] = []
  const seen = new Set<string>()
  for (const group of groups) {
    for (const model of group.models) {
      const value = `${group.provider}/${model.id}`
      if (seen.has(value)) continue
      seen.add(value)
      choices.push({
        value,
        label: `${model.name} · ${value}`,
        group: group.providerName,
      })
    }
  }
  if (current !== undefined && !seen.has(current)) {
    choices.unshift({ value: current, label: current })
  }
  return choices
}
