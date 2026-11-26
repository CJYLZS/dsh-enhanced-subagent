import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ToolInputError,
  optionalBoolean,
  optionalInteger,
  optionalNumber,
  optionalString,
  readObject,
  rejectUnknownKeys,
  requireString,
} from '../src/tools/args.ts'

describe('tool argument readers', () => {
  it('requires an object root', () => {
    assert.deepEqual(readObject('role_list', { role: 'x' }), { role: 'x' })
    assert.throws(() => readObject('role_list', []), ToolInputError)
    assert.throws(() => readObject('role_list', null), ToolInputError)
    assert.throws(() => readObject('role_list', 'x'), /role_list: arguments must be a JSON object/u)
  })

  it('rejects undeclared parameters', () => {
    assert.doesNotThrow(() => rejectUnknownKeys('role_list', { role: 'x' }, ['role']))
    assert.throws(() => rejectUnknownKeys('role_list', { role: 'x', extra: 1 }, ['role']), /unknown parameter extra/u)
  })

  it('trims required strings and rejects blanks', () => {
    assert.equal(requireString('role_create', { id: '  reviewer  ' }, 'id'), 'reviewer')
    assert.throws(() => requireString('role_create', { id: '   ' }, 'id'), /"id" must be a non-empty string/u)
    assert.throws(() => requireString('role_create', { id: 3 }, 'id'), /"id" must be a non-empty string/u)
  })

  it('treats a blank optional string as absent', () => {
    assert.equal(optionalString('role_create', {}, 'persona'), undefined)
    assert.equal(optionalString('role_create', { persona: '  ' }, 'persona'), undefined)
    assert.equal(optionalString('role_create', { persona: ' terse ' }, 'persona'), 'terse')
    assert.throws(() => optionalString('role_create', { persona: 1 }, 'persona'), /"persona" must be a string/u)
  })

  it('reads optional booleans', () => {
    assert.equal(optionalBoolean('role_dispatch', {}, 'force'), undefined)
    assert.equal(optionalBoolean('role_dispatch', { force: true }, 'force'), true)
    assert.throws(() => optionalBoolean('role_dispatch', { force: 'yes' }, 'force'), /"force" must be a boolean/u)
  })

  it('bounds optional integers and numbers', () => {
    assert.equal(optionalInteger('role_create', { max_depth: 2 }, 'max_depth', 0, 4), 2)
    assert.equal(optionalInteger('role_create', {}, 'max_depth', 0, 4), undefined)
    assert.throws(() => optionalInteger('role_create', { max_depth: 5 }, 'max_depth', 0, 4), /between 0 and 4/u)
    assert.throws(() => optionalInteger('role_create', { max_depth: 1.5 }, 'max_depth', 0, 4), /must be an integer/u)
    assert.equal(optionalNumber('role_create', { budget_ratio: 0.5 }, 'budget_ratio', 0, 0.8), 0.5)
    assert.throws(() => optionalNumber('role_create', { budget_ratio: 0.8 }, 'budget_ratio', 0, 0.8), /below 0.8/u)
    assert.throws(() => optionalNumber('role_create', { budget_ratio: 0 }, 'budget_ratio', 0, 0.8), /greater than 0/u)
  })
})
