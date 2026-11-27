/**
 * Client half: the settings page, the right-Sidebar role panel, and the
 * conversation-header chip.
 *
 * The three surfaces are independent on purpose. The settings page edits the
 * profile's defaults; the panel and the chip read one session's live role table
 * over the plugin's own route. A composition without the settings domain still
 * gets the panel, a composition without the right Sidebar still gets the
 * settings page, and the chip is registered behind its own optional service
 * wait so a missing navigation face cannot take the other two down with it.
 *
 * Two ids meet here and only one of them names this file's bundle. The settings
 * namespace is the profile entry id (`enhanced-subagent`), because that is what
 * the Host derives the namespace from; the section id is the package name
 * (`dsh-enhanced-subagent`), the same id the bundle registers under and the same
 * id the tab type declares, while the tab's own `kind` is a third value
 * (`dshRoles`). Writing either id wrong reads as "the page never appears", with
 * nothing to see in a log — see `./ids.ts`.
 *
 * Every registration returns a disposer inside `ctx.effect`: the locale, slot,
 * and tab registries outlive this plugin's fiber, and a lost disposer only shows
 * up on the second `apply()` — a reload — as "already registered".
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { RolesChip } from './chip.tsx'
import { RolesPanel } from './panel.tsx'
import { EnhancedSubagentSettingsSection } from './settings.tsx'
import type { EnhancedSubagentSettingsView } from './settings-layout.ts'
import { PLUGIN_ID, SETTINGS_NAMESPACE, TAB_KIND } from './ids.ts'
import { NS, en, zh } from './locales.ts'

/**
 * Required client services: the slot registry and copy — nothing more.
 *
 * The right Sidebar's two services are deliberately absent. `inject` is
 * all-or-nothing: naming one a composition does not serve would keep this
 * plugin's entire client half from applying, and the settings page would vanish
 * along with the panel. Each right-Sidebar surface waits for its own service
 * below instead.
 */
export const inject = ['slots', 'locale']

/**
 * Client plugin body: register the dictionaries, the settings page, the role
 * tab panel, and the header chip.
 * @param ctx - client root context carrying the registries, the navigation face, and copy.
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

  // Stage one of the tab type: what a `dshRoles` page is, what the chip and the
  // guide call it, and which guide box opens it. Stage two is the body below.
  // Registration waits for the registry, so a composition without a right
  // Sidebar loses the tab and keeps the settings page.
  ctx.inject(['sidebarRightTabs'], (tabsCtx) => {
    tabsCtx.effect(() => tabsCtx.sidebarRightTabs.register({
      id: PLUGIN_ID,
      kind: TAB_KIND,
      // One role table per session: a second copy of the same page in another pane
      // would only duplicate the rows.
      multiple: false,
      // The panel keeps its expanded row and scroll position while the column is
      // collapsed. Its polling follows visibility, so a hidden body costs nothing.
      keepMounted: true,
      priority: 'extension',
      title: () => t('panelTitle'),
      guide: [{
        id: TAB_KIND,
        order: 41,
        title: () => t('panelTitle'),
        description: () => t('panelGuideHint'),
      }],
    }), 'dsh-enhanced-subagent: roles tab type')
  })

  // Stage two: the body, dispatched under the type definition's own id. Waiting
  // for the declaration rather than registering blind keeps a composition
  // without the right Sidebar from throwing at load.
  ctx.effect(
    () => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: PLUGIN_ID,
      inject: () => ({ t }),
    }, RolesPanel)),
    'dsh-enhanced-subagent: roles panel',
  )

  // The header chip is the way into that panel. It is registered only while the
  // navigation face exists, so the settings page and the panel never depend on
  // it: a composition without the right Sidebar keeps both.
  ctx.inject(['sidebarRight'], (rightCtx) => {
    rightCtx.effect(() => rightCtx.slots.inject('conversation.session.header.actions', () => rightCtx.slots.register({
      name: 'conversation.session.header.actions',
      id: PLUGIN_ID,
      order: 30,
      inject: () => ({
        t,
        // The panel is opened in the session the header belongs to, not in
        // whichever session happens to be on screen.
        openTab: (sessionId: SessionId) => { rightCtx.sidebarRight.openTabIn(sessionId, TAB_KIND) },
      }),
    }, RolesChip)), 'dsh-enhanced-subagent: roles chip')
  })
}
