/**
 * Shared pieces of the six tool definitions.
 *
 * The plugin cannot import `defineTool` at runtime (it belongs to
 * `@deepseek-ai/dsh-tools`, which must not be loaded twice), so definitions are
 * built directly. Every tool returns one canonical JSON object carrying a
 * `summary` string; the shared renderer prints that summary, which keeps the
 * model-facing text and the structured result in one place.
 *
 * @module dsh-enhanced-subagent/tools/definition
 */

import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { Config } from '../config.ts'
import type { RosterStore } from '../roster.ts'

/** What every tool registration reads from the plugin. */
export interface ToolDeps {
  /** Validated plugin configuration. */
  readonly config: Config
  /** Per-session rosters. */
  readonly roster: RosterStore
}

/**
 * Read the model-facing summary out of a tool's canonical value.
 * @param value - canonical result value.
 * @returns its `summary`, or a neutral fallback.
 */
function summaryOf(value: unknown): string {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const summary = (value as Record<string, unknown>).summary
    if (typeof summary === 'string') return summary
  }
  return 'done'
}

/**
 * Complete one tool definition with the shared output declaration.
 * @param definition - schema and execution of one tool.
 * @returns the registrable definition.
 */
export function toolDefinition(definition: Omit<ToolDefinition, 'output'>): ToolDefinition {
  return {
    ...definition,
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: summaryOf(value) }],
    },
  }
}
