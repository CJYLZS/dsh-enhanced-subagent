/**
 * The catalogues the role panel picks values from.
 *
 * A role pins a model route and an agent preset, and both vocabularies belong to
 * the deployment rather than to this plugin: the LLM runtime knows which
 * providers and models it serves, and the agent-preset registry knows which
 * presets it declares. Asking a person to spell either one is asking them to
 * memorise a deployment detail, so `GET /dsh-enhanced-subagent/options` reports
 * both catalogues in the shape the panel's controls need.
 *
 * Three properties matter here, and they are all about not becoming a second
 * failure surface:
 *
 * - **Lazy.** The panel asks once, when a row is expanded, and caches the answer
 *   per session. The 1.5s role poll never carries a catalogue.
 * - **Two independent keys.** A composition with no `agentPresets`, or none with
 *   `llm`, reports the key it can and omits the other. That is a normal
 *   composition, not an error: the panel then keeps its text control for that
 *   one field.
 * - **Non-throwing.** A registry whose roster cannot be read, or a provider
 *   whose adapter fails to answer, drops that part of the catalogue. The route
 *   must not be able to make the panel unusable.
 *
 * The write contract is untouched: `readRolePatch` in `src/role-fields.ts` is
 * still the only validator, and this module only reads.
 *
 * @module dsh-enhanced-subagent/role-options
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only: these two host packages declare the `agentPresets` and `llm`
// services this module reads. Nothing of them reaches the build output.
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-llm'

/** One declared preset, as the panel's select reads it. */
export interface PresetOption {
  /** Stable preset id. */
  readonly id: string
  /** Whether a session naming no preset composes this one. */
  readonly isDefault: boolean
  /** Display name the preset published. */
  readonly name?: string
  /** One sentence on what this preset is for. */
  readonly description?: string
  /** Why this preset cannot compose a session; absent when it can. */
  readonly broken?: string
}

/** One model inside a provider's group. */
export interface ModelChoice {
  /** Model id the route accepts. */
  readonly id: string
  /** Human-readable model name. */
  readonly name: string
}

/** Every model one provider route advertises. */
export interface ModelChoiceGroup {
  /** Provider route key. */
  readonly provider: string
  /** Human-readable provider name. */
  readonly providerName: string
  /** Its models, in catalogue order. */
  readonly models: readonly ModelChoice[]
}

/**
 * The body of the options route.
 *
 * Each key is independently absent when the deployment serves no such
 * catalogue.
 */
export interface RoleOptionsPayload {
  /** Presets this deployment declares. */
  readonly presets?: readonly PresetOption[]
  /** Providers and their models. */
  readonly models?: readonly ModelChoiceGroup[]
}

/**
 * Read the preset roster.
 *
 * A shipped preset publishes no name; leaving it out here is deliberate, because
 * the names of the built-ins are copy the client half owns and translates. A
 * preset whose activation failed keeps `broken` so the panel can list it and
 * refuse to select it rather than hiding the reason.
 *
 * @param ctx - plugin context carrying the optional `agentPresets` service.
 * @returns the roster, or `undefined` when this deployment serves none it can read.
 */
async function describePresets(ctx: Context): Promise<readonly PresetOption[] | undefined> {
  const presets = ctx.get('agentPresets')
  if (presets === undefined) return undefined
  let roster: Awaited<ReturnType<typeof presets.remoteExportList>>
  try {
    roster = await presets.remoteExportList()
  } catch {
    // An unreadable roster is "no list", not a failed request: the panel keeps
    // its text control and says the deployment provides no preset list.
    return undefined
  }
  const rows: PresetOption[] = []
  for (const row of roster.presets) {
    rows.push({
      id: row.id,
      isDefault: row.isDefault === true,
      ...row.name === undefined ? {} : { name: row.name },
      ...row.description === undefined ? {} : { description: row.description },
      ...row.broken === undefined ? {} : { broken: row.broken },
    })
  }
  // An empty roster answers the same question as a missing registry: there is
  // nothing to pick, so the panel's text control is the only way to name a
  // preset. Reporting one shape for both keeps the client on one path.
  return rows.length === 0 ? undefined : rows
}

/**
 * Read the model catalogue, grouped by provider.
 *
 * Only providers with a registered adapter can advertise models — the runtime's
 * `listModels` resolves an adapter — so a provider that is declared in settings
 * but currently dormant contributes nothing here. That is the same restriction
 * the host's own subagent settings work under, and the panel's text control
 * remains available for a route the catalogue does not carry.
 *
 * @param ctx - plugin context carrying the optional `llm` service.
 * @returns the groups, or `undefined` when this deployment advertises none.
 */
async function describeModels(ctx: Context): Promise<readonly ModelChoiceGroup[] | undefined> {
  const llm = ctx.get('llm')
  if (llm === undefined) return undefined
  // A provider's display name lives in the configurable-provider directory,
  // which also declares routes that are not currently registered.
  const names = new Map(llm.listConfigurableProviders().map(entry => [entry.provider, entry.displayName]))
  const groups: ModelChoiceGroup[] = []
  for (const provider of llm.listProviders()) {
    let models: readonly ModelChoice[]
    try {
      models = (await llm.listModels(provider.id)).map(model => ({ id: model.id, name: model.name }))
    } catch {
      // One adapter that cannot answer is one missing group, never a 500.
      continue
    }
    if (models.length === 0) continue
    groups.push({
      provider: provider.id,
      providerName: names.get(provider.id) ?? provider.name,
      models,
    })
  }
  return groups.length === 0 ? undefined : groups
}

/**
 * Read every catalogue this deployment serves.
 * @param ctx - plugin context; both services are optional.
 * @returns whichever catalogues are available, possibly neither.
 */
export async function describeRoleOptions(ctx: Context): Promise<RoleOptionsPayload> {
  const [presets, models] = await Promise.all([describePresets(ctx), describeModels(ctx)])
  return {
    ...presets === undefined ? {} : { presets },
    ...models === undefined ? {} : { models },
  }
}
