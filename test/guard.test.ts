import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GUARD_CODE, guardDecision } from '../src/guard.ts'

describe('official subagent guard', () => {
  it('refuses the official tool once the session has roles', () => {
    const denial = guardDecision({ toolName: 'subagent', hasRoles: true, mode: 'guide', roleIds: ['reviewer', 'writer'] })
    assert.ok(denial !== undefined)
    assert.equal(denial.info.code, GUARD_CODE)
    assert.equal(denial.info.name, 'dsh-enhanced-subagent')
    assert.match(denial.reason, /"reviewer", "writer"/u)
    assert.match(denial.reason, /role_dispatch/u)
    assert.match(denial.reason, /subagent_once/u)
  })

  it('allows the official tool while the session has no roles', () => {
    assert.equal(guardDecision({ toolName: 'subagent', hasRoles: false, mode: 'guide', roleIds: [] }), undefined)
  })

  it('never touches subagent_fork', () => {
    assert.equal(
      guardDecision({ toolName: 'subagent_fork', hasRoles: true, mode: 'guide', roleIds: ['reviewer'] }),
      undefined,
    )
  })

  it('never touches the plugin tools', () => {
    for (const toolName of ['role_dispatch', 'role_list', 'subagent_once', 'role_compact']) {
      assert.equal(guardDecision({ toolName, hasRoles: true, mode: 'guide', roleIds: ['reviewer'] }), undefined)
    }
  })

  it('only advises in the allow mode', () => {
    assert.equal(
      guardDecision({ toolName: 'subagent', hasRoles: true, mode: 'allow', roleIds: ['reviewer'] }),
      undefined,
    )
  })
})
