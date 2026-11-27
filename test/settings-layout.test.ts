/**
 * The settings page is one form with a fold, so its shape is a decision worth
 * pinning down: whether every configuration field has a place, which fields a
 * user must see, whether every row has words in both shipped languages, and
 * which of two budget fields is doing the work.
 *
 * The reconciliation test is the one that fails when someone adds a field to the
 * configuration: it compares the page's placement table against the schema's own
 * volatile set, so the page cannot silently lose a field the loader lets it
 * write.
 *
 * The layout lives in `src/client/settings-layout.ts` rather than in the
 * component because a `.tsx` cannot be imported here — Node strips types, not
 * JSX — and because these are decisions, not markup.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Config } from '../src/config.ts'
import { en, zh, type EnhancedSubagentKey } from '../src/client/locales.ts'
import {
  ADVANCED_GROUPS,
  DEPLOYMENT_GROUP,
  FIELD_COPY,
  FIELD_PLACEMENTS,
  GROUP_COPY,
  PERCENT_FIELDS,
  VISIBLE_GROUP,
  advancedSummary,
  budgetFieldInForce,
  consequenceOf,
  foldedPlacements,
  hintKeyFor,
  integerFrom,
  isPercentField,
  millisecondsOf,
  numberFrom,
  overriddenCount,
  pageOverridden,
  percentOfRatio,
  placementsIn,
  ratioHintKey,
  ratioOfPercent,
  renderedPlacements,
  restoreFields,
  secondsOf,
  visiblePlacements,
  type EnhancedSubagentSettingsView,
} from '../src/client/settings-layout.ts'

/** One copy function, as the section receives it. */
const english = (key: EnhancedSubagentKey): string => en[key]

/** The same, in the other shipped language. */
const chinese = (key: EnhancedSubagentKey): string => zh[key]

/** The fields the schema lets the settings page write. */
function volatileFields(): string[] {
  const dict = (Config as unknown as { dict: Record<string, { meta?: { volatile?: boolean } }> }).dict
  return Object.entries(dict)
    .filter(([, schema]) => schema.meta?.volatile === true)
    .map(([field]) => field)
    .sort()
}

/** The fields the page places, in table order. */
function placedFields(): string[] {
  return FIELD_PLACEMENTS.map(placement => placement.field)
}

/** One complete section, as the form would hand it over. */
function section(overrides: Partial<EnhancedSubagentSettingsView> = {}): EnhancedSubagentSettingsView {
  return {
    provider: 'spawn',
    officialSubagent: 'guide',
    budgetRatio: 0.5,
    watchRatio: 0.75,
    approachRatio: 0.9,
    maxRoles: 32,
    wakeTimeoutMs: 120_000,
    ...overrides,
  }
}

describe('settings page shape', () => {
  it('places exactly the configuration fields the schema marks volatile', () => {
    assert.deepEqual([...placedFields()].sort(), volatileFields())
  })

  it('places every field once, so no control is rendered twice or dropped', () => {
    const fields = placedFields()
    assert.equal(new Set(fields).size, fields.length, 'a field is placed more than once')
    assert.ok(fields.length > 0)
  })

  it('renders every placement except the deployment one', () => {
    const rendered = renderedPlacements().map(placement => placement.field).sort()
    const placed = [...placedFields()].sort()
    assert.deepEqual(
      placed.filter(field => !rendered.includes(field)),
      ['provider'],
      'a placement is not reachable from a block the page renders',
    )
  })

  it('keeps the deployment block to the field a composition row owns', () => {
    // The block exists so the table stays total; a second field added to it would
    // disappear from the page without any test noticing.
    assert.deepEqual(placementsIn(DEPLOYMENT_GROUP).map(placement => placement.field), ['provider'])
    assert.equal(DEPLOYMENT_GROUP, 'deployment')
  })

  it('keeps the fields that change a delegation above the fold', () => {
    assert.deepEqual(visiblePlacements().map(placement => placement.field), ['officialSubagent', 'budgetRatio', 'budgetTokens'])
    assert.equal(VISIBLE_GROUP, 'everyday')
  })

  it('folds the bands, the role count, and the wake timeout', () => {
    assert.deepEqual([...ADVANCED_GROUPS], ['bands', 'limits'])
    assert.deepEqual(
      foldedPlacements().map(placement => placement.field),
      ['watchRatio', 'approachRatio', 'maxRoles', 'wakeTimeoutMs'],
    )
  })

  it('gives every folded block a heading and at least one row', () => {
    for (const group of ADVANCED_GROUPS) {
      assert.ok(placementsIn(group).length > 0, `${group} renders a heading over nothing`)
      assert.notEqual(GROUP_COPY[group], undefined, `${group} has no copy`)
    }
  })
})

describe('settings page copy', () => {
  it('labels every placed field in both shipped languages', () => {
    for (const placement of FIELD_PLACEMENTS) {
      const copy = FIELD_COPY[placement.field]
      assert.notEqual(copy, undefined, `${placement.field} has no copy`)
      const keys = [copy.label, ...(copy.hint === undefined ? [] : [copy.hint])]
      for (const key of keys) {
        assert.ok(key in en, `${key} is missing from English`)
        assert.ok(key in zh, `${key} is missing from Chinese`)
        assert.notEqual(en[key].trim(), '', `${key} is empty in English`)
        assert.notEqual(zh[key].trim(), '', `${key} is empty in Chinese`)
      }
    }
  })

  it('uses the same key set in both languages', () => {
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  })

  it('does not promise the page a provider control', () => {
    // `provider` is placed so the table is total, but the page never offers one:
    // its copy says where the value comes from instead of inviting an edit.
    assert.notEqual(en.settingsDeploymentProviderHint, '')
    assert.ok(placementsIn(DEPLOYMENT_GROUP).every(placement => placement.field === 'provider'))
  })
})

describe('the fold summary', () => {
  it('counts the hidden fields the user has changed', () => {
    const user = { maxRoles: 8, wakeTimeoutMs: 60_000, budgetRatio: 0.4, unrelated: 1 }
    assert.equal(overriddenCount(user, foldedPlacements()), 2)
    assert.equal(overriddenCount(user, visiblePlacements()), 1)
    assert.equal(overriddenCount({}, FIELD_PLACEMENTS), 0)
  })

  it('says nothing about changes when nothing hidden was changed', () => {
    assert.equal(advancedSummary(english, 0), en.settingsAdvanced)
    assert.notEqual(advancedSummary(english, 2), en.settingsAdvanced)
    assert.match(advancedSummary(english, 2), /\b2\b/u)
    assert.match(advancedSummary(chinese, 3), /3/u)
  })

  it('counts only what the page can clear', () => {
    // A deployment value the user layer holds is not a change the page made and
    // must not enable "restore defaults".
    assert.equal(pageOverridden({ provider: 'spawn' }), 0)
    assert.equal(pageOverridden({ budgetRatio: 0.4 }), 1)
    assert.equal(pageOverridden({}), 0)
  })
})

describe('restoring defaults', () => {
  it('clears every rendered field and leaves the deployment value alone', () => {
    const fields = restoreFields()
    assert.deepEqual([...fields].sort(), renderedPlacements().map(placement => placement.field).sort())
    assert.equal(fields.includes('provider'), false)
  })
})

describe('the two budget fields', () => {
  it('puts the ratio in force only while no absolute budget is set', () => {
    assert.equal(budgetFieldInForce(section()), 'ratio')
    assert.equal(budgetFieldInForce(section({ budgetTokens: 250_000 })), 'tokens')
  })

  it('tells the ratio row it has no effect once an absolute budget is set', () => {
    // The two fields answer one question; showing both as live would ask it twice.
    assert.equal(ratioHintKey(section()), 'settingsBudgetRatioHint')
    assert.equal(ratioHintKey(section({ budgetTokens: 250_000 })), 'settingsBudgetRatioInactive')
    assert.notEqual(en.settingsBudgetRatioHint, en.settingsBudgetRatioInactive)
  })
})

describe('value-dependent hints', () => {
  it('states what the selected official-tool mode does', () => {
    assert.equal(consequenceOf('guide'), 'settingsOfficialGuideConsequence')
    assert.equal(consequenceOf('allow'), 'settingsOfficialAllowConsequence')
    assert.notEqual(en.settingsOfficialGuideConsequence, en.settingsOfficialAllowConsequence)
    assert.equal(hintKeyFor('officialSubagent', section({ officialSubagent: 'allow' })), 'settingsOfficialAllowConsequence')
  })

  it('falls back to the table for fields that explain themselves', () => {
    assert.equal(hintKeyFor('budgetRatio', section()), 'settingsBudgetRatioHint')
    assert.equal(hintKeyFor('watchRatio', section()), FIELD_COPY.watchRatio.hint)
    assert.equal(hintKeyFor('provider', section()), FIELD_COPY.provider.hint)
  })
})

describe('numeric input', () => {
  it('treats an empty field as no value rather than as zero', () => {
    // Writing zero for a field the user is still clearing would send a value the
    // host rejects, and the rejection would read as a failure to save.
    assert.equal(numberFrom(''), undefined)
    assert.equal(numberFrom('   '), undefined)
    assert.equal(numberFrom('nope'), undefined)
    assert.equal(numberFrom('0'), 0)
    assert.equal(numberFrom(' 0.75 '), 0.75)
  })

  it('accepts only whole numbers where the schema stores one', () => {
    assert.equal(integerFrom('4'), 4)
    assert.equal(integerFrom('4.5'), undefined)
    assert.equal(integerFrom(''), undefined)
  })

  it('converts the wake timeout without losing a round trip', () => {
    assert.equal(secondsOf(120_000), 120)
    assert.equal(millisecondsOf(120), 120_000)
    for (const seconds of [1, 5, 90, 600]) {
      assert.equal(secondsOf(millisecondsOf(seconds)), seconds)
    }
    // A browser's arithmetic can land below the integer the schema requires.
    assert.equal(millisecondsOf(119.99999999999999), 120_000)
  })

  it('shows the three shares as percentages, because that is what their labels say', () => {
    // The configuration stores `0.5`; a row labelled `（%）` that held `0.5`
    // would be a label lying about its own control.
    assert.deepEqual([...PERCENT_FIELDS], ['budgetRatio', 'watchRatio', 'approachRatio'])
    assert.equal(isPercentField('budgetRatio'), true)
    assert.equal(isPercentField('maxRoles'), false)
    assert.equal(percentOfRatio(0.5), 50)
    assert.equal(percentOfRatio(0.045), 5)
    assert.equal(ratioOfPercent('50'), 0.5)
    assert.equal(ratioOfPercent('4.5'), 0.045)
    // A cleared field is no value, not zero: writing zero would be a share the
    // host refuses, and the refusal would read as a failure to save.
    assert.equal(ratioOfPercent(''), undefined)
    assert.equal(ratioOfPercent('nope'), undefined)
    for (const ratio of [0.01, 0.05, 0.5, 0.79]) {
      assert.equal(ratioOfPercent(String(percentOfRatio(ratio))), ratio)
    }
  })
})
