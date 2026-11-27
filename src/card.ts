/**
 * The model-facing parts of a role: its id grammar, its card, and its route.
 *
 * The card is repeated on every assignment because a child's own history is
 * compacted by the compaction engine at its own step boundary; an identity
 * written only into the first message is lost. The repeated part is the card,
 * never the conversation.
 *
 * @module dsh-enhanced-subagent/card
 */

import type { RoleRecordData } from './records.ts'

/** Role id grammar: lower-case letters, digits, or hyphens starting with a letter. */
const ROLE_ID = /^[a-z][a-z0-9-]{0,31}$/

/** The root member name; a role must not shadow it. */
const RESERVED_ID = 'lead'

/**
 * Check one requested role id.
 * @param value - candidate id.
 * @returns `undefined` when valid, otherwise the reason shown to the model.
 */
export function roleIdProblem(value: string): string | undefined {
  if (!ROLE_ID.test(value)) {
    return `role id must be 1-32 lower-case letters, digits, or hyphens starting with a letter; received ${JSON.stringify(value)}`
  }
  if (value === RESERVED_ID) return `role id "${RESERVED_ID}" is reserved for the root agent`
  return undefined
}

/** Model route split out of a `provider/model` reference. */
export interface Route {
  /** Explicit provider, when the reference named one. */
  readonly provider?: string
  /** Model id. */
  readonly model: string
}

/**
 * Split one `provider/model` role route.
 *
 * The first `/` separates provider from model, so a model id that itself
 * contains slashes survives. A bare model id keeps the parent's provider.
 *
 * @param value - trimmed reference such as `deepseek/deepseek-chat`.
 * @returns the route, or `undefined` when the text cannot be a route.
 */
export function splitRoute(value: string): Route | undefined {
  const text = value.trim()
  if (text === '' || /\s/u.test(text)) return undefined
  const slash = text.indexOf('/')
  if (slash < 0) return { model: text }
  const provider = text.slice(0, slash)
  const model = text.slice(slash + 1)
  if (provider === '' || model === '') return undefined
  return { provider, model }
}

/**
 * Render the identity card prefixed to every assignment.
 * @param role - stored role definition.
 * @param task - the assignment text.
 * @returns the complete card, `Role:` line first and `Task:` last.
 */
export function renderRoleCard(role: Pick<RoleRecordData, 'roleId' | 'description' | 'persona'>, task: string): string {
  const lines = [`Role: ${role.roleId} — ${role.description}`]
  if (role.persona !== undefined && role.persona.trim() !== '') lines.push(role.persona)
  lines.push('', 'Task:', task)
  return lines.join('\n')
}

/**
 * Render the prompt-section overview of a session's roles.
 * @param roleIds - role ids in definition order.
 * @returns the section text, or `''` when the session has no roles.
 */
export function renderRoleSection(roleIds: readonly string[]): string {
  if (roleIds.length === 0) return ''
  const names = roleIds.map(id => `\`${id}\``).join(', ')
  return `This session has roles: ${names}. Assign recurring work to them with \`role_dispatch\` instead of`
    + ' starting a new subagent for the same kind of task.'
    + ' Create a role only when a kind of task will come back; one-off work belongs to `subagent_once`.'
    + " Check a role's budget before assigning to it."
    + ' When a role is over budget, pass `compact: true` to its next `role_dispatch` rather than replacing the child.'
}
