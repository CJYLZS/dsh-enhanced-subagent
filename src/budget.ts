/**
 * Budget resolution, band classification, and the five notice versions.
 *
 * One vocabulary is shared by the automatic runtime-context notice, `role_list`,
 * and `role_dispatch`'s compaction report: the `estimatedTokens` of the NEXT request, the routed
 * `contextWindow`, the resolved `budgetTokens`, the ratio between them, and the
 * band name. Reporting the next request (not the last provider sample) is what
 * makes a compaction visible immediately: it shrinks the surface, so the
 * estimate drops even though no new provider usage was recorded. Text changes
 * only when a result arrived (the `result #N` anchor) or when the band or
 * residency state changed, so snapshot de-duplication keeps exactly those
 * transitions.
 *
 * @module dsh-enhanced-subagent/budget
 */

import type { ResolvedConfig } from './config.ts'
import type { RoleRecordData } from './records.ts'

/** Occupancy band of one role's context against its budget. */
export type Band = 'quiet' | 'watch' | 'approaching' | 'over'

/**
 * What a measurement can tell us. Missing fields mean the host did not provide
 * a measurement source; the notice then reports state without numbers.
 */
export interface Measurement {
  /**
   * What the child's next model request would cost in tokens, when measurable.
   *
   * This is the surface re-priced from the last provider anchor, not the last
   * reported sample, so it reacts to compaction.
   */
  readonly estimatedTokens?: number | undefined
  /** Routed context window in tokens, when known. */
  readonly contextWindow?: number | undefined
}

/** Resolved budget and the values derived from it. */
export interface RoleUsage extends Measurement {
  /** Budget the measurement is compared against, when resolvable. */
  readonly budgetTokens?: number
  /** Measured occupancy share of the budget, when computable. */
  readonly ratio?: number
  /** Band, or `unknown` when there is no budget or no measurement. */
  readonly band: Band | 'unknown'
}

/**
 * Resolve one role's budget.
 *
 * The role's absolute budget wins over the configured default, which wins over
 * the routed window times the role's (or the configured) ratio. Without a
 * window there is no ratio budget: the plugin does not guess one.
 *
 * @param role - stored role definition.
 * @param config - validated plugin configuration.
 * @param contextWindow - routed window in tokens, when known.
 * @returns the budget in tokens, or `undefined` when it cannot be resolved.
 */
export function resolveBudgetTokens(
  role: RoleRecordData | undefined,
  config: ResolvedConfig,
  contextWindow: number | undefined,
): number | undefined {
  if (role?.budgetTokens !== undefined) return role.budgetTokens
  if (config.budgetTokens !== undefined) return config.budgetTokens
  const ratio = role?.budgetRatio ?? config.budgetRatio
  if (contextWindow === undefined || !Number.isFinite(contextWindow) || contextWindow <= 0) return undefined
  const budget = Math.round(contextWindow * ratio)
  return budget > 0 ? budget : undefined
}

/**
 * Classify occupancy against a budget.
 * @param estimatedTokens - estimated cost of the next request.
 * @param budgetTokens - resolved budget.
 * @param config - provides the two band thresholds.
 * @returns the band; bands are inclusive at their threshold.
 */
export function bandOf(estimatedTokens: number, budgetTokens: number, config: ResolvedConfig): Band {
  const ratio = estimatedTokens / budgetTokens
  if (ratio >= 1) return 'over'
  if (ratio >= config.approachRatio) return 'approaching'
  if (ratio >= config.watchRatio) return 'watch'
  return 'quiet'
}

/**
 * Resolve the complete usage view of one role.
 * @param role - stored role definition.
 * @param config - validated plugin configuration.
 * @param measurement - latest measurement, when any.
 * @returns usage with the band filled in, or `unknown` when it cannot be classified.
 */
export function resolveUsage(role: RoleRecordData | undefined, config: ResolvedConfig, measurement: Measurement): RoleUsage {
  const budgetTokens = resolveBudgetTokens(role, config, measurement.contextWindow)
  const estimatedTokens = measurement.estimatedTokens
  if (budgetTokens === undefined || estimatedTokens === undefined) {
    return {
      ...measurement,
      ...budgetTokens === undefined ? {} : { budgetTokens },
      band: 'unknown',
    }
  }
  const ratio = estimatedTokens / budgetTokens
  return {
    ...measurement,
    budgetTokens,
    ratio,
    band: bandOf(estimatedTokens, budgetTokens, config),
  }
}

/**
 * Render a token count the way every surface reports it: whole thousands above
 * one thousand, exact below.
 * @param tokens - token count.
 * @returns the short form, e.g. `241k` or `900`.
 */
export function formatTokens(tokens: number): string {
  if (tokens < 1_000) return String(Math.round(tokens))
  if (tokens < 1_000_000) return `${Math.round(tokens / 1_000)}k`
  return `${(tokens / 1_000_000).toFixed(1)}M`
}

/**
 * Highest occupancy percentage rendered before it stops carrying information.
 *
 * A one-token budget yields figures such as `777300%`, which say nothing a
 * reader can act on; past this bound the share is reported as `>999%` and the
 * band keeps carrying the meaning.
 */
export const MAX_RENDERED_PERCENT = 999

/**
 * Render occupancy as `241k/300k (80%)` or, with a suffix, `241k/300k (80%, watch)`.
 * @param usage - usage whose budget and pressure are known.
 * @param suffix - optional band suffix.
 * @returns the clause body.
 */
export function formatOccupancy(usage: RoleUsage, suffix?: string): string {
  const pressure = usage.estimatedTokens ?? 0
  const budget = usage.budgetTokens ?? 0
  const percent = budget > 0 ? Math.round((pressure / budget) * 100) : 0
  const share = percent > MAX_RENDERED_PERCENT ? `>${MAX_RENDERED_PERCENT}%` : `${percent}%`
  const tail = suffix === undefined ? share : `${share}, ${suffix}`
  return `${formatTokens(pressure)}/${formatTokens(budget)} (${tail})`
}

/** Everything the notice renderer needs about one role. */
export interface NoticeRole {
  /** Role id as addressed by the tools. */
  readonly roleId: string
  /** Latest usage; `band: 'unknown'` when no measurement source exists. */
  readonly usage: RoleUsage
  /** Results observed since this role's child was bound (the `result #N` anchor). */
  readonly results: number
  /** Whether a result arrived after the latest assignment. */
  readonly returned: boolean
  /** Whether the child currently has a live Agent (resident). */
  readonly resident: boolean
  /** Whether the resident child is inside a turn or maintenance task. */
  readonly running: boolean
}

/**
 * Render one role's notice line, or `''` when the role has nothing to report.
 *
 * The five versions live here. Each carries its time condition inside the
 * sentence: what to do depends on whether the current task still needs the
 * role, and an over-budget role is only refused at the next dispatch.
 *
 * @param role - current state of one role.
 * @returns one line without a trailing newline, or `''`.
 */
export function renderNoticeLine(role: NoticeRole): string {
  const { roleId, usage, results, resident, running } = role
  const overBudget = usage.band === 'over'
  const runningOverBudget = resident && running && overBudget

  if (runningOverBudget) {
    const numbers = usage.budgetTokens === undefined
      ? ''
      : ` (${formatTokens(usage.estimatedTokens ?? 0)}/${formatTokens(usage.budgetTokens)})`
    return `Role ${roleId} is over budget${numbers} and still running.`
      + ' Do not compact it now; compact as soon as it settles.'
  }
  // A resident child that is still working reports once it settles.
  if (resident && running && usage.band === 'watch') return ''
  if (!role.returned && (usage.band === 'quiet' || usage.band === 'unknown')) return ''

  const context = usage.budgetTokens === undefined
    ? ''
    : usage.band === 'over'
      ? ` Context ${formatTokens(usage.estimatedTokens ?? 0)}/${formatTokens(usage.budgetTokens)} (over budget).`
      : usage.band === 'approaching'
        ? ` Context ${formatOccupancy(usage, 'approaching')}.`
        : ` Context ${formatOccupancy(usage)}.`

  // The result counter is the stability anchor; a role whose child has not returned yet says so instead.
  const head = results > 0
    ? `Role ${roleId} returned (result #${results}).${context}`
    : `Role ${roleId} has no result yet.${context}`
  if (usage.band === 'over') {
    return `${head} role_dispatch will be refused until you compact it.`
      + ' Compact it once this task\'s assignments are finished by passing compact: true to the next one.'
  }
  if (usage.band === 'approaching') {
    return `${head} If this task still needs this role, compact after its current batch of assignments;`
      + ' if its part is finished, compact now.'
  }
  return `${head} Do not compact between steps of the current task;`
    + " compact once this role's assignments for the task are finished."
}

/**
 * Render the runtime-context contribution.
 * @param roles - every role of the calling session, in definition order.
 * @returns the joined lines, or `''` when no role reports anything.
 */
export function renderNotice(roles: readonly NoticeRole[]): string {
  return roles
    .map(renderNoticeLine)
    .filter(line => line !== '')
    .join('\n')
}
