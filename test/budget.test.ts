import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  bandOf,
  formatOccupancy,
  formatTokens,
  renderNotice,
  renderNoticeLine,
  resolveBudgetTokens,
  resolveUsage,
} from '../src/budget.ts'
import type { NoticeRole } from '../src/budget.ts'
import { DEFAULT_CONFIG } from '../src/config.ts'
import type { ResolvedConfig } from '../src/config.ts'
import type { RoleRecordData } from '../src/records.ts'

const config: ResolvedConfig = { ...DEFAULT_CONFIG }

function role(overrides: Partial<RoleRecordData> = {}): RoleRecordData {
  return { roleId: 'reviewer', description: 'reviews code', createdAt: 1, updatedAt: 1, ...overrides }
}

function noticeRole(overrides: Partial<NoticeRole> = {}): NoticeRole {
  return {
    roleId: 'reviewer',
    usage: { band: 'watch', estimatedTokens: 241_000, budgetTokens: 300_000, contextWindow: 600_000, ratio: 241 / 300 },
    results: 3,
    returned: true,
    resident: false,
    running: false,
    ...overrides,
  }
}

describe('budget resolution', () => {
  it('prefers the role budget, then the configured budget, then the ratio of the window', () => {
    assert.equal(resolveBudgetTokens(role({ budgetTokens: 120_000 }), { ...config, budgetTokens: 200_000 }, 600_000), 120_000)
    assert.equal(resolveBudgetTokens(role(), { ...config, budgetTokens: 200_000 }, 600_000), 200_000)
    assert.equal(resolveBudgetTokens(role(), config, 600_000), 300_000)
    assert.equal(resolveBudgetTokens(role({ budgetRatio: 0.25 }), config, 600_000), 150_000)
  })

  it('has no budget without a window', () => {
    assert.equal(resolveBudgetTokens(role(), config, undefined), undefined)
    assert.equal(resolveBudgetTokens(role(), config, 0), undefined)
  })
})

describe('band classification', () => {
  const cases: [number, string][] = [
    [0, 'quiet'],
    [224_999, 'quiet'],
    [225_000, 'watch'],
    [269_999, 'watch'],
    [270_000, 'approaching'],
    [299_999, 'approaching'],
    [300_000, 'over'],
    [450_000, 'over'],
  ]
  for (const [pressure, expected] of cases) {
    it(`classifies ${pressure} of 300000 as ${expected}`, () => {
      assert.equal(bandOf(pressure, 300_000, config), expected)
    })
  }

  it('reports unknown when the numbers are missing', () => {
    assert.deepEqual(resolveUsage(role(), config, { estimatedTokens: 100 }).band, 'unknown')
    assert.deepEqual(resolveUsage(role(), config, { contextWindow: 600_000 }).band, 'unknown')
    assert.equal(resolveUsage(role(), config, { estimatedTokens: 240_000, contextWindow: 600_000 }).band, 'watch')
  })
})

describe('number formatting', () => {
  it('uses whole thousands above one thousand', () => {
    assert.equal(formatTokens(0), '0')
    assert.equal(formatTokens(999), '999')
    assert.equal(formatTokens(1_000), '1k')
    assert.equal(formatTokens(241_400), '241k')
    assert.equal(formatTokens(241_500), '242k')
    assert.equal(formatTokens(1_500_000), '1.5M')
  })

  it('renders occupancy with and without a band suffix', () => {
    assert.equal(formatOccupancy({ band: 'watch', estimatedTokens: 241_000, budgetTokens: 300_000 }), '241k/300k (80%)')
    assert.equal(formatOccupancy({ band: 'approaching', estimatedTokens: 285_000, budgetTokens: 300_000 }, 'approaching'), '285k/300k (95%, approaching)')
    assert.equal(formatOccupancy({ band: 'over', estimatedTokens: 312_000, budgetTokens: 300_000 }), '312k/300k (104%)')
  })

  it('stops rendering percentages that carry no information', () => {
    assert.equal(formatOccupancy({ band: 'over', estimatedTokens: 8_000, budgetTokens: 1 }), '8k/1 (>999%)')
    assert.equal(formatOccupancy({ band: 'over', estimatedTokens: 3_000, budgetTokens: 1 }), '3k/1 (>999%)')
    assert.equal(formatOccupancy({ band: 'over', estimatedTokens: 999, budgetTokens: 1 }), '999/1 (>999%)')
  })
})

describe('notice versions', () => {
  it('renders the watch version for a returned role', () => {
    assert.equal(
      renderNoticeLine(noticeRole()),
      'Role reviewer returned (result #3). Context 241k/300k (80%).'
      + " Do not compact between steps of the current task; compact once this role's assignments for the task are finished.",
    )
  })

  it('renders the approaching version with the conditional', () => {
    assert.equal(
      renderNoticeLine(noticeRole({
        usage: { band: 'approaching', estimatedTokens: 285_000, budgetTokens: 300_000, contextWindow: 600_000 },
      })),
      'Role reviewer returned (result #3). Context 285k/300k (95%, approaching).'
      + ' If this task still needs this role, compact after its current batch of assignments;'
      + ' if its part is finished, compact now.',
    )
  })

  it('renders the over-budget cold version and the refusal warning', () => {
    assert.equal(
      renderNoticeLine(noticeRole({
        usage: { band: 'over', estimatedTokens: 312_000, budgetTokens: 300_000, contextWindow: 600_000 },
      })),
      'Role reviewer returned (result #3). Context 312k/300k (over budget).'
      + ' role_dispatch will be refused until you compact it. Compact it once this task\'s assignments are'
      + ' finished by passing compact: true to the next one.',
    )
  })

  it('renders the over-budget running version and forbids compacting now', () => {
    assert.equal(
      renderNoticeLine(noticeRole({
        usage: { band: 'over', estimatedTokens: 312_000, budgetTokens: 300_000, contextWindow: 600_000 },
        resident: true,
        running: true,
      })),
      'Role reviewer is over budget (312k/300k) and still running.'
      + ' Do not compact it now; compact as soon as it settles.',
    )
  })

  it('says nothing while a resident child is working below approaching', () => {
    assert.equal(renderNoticeLine(noticeRole({ resident: true, running: true })), '')
  })

  it('reports a role that has not returned yet without a result number', () => {
    assert.equal(
      renderNoticeLine(noticeRole({ results: 0, returned: false, usage: { band: 'watch', estimatedTokens: 241_000, budgetTokens: 300_000 } })),
      'Role reviewer has no result yet. Context 241k/300k (80%).'
      + " Do not compact between steps of the current task; compact once this role's assignments for the task are finished.",
    )
  })

  it('says nothing for a quiet role with no new result', () => {
    assert.equal(
      renderNoticeLine(noticeRole({
        usage: { band: 'quiet', estimatedTokens: 10, budgetTokens: 300_000 },
        results: 0,
        returned: false,
      })),
      '',
    )
  })

  it('reports a returned role below the watch band without naming a band', () => {
    assert.equal(
      renderNoticeLine(noticeRole({
        usage: { band: 'quiet', estimatedTokens: 60_000, budgetTokens: 300_000 },
        results: 1,
      })),
      'Role reviewer returned (result #1). Context 60k/300k (20%).'
      + " Do not compact between steps of the current task; compact once this role's assignments for the task are finished.",
    )
  })

  it('omits tokens when no measurement source exists', () => {
    assert.equal(
      renderNoticeLine(noticeRole({ usage: { band: 'unknown' } })),
      'Role reviewer returned (result #3).'
      + " Do not compact between steps of the current task; compact once this role's assignments for the task are finished.",
    )
  })

  it('renders an empty string when there is nothing to report', () => {
    assert.equal(renderNotice([]), '')
    assert.equal(renderNotice([noticeRole({ resident: true, running: true })]), '')
  })

  it('joins one line per reporting role', () => {
    const text = renderNotice([
      noticeRole({ roleId: 'reviewer' }),
      noticeRole({ roleId: 'writer', usage: { band: 'approaching', estimatedTokens: 285_000, budgetTokens: 300_000 }, results: 1 }),
    ])
    assert.equal(text.split('\n').length, 2)
    assert.match(text, /^Role reviewer returned/u)
    assert.match(text, /\nRole writer returned \(result #1\)\./u)
  })
})
