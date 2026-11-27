import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { CompactionEngine } from '@deepseek-ai/dsh-compaction'
import { compactionFor, noCompactionBackendMessage } from '../src/host.ts'

/** The backend identity every assertion compares against. */
const backend = {} as CompactionEngine

interface Services {
  compaction?: CompactionEngine
  agentPresets?: { serviceFor: (agent: unknown, name: string) => CompactionEngine | undefined }
}

/** One context whose only behavior is answering `get` for the named services. */
function contextWith(services: Services) {
  return {
    get: (name: string) => {
      if (name === 'compaction') return services.compaction
      if (name === 'agentPresets') return services.agentPresets
      return undefined
    },
  }
}

describe('compaction backend resolution', () => {
  it('reads the preset-owned backend through the preset mount, where web and desktop put it', () => {
    // The web-app bundle disables the host-plane row and every preset mounts its own backend
    // under `isolate: { compaction: true }`, so only the mount that owns the Agent can read it.
    let asked: unknown
    const host = contextWith({
      agentPresets: {
        serviceFor: (agent, name) => {
          asked = { agent, name }
          return name === 'compaction' ? backend : undefined
        },
      },
    })
    const agent = { ctx: contextWith({}) }
    assert.equal(compactionFor(host as never, agent as never), backend)
    assert.deepEqual(asked, { agent, name: 'compaction' })
  })

  it('falls back to the host context, where the headless composition keeps it', () => {
    const host = contextWith({ compaction: backend })
    assert.equal(compactionFor(host as never, undefined), backend)
    assert.equal(compactionFor(host as never, { ctx: contextWith({}) } as never), backend)
  })

  it('falls back to the agent context when the preset is not bound to a mount', () => {
    const host = contextWith({ agentPresets: { serviceFor: () => undefined } })
    const agent = { ctx: contextWith({ compaction: backend }) }
    assert.equal(compactionFor(host as never, agent as never), backend)
  })

  it('prefers the preset mount over a host-plane backend', () => {
    const host = contextWith({
      compaction: {} as CompactionEngine,
      agentPresets: { serviceFor: () => backend },
    })
    assert.equal(compactionFor(host as never, { ctx: contextWith({}) } as never), backend)
  })

  it('reports the composition fact and the fix when no path reaches a backend', () => {
    const host = contextWith({ agentPresets: { serviceFor: () => undefined } })
    assert.equal(compactionFor(host as never, { ctx: contextWith({}) } as never), undefined)
    const message = noCompactionBackendMessage('reviewer')
    assert.match(message, /role "reviewer"/u)
    assert.match(message, /inside each agent preset/u)
    assert.match(message, /@deepseek-ai\/dsh-compaction-basic/u)
    assert.match(message, /retry/u)
  })
})
