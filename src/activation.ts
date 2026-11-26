/**
 * Activation specs for role children and one-shot children.
 *
 * The host groups a start's task fields under `request` in the current
 * development series while released hosts still read them from the spec root,
 * so one built object carries both forms. That keeps a single build runnable on
 * either host and avoids a runtime branch on a shape the plugin cannot inspect;
 * both hosts ignore the fields they do not read.
 *
 * @module dsh-enhanced-subagent/activation
 */

import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { SubagentActivation, SubagentActivationSpec, SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import type { Context } from '@deepseek-ai/cordis'

/** Task fields of one activation. */
export interface ActivationRequest {
  /** Registered backend to start the child with. */
  readonly provider: string
  /** Catalog label, `role:<id>` for a role child. */
  readonly label: string
  /** First user message content. */
  readonly prompt: ContentBlock[]
  /** Exact live parent agent. */
  readonly parent: Agent
  /** Cancellation from the tool call. */
  readonly signal: AbortSignal
  /** Optional child directory. */
  readonly cwd?: string
  /** Optional agent preset. */
  readonly agentPreset?: string
  /** Optional provider/model override. */
  readonly agentOptions?: { readonly provider?: string; readonly model?: string }
  /** Optional delegation-depth cap. */
  readonly maxDepth?: number
}

/**
 * Build one activation spec readable by both host generations.
 * @param request - task fields of one activation.
 * @returns the spec to hand to `ctx.subagents.startActivation`.
 */
export function activationSpec(request: ActivationRequest): SubagentActivationSpec {
  const task: Omit<SubagentStartRequest, 'label' | 'signal'> = {
    prompt: request.prompt,
    parent: request.parent,
    ...request.cwd === undefined ? {} : { cwd: request.cwd },
    ...request.agentPreset === undefined ? {} : { agentPreset: request.agentPreset },
    ...request.agentOptions === undefined ? {} : { agentOptions: request.agentOptions },
    ...request.maxDepth === undefined ? {} : { maxDepth: request.maxDepth },
  }
  const spec: SubagentActivationSpec = {
    provider: request.provider,
    label: request.label,
    signal: request.signal,
    delivery: 'parent',
    ...task,
  }
  // Current hosts read the task from `request`; released hosts read it from the spec root.
  const dual = { ...spec, request: task }
  return dual
}

/**
 * Start one child and return its activation.
 * @param ctx - plugin context with the `subagents` service.
 * @param request - task fields of one activation.
 * @returns the published activation.
 */
export async function startChild(ctx: Context, request: ActivationRequest): Promise<SubagentActivation> {
  return ctx.subagents.startActivation(activationSpec(request))
}
