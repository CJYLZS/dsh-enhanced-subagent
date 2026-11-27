/**
 * `subagent_once`: a one-shot child for work that does not deserve a role.
 *
 * This is the guard's escape hatch. When a session has roles the official
 * `subagent` tool is refused, so a genuinely one-off delegation needs another
 * name the model can call.
 *
 * @module dsh-enhanced-subagent/tools/once
 */

import type { Context } from '@deepseek-ai/cordis'
import { startChild } from '../activation.ts'
import { textContent } from '../host.ts'
import { optionalString, readObject, rejectUnknownKeys, requireString } from '../args.ts'
import type { ToolDeps } from './definition.ts'
import { toolDefinition } from './definition.ts'

/** Parameter names of `subagent_once`. */
const ONCE_PARAMS = ['description', 'prompt', 'cwd']

/**
 * Register `subagent_once`.
 * @param ctx - plugin context with `tools` and `subagents`.
 * @param deps - configuration.
 * @returns the disposer, for the caller's `ctx.effect`.
 */
export function registerOnceTool(ctx: Context, deps: ToolDeps): (() => void)[] {
  const once = toolDefinition({
    name: 'subagent_once',
    description: 'Start a one-shot subagent for work that does not belong to a role. It runs independently, its'
      + ' result arrives as a completion notice, and it cannot be assigned a second task.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['description', 'prompt'],
      properties: {
        description: { type: 'string', description: 'Short label for this delegation.' },
        prompt: { type: 'string', description: 'The complete task for the child.' },
        cwd: { type: 'string', description: 'Optional child working directory; relative paths resolve from here.' },
      },
    },
    execute: async (args, exec) => {
      const agent = exec.agent
      if (agent === undefined) throw new Error('subagent_once requires an owning agent session')
      const input = readObject('subagent_once', args)
      rejectUnknownKeys('subagent_once', input, ONCE_PARAMS)
      const description = requireString('subagent_once', input, 'description')
      const prompt = requireString('subagent_once', input, 'prompt')
      const cwd = optionalString('subagent_once', input, 'cwd')
      const started = await startChild(ctx, {
        provider: deps.config.provider,
        label: description,
        prompt: textContent(prompt),
        parent: agent,
        signal: exec.signal,
        ...cwd === undefined ? {} : { cwd },
      })
      return {
        summary: `Started one-shot subagent ${started.childId}. Its result arrives as a completion notice.`,
        childId: String(started.childId),
      }
    },
  })

  return [ctx.effect(() => ctx.tools.register(once))]
}
