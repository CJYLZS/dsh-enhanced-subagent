import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { renderRoleCard, renderRoleSection, roleIdProblem, splitRoute } from '../src/card.ts'

describe('role id grammar', () => {
  it('accepts lower-case names with digits and hyphens', () => {
    assert.equal(roleIdProblem('code-reviewer'), undefined)
    assert.equal(roleIdProblem('r2d2'), undefined)
    assert.equal(roleIdProblem('a'), undefined)
    assert.equal(roleIdProblem('a'.repeat(32)), undefined)
  })

  it('rejects other ids with an actionable reason', () => {
    assert.match(String(roleIdProblem('Code-Reviewer')), /lower-case/u)
    assert.match(String(roleIdProblem('1reviewer')), /starting with a letter/u)
    assert.match(String(roleIdProblem('a'.repeat(33))), /1-32/u)
    assert.match(String(roleIdProblem('reviewer_x')), /lower-case/u)
    assert.equal(roleIdProblem('lead'), 'role id "lead" is reserved for the root agent')
  })
})

describe('route split', () => {
  it('splits provider from model at the first slash', () => {
    assert.deepEqual(splitRoute('deepseek/deepseek-chat'), { provider: 'deepseek', model: 'deepseek-chat' })
    assert.deepEqual(splitRoute('openrouter/anthropic/claude'), { provider: 'openrouter', model: 'anthropic/claude' })
  })

  it('keeps the parent provider for a bare model id', () => {
    assert.deepEqual(splitRoute('deepseek-chat'), { model: 'deepseek-chat' })
  })

  it('rejects references that cannot be a route', () => {
    assert.equal(splitRoute(''), undefined)
    assert.equal(splitRoute('/deepseek-chat'), undefined)
    assert.equal(splitRoute('deepseek/'), undefined)
    assert.equal(splitRoute('deep seek/chat'), undefined)
  })

  it('trims surrounding whitespace', () => {
    assert.deepEqual(splitRoute('  deepseek/deepseek-chat  '), { provider: 'deepseek', model: 'deepseek-chat' })
  })
})

describe('role card', () => {
  it('repeats identity, persona, and task in one message', () => {
    assert.equal(
      renderRoleCard({ roleId: 'reviewer', description: 'reviews code', persona: 'Be terse.' }, 'Review src/app.ts'),
      [
        'Role: reviewer — reviews code',
        'Be terse.',
        '',
        'Task:',
        'Review src/app.ts',
      ].join('\n'),
    )
  })

  it('omits the persona line when there is none', () => {
    assert.equal(
      renderRoleCard({ roleId: 'reviewer', description: 'reviews code' }, 'Review src/app.ts'),
      ['Role: reviewer — reviews code', '', 'Task:', 'Review src/app.ts'].join('\n'),
    )
    assert.equal(
      renderRoleCard({ roleId: 'reviewer', description: 'reviews code', persona: '   ' }, 'task'),
      ['Role: reviewer — reviews code', '', 'Task:', 'task'].join('\n'),
    )
  })

  it('keeps the task text verbatim, including newlines', () => {
    assert.equal(
      renderRoleCard({ roleId: 'r', description: 'd' }, 'line one\nline two'),
      'Role: r — d\n\nTask:\nline one\nline two',
    )
  })
})

describe('roles section', () => {
  it('is empty without roles', () => {
    assert.equal(renderRoleSection([]), '')
  })

  it('names every role and the three rules that need them', () => {
    const text = renderRoleSection(['reviewer', 'writer'])
    assert.match(text, /`reviewer`, `writer`/u)
    assert.match(text, /role_dispatch/u)
    assert.match(text, /compact: true/u)
    assert.match(text, /subagent_once/u)
  })
})
