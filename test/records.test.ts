import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  REMOVED_RECORD,
  ROLE_RECORD,
  SLOT_RECORD,
  foldRecords,
  removedRecordOf,
  roleRecordOf,
  slotRecordOf,
} from '../src/records.ts'
import type { RoleRecordData, SlotRecordData } from '../src/records.ts'

function role(roleId: string, description = `${roleId} role`, updatedAt = 1): RoleRecordData {
  return { roleId, description, createdAt: 1, updatedAt }
}

function slot(roleId: string, childId: string, assigned = 1): SlotRecordData {
  return { roleId, childId, assigned, createdAt: 1, updatedAt: 1 }
}

describe('plugin record fold', () => {
  it('upserts a role by id, keeping the last definition', () => {
    const { roster, rejected } = foldRecords([
      { type: ROLE_RECORD, data: role('reviewer', 'first', 10) },
      { type: ROLE_RECORD, data: role('reviewer', 'second', 20) },
      { type: ROLE_RECORD, data: role('writer', 'writes docs') },
    ])
    assert.equal(rejected, 0)
    assert.deepEqual([...roster.roles.keys()], ['reviewer', 'writer'])
    assert.equal(roster.roles.get('reviewer')?.description, 'second')
    assert.equal(roster.roles.get('reviewer')?.updatedAt, 20)
  })

  it('upserts one slot per role id', () => {
    const { roster } = foldRecords([
      { type: SLOT_RECORD, data: slot('reviewer', 'child-1', 1) },
      { type: SLOT_RECORD, data: slot('reviewer', 'child-2', 2) },
    ])
    assert.equal(roster.slots.size, 1)
    assert.equal(roster.slots.get('reviewer')?.childId, 'child-2')
    assert.equal(roster.slots.get('reviewer')?.assigned, 2)
  })

  it('drops the role and its slot at the tombstone', () => {
    const { roster } = foldRecords([
      { type: ROLE_RECORD, data: role('reviewer') },
      { type: SLOT_RECORD, data: slot('reviewer', 'child-1') },
      { type: REMOVED_RECORD, data: { roleId: 'reviewer', removedAt: 5 } },
    ])
    assert.equal(roster.roles.size, 0)
    assert.equal(roster.slots.size, 0)
  })

  it('re-adds a role defined after its tombstone', () => {
    const { roster } = foldRecords([
      { type: ROLE_RECORD, data: role('reviewer', 'old') },
      { type: REMOVED_RECORD, data: { roleId: 'reviewer', removedAt: 5 } },
      { type: ROLE_RECORD, data: role('reviewer', 'new') },
    ])
    assert.equal(roster.roles.get('reviewer')?.description, 'new')
  })

  it('keeps a role whose tombstone came before it', () => {
    const { roster } = foldRecords([
      { type: REMOVED_RECORD, data: { roleId: 'writer', removedAt: 1 } },
      { type: ROLE_RECORD, data: role('writer') },
    ])
    assert.equal(roster.roles.has('writer'), true)
  })

  it('ignores records this plugin does not own', () => {
    const { roster, applied, rejected } = foldRecords([
      { type: 'plugin:other-plugin/role', data: role('reviewer') },
      { type: 'turn/start', data: {} },
    ])
    assert.equal(applied, 0)
    assert.equal(rejected, 0)
    assert.equal(roster.roles.size, 0)
  })

  it('drops malformed payloads instead of trusting them', () => {
    const { roster, rejected } = foldRecords([
      { type: ROLE_RECORD, data: { roleId: '', description: 'no id', createdAt: 1, updatedAt: 1 } },
      { type: ROLE_RECORD, data: { roleId: 'ok', description: 'fine', createdAt: 1, updatedAt: 1 } },
      { type: SLOT_RECORD, data: { roleId: 'ok', childId: 'c', assigned: -1, createdAt: 1, updatedAt: 1 } },
      { type: REMOVED_RECORD, data: { roleId: 42, removedAt: 1 } },
    ])
    assert.equal(rejected, 3)
    assert.deepEqual([...roster.roles.keys()], ['ok'])
    assert.equal(roster.slots.size, 0)
  })

  it('keeps optional role fields only when they are valid', () => {
    const kept = roleRecordOf({
      roleId: 'reviewer',
      description: 'reviews',
      persona: 'terse',
      model: 'deepseek/deepseek-chat',
      preset: 'review',
      budgetTokens: 300_000,
      budgetRatio: 0.5,
      maxDepth: 2,
      createdAt: 1,
      updatedAt: 2,
    })
    assert.deepEqual(kept, {
      roleId: 'reviewer',
      description: 'reviews',
      persona: 'terse',
      model: 'deepseek/deepseek-chat',
      preset: 'review',
      budgetTokens: 300_000,
      budgetRatio: 0.5,
      maxDepth: 2,
      createdAt: 1,
      updatedAt: 2,
    })
    assert.equal(roleRecordOf({ ...kept, budgetTokens: 0 }), undefined)
    assert.equal(roleRecordOf({ ...kept, budgetRatio: -1 }), undefined)
    assert.equal(roleRecordOf({ ...kept, maxDepth: 1.5 }), undefined)
    assert.equal(roleRecordOf({ ...kept, persona: 7 }), undefined)
  })

  it('validates slot payload numbers', () => {
    assert.deepEqual(slotRecordOf({ roleId: 'a', childId: 'b', assigned: 2, createdAt: 1, updatedAt: 3, pressureTokens: 10, contextWindow: 100 }), {
      roleId: 'a',
      childId: 'b',
      assigned: 2,
      createdAt: 1,
      updatedAt: 3,
      pressureTokens: 10,
      contextWindow: 100,
    })
    assert.equal(slotRecordOf({ roleId: 'a', childId: 'b', assigned: 1.5, createdAt: 1, updatedAt: 3 }), undefined)
    assert.equal(slotRecordOf({ roleId: 'a', childId: 'b', assigned: 1, createdAt: 1, updatedAt: 3, pressureTokens: -2 }), undefined)
  })

  it('validates tombstone payloads', () => {
    assert.deepEqual(removedRecordOf({ roleId: 'a', removedAt: 9 }), { roleId: 'a', removedAt: 9 })
    assert.equal(removedRecordOf({ roleId: 'a' }), undefined)
  })
})
