/**
 * Durable role, slot, and tombstone records carried in one parent session.
 *
 * Roles and slots are never stored anywhere else: no workspace file, no
 * in-memory-only registry. They are appended as plugin records (`plugin:`
 * prefix, `ignorable`, log-only), so resume/fork/replay restore them and a
 * parent compaction cannot summarize them away. Reads fold the records by seq:
 * `role` and `slot` are upserts, `removed` is a tombstone that drops both for
 * one id. History is never rewritten.
 *
 * Stored payloads are validated on read: a restored record carries whatever
 * JSON an earlier build (or a format migration) wrote, so a malformed payload
 * is dropped and counted instead of being trusted.
 *
 * @module dsh-enhanced-subagent/records
 */

import type { PluginRecord } from '@deepseek-ai/dsh-session'

/** Plugin-record type name of one role definition, upserted per role id. */
export const ROLE_RECORD = 'plugin:enhanced-subagent/role'

/** Plugin-record type name of one role-to-child binding, upserted per role id. */
export const SLOT_RECORD = 'plugin:enhanced-subagent/slot'

/** Plugin-record type name of one role tombstone. */
export const REMOVED_RECORD = 'plugin:enhanced-subagent/removed'

/** One role definition as stored. */
export interface RoleRecordData {
  /** Role id used by every tool parameter; lower-case letters, digits, hyphens. */
  readonly roleId: string
  /** One-line purpose shown to the model in the role card. */
  readonly description: string
  /** Optional persona lines repeated in every role card. */
  readonly persona?: string
  /** Optional `provider/model` route for the child. */
  readonly model?: string
  /** Optional agent-preset id for the child. */
  readonly preset?: string
  /** Optional absolute budget in tokens; wins over the ratio. */
  readonly budgetTokens?: number
  /** Optional budget share of the routed window. */
  readonly budgetRatio?: number
  /** Optional absolute delegation-depth cap for the child. */
  readonly maxDepth?: number
  /** Unix epoch milliseconds of the first definition. */
  readonly createdAt: number
  /** Unix epoch milliseconds of the latest definition. */
  readonly updatedAt: number
}

/** One slot binding as stored: the parent session owns one per role id. */
export interface SlotRecordData {
  /** Role this binding belongs to. */
  readonly roleId: string
  /** Durable child session id currently serving the role. */
  readonly childId: string
  /** Number of assignments dispatched to this child so far. */
  readonly assigned: number
  /** Unix epoch milliseconds of the first binding of this role. */
  readonly createdAt: number
  /** Unix epoch milliseconds of this assignment. */
  readonly updatedAt: number
  /** Last measured prompt size in tokens, when a measurement was available. */
  readonly pressureTokens?: number
  /** Last measured context window in tokens, when a measurement was available. */
  readonly contextWindow?: number
}

/** One tombstone as stored. */
export interface RemovedRecordData {
  /** Role being forgotten. */
  readonly roleId: string
  /** Unix epoch milliseconds of the removal. */
  readonly removedAt: number
}

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    /** Role definition, upserted by `roleId`. */
    'plugin:enhanced-subagent/role': RoleRecordData
    /** Role-to-child binding, upserted by `roleId`. */
    'plugin:enhanced-subagent/slot': SlotRecordData
    /** Tombstone: folds both maps for one `roleId`. */
    'plugin:enhanced-subagent/removed': RemovedRecordData
  }
}

/** The record names this plugin owns. */
const OWN_RECORD_TYPES: readonly string[] = [ROLE_RECORD, SLOT_RECORD, REMOVED_RECORD]

/** One record-shaped entry, independent of where it was read from. */
export interface RecordEntry {
  /** Record type name. */
  readonly type: string
  /** Unvalidated JSON payload as stored. */
  readonly data: unknown
}

/** Whether a value is a plain record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Whether a value is a non-empty string. */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

/** Whether a value is a finite non-negative number. */
function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/** Read an optional positive budget number, or report it invalid. */
function optionalBudget(value: unknown): { ok: true; value: number | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return { ok: false }
  return { ok: true, value }
}

/** Read an optional non-negative depth, or report it invalid. */
function optionalDepth(value: unknown): { ok: true; value: number | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return { ok: false }
  return { ok: true, value }
}

/**
 * Validate one stored role payload.
 * @param data - stored JSON.
 * @returns the typed payload, or `undefined` when it does not describe a role.
 */
export function roleRecordOf(data: unknown): RoleRecordData | undefined {
  if (!isRecord(data)) return undefined
  const { roleId, description, persona, model, preset, createdAt, updatedAt } = data
  if (!isNonEmptyString(roleId) || !isNonEmptyString(description)) return undefined
  if (persona !== undefined && typeof persona !== 'string') return undefined
  if (model !== undefined && typeof model !== 'string') return undefined
  if (preset !== undefined && typeof preset !== 'string') return undefined
  if (!isCount(createdAt) || !isCount(updatedAt)) return undefined
  const budgetTokens = optionalBudget(data.budgetTokens)
  if (!budgetTokens.ok) return undefined
  const budgetRatio = optionalBudget(data.budgetRatio)
  if (!budgetRatio.ok) return undefined
  const maxDepth = optionalDepth(data.maxDepth)
  if (!maxDepth.ok) return undefined
  return {
    roleId,
    description,
    ...persona === undefined ? {} : { persona },
    ...model === undefined ? {} : { model },
    ...preset === undefined ? {} : { preset },
    ...budgetTokens.value === undefined ? {} : { budgetTokens: budgetTokens.value },
    ...budgetRatio.value === undefined ? {} : { budgetRatio: budgetRatio.value },
    ...maxDepth.value === undefined ? {} : { maxDepth: maxDepth.value },
    createdAt,
    updatedAt,
  }
}

/**
 * Validate one stored slot payload.
 * @param data - stored JSON.
 * @returns the typed payload, or `undefined` when it does not describe a slot.
 */
export function slotRecordOf(data: unknown): SlotRecordData | undefined {
  if (!isRecord(data)) return undefined
  const { roleId, childId, assigned, createdAt, updatedAt, pressureTokens, contextWindow } = data
  if (!isNonEmptyString(roleId) || !isNonEmptyString(childId)) return undefined
  if (!isCount(assigned) || !Number.isSafeInteger(assigned)) return undefined
  if (!isCount(createdAt) || !isCount(updatedAt)) return undefined
  if (pressureTokens !== undefined && !isCount(pressureTokens)) return undefined
  if (contextWindow !== undefined && !isCount(contextWindow)) return undefined
  return {
    roleId,
    childId,
    assigned,
    createdAt,
    updatedAt,
    ...pressureTokens === undefined ? {} : { pressureTokens },
    ...contextWindow === undefined ? {} : { contextWindow },
  }
}

/**
 * Validate one stored tombstone payload.
 * @param data - stored JSON.
 * @returns the typed payload, or `undefined` when it does not describe a removal.
 */
export function removedRecordOf(data: unknown): RemovedRecordData | undefined {
  if (!isRecord(data)) return undefined
  const { roleId, removedAt } = data
  if (!isNonEmptyString(roleId) || !isCount(removedAt)) return undefined
  return { roleId, removedAt }
}

/**
 * Convert one committed event's plugin record into a record entry when it is ours.
 * @param record - the event read as a plugin record by `pluginRecordOf`.
 * @returns the entry, or `undefined` for other plugins' records.
 */
export function ownRecordEntry(record: PluginRecord | undefined): RecordEntry | undefined {
  if (record === undefined) return undefined
  if (!OWN_RECORD_TYPES.includes(record.type)) return undefined
  return { type: record.type, data: record.data }
}

/** Folded roster for one parent session. */
export interface Roster {
  /** Current role definitions, keyed by role id. */
  readonly roles: ReadonlyMap<string, RoleRecordData>
  /** Current slot bindings, keyed by role id. */
  readonly slots: ReadonlyMap<string, SlotRecordData>
}

/**
 * Incremental seq-ordered fold over role, slot, and tombstone records.
 *
 * One instance covers one parent session; {@link apply} consumes records in log
 * order, so a tombstone only drops definitions that precede it and a later
 * upsert of the same id re-adds it.
 */
export class RosterFold {
  private readonly roleMap = new Map<string, RoleRecordData>()
  private readonly slotMap = new Map<string, SlotRecordData>()
  private rejectedRecords = 0
  private appliedRecords = 0

  /**
   * Fold one record entry.
   * @param entry - record type and unvalidated payload, in log order.
   * @returns whether the entry described one of this plugin's records.
   */
  apply(entry: RecordEntry): boolean {
    switch (entry.type) {
      case ROLE_RECORD: {
        const role = roleRecordOf(entry.data)
        if (role === undefined) this.rejectedRecords += 1
        else this.roleMap.set(role.roleId, role)
        return true
      }
      case SLOT_RECORD: {
        const slot = slotRecordOf(entry.data)
        if (slot === undefined) this.rejectedRecords += 1
        else this.slotMap.set(slot.roleId, slot)
        return true
      }
      case REMOVED_RECORD: {
        const removed = removedRecordOf(entry.data)
        if (removed === undefined) {
          this.rejectedRecords += 1
          return true
        }
        this.roleMap.delete(removed.roleId)
        this.slotMap.delete(removed.roleId)
        return true
      }
      default:
        // A record type this build does not know (older or newer owner) is not ours to interpret.
        return false
    }
  }

  /**
   * Fold entries in the given order.
   * @param entries - record entries in log order.
   * @returns how many entries belonged to this plugin.
   */
  applyAll(entries: Iterable<RecordEntry>): number {
    let applied = 0
    for (const entry of entries) {
      if (this.apply(entry)) applied += 1
    }
    this.appliedRecords += applied
    return applied
  }

  /** Drop every folded state, so the same instance can follow another log. */
  clear(): void {
    this.roleMap.clear()
    this.slotMap.clear()
    this.rejectedRecords = 0
    this.appliedRecords = 0
  }

  /** Current fold result. */
  snapshot(): Roster {
    return { roles: this.roleMap, slots: this.slotMap }
  }

  /** Number of folded records that failed payload validation. */
  get rejected(): number {
    return this.rejectedRecords
  }

  /** Number of folded records belonging to this plugin. */
  get applied(): number {
    return this.appliedRecords
  }
}

/**
 * Fold a complete record list in log order.
 * @param entries - record entries in log order.
 * @returns the folded roster and the number of rejected payloads.
 */
export function foldRecords(entries: Iterable<RecordEntry>): { roster: Roster; rejected: number; applied: number } {
  const fold = new RosterFold()
  fold.applyAll(entries)
  return { roster: fold.snapshot(), rejected: fold.rejected, applied: fold.applied }
}
