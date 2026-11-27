/**
 * dsh-enhanced-subagent: reusable subagent roles for DeepSeek Harness.
 *
 * The plugin contributes five tools (`role_create`, `role_list`, `role_dispatch`,
 * `role_delete`, `subagent_once`), one prompt section, one runtime-context
 * contribution, one guard over the official `subagent` tool, and — where the
 * composition serves a web server — the same-origin routes the role panel reads
 * and writes through. Roles and bindings live only in the parent session's
 * plugin records. Compaction is a parameter of `role_dispatch`, not a tool of
 * its own: the panel compacts through the routes, and the model compacts as
 * part of an assignment it was making anyway.
 *
 * {@link Config} is the settings schema: it carries types, defaults, and
 * per-field ranges only, because the settings shell rebuilds schemas by JSON
 * round-tripping them and a callback would lose the names it referenced.
 * Cross-field validation stays in `resolveConfig`, which returns a live view:
 * every field reads the loader's volatile reference on access, so a settings
 * edit reaches the next call without remounting the plugin. The plugin-record
 * API is checked while this module loads (see `./session-api.ts`); a host below
 * the floor fails with its own version in the message instead of silently
 * forgetting roles.
 *
 * @module dsh-enhanced-subagent
 */

import type { Context } from '@deepseek-ai/cordis'
import { Config, resolveConfig } from './config.ts'
import { registerGuard } from './guard.ts'
import { registerPrompt } from './prompt.ts'
import { trackResults } from './results.ts'
import { RosterStore } from './roster.ts'
import { registerRoleRoutes } from './routes.ts'
import { installSettingsPolicy } from './settings.ts'
import { registerDispatchTools } from './tools/dispatch.ts'
import { registerOnceTool } from './tools/once.ts'
import { registerRoleTools } from './tools/roles.ts'

export { Config }

/** Cordis plugin name; matches the row id in `cordis.patch.yml`. */
export const name = 'enhanced-subagent'

/**
 * Services this plugin cannot work without.
 *
 * `tokenMeter`, `sessionQuery`, and `compaction` are deliberately absent: the
 * first two are optional measurement sources, and a deployment without a
 * compaction backend still gets every other tool, with `role_dispatch`'s
 * `compact` parameter reporting the missing service instead of guessing. `webServer` and `connection` are
 * absent too: the panel routes are registered through `ctx.inject` where both
 * exist, so a headless composition keeps every tool and loses only the panel.
 * `settings` is absent for the same reason: the page policy says this plugin
 * ships its own page, and a composition with no settings service has no page to
 * say it for.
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
  registerRoleRoutes(ctx, deps)
  installSettingsPolicy(ctx)
}
