import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  IdleEdgeCompactionError,
  IdleEdgeLostError,
  IdleEdgeTimeoutError,
  compactOnIdleEdge,
  isIdleClaimFailure,
} from '../src/idle-compact.ts'
import type { StatusTransition } from '../src/idle-compact.ts'

interface FakeAgent {
  readonly id: string
}

type Transition = StatusTransition<FakeAgent>

/** Records the subscription and lets a test deliver transitions by hand. */
function fakeSource() {
  let handler: ((transition: Transition) => void) | undefined
  let disposed = 0
  return {
    watch: (next: (transition: Transition) => void) => {
      handler = next
      return () => {
        handler = undefined
        disposed += 1
      }
    },
    emit(agentId: string, status: 'idle' | 'running'): void {
      handler?.({ agent: { id: agentId }, agentId, status })
    },
    get disposed(): number {
      return disposed
    },
    get subscribed(): boolean {
      return handler !== undefined
    },
  }
}

const signal = (): AbortSignal => new AbortController().signal

describe('idle-edge compaction', () => {
  it('starts compaction inside the idle handler, before any await', async () => {
    const source = fakeSource()
    let insideDispatch = false
    let ranInsideDispatch = false
    const promise = compactOnIdleEdge<FakeAgent>({
      roleId: 'reviewer',
      childId: 'child-1',
      timeoutMs: 1_000,
      signal: signal(),
      watch: source.watch,
      compact: (agent) => {
        ranInsideDispatch = insideDispatch
        return Promise.resolve({ agent: agent.id })
      },
    })
    insideDispatch = true
    source.emit('child-1', 'idle')
    insideDispatch = false

    const outcome = await promise
    assert.equal(ranInsideDispatch, true)
    assert.equal(outcome.agent.id, 'child-1')
    assert.deepEqual(outcome.result, { agent: 'child-1' })
    assert.equal(outcome.sawRunning, false)
    assert.equal(source.disposed, 1)
  })

  it('ignores other children and running transitions', async () => {
    const source = fakeSource()
    let calls = 0
    const promise = compactOnIdleEdge<FakeAgent>({
      roleId: 'reviewer',
      childId: 'child-1',
      timeoutMs: 1_000,
      signal: signal(),
      watch: source.watch,
      compact: () => {
        calls += 1
        return Promise.resolve(null)
      },
    })
    source.emit('child-2', 'idle')
    source.emit('child-1', 'running')
    source.emit('child-1', 'idle')
    const outcome = await promise
    assert.equal(calls, 1)
    assert.equal(outcome.sawRunning, true)
    assert.equal(outcome.result, null)
  })

  it('claims only the first idle edge', async () => {
    const source = fakeSource()
    let calls = 0
    const promise = compactOnIdleEdge<FakeAgent>({
      roleId: 'reviewer',
      childId: 'child-1',
      timeoutMs: 1_000,
      signal: signal(),
      watch: source.watch,
      compact: () => {
        calls += 1
        return Promise.resolve({ n: calls })
      },
    })
    source.emit('child-1', 'idle')
    source.emit('child-1', 'idle')
    await promise
    assert.equal(calls, 1)
  })

  it('reports a lost idle phase when the claim throws synchronously', async () => {
    const source = fakeSource()
    const promise = compactOnIdleEdge<FakeAgent>({
      roleId: 'reviewer',
      childId: 'child-1',
      timeoutMs: 1_000,
      signal: signal(),
      watch: source.watch,
      compact: () => {
        throw new Error('agent "child-1" already has active work')
      },
    })
    source.emit('child-1', 'idle')
    const error = await promise.catch(error => error)
    assert.ok(error instanceof IdleEdgeLostError)
    assert.equal(error.code, 'not-resident')
    assert.match(error.message, /host already owned its idle phase/u)
    assert.match(error.message, /Retry role_compact\(\{ role: "reviewer", resume: true \}\)/u)
    assert.equal(source.disposed, 1)
  })

  it('reports a lost idle phase when compaction rejects with busy', async () => {
    const source = fakeSource()
    const promise = compactOnIdleEdge<FakeAgent>({
      roleId: 'reviewer',
      childId: 'child-1',
      timeoutMs: 1_000,
      signal: signal(),
      watch: source.watch,
      compact: () => Promise.reject(Object.assign(new Error('manual compaction requires an idle agent'), { code: 'busy' })),
    })
    source.emit('child-1', 'idle')
    const error = await promise.catch(error => error)
    assert.ok(error instanceof IdleEdgeLostError)
    assert.match(error.message, /nothing was compacted/u)
  })

  it('reports a compaction failure with its own detail', async () => {
    const source = fakeSource()
    const promise = compactOnIdleEdge<FakeAgent>({
      roleId: 'reviewer',
      childId: 'child-1',
      timeoutMs: 1_000,
      signal: signal(),
      watch: source.watch,
      compact: () => Promise.reject(new Error('summary is not smaller than the shadowed content')),
    })
    source.emit('child-1', 'idle')
    const error = await promise.catch(error => error)
    assert.ok(error instanceof IdleEdgeCompactionError)
    assert.match(error.message, /compacting role "reviewer" \(child child-1\) failed: summary is not smaller/u)
  })

  it('times out factually when the child never reported a transition', async () => {
    const source = fakeSource()
    const promise = compactOnIdleEdge<FakeAgent>({
      roleId: 'reviewer',
      childId: 'child-1',
      timeoutMs: 20,
      signal: signal(),
      watch: source.watch,
      compact: () => Promise.resolve(null),
    })
    const error = await promise.catch(error => error)
    assert.ok(error instanceof IdleEdgeTimeoutError)
    assert.equal(error.sawRunning, false)
    assert.match(error.message, /reported no status change within 20 ms/u)
    assert.match(error.message, /host never resumed it/u)
    assert.equal(source.disposed, 1)
  })

  it('times out factually when the child was seen working', async () => {
    const source = fakeSource()
    const promise = compactOnIdleEdge<FakeAgent>({
      roleId: 'reviewer',
      childId: 'child-1',
      timeoutMs: 20,
      signal: signal(),
      watch: source.watch,
      compact: () => Promise.resolve(null),
    })
    source.emit('child-1', 'running')
    const error = await promise.catch(error => error)
    assert.ok(error instanceof IdleEdgeTimeoutError)
    assert.equal(error.sawRunning, true)
    assert.match(error.message, /was seen working but reported no idle edge/u)
  })

  it('surfaces the caller cancellation reason', async () => {
    const source = fakeSource()
    const controller = new AbortController()
    const promise = compactOnIdleEdge<FakeAgent>({
      roleId: 'reviewer',
      childId: 'child-1',
      timeoutMs: 5_000,
      signal: controller.signal,
      watch: source.watch,
      compact: () => Promise.resolve(null),
    })
    controller.abort(new Error('caller cancelled the tool call'))
    const error = await promise.catch(error => error)
    assert.equal(error.message, 'caller cancelled the tool call')
    assert.equal(source.disposed, 1)
  })

  it('passes a null result through as nothing to compact', async () => {
    const source = fakeSource()
    const promise = compactOnIdleEdge<FakeAgent>({
      roleId: 'reviewer',
      childId: 'child-1',
      timeoutMs: 1_000,
      signal: signal(),
      watch: source.watch,
      compact: () => Promise.resolve(null),
    })
    source.emit('child-1', 'idle')
    const outcome = await promise
    assert.equal(outcome.result, null)
  })
})

describe('idle-claim failure classification', () => {
  it('recognises the compaction seam busy code', () => {
    assert.equal(isIdleClaimFailure(Object.assign(new Error('busy'), { code: 'busy' })), true)
  })

  it('recognises the agent phase error by message', () => {
    assert.equal(isIdleClaimFailure(new Error('agent "x" already has active work')), true)
    assert.equal(isIdleClaimFailure(new Error('manual compaction requires an idle agent with no waking queued work')), true)
  })

  it('does not classify a real compaction failure as a lost race', () => {
    assert.equal(isIdleClaimFailure(new Error('summary is not smaller than the shadowed content')), false)
    assert.equal(isIdleClaimFailure('nope'), false)
    assert.equal(isIdleClaimFailure(undefined), false)
  })
})
