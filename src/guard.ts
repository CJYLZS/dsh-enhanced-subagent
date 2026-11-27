/**
 * The official-`subagent` guard.
 *
 * The official tool is registered on the preset layer, which is more inner than
 * this plugin's global layer, so a plugin cannot shadow it. A guard is the only
 * reversible way to steer a model that already has roles: `ctx.tools.guard` can
 * only deny, never allow, and it only sees model-initiated calls.
 *
 * The denial happens only while the calling session already has roles — a
 * session that never created one must still be able to delegate — and only for
 * `subagent` itself. `subagent_fork` is untouched: it inherits the parent's
 * context, which a role cannot reproduce.
 *
 * @module dsh-enhanced-subagent/guard
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ResolvedConfig, OfficialSubagentMode } from './config.ts'
import type { RosterStore } from './roster.ts'

/** Stable error code recorded beside the model-facing denial. */
export const GUARD_CODE = 'USE_ROLE_TOOLS'

/** The only official tool this guard inspects. */
const GUARDED_TOOL = 'subagent'

/** Inputs of the pure guard decision. */
export interface GuardInput {
  /** Name of the tool the model is calling. */
  readonly toolName: string
  /** Whether the calling session defines at least one role. */
  readonly hasRoles: boolean
  /** Configured disposition of the official tool. */
  readonly mode: OfficialSubagentMode
  /** Role ids of the calling session, for the denial text. */
  readonly roleIds: readonly string[]
}

/** Structured denial, matching the host's `ToolGuardDenial` fields. */
export interface GuardDenial {
  /** Model-facing reason. */
  readonly reason: string
  /** Structured identity recorded on the failed call. */
  readonly info: {
    /** Owning plugin. */
    readonly name: string
    /** Stable code for this denial. */
    readonly code: string
  }
}

/**
 * Render the denial text listing the session's roles and the two usable paths.
 * @param roleIds - role ids of the calling session.
 * @returns the model-facing reason.
 */
export function renderGuardReason(roleIds: readonly string[]): string {
  const names = roleIds.map(id => `"${id}"`).join(', ')
  return `This session has roles (${names}); assign recurring work with`
    + ' role_dispatch({ role, task }) and one-off work with subagent_once({ description, prompt }).'
    + ' The official subagent tool starts an unrelated child that cannot be addressed again.'
}

/**
 * Decide whether one model-initiated call is denied.
 * @param input - tool name, session role state, and configured disposition.
 * @returns the denial, or `undefined` when the call stays allowed.
 */
export function guardDecision(input: GuardInput): GuardDenial | undefined {
  if (input.mode === 'allow') return undefined
  if (input.toolName !== GUARDED_TOOL) return undefined
  if (!input.hasRoles) return undefined
  return {
    reason: renderGuardReason(input.roleIds),
    info: { name: 'dsh-enhanced-subagent', code: GUARD_CODE },
  }
}

/**
 * Register the guard with the tool registry.
 *
 * The listener is evaluated for every model-initiated call of every agent, so it
 * exits on the tool name and the session's role count before building any text.
 * Child sessions have no roles of their own, which is what keeps a delegated
 * child able to delegate further.
 *
 * @param ctx - plugin context with the `tools` service.
 * @param deps - configuration and per-session rosters.
 */
export function registerGuard(ctx: Context, deps: GuardDeps): void {
  ctx.effect(() => ctx.tools.guard((exec) => {
    const agent = exec.agent
    if (agent === undefined) return undefined
    const roster = deps.roster.stateOf(agent.session)
    return guardDecision({
      toolName: exec.name,
      hasRoles: roster.hasRoles(),
      mode: deps.config.officialSubagent,
      roleIds: roster.roleIds(),
    })
  }))
}

/** What the guard reads. */
export interface GuardDeps {
  /** Validated configuration. */
  readonly config: ResolvedConfig
  /** Per-session rosters. */
  readonly roster: RosterStore
}
