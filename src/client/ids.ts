/**
 * The identifiers this plugin is addressed by, and what each one names.
 *
 * They are not interchangeable, and neither failure is a message: the profile
 * entry id is what the Host names the settings namespace after, while the
 * package name keys the client boot row and the bundle's own registration.
 * Swapping them reads as "the page never appears". The tab kind is a third
 * value again — it is the content family, not the implementation — so the three
 * stay separate constants here rather than literals at their call sites.
 *
 * Two of them are pinned to their real source by `test/client-ids.test.ts`: the
 * entry id against `cordis.patch.yml`, the package name against `package.json`.
 */

/** The profile entry id: the settings namespace this page edits, and nothing else. */
export const SETTINGS_NAMESPACE = 'enhanced-subagent'

/** The package name: the client bundle registration id and the settings section id. */
export const PLUGIN_ID = 'dsh-enhanced-subagent'

/**
 * The right Sidebar tab kind this plugin owns.
 *
 * A kind is the tab type's discriminator — what `openTab` names and what the
 * header chip opens — and it is not the package name: the tab-type registry
 * keys the implementation by `id` (the package name) and the content by `kind`,
 * so one extension can take a builtin's kind over without losing its own
 * identity. Both the tab-type registration and the guide entry use this one
 * value.
 */
export const TAB_KIND = 'dshRoles'
