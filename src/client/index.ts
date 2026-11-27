/**
 * Client half: register the settings page and its copy.
 *
 * Two ids meet here and only one of them names this file's bundle. The settings
 * namespace is the profile entry id (`enhanced-subagent`), because that is what
 * the Host derives the namespace from; the section id is the package name
 * (`dsh-enhanced-subagent`), the same id the bundle registers under. Writing
 * either one wrong reads as "the page never appears", with nothing to see in a
 * log — see `./ids.ts`.
 *
 * The page appears only while the Host serves that namespace: a deployment that
 * never loaded the plugin's host half has no configuration to edit, so nothing
 * registers and the settings panel shows no trace of the page.
 *
 * Every registration returns a disposer inside `ctx.effect`: the locale and slot
 * registries outlive this plugin's fiber, and a lost disposer only shows up on
 * the second `apply()` — a reload — as "already registered".
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { EnhancedSubagentSettingsSection } from './settings.tsx'
import type { EnhancedSubagentSettingsView } from './settings-layout.ts'
import { PLUGIN_ID, SETTINGS_NAMESPACE } from './ids.ts'
import { NS, en, zh } from './locales.ts'

/** Required client services: the slot registry and copy. */
export const inject = ['slots', 'locale']

/**
 * Client plugin body: register the dictionaries and the settings page.
 * @param ctx - client root context carrying the registries and copy.
 */
export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-enhanced-subagent: dictionaries')
  // `configForms` is optional: it arrives with the settings domain's base
  // plugin, and a composition without it simply has no settings to edit.
  ctx.inject(['configForms'], (settingsCtx) => {
    const form = settingsCtx.configForms.get<EnhancedSubagentSettingsView>(SETTINGS_NAMESPACE)
    settingsCtx.effect(
      () => settingsCtx.configForms.whileServed([SETTINGS_NAMESPACE], () =>
        settingsCtx.slots.inject('settings.section', () => settingsCtx.slots.register({
          name: 'settings.section',
          id: PLUGIN_ID,
          order: 47,
          label: () => t('settingsTitle'),
          inject: () => ({ form, t }),
        }, EnhancedSubagentSettingsSection))),
      'dsh-enhanced-subagent: settings section',
    )
  })
}
