/**
 * Argument readers for the six tools.
 *
 * Tool arguments cross a model boundary, so every field is validated here
 * rather than trusted: the registry hands the tool an unvalidated JSON value.
 * Failures name the tool and the parameter, because the model reads them.
 *
 * @module dsh-enhanced-subagent/tools/args
 */

/** Raised for arguments the tool cannot accept. */
export class ToolInputError extends Error {
  /**
   * @param tool - tool name, prefixed to the message.
   * @param message - what is wrong and what is accepted.
   */
  constructor(tool: string, message: string) {
    super(`${tool}: ${message}`)
    this.name = 'ToolInputError'
  }
}

/**
 * Require a plain object argument root.
 * @param tool - tool name for diagnostics.
 * @param args - raw arguments from the executor.
 * @returns the argument record.
 */
export function readObject(tool: string, args: unknown): Record<string, unknown> {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    throw new ToolInputError(tool, 'arguments must be a JSON object')
  }
  return args as Record<string, unknown>
}

/**
 * Reject undeclared parameters, matching the declared `additionalProperties: false`.
 * @param tool - tool name for diagnostics.
 * @param args - validated argument record.
 * @param allowed - declared parameter names.
 */
export function rejectUnknownKeys(tool: string, args: Record<string, unknown>, allowed: readonly string[]): void {
  const unknown = Object.keys(args).filter(key => !allowed.includes(key))
  if (unknown.length === 0) return
  throw new ToolInputError(
    tool,
    `unknown ${unknown.length === 1 ? 'parameter' : 'parameters'} ${unknown.join(', ')};`
    + ` accepted parameters are ${allowed.join(', ')}`,
  )
}

/**
 * Read a non-empty string parameter.
 * @param tool - tool name for diagnostics.
 * @param args - validated argument record.
 * @param key - parameter name.
 * @returns the trimmed value.
 */
export function requireString(tool: string, args: Record<string, unknown>, key: string): string {
  const value = args[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ToolInputError(tool, `"${key}" must be a non-empty string`)
  }
  return value.trim()
}

/**
 * Read an optional string parameter.
 * @param tool - tool name for diagnostics.
 * @param args - validated argument record.
 * @param key - parameter name.
 * @returns the trimmed value, or `undefined` when absent or blank.
 */
export function optionalString(tool: string, args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new ToolInputError(tool, `"${key}" must be a string`)
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/**
 * Read an optional boolean parameter.
 * @param tool - tool name for diagnostics.
 * @param args - validated argument record.
 * @param key - parameter name.
 * @returns the value, or `undefined` when absent.
 */
export function optionalBoolean(tool: string, args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== 'boolean') throw new ToolInputError(tool, `"${key}" must be a boolean`)
  return value
}

/**
 * Read an optional number parameter inside an open interval.
 * @param tool - tool name for diagnostics.
 * @param args - validated argument record.
 * @param key - parameter name.
 * @param min - exclusive lower bound.
 * @param max - exclusive upper bound.
 * @returns the value, or `undefined` when absent.
 */
export function optionalNumber(
  tool: string,
  args: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ToolInputError(tool, `"${key}" must be a finite number`)
  }
  if (!(value > min && value < max)) {
    throw new ToolInputError(tool, `"${key}" must be greater than ${min} and below ${max}, received ${value}`)
  }
  return value
}

/**
 * Read an optional integer parameter inside an inclusive range.
 * @param tool - tool name for diagnostics.
 * @param args - validated argument record.
 * @param key - parameter name.
 * @param min - inclusive lower bound.
 * @param max - inclusive upper bound.
 * @returns the value, or `undefined` when absent.
 */
export function optionalInteger(
  tool: string,
  args: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new ToolInputError(tool, `"${key}" must be an integer`)
  }
  if (value < min || value > max) {
    throw new ToolInputError(tool, `"${key}" must be between ${min} and ${max}, received ${value}`)
  }
  return value
}
