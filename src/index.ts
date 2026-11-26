/**
 * dsh-enhanced-subagent: reusable subagent roles for DeepSeek Harness.
 *
 * The plugin contributes six tools (`role_create`, `role_list`, `role_dispatch`,
 * `role_compact`, `role_delete`, `subagent_once`), one prompt section, one
 * runtime-context contribution, and one guard over the official `subagent`
 * tool. Roles and bindings live only in the parent session's plugin records.
 *
 * No `Config` schema is exported: `apply()` validates the raw loader value
 * itself, so a deployment cannot end up with a second, partially executable
 * definition of the same keys. The plugin-record API is checked while this
 * module loads (see `./session-api.ts`); a host below the floor fails with its
 * own version in the message instead of silently forgetting roles.
 *
 * @module dsh-enhanced-subagent
 */

import type { Context } from '@deepseek-ai/cordis'
import { resolveConfig } from './config.ts'
import { registerGuard } from './guard.ts'
import { registerPrompt } from './prompt.ts'
import { trackResults } from './results.ts'
import { RosterStore } from './roster.ts'
import { registerDispatchTools } from './tools/dispatch.ts'
import { registerOnceTool } from './tools/once.ts'
import { registerRoleTools } from './tools/roles.ts'

/** Cordis plugin name; matches the row id in `cordis.patch.yml`. */
export const name = 'enhanced-subagent'

/**
 * Services this plugin cannot work without.
 *
 * `tokenMeter`, `sessionQuery`, and `compaction` are deliberately absent: the
 * first two are optional measurement sources, and a deployment without a
 * compaction backend still gets every other tool, with `role_compact` reporting
 * the missing service instead of guessing.
 */
export const inject = ['tools', 'systemPrompt', 'agents', 'subagents']

/**
 * Install the plugin.
 * @param ctx - plugin context.
 * @param config - raw `cordis.yml` config; validated here, never defaulted silently.
 * @throws {import('./config.ts').ConfigError} when the config has an unknown key or an out-of-range value.
 */
export function apply(ctx: Context, config?: unknown): void {
  const resolved = resolveConfig(config)
  const roster = new RosterStore()
  const deps = { config: resolved, roster }

  registerPrompt(ctx, deps)
  registerGuard(ctx, deps)
  trackResults(ctx, roster)
  registerRoleTools(ctx, deps)
  registerDispatchTools(ctx, deps)
  registerOnceTool(ctx, deps)
}
