/**
 * The role panel's host surface: same-origin HTTP routes over the shared actions.
 *
 * The panel cannot derive its data from the session log: occupancy is a runtime
 * measurement. It therefore reads the same `describeRoles` views the tools use
 * and writes through the same actions, so the panel and the model never see two
 * different numbers and never disagree about what a field accepts.
 *
 * The routes carry their own trust check, the way the sibling `dsh-browser`
 * routes do: the webserver's ordinary dispatch runs none, and a route without
 * one would expose another conversation's roles to anything that can reach the
 * port. Connection's {@link HostConnectionHandle.requestRejection} applies the
 * Host/Origin check and browser authentication first.
 *
 * Two prefix registrations serve the five documented endpoints:
 *
 * ```
 * GET  /dsh-enhanced-subagent/roles?session=<id>
 * POST /dsh-enhanced-subagent/roles/update   { session, roleId, patch }
 * POST /dsh-enhanced-subagent/roles/compact  { session, roleId, resume? }
 * POST /dsh-enhanced-subagent/roles/delete   { session, roleId, stop? }
 * GET  /dsh-enhanced-subagent/options?session=<id>
 * ```
 *
 * The last one is a separate prefix on purpose rather than a fifth path under
 * `/roles/`: everything below `/roles/` is a write action, so a read that lived
 * there would be one `readRouteRequest` edit away from being treated as one.
 *
 * Route parsing is pure and separately testable; only {@link runRouteRequest}
 * touches the host.
 *
 * @module dsh-enhanced-subagent/routes
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { ActionDeps } from './actions.ts'
import { compactRole, removeRole, updateRole } from './actions.ts'
import { ToolInputError, optionalBoolean, readObject, rejectUnknownKeys, requireString } from './args.ts'
import type { RolePatch } from './role-fields.ts'
import { readRolePatch } from './role-fields.ts'
import { describeRoleOptions } from './role-options.ts'
import { SessionId } from './session-api.ts'
import type { SessionRoster } from './roster.ts'
import { describeRoles, describeRolesMeasured, knownRoles, roleEntry } from './view.ts'

/** Path the role panel reads and writes through. */
export const ROLES_PATH = '/dsh-enhanced-subagent/roles'

/**
 * Path the role panel reads the host's catalogues from.
 *
 * Registered as its own prefix, never as `${ROLES_PATH}/options`: every path
 * below {@link ROLES_PATH} is parsed as a write action.
 */
export const OPTIONS_PATH = '/dsh-enhanced-subagent/options'

/** Write actions the route accepts below {@link ROLES_PATH}. */
export const ROLE_ACTIONS = ['update', 'compact', 'delete'] as const

/** One accepted write action. */
export type RoleAction = typeof ROLE_ACTIONS[number]

/** Fields each write action accepts beyond `session` and `roleId`. */
const ACTION_FIELDS: Record<RoleAction, readonly string[]> = {
  update: ['session', 'roleId', 'patch'],
  compact: ['session', 'roleId', 'resume'],
  delete: ['session', 'roleId', 'stop'],
}

/** One request after routing and body validation. */
export type RouteRequest =
  | {
    /** Read every role of one live session. */
    readonly kind: 'list'
    /** Session named by the query string. */
    readonly session: string
  }
  | {
    /**
     * Read the catalogues a role field picks from.
     *
     * The session is read for symmetry with every other route on this path and
     * for the panel's own bookkeeping; the catalogues it answers with belong to
     * the deployment, so the read does not require a live agent.
     */
    readonly kind: 'options'
    /** Session named by the query string. */
    readonly session: string
  }
  | {
    /** Merge a field patch into one role. */
    readonly kind: 'update'
    /** Session named by the body. */
    readonly session: string
    /** Role the patch addresses. */
    readonly roleId: string
    /** Validated patch. */
    readonly patch: RolePatch
  }
  | {
    /** Compact one role's child. */
    readonly kind: 'compact'
    /** Session named by the body. */
    readonly session: string
    /** Role to compact. */
    readonly roleId: string
    /** Wake a cold child first; the panel only sets this after its confirmation. */
    readonly resume: boolean
  }
  | {
    /** Forget one role. */
    readonly kind: 'delete'
    /** Session named by the body. */
    readonly session: string
    /** Role to forget. */
    readonly roleId: string
    /** Interrupt the child and release its activation first. */
    readonly stop: boolean
  }

/**
 * A refusal that carries the status the route answers with.
 *
 * Route-level failures are decided next to their rule (unknown action, unknown
 * session) rather than translated back out of a message.
 */
export class RouteError extends Error {
  /** HTTP status the route answers with. */
  readonly status: number

  /**
   * @param status - HTTP status the route answers with.
   * @param message - client-facing explanation naming the offending field or action.
   */
  constructor(status: number, message: string) {
    super(message)
    this.name = 'RouteError'
    this.status = status
  }
}

/**
 * Read one request into the action it names, without touching the host.
 *
 * @param method - HTTP method.
 * @param target - request target, path plus query string.
 * @param body - request body text; ignored for a read.
 * @returns the parsed request.
 * @throws {RouteError} for an unknown path, action, or method, or a malformed body.
 * @throws {ToolInputError} for a field whose name, type, or value is not accepted.
 */
export function readRouteRequest(method: string, target: string, body: string): RouteRequest {
  const url = new URL(target, 'http://localhost')
  const pathname = url.pathname
  if (pathname === OPTIONS_PATH) {
    if (method !== 'GET') throw new RouteError(405, `${method} ${OPTIONS_PATH} is not supported; use GET`)
    const session = url.searchParams.get('session')
    if (session === null || session === '') {
      throw new RouteError(400, `"session" query parameter is required, for example ${OPTIONS_PATH}?session=<id>`)
    }
    return { kind: 'options', session }
  }
  if (pathname === ROLES_PATH) {
    if (method !== 'GET') throw new RouteError(405, `${method} ${ROLES_PATH} is not supported; use GET`)
    const session = url.searchParams.get('session')
    if (session === null || session === '') {
      throw new RouteError(400, `"session" query parameter is required, for example ${ROLES_PATH}?session=<id>`)
    }
    return { kind: 'list', session }
  }
  if (!pathname.startsWith(`${ROLES_PATH}/`)) {
    throw new RouteError(
      404,
      `unknown route ${JSON.stringify(pathname)}; use ${ROLES_PATH}, one of its actions, or ${OPTIONS_PATH}`,
    )
  }
  if (method !== 'POST') throw new RouteError(405, `${method} is not supported; use POST with a JSON body`)
  const action = pathname.slice(ROLES_PATH.length + 1)
  if (!(ROLE_ACTIONS as readonly string[]).includes(action)) {
    throw new RouteError(
      404,
      `unknown action ${JSON.stringify(action)}; accepted actions are ${ROLE_ACTIONS.join(', ')}`,
    )
  }
  return readActionRequest(action as RoleAction, body)
}

/**
 * Read one write action's body.
 * @param action - action named by the path.
 * @param body - request body text.
 * @returns the parsed request.
 * @throws {RouteError} when the body is not a JSON object.
 * @throws {ToolInputError} naming the field that is unknown, mistyped, or out of range.
 */
function readActionRequest(action: RoleAction, body: string): RouteRequest {
  const source = `roles/${action}`
  const input = readBodyObject(source, body)
  rejectUnknownKeys(source, input, ACTION_FIELDS[action])
  const session = requireString(source, input, 'session')
  const roleId = requireString(source, input, 'roleId')
  switch (action) {
    case 'update': {
      if (input.patch === undefined || input.patch === null) {
        throw new ToolInputError(source, '"patch" must be a JSON object')
      }
      return { kind: 'update', session, roleId, patch: readRolePatch(source, input.patch) }
    }
    case 'compact':
      return { kind: 'compact', session, roleId, resume: optionalBoolean(source, input, 'resume') === true }
    case 'delete':
      return { kind: 'delete', session, roleId, stop: optionalBoolean(source, input, 'stop') === true }
  }
}

/**
 * Read one JSON body into an object.
 * @param source - route label for diagnostics.
 * @param body - request body text.
 * @returns the body object.
 * @throws {RouteError} when the body is absent, not JSON, or not an object.
 */
function readBodyObject(source: string, body: string): Record<string, unknown> {
  if (body.trim() === '') throw new RouteError(400, `${source}: a JSON object body is required`)
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    // The parser's position is noise for a panel; the actionable fact is the expected body.
    throw new RouteError(400, `${source}: body must be JSON`)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new RouteError(400, `${source}: body must be a JSON object`)
  }
  return readObject(source, parsed)
}

/**
 * Resolve the session one request names.
 *
 * A role list belongs to one running conversation: the records live in that
 * session's log and the measurements come from its children. A session that is
 * not a live agent is refused by name rather than guessed at, because picking
 * another session would show one conversation's roles in another's panel.
 *
 * @param ctx - plugin context carrying `agents`.
 * @param session - session id from the request.
 * @returns the live agent.
 * @throws {RouteError} with status 404 when no live agent serves the id.
 */
function liveAgent(ctx: Context, session: string): Agent {
  const agent = ctx.agents.get(SessionId(session))
  if (agent === undefined) {
    throw new RouteError(
      404,
      `session ${JSON.stringify(session)} is not a live agent; the role panel can only read a running session`,
    )
  }
  return agent
}

/**
 * Refuse a write that names a role the session does not define.
 * @param ctx - plugin context.
 * @param deps - configuration and rosters.
 * @param roster - refreshed roster of the named session.
 * @param roleId - role the request names.
 * @throws {RouteError} with status 404 when the session has no such role.
 */
function requireRole(ctx: Context, deps: ActionDeps, roster: SessionRoster, roleId: string): void {
  const views = describeRoles(ctx, deps.config, roster)
  if (views.some(view => view.roleId === roleId)) return
  throw new RouteError(404, `unknown role ${JSON.stringify(roleId)}; ${knownRoles(views)}`)
}

/**
 * Answer one parsed request.
 *
 * This is the host half the HTTP handler delegates to, kept separate so the
 * same request can be answered in a test without a socket.
 *
 * @param ctx - plugin context.
 * @param deps - configuration and rosters.
 * @param request - parsed request.
 * @param signal - cancellation from the response side.
 * @returns the JSON body of the 200 response.
 * @throws {RouteError} for a session or role that does not exist.
 * @throws {ToolInputError} when an action rejects its input.
 */
export async function runRouteRequest(
  ctx: Context,
  deps: ActionDeps,
  request: RouteRequest,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  // The catalogues belong to the deployment, not to one conversation, so this
  // read answers without a live agent: a panel whose session is closing still
  // needs them to offer a value for the next role it edits.
  if (request.kind === 'options') {
    return { session: request.session, ...await describeRoleOptions(ctx) }
  }
  const agent = liveAgent(ctx, request.session)
  const roster = deps.roster.stateOf(agent.session)
  switch (request.kind) {
    case 'list': {
      // The same measured views `role_list` reports, so the panel and the model
      // never see two numbers for one state.
      const views = await describeRolesMeasured(ctx, deps.config, roster, undefined, signal)
      return { session: request.session, roles: views.map(roleEntry) }
    }
    case 'update':
      requireRole(ctx, deps, roster, request.roleId)
      return { ok: true, ...updateRole(ctx, deps, agent, request.roleId, request.patch) }
    case 'compact':
      requireRole(ctx, deps, roster, request.roleId)
      return {
        ok: true,
        ...await compactRole(ctx, deps, agent, request.roleId, {
          resume: request.resume,
          signal,
          source: 'roles/compact',
        }),
      }
    case 'delete':
      requireRole(ctx, deps, roster, request.roleId)
      return { ok: true, ...await removeRole(ctx, deps, agent, request.roleId, request.stop) }
    default: {
      const unreachable: never = request
      throw new RouteError(404, `unhandled role request ${JSON.stringify(unreachable)}`)
    }
  }
}

/**
 * Register the role routes for the plugin's lifetime.
 *
 * The routes are optional: a headless composition serves no web server, and the
 * plugin keeps every tool. `inject` waits for both services, so the routes exist
 * exactly where a panel could call them.
 *
 * @param ctx - plugin context.
 * @param deps - configuration and rosters.
 */
export function registerRoleRoutes(ctx: Context, deps: ActionDeps): void {
  ctx.inject(['webServer', 'connection'], (scoped) => {
    scoped.effect(() => {
      const routes = [ROLES_PATH, OPTIONS_PATH].map(path => scoped.webServer.register({
        kind: 'prefix',
        path,
        handler: (request, response) => handleRequest(scoped, deps, request, response),
      }))
      // One disposer for both prefixes: a reload that dropped only one would
      // leave a route answering with no plugin behind it.
      return () => { for (const dispose of routes) dispose() }
    }, 'dsh-enhanced-subagent: role routes')
  })
}

/**
 * Serve one HTTP request.
 * @param ctx - plugin context carrying `webServer` and `connection`.
 * @param deps - configuration and rosters.
 * @param request - the request.
 * @param response - the response this handler owns.
 */
async function handleRequest(
  ctx: Context,
  deps: ActionDeps,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const rejection = ctx.connection.requestRejection(request)
  if (rejection !== undefined) {
    response.writeHead(rejection, { 'Content-Type': 'text/plain' })
    response.end(rejection === 401 ? 'Unauthorized' : 'Forbidden')
    return
  }
  // A closed response means the panel navigated away: the action stops waiting
  // instead of holding a compaction request open for nobody.
  const controller = new AbortController()
  response.on('close', () => controller.abort(new Error('the role panel closed the request')))
  try {
    const body = request.method === 'POST' ? await readBody(request) : ''
    const parsed = readRouteRequest(request.method ?? 'GET', request.url ?? '/', body)
    const answer = await runRouteRequest(ctx, deps, parsed, controller.signal)
    respond(response, 200, answer)
  } catch (error) {
    const failure = refusal(error)
    respond(response, failure.status, { ok: false, error: failure.message })
  }
}

/**
 * Read one request body as text.
 * @param request - the request carrying it.
 * @returns the body, empty when there is none.
 */
async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Map a thrown value onto the status and message the panel reads.
 * @param error - what the action or the parser threw.
 * @returns the refusal.
 */
function refusal(error: unknown): { status: number, message: string } {
  if (error instanceof RouteError) return { status: error.status, message: error.message }
  // A field the route refused is a client mistake; anything else the action
  // refused is a conflict with the state the panel was looking at.
  if (error instanceof ToolInputError) return { status: 400, message: error.message }
  return { status: 409, message: error instanceof Error ? error.message : String(error) }
}

/**
 * Write one JSON response.
 * @param response - the response to write.
 * @param status - HTTP status.
 * @param body - JSON-serializable body.
 */
function respond(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'Content-Type': 'application/json',
    // A polled read must never be the previous answer.
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(body))
}
