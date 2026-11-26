/**
 * The single runtime import of a host package.
 *
 * Plugin records are the only host capability this plugin needs as a module
 * value (`appendPluginRecord` / `pluginRecordOf`), and `SessionId` is the
 * sanctioned brander for durable ids read back out of a record. Everything else
 * comes through `ctx`, so no second copy of a host module can be loaded — a
 * second `@deepseek-ai/dsh-session` would carry its own module-level
 * plugin-record committer, which only fails on first use.
 *
 * The namespace import exists to make a missing export a load-time failure with
 * a version in the message instead of an ESM link error: a host below the floor
 * cannot be asked about `appendPluginRecord` through a named import, because the
 * module would fail to link before any plugin code runs.
 *
 * @module dsh-enhanced-subagent/session-api
 */

import * as sessionApiNamespace from '@deepseek-ai/dsh-session'
import { hostSessionVersion, missingRecordApiMessage } from './host.ts'

const appendRecord = sessionApiNamespace.appendPluginRecord
const readRecord = sessionApiNamespace.pluginRecordOf
const brandSessionId = sessionApiNamespace.SessionId

if (typeof appendRecord !== 'function' || typeof readRecord !== 'function' || typeof brandSessionId !== 'function') {
  throw new Error(missingRecordApiMessage(hostSessionVersion()))
}

/**
 * Append one plugin record to a live session.
 *
 * The payload type is enforced by the caller's `PluginRecordMap` augmentation;
 * this export only carries the host function.
 */
export const appendPluginRecord = appendRecord

/** Read one committed event as a plugin record. */
export const pluginRecordOf = readRecord

/** Brand one durable session id string. */
export const SessionId = brandSessionId
