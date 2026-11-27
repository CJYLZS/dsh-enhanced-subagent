/**
 * Host-facing facts this plugin reads at load time and at call time.
 *
 * Every `@deepseek-ai/*` reference here except `@deepseek-ai/dsh-session` is
 * type-only: services are reached through `ctx.get(...)` at runtime, so this
 * package never loads a second copy of a host module. `@deepseek-ai/dsh-session`
 * is the single runtime import, because plugin records are written and read
 * through its functions (`appendPluginRecord` / `pluginRecordOf`).
 *
 * @module dsh-enhanced-subagent/host
 */

// Type-only: they merge `Context` with `tools`, `subagents`, `agents`,
// `systemPrompt`, `tokenMeter`, `sessionQuery`, `compaction`, and `agents`, and
// they merge `AssembleContext` with the calling `agent`.
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type { CompactionEngine } from '@deepseek-ai/dsh-compaction'
import type {} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-subagent'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-token-meter'
import type {} from '@deepseek-ai/dsh-tools'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'

/** Oldest `@deepseek-ai/dsh-session` the plugin record API was verified against. */
export const HOST_SESSION_FLOOR = '0.2.2-rc.1'

/**
 * Read the installed host's `@deepseek-ai/dsh-session` version.
 *
 * A version is the one thing that makes a failed load actionable, and no
 * service exposes it, so it is read from the resolved package manifest. The
 * lookup is best effort: an unresolvable manifest leaves the version unknown
 * rather than failing the load for a diagnostic.
 *
 * @returns the installed version, or `'unknown'` when it cannot be read.
 */
export function hostSessionVersion(): string {
  return readPackageVersion('@deepseek-ai/dsh-session')
}

/**
 * Read one installed package version through Node's resolver.
 * @param specifier - package name whose `package.json` is read.
 * @returns the declared version, or `'unknown'`.
 */
function readPackageVersion(specifier: string): string {
  try {
    const require = createRequire(import.meta.url)
    const manifest: unknown = JSON.parse(readFileSync(require.resolve(`${specifier}/package.json`), 'utf8'))
    if (typeof manifest === 'object' && manifest !== null && 'version' in manifest) {
      const version = manifest.version
      if (typeof version === 'string') return version
    }
    return 'unknown'
  } catch {
    // A missing or unreadable manifest only loses the diagnostic, never the plugin.
    return 'unknown'
  }
}

/**
 * Build the model-facing message for a host that cannot store plugin records.
 * @param version - installed host version, or `'unknown'`.
 * @returns the operator-facing failure text.
 */
export function missingRecordApiMessage(version: string): string {
  return `dsh-enhanced-subagent requires @deepseek-ai/dsh-session >= ${HOST_SESSION_FLOOR}`
    + ' (appendPluginRecord/pluginRecordOf); this host provides'
    + ` @deepseek-ai/dsh-session ${version} and cannot store roles, so the plugin refuses to load`
    + ' instead of silently forgetting them'
}

/**
 * Build the content blocks for one plain-text child prompt.
 * @param text - prompt text.
 * @returns the content array a subagent start or message accepts.
 */
export function textContent(text: string): ContentBlock[] {
  return [{ type: 'text', text }]
}

/**
 * Signature of the direct-child release the current host exposes.
 *
 * The 0.2.2 development series removed and later re-added a
 * `drainChildren(parent, childIds)` method; released hosts expose only
 * `drainDescendants(parents)`, which would release every sibling too. The
 * caller therefore probes for it and reports when the host cannot release
 * exactly one child.
 */
export interface HostDrainChildren {
  /**
   * Release selected resident direct children of one exact live parent.
   * @param parent - exact live direct parent.
   * @param childIds - durable direct-child ids to release.
   * @returns once every selected activation released its execution handle.
   */
  drainChildren(parent: Agent, childIds: readonly SessionId[]): Promise<void>
}

/**
 * Read the host's direct-child release, when it has one.
 * @param subagents - the host subagent runtime.
 * @returns the method, or `undefined` on hosts that only drain whole subtrees.
 */
export function hostDrainChildren(subagents: object): HostDrainChildren['drainChildren'] | undefined {
  if (!('drainChildren' in subagents)) return undefined
  const drain = subagents.drainChildren
  return typeof drain === 'function'
    ? (drain as HostDrainChildren['drainChildren'])
    : undefined
}

/**
 * Resolve the compaction backend that owns one child's context.
 *
 * Web and desktop bundles disable the host-plane `compaction-basic` row and
 * mount compaction inside every agent preset (`isolate: { compaction: true }`),
 * so the service is reachable only through the preset mount that owns the
 * Agent: `agentPresets.serviceFor(agent, 'compaction')` reads a service supplied
 * inside an Agent's isolated preset group. Headless compositions keep the
 * backend on the host context and have no preset registry, which is why the
 * host context and the Agent's own context remain fallbacks.
 *
 * @param ctx - plugin context, which sees only the host-plane composition.
 * @param agent - the child Agent whose surface is compacted, when it is live.
 * @returns the backend, or `undefined` when this composition reaches none.
 */
export function compactionFor(ctx: Context, agent: Agent | undefined): CompactionEngine | undefined {
  if (agent !== undefined) {
    const scoped = ctx.get('agentPresets')?.serviceFor(agent, 'compaction')
    if (scoped !== undefined) return scoped
  }
  return agent?.ctx.get('compaction') ?? ctx.get('compaction')
}

/**
 * Build the model-facing failure for a composition with no reachable backend.
 * @param roleId - role whose child could not be compacted.
 * @returns the explanation with the composition fact and the fix.
 */
export function noCompactionBackendMessage(roleId: string): string {
  return `role "${roleId}" cannot be compacted: this composition has no reachable compaction backend.`
    + ' Web and desktop compositions mount compaction inside each agent preset'
    + ' (`cordis:group` with `isolate: { compaction: true }`) and expose it through the preset mount,'
    + ' which this child has none of. Mount @deepseek-ai/dsh-compaction-basic in the preset'
    + ' that starts the role, then retry'
}
