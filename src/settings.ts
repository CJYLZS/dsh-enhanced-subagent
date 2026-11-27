/**
 * Declare that this plugin ships its own settings page.
 *
 * The Host derives the settings namespace and its schema from this plugin's
 * loader entry, so nothing is registered host-side for the values to be
 * editable. What the Host cannot infer is the page policy: every form reports
 * `autoGenerate: true` by default, meaning "a client may build a page from this
 * schema" — and this plugin's page is hand-written (`src/client/settings.tsx`),
 * so leaving the default on would advertise a second page for one namespace.
 *
 * `settings` is optional: a composition without the service keeps every tool,
 * and there is nothing to declare.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-settings'

/**
 * Declare the page policy for this plugin's configuration form.
 * @param ctx - plugin context.
 */
export function installSettingsPolicy(ctx: Context): void {
  ctx.inject(['settings'], (child) => {
    child.effect(
      () => child.settings.configure({ auto: false }, ctx.fiber),
      'dsh-enhanced-subagent: settings page policy',
    )
  })
}
