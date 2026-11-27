import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { RosterStore } from '../src/roster.ts'
import type { SessionRoster } from '../src/roster.ts'

/** One empty session's roster; records are irrelevant to the runtime counters. */
function roster(): SessionRoster {
  const session = { id: 'session-1', seq: 0, snapshotEvents: () => [] }
  return new RosterStore().stateOf(session as never)
}

describe('role runtime counters', () => {
  it('reports a maintenance wake until it is cleared', () => {
    const state = roster()
    assert.equal(state.isUnderMaintenance('reviewer'), false)
    state.beginMaintenance('reviewer')
    assert.equal(state.isUnderMaintenance('reviewer'), true)
    state.endMaintenance('reviewer')
    assert.equal(state.isUnderMaintenance('reviewer'), false)
  })

  it('keeps nested marks balanced and never counts below zero', () => {
    const state = roster()
    state.beginMaintenance('reviewer')
    state.beginMaintenance('reviewer')
    state.endMaintenance('reviewer')
    assert.equal(state.isUnderMaintenance('reviewer'), true)
    state.endMaintenance('reviewer')
    state.endMaintenance('reviewer')
    assert.equal(state.isUnderMaintenance('reviewer'), false)
  })

  it('forgets the mark together with the role', () => {
    const state = roster()
    state.beginMaintenance('reviewer')
    state.forget('reviewer')
    assert.equal(state.isUnderMaintenance('reviewer'), false)
  })

  it('counts a dispatch as pending until a result arrives', () => {
    const state = roster()
    state.noteDispatch('reviewer')
    assert.equal(state.runtimeOf('reviewer').pending, 1)
    state.noteResult('reviewer', undefined)
    assert.equal(state.runtimeOf('reviewer').pending, 0)
    assert.equal(state.runtimeOf('reviewer').results, 1)
  })
})
