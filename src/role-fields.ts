/**
 * Role field validation and patch merging, shared by the tools and the routes.
 *
 * Both entrances accept the same field names and the same bounds, so a role the
 * panel can write is a role the model's tool would have accepted. The readers
 * here are pure: they turn an untrusted record into typed fields or throw a
 * `ToolInputError` naming the field.
 *
 * @module dsh-enhanced-subagent/role-fields
 */

import type { RoleRecordData } from './records.ts'
import { ENGINE_DEFAULT_THRESHOLD_RATIO } from './config.ts'
import { roleIdProblem, splitRoute } from './card.ts'
import {
  ToolInputError,
  optionalInteger,
  optionalNumber,
  optionalString,
  readObject,
  rejectUnknownKeys,
  requireString,
} from './args.ts'

/** Fields `role_create` accepts; the update patch shares their validation. */
const CREATE_PARAMS = ['id', 'description', 'persona', 'model', 'preset', 'budget_tokens', 'budget_ratio', 'max_depth']

/** Optional role fields one update patch may change. */
const PATCH_PARAMS = ['persona', 'model', 'preset', 'budget_tokens', 'budget_ratio', 'max_depth']

/** A complete, validated role definition. */
export interface RoleDefinition {
  /** Validated role id. */
  readonly roleId: string
  /** One-line purpose. */
  readonly description: string
  /** Optional persona lines. */
  readonly persona?: string
  /** Optional validated `provider/model` route. */
  readonly model?: string
  /** Optional agent preset. */
  readonly preset?: string
  /** Optional absolute budget. */
  readonly budgetTokens?: number
  /** Optional budget share of the routed window. */
  readonly budgetRatio?: number
  /** Optional delegation-depth cap. */
  readonly maxDepth?: number
}

/**
 * One optional role field in an update.
 *
 * An absent field keeps the stored value; `null` (or a blank string) clears it,
 * which is what the panel's empty field writes.
 */
export interface RolePatch {
  /** Replacement persona, `null` to clear. */
  readonly persona?: string | null
  /** Replacement route, `null` to clear. */
  readonly model?: string | null
  /** Replacement preset, `null` to clear. */
  readonly preset?: string | null
  /** Replacement absolute budget, `null` to clear. */
  readonly budgetTokens?: number | null
  /** Replacement budget share, `null` to clear. */
  readonly budgetRatio?: number | null
  /** Replacement depth cap, `null` to clear. */
  readonly maxDepth?: number | null
}

/**
 * Read and validate one optional model route.
 * @param source - tool or route label for diagnostics.
 * @param input - argument record.
 * @returns the route, or `undefined` when absent.
 */
function readModel(source: string, input: Record<string, unknown>): string | undefined {
  const model = optionalString(source, input, 'model')
  if (model !== undefined && splitRoute(model) === undefined) {
    throw new ToolInputError(source, `"model" must be "provider/model" or a model id, received ${JSON.stringify(model)}`)
  }
  return model
}

/**
 * Read and validate the optional absolute budget.
 * @param source - tool or route label for diagnostics.
 * @param input - argument record.
 * @returns the budget, or `undefined` when absent.
 */
function readBudgetTokens(source: string, input: Record<string, unknown>): number | undefined {
  return optionalInteger(source, input, 'budget_tokens', 1, Number.MAX_SAFE_INTEGER)
}

/**
 * Read and validate the optional budget share.
 * @param source - tool or route label for diagnostics.
 * @param input - argument record.
 * @returns the share, or `undefined` when absent.
 */
function readBudgetRatio(source: string, input: Record<string, unknown>): number | undefined {
  return optionalNumber(source, input, 'budget_ratio', 0, ENGINE_DEFAULT_THRESHOLD_RATIO)
}

/**
 * Read and validate the optional delegation-depth cap.
 * @param source - tool or route label for diagnostics.
 * @param input - argument record.
 * @returns the cap, or `undefined` when absent.
 */
function readMaxDepth(source: string, input: Record<string, unknown>): number | undefined {
  return optionalInteger(source, input, 'max_depth', 0, 64)
}

/**
 * Read and validate one complete role definition from `role_create` arguments.
 * @param source - tool label for diagnostics.
 * @param input - argument record whose unknown keys were already rejected.
 * @returns the definition.
 */
function readRoleDefinition(source: string, input: Record<string, unknown>): RoleDefinition {
  const roleId = requireString(source, input, 'id')
  const idProblem = roleIdProblem(roleId)
  if (idProblem !== undefined) throw new ToolInputError(source, idProblem)
  const description = requireString(source, input, 'description')
  const persona = optionalString(source, input, 'persona')
  const model = readModel(source, input)
  const preset = optionalString(source, input, 'preset')
  const budgetTokens = readBudgetTokens(source, input)
  const budgetRatio = readBudgetRatio(source, input)
  const maxDepth = readMaxDepth(source, input)
  return {
    roleId,
    description,
    ...persona === undefined ? {} : { persona },
    ...model === undefined ? {} : { model },
    ...preset === undefined ? {} : { preset },
    ...budgetTokens === undefined ? {} : { budgetTokens },
    ...budgetRatio === undefined ? {} : { budgetRatio },
    ...maxDepth === undefined ? {} : { maxDepth },
  }
}

/**
 * Read one optional patch field that clears with `null` or a blank string.
 * @param source - route label for diagnostics.
 * @param input - patch record.
 * @param key - field name.
 * @returns the trimmed value, `null` when explicitly cleared, or `undefined` when absent.
 */
function readPatchText(source: string, input: Record<string, unknown>, key: string): string | null | undefined {
  const value = input[key]
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'string') throw new ToolInputError(source, `"${key}" must be a string or null`)
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * Read one optional patch integer.
 * @param source - route label for diagnostics.
 * @param input - patch record.
 * @param key - field name.
 * @param min - inclusive lower bound.
 * @param max - inclusive upper bound.
 * @returns the value, `null` when cleared, or `undefined` when absent.
 */
function readPatchInteger(
  source: string,
  input: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | null | undefined {
  const value = input[key]
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new ToolInputError(source, `"${key}" must be an integer or null`)
  }
  if (value < min || value > max) {
    throw new ToolInputError(source, `"${key}" must be between ${min} and ${max}, received ${value}`)
  }
  return value
}

/**
 * Read one optional patch number inside an open interval.
 * @param source - route label for diagnostics.
 * @param input - patch record.
 * @param key - field name.
 * @param min - exclusive lower bound.
 * @param max - exclusive upper bound.
 * @returns the value, `null` when cleared, or `undefined` when absent.
 */
function readPatchNumber(
  source: string,
  input: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | null | undefined {
  const value = input[key]
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ToolInputError(source, `"${key}" must be a finite number or null`)
  }
  if (!(value > min && value < max)) {
    throw new ToolInputError(source, `"${key}" must be greater than ${min} and below ${max}, received ${value}`)
  }
  return value
}

/**
 * Read and validate one update patch.
 *
 * The field vocabulary is `role_create`'s, so the panel's form and the model's
 * tool cannot disagree about what a role field is called or which values it
 * accepts. `roleId` and the description are not patchable: the first addresses
 * the record, the second is shown in every role card.
 *
 * @param source - route label for diagnostics.
 * @param raw - patch value from the request body.
 * @returns the validated patch.
 */
export function readRolePatch(source: string, raw: unknown): RolePatch {
  const input = readObject(source, raw)
  rejectUnknownKeys(source, input, PATCH_PARAMS)
  const persona = readPatchText(source, input, 'persona')
  const model = readPatchText(source, input, 'model')
  if (typeof model === 'string' && splitRoute(model) === undefined) {
    throw new ToolInputError(source, `"model" must be "provider/model" or a model id, received ${JSON.stringify(model)}`)
  }
  const preset = readPatchText(source, input, 'preset')
  const budgetTokens = readPatchInteger(source, input, 'budget_tokens', 1, Number.MAX_SAFE_INTEGER)
  const budgetRatio = readPatchNumber(source, input, 'budget_ratio', 0, ENGINE_DEFAULT_THRESHOLD_RATIO)
  const maxDepth = readPatchInteger(source, input, 'max_depth', 0, 64)
  return {
    ...persona === undefined ? {} : { persona },
    ...model === undefined ? {} : { model },
    ...preset === undefined ? {} : { preset },
    ...budgetTokens === undefined ? {} : { budgetTokens },
    ...budgetRatio === undefined ? {} : { budgetRatio },
    ...maxDepth === undefined ? {} : { maxDepth },
  }
}

/**
 * Keep, replace, or clear one optional stored value.
 * @param stored - value on the stored record.
 * @param patched - patch value, `null` to clear, `undefined` to keep.
 * @returns the value the new record carries.
 */
function patched<T>(stored: T | undefined, patched: T | null | undefined): T | undefined {
  if (patched === undefined) return stored
  return patched === null ? undefined : patched
}

/**
 * Merge one validated patch into a stored definition.
 * @param role - stored definition.
 * @param patch - validated patch.
 * @param now - timestamp of the record about to be appended.
 * @returns the definition to append; `createdAt` and the description are kept.
 */
export function mergeRolePatch(role: RoleRecordData, patch: RolePatch, now: number): RoleRecordData {
  const persona = patched(role.persona, patch.persona)
  const model = patched(role.model, patch.model)
  const preset = patched(role.preset, patch.preset)
  const budgetTokens = patched(role.budgetTokens, patch.budgetTokens)
  const budgetRatio = patched(role.budgetRatio, patch.budgetRatio)
  const maxDepth = patched(role.maxDepth, patch.maxDepth)
  return {
    roleId: role.roleId,
    description: role.description,
    ...persona === undefined ? {} : { persona },
    ...model === undefined ? {} : { model },
    ...preset === undefined ? {} : { preset },
    ...budgetTokens === undefined ? {} : { budgetTokens },
    ...budgetRatio === undefined ? {} : { budgetRatio },
    ...maxDepth === undefined ? {} : { maxDepth },
    createdAt: role.createdAt,
    updatedAt: now,
  }
}

/**
 * Read and validate one complete role definition from `role_create` arguments.
 * @param source - tool label for diagnostics.
 * @param raw - raw argument value.
 * @returns the definition.
 * @throws {ToolInputError} when a field name, type, or value is not accepted.
 */
export function readRoleCreate(source: string, raw: unknown): RoleDefinition {
  const input = readObject(source, raw)
  rejectUnknownKeys(source, input, CREATE_PARAMS)
  return readRoleDefinition(source, input)
}
