import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { ActionDeps } from '../src/actions.ts'
import { removeRole, saveRole, updateRole } from '../src/actions.ts'
import type { ResolvedConfig } from '../src/config.ts'
import { resolveConfig } from '../src/config.ts'
import { mergeRolePatch, readRolePatch } from '../src/role-fields.ts'
import { RosterStore } from '../src/roster.ts'

/** One detached parent session and the agent-shaped stand-in the actions read. */
function parent() {
  const session = Session.create(SessionId('parent'))
  return { session, agent: { session } as never }
}

/** Fresh action dependencies; the roster is what the next read folds into. */
function deps(config: ResolvedConfig = resolveConfig(undefined)): ActionDeps {
  return { config, roster: new RosterStore() }
}

/** A context whose only service answers the resident-child lookup with "cold". */
function coldContext() {
  const agents = { get: () => undefined }
  return {
    get: (name: string) => (name === 'agents' ? agents : undefined),
    agents,
  }
}

describe('role field validation', () => {
  it('reads a patch whose blank strings and nulls clear a field', () => {
    assert.deepEqual(readRolePatch('roles/update', {}), {})
    assert.deepEqual(
      readRolePatch('roles/update', { persona: '  ', preset: '', model: null }),
      { persona: null, preset: null, model: null },
    )
    assert.deepEqual(
      readRolePatch('roles/update', { budget_tokens: 120_000, budget_ratio: 0.4, max_depth: 2 }),
      { budgetTokens: 120_000, budgetRatio: 0.4, maxDepth: 2 },
    )
  })

  it('names the field it refuses', () => {
    assert.throws(() => readRolePatch('roles/update', { style: 'terse' }), /unknown parameter style/u)
    assert.throws(() => readRolePatch('roles/update', { budget_ratio: 0.9 }), /"budget_ratio"/u)
    assert.throws(() => readRolePatch('roles/update', { budget_ratio: 'high' }), /"budget_ratio"/u)
    assert.throws(() => readRolePatch('roles/update', { budget_tokens: 0 }), /"budget_tokens"/u)
    assert.throws(() => readRolePatch('roles/update', { max_depth: 2.5 }), /"max_depth"/u)
    assert.throws(() => readRolePatch('roles/update', { persona: 7 }), /"persona"/u)
    assert.throws(() => readRolePatch('roles/update', { model: 'two words' }), /"model"/u)
  })
})

describe('role patch merge', () => {
  const stored = {
    roleId: 'reviewer',
    description: 'Review changes',
    persona: 'Careful.',
    model: 'deepseek/deepseek-chat',
    budgetRatio: 0.4,
    createdAt: 1,
    updatedAt: 2,
  } as const

  it('keeps an absent field, replaces a value, and clears a null', () => {
    assert.deepEqual(mergeRolePatch(stored, {}, 10), { ...stored, updatedAt: 10 })
    assert.deepEqual(mergeRolePatch(stored, { persona: 'Terse.' }, 10), { ...stored, persona: 'Terse.', updatedAt: 10 })
    assert.deepEqual(mergeRolePatch(stored, { persona: null, model: null, budgetRatio: null }, 10), {
      roleId: 'reviewer',
      description: 'Review changes',
      createdAt: 1,
      updatedAt: 10,
    })
  })
})

describe('shared role actions', () => {
  it('creates, patches, and forgets a role through the parent session records', () => {
    const { session, agent } = parent()
    const ctx = coldContext()
    const actions = deps()

    const created = saveRole(actions, agent, { id: 'reviewer', description: 'Review changes', persona: 'Careful.' })
    assert.equal(created.created, true)
    assert.equal(created.roles, 1)
    assert.equal(actions.roster.stateOf(session).role('reviewer')?.persona, 'Careful.')

    const updated = updateRole(
      ctx as never,
      actions,
      agent,
      'reviewer',
      readRolePatch('roles/update', { persona: null, budget_ratio: 0.4 }),
    )
    assert.equal(updated.roles, 1)
    assert.equal(updated.role.budgetRatio, 0.4)
    assert.equal(updated.role.persona, undefined)
    const folded = actions.roster.stateOf(session).role('reviewer')
    assert.equal(folded?.persona, undefined)
    assert.equal(folded?.budgetRatio, 0.4)
    assert.equal(folded?.description, 'Review changes')

    return removeRole(ctx as never, actions, agent, 'reviewer', false).then((removed) => {
      assert.equal(removed.removed, true)
      assert.equal(removed.roles, 0)
      assert.equal(actions.roster.stateOf(session).role('reviewer'), undefined)
    })
  })

  it('refuses a role the session does not define', async () => {
    const { agent } = parent()
    const ctx = coldContext()
    const actions = deps()
    assert.throws(() => updateRole(ctx as never, actions, agent, 'nobody', {}), /unknown role "nobody"/u)
    await assert.rejects(removeRole(ctx as never, actions, agent, 'nobody', false), /unknown role "nobody"/u)
  })

  it('caps the role count at maxRoles', () => {
    const { agent } = parent()
    const actions = deps(resolveConfig({ maxRoles: 1 }))
    saveRole(actions, agent, { id: 'first', description: 'One kind of work' })
    assert.throws(
      () => saveRole(actions, agent, { id: 'second', description: 'Another kind' }),
      /maximum of 1 roles/u,
    )
  })

  it('rejects an invalid role id', () => {
    const { agent } = parent()
    assert.throws(() => saveRole(deps(), agent, { id: 'Lead', description: 'Review changes' }), /role id must be/u)
  })
})
