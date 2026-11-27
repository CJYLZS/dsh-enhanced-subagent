/**
 * The role panel's decisions, tested without React.
 *
 * `panel.tsx` and `chip.tsx` cannot be imported here (Node strips types, not
 * JSX), so everything they decide rather than draw lives in `panel-model.ts`:
 * what a usage reading says in a row's width, which activity a role is in, what
 * the header chip reports, how a role's budget is edited, and how the host's
 * catalogues become choices. Those are the branches a person actually sees.
 *
 * The last group of tests is the screen's vocabulary itself. A band name or a
 * lifecycle name is what `role_list` reports to the model; the panel and the
 * chip must not print one, and the only Latin text a Chinese value may carry is
 * the host's own nouns. Both rules are greps over the shipped dictionaries, so
 * they cannot regress quietly.
 *
 * Two reconciliations join this file, in the spirit of `client-ids.test.ts`:
 * the route paths the client spells are the ones the host registers.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { en, zh, type EnhancedSubagentKey } from '../src/client/locales.ts'
import {
  BUDGET_PERCENT_MAX,
  BUDGET_PERCENT_MIN,
  MAX_DEPTH_MAX,
  ROLE_FIELDS,
  ROLE_FIELD_COPY,
  UNKNOWN_VALUE,
  activityLabelKey,
  activityOf,
  bandOf,
  budgetFormsClash,
  budgetModeOf,
  budgetPatchOf,
  canCompact,
  chipAriaKey,
  chipKey,
  chipState,
  compactWakesChild,
  deleteOffersStop,
  fieldSource,
  fieldSourceKey,
  fieldText,
  formatTokens,
  modelChoices,
  patchKeyOf,
  percentOf,
  percentTextOf,
  presetChoices,
  readFieldInput,
  readRoleEntry,
  readRoleList,
  readRoleOptions,
  resultsKey,
  resultsOf,
  rowUsage,
  shortId,
  usageLabel,
  type AgentPresetOption,
  type ModelGroup,
  type RoleActivity,
  type RoleEntry,
} from '../src/client/panel-model.ts'
import { OPTIONS_PATH, ROLES_PATH } from '../src/client/roles-store.ts'

/** Every wire name the screen must not print. */
const WIRE_NAMES = /quiet|watch|approaching|cold|unknown|band|档位/iu

/** Every tool name the screen must not print. */
const TOOL_NAMES = /role_(?:create|dispatch|list|compact|delete)|subagent_once/iu

/** The only Latin words a Chinese value may carry. */
const LATIN_ALLOWED = new Set(['token', 'Agent', 'PTC', 'DSH'])

/** One complete role, as the route's JSON would carry it. */
function role(overrides: Partial<RoleEntry> = {}): RoleEntry {
  return {
    roleId: 'reviewer',
    description: 'Reviews patches',
    slot: {
      childId: '01J9Z3K4M5N6P7Q8R9S0T1U2V3',
      assigned: 3,
      resident: true,
      running: false,
      results: 2,
      returned: true,
    },
    usage: { band: 'quiet' },
    ...overrides,
  }
}

/** Copy lookup over the shipped Chinese dictionary, as the panel would bind it. */
function zhCopy(key: EnhancedSubagentKey): string {
  return zh[key]
}

/** One preset row the way the options route reports it. */
function preset(overrides: Partial<AgentPresetOption> = {}): AgentPresetOption {
  return { id: 'standard', isDefault: true, ...overrides }
}

/** One provider group the way the options route reports it. */
function group(overrides: Partial<ModelGroup> = {}): ModelGroup {
  return {
    provider: 'deepseek',
    providerName: 'DeepSeek',
    models: [{ id: 'deepseek-v4', name: 'DeepSeek V4' }],
    ...overrides,
  }
}

describe('usage reading', () => {
  it('reports the estimate against the budget with its share', () => {
    assert.equal(
      usageLabel({ band: 'quiet', estimatedTokens: 18_200, budgetTokens: 500_000, ratio: 18_200 / 500_000 }),
      '18k/500k (4%)',
    )
  })

  it('computes the share when the host sent numbers but no ratio', () => {
    assert.equal(usageLabel({ band: 'quiet', estimatedTokens: 18_200, budgetTokens: 500_000 }), '18k/500k (4%)')
  })

  it('drops the share when the only denominator is the window', () => {
    // A window is not a budget, so a percentage here would answer a question
    // nobody asked and invite the reader to compare it with the budget's share.
    assert.equal(usageLabel({ band: 'quiet', estimatedTokens: 18_200, contextWindow: 40_000 }), '18k/40k')
  })

  it('reports the absolute estimate when nothing is resolvable to compare with', () => {
    assert.equal(usageLabel({ band: 'quiet', estimatedTokens: 18_200 }), '18k')
  })

  it('reports a dash when there is no reading at all', () => {
    assert.equal(usageLabel({ band: 'unknown' }), UNKNOWN_VALUE)
    assert.equal(usageLabel({ band: 'quiet', contextWindow: 40_000 }), UNKNOWN_VALUE)
  })

  it('caps an absurd share instead of printing six digits', () => {
    assert.equal(usageLabel({ band: 'over', estimatedTokens: 2_000_000, budgetTokens: 1_000 }), '2.0M/1k (>999%)')
  })

  it('puts the share alone on a row, because that is the one number a row has room for', () => {
    assert.equal(rowUsage({ band: 'over', estimatedTokens: 240_000, budgetTokens: 300_000, ratio: 0.8 }), '80%')
  })

  it('falls back to the absolute estimate when there is no share to print', () => {
    assert.equal(rowUsage({ band: 'quiet', estimatedTokens: 241_000 }), '241k')
    assert.equal(rowUsage({ band: 'quiet', estimatedTokens: 241_000, contextWindow: 40_000 }), '241k')
  })

  it('prints a dash for a row nobody could measure', () => {
    assert.equal(rowUsage({ band: 'unknown' }), UNKNOWN_VALUE)
    assert.equal(rowUsage({ band: 'quiet', budgetTokens: 300_000 }), UNKNOWN_VALUE)
    // The share itself off the wire is guarded like every other rendered number.
    assert.equal(rowUsage({ band: 'quiet', ratio: -0.1 }), UNKNOWN_VALUE)
  })

  it('formats token counts exactly as role_list does', () => {
    // Same formatter, not a parallel one: these figures are what a tool result
    // shows for the same measurement, and a second scale here would read as a
    // discrepancy between the panel and the model's view.
    assert.equal(formatTokens(900), '900')
    assert.equal(formatTokens(1_000), '1k')
    assert.equal(formatTokens(1_500), '2k')
    assert.equal(formatTokens(18_200), '18k')
    assert.equal(formatTokens(500_000), '500k')
    assert.equal(formatTokens(1_000_000), '1.0M')
    assert.equal(formatTokens(1_234_567), '1.2M')
    // The guard the host formatter does not have: a value off the wire that is
    // not a count reports no reading rather than a negative one.
    assert.equal(formatTokens(-1), UNKNOWN_VALUE)
  })

  it('clamps a share past the readable bound', () => {
    assert.equal(percentOf(0.045), '5%')
    assert.equal(percentOf(20), '>999%')
    assert.equal(percentOf(-1), UNKNOWN_VALUE)
  })
})

describe('role activity', () => {
  it('is running while the resident child is inside a turn', () => {
    assert.equal(activityOf(role({ slot: { ...role().slot!, running: true } })), 'running')
  })

  it('is idle for a resident child that is not running', () => {
    assert.equal(activityOf(role()), 'idle')
  })

  it('is dormant when the binding exists but no agent is resident', () => {
    assert.equal(activityOf(role({ slot: { ...role().slot!, resident: false } })), 'dormant')
  })

  it('refuses to call a non-resident child running, whatever the flag says', () => {
    // The host derives `running` from the resident agent, so this pair is not
    // reachable from it; a row that drew a spinner for an unreachable child
    // would also hide the compaction that is in fact available.
    assert.equal(activityOf(role({ slot: { ...role().slot!, resident: false, running: true } })), 'dormant')
  })

  it('is dormant when the role has no child at all', () => {
    assert.equal(activityOf(role({ slot: null })), 'dormant')
  })

  it('gives every activity one word, and no two activities share it', () => {
    const activities: readonly RoleActivity[] = ['running', 'idle', 'dormant']
    const keys = activities.map(activityLabelKey)
    assert.equal(new Set(keys).size, keys.length, 'two activities share one accessible word')
    for (const key of keys) {
      assert.ok(key in en, `${key} is missing from English`)
      assert.ok(key in zh, `${key} is missing from Chinese`)
      assert.notEqual(en[key].trim(), '', `${key} is empty in English`)
      assert.notEqual(zh[key].trim(), '', `${key} is empty in Chinese`)
    }
  })

  it('counts a missing child as zero results', () => {
    assert.equal(resultsOf(role()), 2)
    assert.equal(resultsOf(role({ slot: null })), 0)
  })
})

describe('the header chip', () => {
  it('reports nothing when the conversation has no roles', () => {
    assert.equal(chipState([]), null)
  })

  it('puts over budget ahead of everything, even a running child', () => {
    assert.equal(
      chipState([
        role({ slot: { ...role().slot!, running: true } }),
        role({ roleId: 'planner', usage: { band: 'over' } }),
      ]),
      'over',
    )
  })

  it('reports a running child when nothing is over budget', () => {
    assert.equal(chipState([role({ slot: { ...role().slot!, running: true } })]), 'running')
  })

  it('reports nothing special for a calm conversation', () => {
    assert.equal(chipState([role()]), 'none')
    assert.equal(chipState([role({ usage: { band: 'unknown' } })]), 'none')
  })

  it('picks one sentence per state, and the count decides the singular', () => {
    assert.equal(chipKey(1), 'chipLabelOne')
    assert.equal(chipKey(2), 'chipLabelOther')
    assert.equal(chipAriaKey('over'), 'chipAriaOver')
    assert.equal(chipAriaKey('running'), 'chipAriaRunning')
    assert.equal(chipAriaKey('none'), 'chipAria')
  })

  it('reports the band of one role unchanged', () => {
    assert.equal(bandOf(role({ usage: { band: 'approaching' } })), 'approaching')
  })

  it('shortens a child id to its first eight characters', () => {
    assert.equal(shortId('01J9Z3K4M5N6P7Q8R9S0T1U2V3'), '01J9Z3K4')
    assert.equal(shortId('abc'), 'abc')
  })
})

describe('the role budget', () => {
  it('treats a role with no budget as the share form, which is what resolves', () => {
    assert.equal(budgetModeOf(role()), 'ratio')
    assert.equal(budgetModeOf(role({ budgetRatio: 0.4 })), 'ratio')
  })

  it('treats a role with an absolute budget as the cap form', () => {
    assert.equal(budgetModeOf(role({ budgetLimitTokens: 400_000 })), 'tokens')
    // Which is also how the resolver reads a role that carries both.
    assert.equal(budgetModeOf(role({ budgetLimitTokens: 400_000, budgetRatio: 0.4 })), 'tokens')
  })

  it('writes both keys, so one form can never hide behind the other', () => {
    assert.deepEqual(budgetPatchOf('tokens', 400_000), { budget_tokens: 400_000, budget_ratio: null })
    assert.deepEqual(budgetPatchOf('ratio', 0.4), { budget_ratio: 0.4, budget_tokens: null })
    assert.deepEqual(budgetPatchOf('tokens', null), { budget_tokens: null, budget_ratio: null })
  })

  it('shows a stored share as a percentage', () => {
    assert.equal(percentTextOf(0.5), '50')
    assert.equal(percentTextOf(0.045), '5')
    assert.equal(percentTextOf(undefined), '')
  })

  it('flags a role that still pins both forms', () => {
    assert.equal(budgetFormsClash(role({ budgetLimitTokens: 400_000, budgetRatio: 0.5 })), true)
    assert.equal(budgetFormsClash(role({ budgetRatio: 0.5 })), false)
  })
})

describe('reading the options route', () => {
  it('reads both catalogues', () => {
    const options = readRoleOptions({
      session: 's1',
      presets: [preset(), preset({ id: 'ptc', isDefault: false, name: 'PTC', description: 'Programs tools', broken: 'cannot mount' })],
      models: [group({ provider: 'openai', providerName: 'OpenAI', models: [{ id: 'gpt', name: 'GPT' }] })],
    })
    assert.equal(options.presets?.length, 2)
    assert.equal(options.presets?.[1]?.broken, 'cannot mount')
    assert.equal(options.presets?.[1]?.name, 'PTC')
    assert.equal(options.models?.[0]?.providerName, 'OpenAI')
    assert.equal(options.models?.[0]?.models[0]?.id, 'gpt')
  })

  it('answers no catalogue at all without throwing', () => {
    for (const payload of [undefined, null, 7, 'nope', {}, { presets: 1, models: 'x' }]) {
      const options = readRoleOptions(payload)
      assert.equal(options.presets, undefined)
      assert.equal(options.models, undefined)
    }
  })

  it('keeps each catalogue independent of the other', () => {
    // A deployment may serve presets and no LLM runtime, or the reverse; that is
    // a composition, not an error, and the missing half is simply absent.
    assert.deepEqual(readRoleOptions({ presets: [preset()] }).models, undefined)
    assert.deepEqual(readRoleOptions({ models: [group()] }).presets, undefined)
  })

  it('drops a catalogue row it cannot use instead of failing the read', () => {
    const options = readRoleOptions({
      presets: [{ id: '' }, { isDefault: true }, preset()],
      models: [{ provider: 'deepseek', models: [{ id: '' }, { id: 'good', name: 'Good' }] }],
    })
    assert.deepEqual(options.presets?.map(row => row.id), ['standard'])
    assert.deepEqual(options.models?.[0]?.models, [{ id: 'good', name: 'Good' }])
    // A provider with no usable model cannot be offered at all.
    assert.equal(options.models?.length, 1)
  })
})

describe('catalogue choices', () => {
  it('offers nothing when the deployment serves no preset list', () => {
    assert.deepEqual(presetChoices(undefined, undefined, zhCopy), [])
  })

  it('names the shipped presets from our own dictionary', () => {
    const choices = presetChoices([preset(), preset({ id: 'cordis', isDefault: false })], undefined, zhCopy)
    assert.deepEqual(choices.map(choice => choice.label), ['标准模式', '创造模式'])
  })

  it('prefers the name a preset published, and falls back to the id it does not know', () => {
    const choices = presetChoices([preset({ id: 'mine', name: 'Mine' }), preset({ id: 'brand-new' })], undefined, zhCopy)
    assert.deepEqual(choices.map(choice => choice.label), ['Mine', 'brand-new'])
  })

  it('lists a preset that failed to load, marks it, and refuses to select it', () => {
    const choices = presetChoices([preset({ broken: 'missing service' })], undefined, zhCopy)
    assert.equal(choices[0]?.label, '标准模式 · 加载失败')
    assert.equal(choices[0]?.disabled, true)
  })

  it('keeps a pinned preset the deployment no longer declares', () => {
    const choices = presetChoices([preset()], 'retired', zhCopy)
    assert.deepEqual(choices.map(choice => choice.value), ['standard', 'retired'])
    // Silently snapping the role to the default would be a change nobody asked for.
    assert.equal(choices[1]?.label, 'retired')
  })

  it('does not duplicate a pinned preset that is still declared', () => {
    const choices = presetChoices([preset()], 'standard', zhCopy)
    assert.deepEqual(choices.map(choice => choice.value), ['standard'])
  })

  it('offers nothing when the deployment serves no model list', () => {
    assert.deepEqual(modelChoices(undefined, undefined), [])
  })

  it('spells a model as its route, grouped by provider', () => {
    const choices = modelChoices([
      group(),
      group({ provider: 'openai', providerName: 'OpenAI', models: [{ id: 'gpt', name: 'GPT' }] }),
    ], undefined)
    assert.deepEqual(choices.map(choice => choice.value), ['deepseek/deepseek-v4', 'openai/gpt'])
    assert.equal(choices[0]?.label, 'DeepSeek V4 · deepseek/deepseek-v4')
    assert.equal(choices[1]?.group, 'OpenAI')
  })

  it('keeps a pinned route the catalogue does not carry, without a group', () => {
    const choices = modelChoices([group()], 'local/llama')
    assert.equal(choices[0]?.value, 'local/llama')
    assert.equal(choices[0]?.group, undefined)
    assert.equal(choices.length, 2)
  })

  it('does not duplicate a pinned route that is still advertised', () => {
    const choices = modelChoices([group()], 'deepseek/deepseek-v4')
    assert.equal(choices.length, 1)
  })
})

describe('field provenance', () => {
  it('treats an absent field as inherited', () => {
    for (const field of ROLE_FIELDS) {
      assert.equal(fieldSource(role(), field), 'inherited', `${field} is reported as overridden while absent`)
    }
  })

  it('treats a present field as overridden, even an empty persona', () => {
    const override = role({ persona: '' })
    assert.equal(fieldSource(override, 'persona'), 'overridden')
    assert.equal(fieldSourceKey('overridden'), 'roleFieldOverridden')
    assert.equal(fieldSourceKey('inherited'), 'roleFieldInherited')
  })

  it('shows a number field as text and an absent one as empty', () => {
    assert.equal(fieldText(role({ maxDepth: 2 }), 'maxDepth'), '2')
    assert.equal(fieldText(role(), 'maxDepth'), '')
    assert.equal(fieldText(role({ persona: 'Be terse.' }), 'persona'), 'Be terse.')
  })

  it('writes the patch keys the tools share', () => {
    assert.deepEqual(ROLE_FIELDS.map(patchKeyOf), [
      'persona', 'model', 'preset', 'budget_tokens', 'budget_ratio', 'max_depth',
    ])
  })
})

describe('edited field text', () => {
  it('reads an empty field as a clear, in every field', () => {
    for (const field of ROLE_FIELDS) {
      assert.deepEqual(readFieldInput(field, '   '), { kind: 'clear' }, `${field} does not clear when emptied`)
    }
  })

  it('trims a text field and keeps its words', () => {
    assert.deepEqual(readFieldInput('persona', '  Be terse.  '), { kind: 'set', value: 'Be terse.' })
    assert.deepEqual(readFieldInput('model', 'deepseek/deepseek-v4'), { kind: 'set', value: 'deepseek/deepseek-v4' })
  })

  it('accepts an absolute budget of at least one whole token', () => {
    assert.deepEqual(readFieldInput('budgetLimitTokens', '500000'), { kind: 'set', value: 500_000 })
    assert.deepEqual(readFieldInput('budgetLimitTokens', '0'), { kind: 'invalid' })
    assert.deepEqual(readFieldInput('budgetLimitTokens', '1.5'), { kind: 'invalid' })
    assert.deepEqual(readFieldInput('budgetLimitTokens', 'many'), { kind: 'invalid' })
  })

  it('reads the budget share as the percentage the control shows', () => {
    assert.deepEqual(readFieldInput('budgetRatio', '50'), { kind: 'set', value: 0.5 })
    assert.deepEqual(readFieldInput('budgetRatio', '5'), { kind: 'set', value: 0.05 })
    assert.deepEqual(readFieldInput('budgetRatio', String(BUDGET_PERCENT_MAX)), { kind: 'set', value: 0.79 })
    // A ratio typed at a control that prints `%` is not a second way to answer:
    // it is out of the bounds the control offers.
    assert.deepEqual(readFieldInput('budgetRatio', '0.5'), { kind: 'invalid' })
    assert.deepEqual(readFieldInput('budgetRatio', String(BUDGET_PERCENT_MAX + 1)), { kind: 'invalid' })
    assert.deepEqual(readFieldInput('budgetRatio', '0'), { kind: 'invalid' })
    assert.deepEqual(readFieldInput('budgetRatio', 'nope'), { kind: 'invalid' })
    assert.equal(BUDGET_PERCENT_MIN, 1)
  })

  it('keeps the depth cap between zero and the host maximum', () => {
    assert.deepEqual(readFieldInput('maxDepth', '0'), { kind: 'set', value: 0 })
    assert.deepEqual(readFieldInput('maxDepth', String(MAX_DEPTH_MAX)), { kind: 'set', value: MAX_DEPTH_MAX })
    assert.deepEqual(readFieldInput('maxDepth', String(MAX_DEPTH_MAX + 1)), { kind: 'invalid' })
    assert.deepEqual(readFieldInput('maxDepth', '-1'), { kind: 'invalid' })
  })
})

describe('row actions', () => {
  it('does not offer compaction without a child', () => {
    assert.equal(canCompact(role({ slot: null })), false)
  })

  it('does not offer compaction while the child is running', () => {
    assert.equal(canCompact(role({ slot: { ...role().slot!, running: true } })), false)
  })

  it('offers compaction to an idle child and to a dormant but bound one', () => {
    assert.equal(canCompact(role()), true)
    assert.equal(canCompact(role({ slot: { ...role().slot!, resident: false } })), true)
  })

  it('only warns about waking a child that is genuinely dormant', () => {
    assert.equal(compactWakesChild(role({ slot: { ...role().slot!, resident: false } })), true)
    assert.equal(compactWakesChild(role()), false)
  })

  it('offers the stop option only for a running child', () => {
    assert.equal(deleteOffersStop(role({ slot: { ...role().slot!, running: true } })), true)
    assert.equal(deleteOffersStop(role()), false)
    assert.equal(deleteOffersStop(role({ slot: null })), false)
  })

  it('picks the singular copy only for exactly one result', () => {
    assert.equal(resultsKey(1), 'roleResultsOne')
    assert.equal(resultsKey(0), 'roleResultsOther')
    assert.equal(resultsKey(2), 'roleResultsOther')
  })
})

describe('reading the route body', () => {
  it('reads a complete role entry', () => {
    const entry = readRoleEntry({
      roleId: 'reviewer',
      description: 'Reviews patches',
      persona: 'Be terse.',
      model: 'deepseek/deepseek-v4',
      preset: 'standard',
      budgetLimitTokens: 400_000,
      budgetRatio: 0.5,
      maxDepth: 2,
      slot: { childId: 'child-1', assigned: 1, resident: true, running: false, results: 1, returned: true },
      usage: { band: 'watch', estimatedTokens: 1_200, contextWindow: 40_000, budgetTokens: 20_000, ratio: 0.06 },
    })
    assert.equal(entry.roleId, 'reviewer')
    assert.equal(entry.persona, 'Be terse.')
    assert.equal(entry.budgetLimitTokens, 400_000)
    assert.equal(entry.slot?.childId, 'child-1')
    assert.equal(entry.usage.band, 'watch')
    assert.equal(fieldSource(entry, 'model'), 'overridden')
  })

  it('keeps a role without a child and without optional fields', () => {
    const entry = readRoleEntry({ roleId: 'planner', description: 'Plans', slot: null, usage: { band: 'unknown' } })
    assert.equal(entry.slot, null)
    assert.equal(entry.usage.band, 'unknown')
    assert.equal(fieldSource(entry, 'persona'), 'inherited')
    assert.equal(resultsOf(entry), 0)
  })

  it('defaults a band it does not know to unknown rather than guessing', () => {
    const entry = readRoleEntry({ roleId: 'planner', description: 'Plans', slot: null, usage: { band: 'critical' } })
    assert.equal(entry.usage.band, 'unknown')
  })

  it('refuses a body that is not a role list', () => {
    assert.throws(() => readRoleList({ session: 's1' }), /no roles array/u)
    assert.throws(() => readRoleList(null), /no roles array/u)
  })

  it('refuses an entry without an identity', () => {
    assert.throws(() => readRoleEntry({ description: 'Plans' }), /no roleId/u)
    assert.throws(() => readRoleEntry({ roleId: 'planner' }), /no description/u)
    assert.throws(
      () => readRoleEntry({ roleId: 'planner', description: 'Plans', slot: null }),
      /no usage block/u,
    )
  })

  it('reads a list of roles in definition order', () => {
    const roles = readRoleList({
      session: 's1',
      roles: [
        { roleId: 'a', description: 'A', slot: null, usage: { band: 'quiet' } },
        { roleId: 'b', description: 'B', slot: null, usage: { band: 'over' } },
      ],
    })
    assert.deepEqual(roles.map(entry => entry.roleId), ['a', 'b'])
    assert.equal(chipState(roles), 'over')
  })
})

describe('the host contract this client spells', () => {
  it('reads the route paths the host registers', () => {
    const source = readFileSync(new URL('../src/routes.ts', import.meta.url), 'utf8')
    const roles = /export const ROLES_PATH = '([^']+)'/u.exec(source)
    const options = /export const OPTIONS_PATH = '([^']+)'/u.exec(source)
    assert.notEqual(roles, null, 'src/routes.ts no longer declares ROLES_PATH')
    assert.notEqual(options, null, 'src/routes.ts no longer declares OPTIONS_PATH')
    assert.equal(roles?.[1], ROLES_PATH)
    assert.equal(options?.[1], OPTIONS_PATH)
    // The options read is its own prefix: everything below the roles path is a
    // write action, so a read underneath it would be one edit from being one.
    assert.equal(OPTIONS_PATH.startsWith(`${ROLES_PATH}/`), false)
  })

  it('labels every editable field in both languages', () => {
    const keys = ROLE_FIELDS.flatMap((field) => {
      const copy = ROLE_FIELD_COPY[field]
      return copy.hint === undefined ? [copy.label] : [copy.label, copy.hint]
    })
    for (const key of keys) {
      assert.ok(key in en, `${key} is missing from English`)
      assert.ok(key in zh, `${key} is missing from Chinese`)
      assert.notEqual(en[key].trim(), '', `${key} is empty in English`)
      assert.notEqual(zh[key].trim(), '', `${key} is empty in Chinese`)
    }
  })

  it('keeps the same key set in both languages', () => {
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  })
})

describe('the vocabulary on screen', () => {
  /** Every entry of both dictionaries. */
  const entries = (): [string, string, string][] => [
    ...Object.entries(en).map(([key, value]) => ['en', key, value] as [string, string, string]),
    ...Object.entries(zh).map(([key, value]) => ['zh', key, value] as [string, string, string]),
  ]

  it('never prints a band name, a lifecycle name, or the word band', () => {
    // Those are the words `role_list` and the runtime notice report to the
    // model. A person meets the same state as a percentage, a glyph, and one
    // sentence about what happens next.
    for (const [language, key, value] of entries()) {
      assert.doesNotMatch(value, WIRE_NAMES, `${language}.${key} still spells a wire name: ${value}`)
    }
  })

  it('never prints a tool name', () => {
    for (const [language, key, value] of entries()) {
      assert.doesNotMatch(value, TOOL_NAMES, `${language}.${key} still names a tool: ${value}`)
    }
  })

  it('keeps Chinese copy Chinese, apart from the host nouns', () => {
    for (const [key, value] of Object.entries(zh)) {
      // Placeholders are contract, not prose: `{count}` and `{role}` are the
      // names the component interpolates.
      const prose = value.replace(/\{[a-zA-Z]+\}/gu, '')
      for (const word of prose.match(/[A-Za-z]+/gu) ?? []) {
        assert.ok(LATIN_ALLOWED.has(word), `zh.${key} carries the Latin word ${JSON.stringify(word)}: ${value}`)
      }
    }
  })

  it('describes every state the row can draw', () => {
    const activities: readonly RoleActivity[] = ['running', 'idle', 'dormant']
    for (const activity of activities) {
      const key = activityLabelKey(activity)
      assert.ok(key in en && key in zh, `${activity} has no accessible word in both languages`)
    }
    // The batch of one-off copy that has to exist for the row's parts to render.
    for (const key of ['roleRowAria', 'roleUsageNone', 'roleDetailChild', 'roleOverNote', 'chipAria', 'chipAriaRunning', 'chipAriaOver'] as const) {
      assert.ok(key in en && key in zh, `${key} is missing`)
    }
  })
})
