/**
 * The two identifiers this plugin is addressed by, and what each one names.
 *
 * They are not interchangeable, and neither failure is a message: the profile
 * entry id is what the Host names the settings namespace after, while the
 * package name keys the client boot row and the bundle's own registration.
 * Swapping them reads as "the page never appears".
 *
 * Both are pinned to their real source by `test/client-ids.test.ts`: the entry
 * id against `cordis.patch.yml`, the package name against `package.json`.
 */

/** The profile entry id: the settings namespace this page edits, and nothing else. */
export const SETTINGS_NAMESPACE = 'enhanced-subagent'

/** The package name: the client bundle registration id and the settings section id. */
export const PLUGIN_ID = 'dsh-enhanced-subagent'
