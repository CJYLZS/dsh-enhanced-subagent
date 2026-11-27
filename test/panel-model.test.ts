/**
 * The role panel's decisions, tested without React.
 *
 * `panel.tsx` and `chip.tsx` cannot be imported here (Node strips types, not
 * JSX), so everything they decide rather than draw lives in `panel-model.ts`:
 * what a usage reading says, whether a role is running, resident-idle, or cold,
 * which band a session is worst in, and whether an edited field means a value, a
 * clear, or a refusal. Those are the branches a person actually sees, and they
 * are covered here.
 *
 * Two reconciliations join this file, in the spirit of `client-ids.test.ts`:
 * the route path the client spells is the one the host registers, and every field
 * or band the panel can label has copy in both shipped languages.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { en, zh } from '../src/client/locales.ts'
import {
  MAX_DEPTH_MAX,
  ROLE_FIELDS,
  ROLE_FIELD_COPY,
  UNKNOWN_VALUE,
  bandOf,
  bandTone,
  budgetFormsClash,
  canCompact,
  chipKey,
  compactWakesChild,
  deleteOffersStop,
  fieldSource,
  fieldSourceKey,
  fieldText,
  formatTokens,
  patchKeyOf,
  readFieldInput,
  readRoleEntry,
  readRoleList,
  resultsKey,
  resultsOf,
  shortId,
  statusLabelKey,
  statusOf,
  usageLabel,
  worstBand,
  type RoleEntry,
} from '../src/client/panel-model.ts'
import { ROLES_PATH } from '../src/client/roles-store.ts'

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
})

describe('role status', () => {
  it('is running while the resident child is inside a turn', () => {
    assert.equal(statusOf(role({ slot: { ...role().slot!, running: true } })), 'running')
  })

  it('is idle for a resident child that is not running', () => {
    assert.equal(statusOf(role()), 'idle')
  })

  it('is cold when the binding exists but no agent is resident', () => {
    assert.equal(statusOf(role({ slot: { ...role().slot!, resident: false } })), 'cold')
  })

  it('is cold when the role has no child at all', () => {
    assert.equal(statusOf(role({ slot: null })), 'cold')
  })

  it('counts a missing child as zero results', () => {
    assert.equal(resultsOf(role()), 2)
    assert.equal(resultsOf(role({ slot: null })), 0)
  })
})

describe('session summary', () => {
  it('reports the band of one role', () => {
    assert.equal(bandOf(role({ usage: { band: 'approaching' } })), 'approaching')
  })

  it('reports the worst band present', () => {
    assert.equal(worstBand([role({ usage: { band: 'quiet' } }), role({ usage: { band: 'watch' } })]), 'watch')
    assert.equal(
      worstBand([role({ usage: { band: 'approaching' } }), role({ usage: { band: 'over' } })]),
      'over',
    )
  })

  it('ignores unknowns that sit beside a real reading', () => {
    assert.equal(worstBand([role({ usage: { band: 'unknown' } }), role({ usage: { band: 'quiet' } })]), 'quiet')
  })

  it('reports unknown for no roles and for roles nobody could measure', () => {
    assert.equal(worstBand([]), 'unknown')
    assert.equal(worstBand([role({ usage: { band: 'unknown' } })]), 'unknown')
  })

  it('shortens a child id to its first eight characters', () => {
    assert.equal(shortId('01J9Z3K4M5N6P7Q8R9S0T1U2V3'), '01J9Z3K4')
    assert.equal(shortId('abc'), 'abc')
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

  it('keeps the ratio strictly inside the engine threshold', () => {
    assert.deepEqual(readFieldInput('budgetRatio', '0.5'), { kind: 'set', value: 0.5 })
    assert.deepEqual(readFieldInput('budgetRatio', '0.79'), { kind: 'set', value: 0.79 })
    assert.deepEqual(readFieldInput('budgetRatio', '0'), { kind: 'invalid' })
    assert.deepEqual(readFieldInput('budgetRatio', '0.8'), { kind: 'invalid' })
    assert.deepEqual(readFieldInput('budgetRatio', 'nope'), { kind: 'invalid' })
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

  it('offers compaction to an idle child and to a cold but bound one', () => {
    assert.equal(canCompact(role()), true)
    assert.equal(canCompact(role({ slot: { ...role().slot!, resident: false } })), true)
  })

  it('only warns about waking a child that is genuinely cold', () => {
    assert.equal(compactWakesChild(role({ slot: { ...role().slot!, resident: false } })), true)
    assert.equal(compactWakesChild(role()), false)
  })

  it('offers the stop option only for a running child', () => {
    assert.equal(deleteOffersStop(role({ slot: { ...role().slot!, running: true } })), true)
    assert.equal(deleteOffersStop(role()), false)
    assert.equal(deleteOffersStop(role({ slot: null })), false)
  })

  it('flags a role that pins both budget forms', () => {
    assert.equal(budgetFormsClash(role({ budgetLimitTokens: 400_000, budgetRatio: 0.5 })), true)
    assert.equal(budgetFormsClash(role({ budgetRatio: 0.5 })), false)
  })

  it('picks the singular copy only for exactly one', () => {
    assert.equal(resultsKey(1), 'roleResultsOne')
    assert.equal(resultsKey(0), 'roleResultsOther')
    assert.equal(resultsKey(2), 'roleResultsOther')
    assert.equal(chipKey(1), 'chipLabelOne')
    assert.equal(chipKey(2), 'chipLabelOther')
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
    assert.equal(worstBand(roles), 'over')
  })
})

describe('the host contract this client spells', () => {
  it('reads the route path the host registers', () => {
    const source = readFileSync(new URL('../src/routes.ts', import.meta.url), 'utf8')
    const declared = /export const ROLES_PATH = '([^']+)'/u.exec(source)
    assert.notEqual(declared, null, 'src/routes.ts no longer declares ROLES_PATH')
    assert.equal(declared?.[1], ROLES_PATH)
  })

  it('labels every editable field and every band in both languages', () => {
    const keys = [
      ...ROLE_FIELDS.flatMap((field) => {
        const copy = ROLE_FIELD_COPY[field]
        return copy.hint === undefined ? [copy.label] : [copy.label, copy.hint]
      }),
      ...(['quiet', 'watch', 'approaching', 'over', 'unknown'] as const).map(band => bandTone(band).labelKey),
      ...(['running', 'idle', 'cold'] as const).map(statusLabelKey),
    ]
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
