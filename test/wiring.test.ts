import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Config, apply, inject, name } from '../src/index.ts'
import { resolveConfig } from '../src/config.ts'

interface RegisteredTool {
  name: string
  description: string
  parameters: { type?: string, properties?: Record<string, unknown>, required?: string[] }
  output: { schema: unknown, render: (args: unknown, value: unknown) => { type: string, text?: string }[] }
  execute: (args: unknown, exec: unknown) => Promise<unknown>
  timeoutMs?: number
}

/**
 * Minimal stand-in for the host context: it records what `apply` registers and
 * hands back disposers, without pretending to run an agent. Real registration
 * behavior stays a real-host check.
 */
function stubContext() {
  const tools: RegisteredTool[] = []
  const guards: ((exec: unknown) => unknown)[] = []
  const sections: { name: string, order: number, text: (context: unknown) => string }[] = []
  const contexts: { name: string, order: number, text: (context: unknown) => string }[] = []
  const listeners: string[] = []
  const disposers: (() => void)[] = []
  const injections: string[][] = []
  const ctx = {
    effect: (body: () => unknown) => {
      const produced = body()
      for (const disposer of Array.isArray(produced) ? produced : [produced]) {
        if (typeof disposer === 'function') disposers.push(disposer)
      }
      return () => {}
    },
    tools: {
      register: (definition: RegisteredTool) => {
        tools.push(definition)
        return () => {}
      },
      guard: (guard: (exec: unknown) => unknown) => {
        guards.push(guard)
        return () => {}
      },
    },
    systemPrompt: {
      section: (section: { name: string, order: number, text: (context: unknown) => string }) => {
        sections.push(section)
        return () => {}
      },
      context: (context: { name: string, order: number, text: (context: unknown) => string }) => {
        contexts.push(context)
        return () => {}
      },
    },
    on: (event: string) => {
      listeners.push(event)
      return () => {}
    },
    // The role routes wait for `webServer` and `connection`, and the page policy
    // for `settings`; this stub has none of them, so no inject callback runs and
    // their registrations stay out of the disposer count below.
    inject: (names: string[]) => { injections.push([...names]) },
    get: () => undefined,
  }
  return { ctx, tools, guards, sections, contexts, listeners, disposers, injections }
}

describe('plugin wiring', () => {
  const { ctx, tools, guards, sections, contexts, listeners, disposers, injections } = stubContext()
  // `apply` only needs the stub; the cast documents that this is not a host context.
  apply(ctx as never, {})

  it('announces one injectable plugin name', () => {
    assert.equal(name, 'enhanced-subagent')
    assert.deepEqual([...inject].sort(), ['agents', 'subagents', 'systemPrompt', 'tools'])
  })

  it('exports the settings schema the loader validates with', () => {
    // The loader reads the `Config` export; without it the settings page has no form.
    assert.equal(typeof Config, 'function')
    assert.equal(Config.dict?.provider?.meta.volatile, true)
  })

  it('registers exactly the six tools', () => {
    assert.deepEqual(
      tools.map(tool => tool.name).sort(),
      ['role_compact', 'role_create', 'role_delete', 'role_dispatch', 'role_list', 'subagent_once'],
    )
  })

  it('declares a closed object schema and a canonical output per tool', () => {
    for (const tool of tools) {
      assert.equal(tool.parameters.type, 'object', tool.name)
      const declared = Object.keys(tool.parameters.properties ?? {})
      assert.ok(declared.length > 0, tool.name)
      for (const required of tool.parameters.required ?? []) {
        assert.ok(declared.includes(required), `${tool.name} requires undeclared ${required}`)
      }
      assert.equal(typeof tool.description, 'string')
      assert.ok(tool.description.length > 40, tool.name)
      assert.equal(typeof tool.execute, 'function')
      assert.deepEqual(tool.output.schema, { type: 'object', additionalProperties: true })
      const rendered = tool.output.render({}, { summary: `${tool.name} ok` })
      assert.deepEqual(rendered, [{ type: 'text', text: `${tool.name} ok` }])
    }
  })

  it('bounds the blocking compaction path with a deadline', () => {
    const compact = tools.find(tool => tool.name === 'role_compact')
    assert.ok(compact !== undefined)
    assert.equal(compact.timeoutMs, resolveConfig(undefined).wakeTimeoutMs + 60_000)
  })

  it('registers one guard over the official subagent tool', () => {
    assert.equal(guards.length, 1)
    const guard = guards[0]
    assert.ok(guard !== undefined)
    // A session with no plugin records and therefore no roles.
    const idleSession = { id: 's', seq: 0, snapshotEvents: () => [] }
    assert.equal(guard({ name: 'subagent_fork', agent: { session: idleSession } }), undefined)
    assert.equal(guard({ name: 'subagent', agent: { session: idleSession } }), undefined)
    assert.equal(guard({ name: 'subagent', agent: undefined }), undefined)
  })

  it('contributes one section after the delegation tools and one context after delegation', () => {
    assert.equal(sections.length, 1)
    assert.equal(sections[0]?.name, 'enhanced-subagent:roles')
    assert.equal(sections[0]?.order, 2801)
    assert.equal(contexts.length, 1)
    assert.equal(contexts[0]?.name, 'enhanced-subagent:budget')
    assert.equal(contexts[0]?.order, 121)
  })

  it('subscribes to child settlements', () => {
    assert.deepEqual(listeners, ['agent/status'])
  })

  it('asks only for the optional services its panel, page policy, and settings need', () => {
    // Neither is in `inject`: a composition without them keeps every tool and
    // loses only the panel, the page, or the policy.
    assert.deepEqual(injections, [['webServer', 'connection'], ['settings']])
  })

  it('puts every registration behind an effect', () => {
    // six tools, one guard, one section, one context, one settlement listener
    assert.equal(disposers.length, 10)
  })
})
