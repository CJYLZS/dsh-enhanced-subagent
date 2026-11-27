/**
 * Argument and request-body readers shared by the tools and the host routes.
 *
 * Tool arguments and HTTP bodies cross an untrusted input boundary, so every
 * field is validated here rather than trusted: the registry hands a tool an
 * unvalidated JSON value, and a route hands over whatever the browser sent.
 * Failures name the tool or action and the field, because the model reads the
 * first and the panel shows the second.
 *
 * @module dsh-enhanced-subagent/args
 */

/** Raised for arguments a tool or a route cannot accept. */
export class ToolInputError extends Error {
  /**
   * @param source - tool name or route action, prefixed to the message.
   * @param message - what is wrong and what is accepted.
   */
  constructor(source: string, message: string) {
    super(`${source}: ${message}`)
    this.name = 'ToolInputError'
  }
}

/**
 * Require a plain object argument root.
 * @param source - tool name or route action for diagnostics.
 * @param args - raw arguments from the executor or the request body.
 * @returns the argument record.
 */
export function readObject(source: string, args: unknown): Record<string, unknown> {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    throw new ToolInputError(source, 'arguments must be a JSON object')
  }
  return args as Record<string, unknown>
}

/**
 * Reject undeclared fields, matching the declared `additionalProperties: false`.
 * @param source - tool name or route action for diagnostics.
 * @param args - validated argument record.
 * @param allowed - declared field names.
 */
export function rejectUnknownKeys(source: string, args: Record<string, unknown>, allowed: readonly string[]): void {
  const unknown = Object.keys(args).filter(key => !allowed.includes(key))
  if (unknown.length === 0) return
  throw new ToolInputError(
    source,
    `unknown ${unknown.length === 1 ? 'parameter' : 'parameters'} ${unknown.join(', ')};`
    + ` accepted parameters are ${allowed.join(', ')}`,
  )
}

/**
 * Read a non-empty string field.
 * @param source - tool name or route action for diagnostics.
 * @param args - validated argument record.
 * @param key - field name.
 * @returns the trimmed value.
 */
export function requireString(source: string, args: Record<string, unknown>, key: string): string {
  const value = args[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ToolInputError(source, `"${key}" must be a non-empty string`)
  }
  return value.trim()
}

/**
 * Read an optional string field.
 * @param source - tool name or route action for diagnostics.
 * @param args - validated argument record.
 * @param key - field name.
 * @returns the trimmed value, or `undefined` when absent or blank.
 */
export function optionalString(source: string, args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new ToolInputError(source, `"${key}" must be a string`)
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/**
 * Read an optional boolean field.
 * @param source - tool name or route action for diagnostics.
 * @param args - validated argument record.
 * @param key - field name.
 * @returns the value, or `undefined` when absent.
 */
export function optionalBoolean(source: string, args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== 'boolean') throw new ToolInputError(source, `"${key}" must be a boolean`)
  return value
}

/**
 * Read an optional number field inside an open interval.
 * @param source - tool name or route action for diagnostics.
 * @param args - validated argument record.
 * @param key - field name.
 * @param min - exclusive lower bound.
 * @param max - exclusive upper bound.
 * @returns the value, or `undefined` when absent.
 */
export function optionalNumber(
  source: string,
  args: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ToolInputError(source, `"${key}" must be a finite number`)
  }
  if (!(value > min && value < max)) {
    throw new ToolInputError(source, `"${key}" must be greater than ${min} and below ${max}, received ${value}`)
  }
  return value
}

/**
 * Read an optional integer field inside an inclusive range.
 * @param source - tool name or route action for diagnostics.
 * @param args - validated argument record.
 * @param key - field name.
 * @param min - inclusive lower bound.
 * @param max - inclusive upper bound.
 * @returns the value, or `undefined` when absent.
 */
export function optionalInteger(
  source: string,
  args: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new ToolInputError(source, `"${key}" must be an integer`)
  }
  if (value < min || value > max) {
    throw new ToolInputError(source, `"${key}" must be between ${min} and ${max}, received ${value}`)
  }
  return value
}
