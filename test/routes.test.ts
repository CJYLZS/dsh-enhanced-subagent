import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { ActionDeps } from '../src/actions.ts'
import { saveRole } from '../src/actions.ts'
import { resolveConfig } from '../src/config.ts'
import { SLOT_RECORD } from '../src/records.ts'
import { RosterStore } from '../src/roster.ts'
import { OPTIONS_PATH, ROLES_PATH, RouteError, readRouteRequest, registerRoleRoutes, runRouteRequest } from '../src/routes.ts'
import { appendPluginRecord } from '../src/session-api.ts'
import { registerRoleTools } from '../src/tools/roles.ts'

/** Cancellation for the reads these tests run; nothing aborts it. */
const signal = new AbortController().signal

/** Fresh action dependencies. */
function deps(config = resolveConfig(undefined)): ActionDeps {
  return { config, roster: new RosterStore() }
}

/**
 * One live parent session plus a context that serves it and records tool
 * registrations. Resident children stay cold: no `agents.get` answer for them.
 */
function host() {
  const session = Session.create(SessionId('session-a'))
  const agent = { session } as never
  const agents = { get: (id: unknown) => (String(id) === 'session-a' ? agent : undefined) }
  const tools = new Map<string, ToolDefinition>()
  const ctx = {
    agents,
    get: (name: string) => (name === 'agents' ? agents : undefined),
    effect: (body: () => unknown) => {
      body()
      return () => {}
    },
    tools: {
      register: (definition: ToolDefinition) => {
        tools.set(definition.name, definition)
        return () => {}
      },
    },
  }
  return { session, agent, ctx, tools }
}

/** Run one registered tool the way the model's call would. */
async function runTool(
  tools: Map<string, ToolDefinition>,
  name: string,
  agent: unknown,
  args: unknown,
): Promise<Record<string, unknown>> {
  const definition = tools.get(name)
  assert.ok(definition !== undefined, `${name} was not registered`)
  return await definition.execute(args, { agent, signal } as never) as Record<string, unknown>
}

describe('role route parsing', () => {
  it('reads the five documented endpoints', () => {
    assert.deepEqual(readRouteRequest('GET', `${ROLES_PATH}?session=session-a`, ''), {
      kind: 'list',
      session: 'session-a',
    })
    assert.deepEqual(
      readRouteRequest('GET', `${OPTIONS_PATH}?session=session-a`, ''),
      { kind: 'options', session: 'session-a' },
    )
    assert.deepEqual(
      readRouteRequest('POST', `${ROLES_PATH}/update`, JSON.stringify({
        session: 'session-a',
        roleId: 'reviewer',
        patch: { budget_ratio: 0.4 },
      })),
      { kind: 'update', session: 'session-a', roleId: 'reviewer', patch: { budgetRatio: 0.4 } },
    )
    assert.deepEqual(
      readRouteRequest('POST', `${ROLES_PATH}/compact`, JSON.stringify({ session: 'session-a', roleId: 'reviewer' })),
      { kind: 'compact', session: 'session-a', roleId: 'reviewer', resume: false },
    )
    assert.deepEqual(
      readRouteRequest('POST', `${ROLES_PATH}/delete`, JSON.stringify({
        session: 'session-a',
        roleId: 'reviewer',
        stop: true,
      })),
      { kind: 'delete', session: 'session-a', roleId: 'reviewer', stop: true },
    )
  })

  it('refuses an unknown action, route, and method', () => {
    assert.throws(
      () => readRouteRequest('POST', `${ROLES_PATH}/destroy`, '{}'),
      /unknown action "destroy"; accepted actions are update, compact, delete/u,
    )
    assert.throws(() => readRouteRequest('GET', '/dsh-other/roles', ''), /unknown route/u)
    assert.throws(() => readRouteRequest('POST', ROLES_PATH, '{}'), /not supported; use GET/u)
    assert.throws(() => readRouteRequest('GET', `${ROLES_PATH}/update`, ''), /not supported; use POST/u)
    // The catalogues are a read of their own prefix; a write to it is refused
    // the same way a write to the roles read is.
    assert.throws(() => readRouteRequest('POST', OPTIONS_PATH, '{}'), /not supported; use GET/u)
  })

  it('requires the session query parameter', () => {
    assert.throws(() => readRouteRequest('GET', ROLES_PATH, ''), RouteError)
    assert.throws(
      () => readRouteRequest('GET', `${ROLES_PATH}?session=`, ''),
      /"session" query parameter is required/u,
    )
    assert.throws(() => readRouteRequest('GET', OPTIONS_PATH, ''), /"session" query parameter is required/u)
  })

  it('refuses unknown fields and names them', () => {
    assert.throws(
      () => readRouteRequest('POST', `${ROLES_PATH}/update`, JSON.stringify({
        session: 's', roleId: 'r', patch: {}, stop: true,
      })),
      /unknown parameter stop/u,
    )
    assert.throws(
      () => readRouteRequest('POST', `${ROLES_PATH}/update`, JSON.stringify({
        session: 's', roleId: 'r', patch: { style: 1 },
      })),
      /unknown parameter style/u,
    )
  })

  it('refuses a field whose type or range is wrong', () => {
    assert.throws(
      () => readRouteRequest('POST', `${ROLES_PATH}/delete`, JSON.stringify({ session: 7, roleId: 'r' })),
      /"session" must be a non-empty string/u,
    )
    assert.throws(
      () => readRouteRequest('POST', `${ROLES_PATH}/update`, JSON.stringify({
        session: 's', roleId: 'r', patch: { budget_ratio: 0.95 },
      })),
      /"budget_ratio"/u,
    )
    assert.throws(
      () => readRouteRequest('POST', `${ROLES_PATH}/compact`, JSON.stringify({
        session: 's', roleId: 'r', resume: 'yes',
      })),
      /"resume" must be a boolean/u,
    )
    assert.throws(() => readRouteRequest('POST', `${ROLES_PATH}/update`, '{oops'), /body must be JSON/u)
    assert.throws(() => readRouteRequest('POST', `${ROLES_PATH}/update`, '[]'), /body must be a JSON object/u)
  })
})

describe('role route responses', () => {
  it('answers a session that is not live with a clear refusal', async () => {
    const { ctx } = host()
    await assert.rejects(
      runRouteRequest(ctx as never, deps(), { kind: 'list', session: 'gone' }, signal),
      (error: unknown) => error instanceof RouteError
        && error.status === 404
        && /not a live agent/u.test(error.message),
    )
  })

  it('returns the same entries the role_list tool reports', async () => {
    const { agent, ctx, session, tools } = host()
    const actions = deps()
    saveRole(actions, agent, { id: 'reviewer', description: 'Review changes', persona: 'Careful.', budget_ratio: 0.4 })
    // A binding without a live agent: the entry still carries the slot state.
    appendPluginRecord(session, SLOT_RECORD, {
      roleId: 'reviewer',
      childId: 'child-1',
      assigned: 2,
      createdAt: 1,
      updatedAt: 1,
    })
    registerRoleTools(ctx as never, actions)

    const listed = await runTool(tools, 'role_list', agent, {})
    const answer = await runRouteRequest(ctx as never, actions, { kind: 'list', session: 'session-a' }, signal)
    assert.equal(answer.session, 'session-a')
    assert.deepEqual(answer.roles, listed.roles)
    assert.deepEqual((answer.roles as { slot?: unknown }[])[0]?.slot, {
      childId: 'child-1',
      assigned: 2,
      resident: false,
      running: false,
      results: 0,
      returned: false,
    })
  })

  it('applies an update the model then reads through role_list', async () => {
    const { agent, ctx, tools } = host()
    const actions = deps()
    saveRole(actions, agent, { id: 'reviewer', description: 'Review changes', persona: 'Careful.' })
    registerRoleTools(ctx as never, actions)

    const answer = await runRouteRequest(ctx as never, actions, readRouteRequest('POST', `${ROLES_PATH}/update`, JSON.stringify({
      session: 'session-a',
      roleId: 'reviewer',
      patch: { persona: null, budget_ratio: 0.6 },
    })), signal)
    assert.equal(answer.ok, true)
    assert.equal(answer.roles, 1)

    const listed = await runTool(tools, 'role_list', agent, {})
    const entry = (listed.roles as Record<string, unknown>[])[0]
    assert.equal(entry?.budgetRatio, 0.6)
    assert.equal(entry?.persona, undefined)
    assert.equal(entry?.description, 'Review changes')
  })

  it('deletes a role through the route', async () => {
    const { agent, ctx } = host()
    const actions = deps()
    saveRole(actions, agent, { id: 'reviewer', description: 'Review changes' })

    const removed = await runRouteRequest(ctx as never, actions, {
      kind: 'delete',
      session: 'session-a',
      roleId: 'reviewer',
      stop: false,
    }, signal)
    assert.equal(removed.ok, true)
    assert.equal(removed.removed, true)

    const answer = await runRouteRequest(ctx as never, actions, { kind: 'list', session: 'session-a' }, signal)
    assert.deepEqual(answer.roles, [])
  })

  it('refuses a role the session does not define', async () => {
    const { ctx } = host()
    await assert.rejects(
      runRouteRequest(ctx as never, deps(), {
        kind: 'compact',
        session: 'session-a',
        roleId: 'nobody',
        resume: false,
      }, signal),
      (error: unknown) => error instanceof RouteError
        && error.status === 404
        && /unknown role "nobody"/u.test(error.message),
    )
  })
})

describe('the options route', () => {
  /**
   * A context that serves exactly the catalogue services named, and no agents:
   * the options read must not need a live session to answer.
   */
  function catalogueContext(services: Record<string, unknown>) {
    return { get: (name: string) => services[name] }
  }

  /** A preset registry stand-in, as `remoteExportList` reports it. */
  const presets = {
    remoteExportList: async () => ({
      presets: [
        { id: 'standard', isDefault: true },
        { id: 'mine', isDefault: false, name: 'Mine', description: 'Mine only', broken: 'cannot mount' },
      ],
    }),
  }

  /** An LLM runtime stand-in, as the catalogue methods report it. */
  const llm = {
    listConfigurableProviders: () => [
      { provider: 'deepseek', displayName: 'DeepSeek', settingsNs: 'llm', settingsPath: [] },
    ],
    listProviders: () => [{ id: 'deepseek', name: 'deepseek' }],
    listModels: async (provider: string) => [{ provider, id: 'deepseek-v4', name: 'DeepSeek V4' }],
  }

  it('answers both catalogues when both services are there', async () => {
    const ctx = catalogueContext({ agentPresets: presets, llm })
    const answer = await runRouteRequest(ctx as never, deps(), {
      kind: 'options',
      session: 'session-a',
    }, signal)
    assert.equal(answer.session, 'session-a')
    assert.deepEqual(answer.presets, [
      { id: 'standard', isDefault: true },
      { id: 'mine', isDefault: false, name: 'Mine', description: 'Mine only', broken: 'cannot mount' },
    ])
    assert.deepEqual(answer.models, [{
      provider: 'deepseek',
      providerName: 'DeepSeek',
      models: [{ id: 'deepseek-v4', name: 'DeepSeek V4' }],
    }])
  })

  it('answers 200 with the missing key, not an error, when a service is absent', async () => {
    // "This deployment has no preset registry" is a composition, not a failure:
    // the panel falls back to a text control for that one field.
    const answer = await runRouteRequest(catalogueContext({ llm }) as never, deps(), {
      kind: 'options',
      session: 'session-a',
    }, signal)
    assert.equal(answer.presets, undefined)
    assert.notEqual(answer.models, undefined)

    const onlyPresets = await runRouteRequest(catalogueContext({ agentPresets: presets }) as never, deps(), {
      kind: 'options',
      session: 'session-a',
    }, signal)
    assert.equal(onlyPresets.models, undefined)
    assert.notEqual(onlyPresets.presets, undefined)
  })

  it('answers with no catalogues at all rather than failing', async () => {
    const answer = await runRouteRequest(catalogueContext({}) as never, deps(), {
      kind: 'options',
      session: 'session-a',
    }, signal)
    assert.deepEqual(answer, { session: 'session-a' })
  })

  it('drops a catalogue it cannot read instead of refusing the request', async () => {
    const failing = {
      remoteExportList: async () => { throw new Error('registry is not ready') },
    }
    const answer = await runRouteRequest(catalogueContext({ agentPresets: failing, llm }) as never, deps(), {
      kind: 'options',
      session: 'session-a',
    }, signal)
    assert.equal(answer.presets, undefined)
    assert.notEqual(answer.models, undefined)
  })
})

describe('role route registration', () => {
  /** A scoped context that records the routes and hands back their disposers. */
  function registrationContext(rejection: 401 | 403 | undefined) {
    const routes: {
      kind: string
      path: string
      handler: (request: unknown, response: unknown) => Promise<void>
    }[] = []
    const disposers: (() => void)[] = []
    const ctx = {
      inject: (services: readonly string[], body: (scoped: unknown) => void) => {
        assert.deepEqual([...services], ['webServer', 'connection'])
        body({
          // The scoped context of a composition that has no catalogue services.
          get: () => undefined,
          effect: (effect: () => unknown) => {
            disposers.push(effect() as () => void)
            return () => {}
          },
          webServer: {
            register: (route: (typeof routes)[number]) => {
              routes.push(route)
              return () => { routes.splice(routes.indexOf(route), 1) }
            },
          },
          connection: { requestRejection: () => rejection },
        })
      },
    }
    return { ctx, routes, disposers }
  }

  it('registers one prefix per read, under one disposer', () => {
    const { ctx, routes, disposers } = registrationContext(undefined)
    registerRoleRoutes(ctx as never, deps())
    assert.deepEqual(routes.map(route => [route.kind, route.path]), [
      ['prefix', ROLES_PATH],
      ['prefix', OPTIONS_PATH],
    ])
    assert.equal(disposers.length, 1)
    disposers[0]?.()
    assert.equal(routes.length, 0)
  })

  it('applies the connection rejection before the request is read', async () => {
    const { ctx, routes } = registrationContext(401)
    registerRoleRoutes(ctx as never, deps())
    const written: number[] = []
    let body = ''
    const response = {
      writeHead: (status: number) => { written.push(status) },
      end: (text: string) => { body = text },
    }
    await routes[0]?.handler({ headers: {}, method: 'GET', url: `${ROLES_PATH}?session=session-a` }, response)
    assert.deepEqual(written, [401])
    assert.equal(body, 'Unauthorized')
  })

  it('serves the options read on its own prefix through the same handler', async () => {
    const { ctx, routes } = registrationContext(undefined)
    registerRoleRoutes(ctx as never, deps())
    const options = routes.find(route => route.path === OPTIONS_PATH)
    assert.notEqual(options, undefined)
    let status = 0
    let body = ''
    const response = {
      on: () => {},
      writeHead: (code: number) => { status = code },
      end: (text: string) => { body = text },
    }
    // The scoped context has no catalogue services: the read answers 200 with
    // neither key, which is the composition that has no lists to offer.
    await options?.handler({ headers: {}, method: 'GET', url: `${OPTIONS_PATH}?session=session-a` }, response)
    assert.equal(status, 200)
    assert.deepEqual(JSON.parse(body), { session: 'session-a' })
  })
})
