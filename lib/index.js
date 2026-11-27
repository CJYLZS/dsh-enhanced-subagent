import { createRequire } from "node:module";
import z from "@deepseek-ai/schemastery";
import * as sessionApiNamespace from "@deepseek-ai/dsh-session";
import { readFileSync } from "node:fs";
// src/config.ts
/**
* Deployment configuration: the settings schema and the live resolved view.
*
* {@link Config} is the schemastery schema the loader validates with and the
* settings shell renders. It carries ranges only: the shell rebuilds schemas by
* JSON round-tripping them, so a `transform` or a `.check()` callback would
* lose every module-level name it referenced. Cross-field rules therefore live
* in {@link resolveConfig}, which keeps failing loud with {@link ConfigError}.
*
* Every schema field is volatile: the loader hands the plugin a stable
* reference that the settings page rewrites in place. {@link resolveConfig}
* returns a wrapper whose fields read those references on every access, so a
* settings edit reaches the next call without remounting the plugin, and every
* call site keeps writing `config.budgetRatio`.
*
* @module dsh-enhanced-subagent/config
*/
/**
* The compaction engine's default `thresholdRatio`.
*
* A role budget at or above this hands the decision back to the engine, which
* compacts at its own step boundary without asking this plugin. The engine's
* threshold is per provider/model and invisible here, so the default is the
* only shared reference point; deployments that raised it should set an
* absolute `budgetTokens` instead of a larger ratio.
*/
const ENGINE_DEFAULT_THRESHOLD_RATIO = .8;
/** Documentation-facing defaults; {@link resolveConfig} applies them. */
const DEFAULT_CONFIG = {
	provider: "spawn",
	budgetRatio: .5,
	watchRatio: .75,
	approachRatio: .9,
	officialSubagent: "guide",
	maxRoles: 32,
	wakeTimeoutMs: 12e4
};
/** Every accepted configuration key, for unknown-key diagnostics. */
const CONFIG_KEYS = [
	"provider",
	"budgetRatio",
	"budgetTokens",
	"watchRatio",
	"approachRatio",
	"officialSubagent",
	"maxRoles",
	"wakeTimeoutMs"
];
/** Lower bound the settings form offers for `budgetRatio`. */
const BUDGET_RATIO_MIN = .01;
/** Upper bound the settings form offers for `budgetRatio`; still below the engine's 0.8. */
const BUDGET_RATIO_MAX = .79;
/** Lower bound for `wakeTimeoutMs`: below this a wake has no chance to finish. */
const WAKE_TIMEOUT_MIN_MS = 1e3;
/** Upper bound for `wakeTimeoutMs`, so one tool call cannot block a turn for long. */
const WAKE_TIMEOUT_MAX_MS = 6e5;
/**
* Schema for {@link ResolvedConfig}, as the loader and the settings shell read it.
*
* A volatile field is what puts it on the settings page and what points the
* loader at the reference it rewrites in place. Only types, defaults, and
* inclusive bounds live here: `watchRatio` and `approachRatio` cannot express
* their open interval, and the ordering between them is not a per-field
* constraint, so both stay in {@link resolveConfig}.
*/
const Config = z.object({
	provider: z.string().min(1).default(DEFAULT_CONFIG.provider).volatile(),
	budgetRatio: z.number().min(BUDGET_RATIO_MIN).max(BUDGET_RATIO_MAX).step(.01).default(DEFAULT_CONFIG.budgetRatio).volatile(),
	budgetTokens: z.number().min(1).max(Number.MAX_SAFE_INTEGER).step(1).volatile(),
	watchRatio: z.number().min(0).max(1).default(DEFAULT_CONFIG.watchRatio).volatile(),
	approachRatio: z.number().min(0).max(1).default(DEFAULT_CONFIG.approachRatio).volatile(),
	officialSubagent: z.union([z.const("guide"), z.const("allow")]).default(DEFAULT_CONFIG.officialSubagent).volatile(),
	maxRoles: z.number().min(1).step(1).default(DEFAULT_CONFIG.maxRoles).volatile(),
	wakeTimeoutMs: z.number().min(WAKE_TIMEOUT_MIN_MS).max(WAKE_TIMEOUT_MAX_MS).step(1).default(DEFAULT_CONFIG.wakeTimeoutMs).volatile()
});
/** Raised when the loader supplies a configuration the plugin cannot honor. */
var ConfigError = class extends Error {
	/** @param message - operator-facing explanation naming the offending key. */
	constructor(message) {
		super(`dsh-enhanced-subagent: ${message}`);
		this.name = "ConfigError";
	}
};
/** Whether a value is a live configuration reference rather than a plain value. */
function isLiveField(value) {
	return typeof value === "object" && value !== null && typeof value.get === "function";
}
/** Read one field: a live reference is consulted on every call, a plain value is fixed. */
function readerOf(raw, key) {
	const value = raw[key];
	if (isLiveField(value)) return () => value.get();
	return () => value;
}
/**
* Read every field through its reader.
* @param raw - loader-supplied configuration object.
* @returns the getters.
*/
function readersOf(raw) {
	return {
		provider: readerOf(raw, "provider"),
		budgetRatio: readerOf(raw, "budgetRatio"),
		budgetTokens: readerOf(raw, "budgetTokens"),
		watchRatio: readerOf(raw, "watchRatio"),
		approachRatio: readerOf(raw, "approachRatio"),
		officialSubagent: readerOf(raw, "officialSubagent"),
		maxRoles: readerOf(raw, "maxRoles"),
		wakeTimeoutMs: readerOf(raw, "wakeTimeoutMs")
	};
}
/** Whether a value is a plain record, the only shape a loaded config may have. */
function isRecord$1(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
/** Read a finite number, or fail naming the key and the received value. */
function numberAt(read, key, fallback) {
	const value = read();
	if (value === void 0) return fallback;
	if (typeof value !== "number" || !Number.isFinite(value)) throw new ConfigError(`"${key}" must be a finite number, received ${JSON.stringify(value)}`);
	return value;
}
/** Read a safe integer, or fail naming the key and the received value. */
function integerAt(read, key, fallback) {
	const value = read();
	if (value === void 0) return fallback;
	if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new ConfigError(`"${key}" must be a safe integer, received ${JSON.stringify(value)}`);
	return value;
}
/**
* Validate one configuration and return its current values.
*
* Unknown keys, wrong types, and out-of-range values all throw: silently
* skipping a key would leave the deployment believing a bound is in force when
* it is not. The schema covers per-field ranges; the checks that cannot be a
* schema field — the ordering of the two band thresholds and the budget versus
* the engine threshold — are enforced here.
*
* @param read - one getter per key, reading the current value.
* @returns the validated configuration.
* @throws {ConfigError} when any value is out of range or the thresholds are inconsistent.
*/
function readConfig(read) {
	const provider = read.provider() ?? DEFAULT_CONFIG.provider;
	if (typeof provider !== "string" || provider.trim() === "") throw new ConfigError(`"provider" must be a non-empty string, received ${JSON.stringify(provider)}`);
	const budgetRatio = numberAt(read.budgetRatio, "budgetRatio", DEFAULT_CONFIG.budgetRatio);
	if (!(budgetRatio > 0 && budgetRatio < .8)) throw new ConfigError(`"budgetRatio" must be greater than 0 and below the compaction engine's default thresholdRatio ${ENGINE_DEFAULT_THRESHOLD_RATIO} so this plugin compacts before the engine does; received ${budgetRatio}. Raised engine thresholds should set an absolute "budgetTokens" instead`);
	const budgetTokens = read.budgetTokens();
	if (budgetTokens !== void 0 && (typeof budgetTokens !== "number" || !Number.isSafeInteger(budgetTokens) || budgetTokens < 1)) throw new ConfigError(`"budgetTokens" must be a positive safe integer, received ${JSON.stringify(budgetTokens)}`);
	const watchRatio = numberAt(read.watchRatio, "watchRatio", DEFAULT_CONFIG.watchRatio);
	if (!(watchRatio > 0 && watchRatio < 1)) throw new ConfigError(`"watchRatio" must be greater than 0 and below 1, received ${watchRatio}`);
	const approachRatio = numberAt(read.approachRatio, "approachRatio", DEFAULT_CONFIG.approachRatio);
	if (!(approachRatio > 0 && approachRatio < 1)) throw new ConfigError(`"approachRatio" must be greater than 0 and below 1, received ${approachRatio}`);
	if (approachRatio <= watchRatio) throw new ConfigError(`"approachRatio" (${approachRatio}) must be greater than "watchRatio" (${watchRatio}); otherwise the approaching band can never be reached`);
	const configuredMode = read.officialSubagent();
	const officialSubagent = configuredMode ?? DEFAULT_CONFIG.officialSubagent;
	if (officialSubagent !== "guide" && officialSubagent !== "allow") throw new ConfigError(`"officialSubagent" must be "guide" or "allow", received ${JSON.stringify(configuredMode)}`);
	const maxRoles = integerAt(read.maxRoles, "maxRoles", DEFAULT_CONFIG.maxRoles);
	if (maxRoles < 1) throw new ConfigError(`"maxRoles" must be at least 1, received ${maxRoles}`);
	const wakeTimeoutMs = integerAt(read.wakeTimeoutMs, "wakeTimeoutMs", DEFAULT_CONFIG.wakeTimeoutMs);
	if (wakeTimeoutMs < WAKE_TIMEOUT_MIN_MS || wakeTimeoutMs > WAKE_TIMEOUT_MAX_MS) throw new ConfigError(`"wakeTimeoutMs" must be between ${WAKE_TIMEOUT_MIN_MS} and ${WAKE_TIMEOUT_MAX_MS}, received ${wakeTimeoutMs}`);
	return {
		provider,
		budgetRatio,
		...budgetTokens === void 0 ? {} : { budgetTokens },
		watchRatio,
		approachRatio,
		officialSubagent,
		maxRoles,
		wakeTimeoutMs
	};
}
/**
* Build the live configuration view.
*
* Every field is an enumerable getter over {@link readConfig}, so one edit in
* the settings page changes the next call without remounting the plugin, and
* an inconsistent edit fails loud instead of silently inverting a band.
*
* @param read - one getter per key, reading the loader's current value.
* @param present - keys the returned object must carry; absent optional keys are left out.
* @returns the live configuration.
*/
function liveConfig(read, present) {
	const config = {
		get provider() {
			return readConfig(read).provider;
		},
		get budgetRatio() {
			return readConfig(read).budgetRatio;
		},
		get watchRatio() {
			return readConfig(read).watchRatio;
		},
		get approachRatio() {
			return readConfig(read).approachRatio;
		},
		get officialSubagent() {
			return readConfig(read).officialSubagent;
		},
		get maxRoles() {
			return readConfig(read).maxRoles;
		},
		get wakeTimeoutMs() {
			return readConfig(read).wakeTimeoutMs;
		}
	};
	if (present.includes("budgetTokens")) Object.defineProperty(config, "budgetTokens", {
		enumerable: true,
		configurable: true,
		get: () => readConfig(read).budgetTokens
	});
	return config;
}
/**
* Validate one loader-supplied configuration and return its live view.
*
* The loader hands `apply` the schema's output, whose fields are volatile
* references; a caller that passes a plain object (a test, or another plugin
* invoking this one directly) gets the same validation and a fixed view.
* `undefined` and `null` select every default, which is what a profile with no
* configuration row supplies.
*
* @param raw - `ctx` loader config; `undefined` selects every default.
* @returns the resolved configuration, reading live when the input held references.
* @throws {ConfigError} when any key is unknown, mistyped, or out of range.
*/
function resolveConfig(raw) {
	if (raw === void 0 || raw === null) return { ...DEFAULT_CONFIG };
	if (!isRecord$1(raw)) throw new ConfigError(`config must be a mapping of keys to values, received ${JSON.stringify(raw)}`);
	const unknown = Object.keys(raw).filter((key) => !CONFIG_KEYS.includes(key));
	if (unknown.length > 0) throw new ConfigError(`unknown config ${unknown.length === 1 ? "key" : "keys"} ${unknown.map((key) => JSON.stringify(key)).join(", ")}; accepted keys are ${CONFIG_KEYS.join(", ")}`);
	const readers = readersOf(raw);
	readConfig(readers);
	return liveConfig(readers, CONFIG_KEYS.filter((key) => Object.hasOwn(DEFAULT_CONFIG, key) || Object.hasOwn(raw, key)));
}
// src/guard.ts
/** Stable error code recorded beside the model-facing denial. */
const GUARD_CODE = "USE_ROLE_TOOLS";
/** The only official tool this guard inspects. */
const GUARDED_TOOL = "subagent";
/**
* Render the denial text listing the session's roles and the two usable paths.
* @param roleIds - role ids of the calling session.
* @returns the model-facing reason.
*/
function renderGuardReason(roleIds) {
	return `This session has roles (${roleIds.map((id) => `"${id}"`).join(", ")}); assign recurring work with role_dispatch({ role, task }) and one-off work with subagent_once({ description, prompt }). The official subagent tool starts an unrelated child that cannot be addressed again.`;
}
/**
* Decide whether one model-initiated call is denied.
* @param input - tool name, session role state, and configured disposition.
* @returns the denial, or `undefined` when the call stays allowed.
*/
function guardDecision(input) {
	if (input.mode === "allow") return void 0;
	if (input.toolName !== GUARDED_TOOL) return void 0;
	if (!input.hasRoles) return void 0;
	return {
		reason: renderGuardReason(input.roleIds),
		info: {
			name: "dsh-enhanced-subagent",
			code: GUARD_CODE
		}
	};
}
/**
* Register the guard with the tool registry.
*
* The listener is evaluated for every model-initiated call of every agent, so it
* exits on the tool name and the session's role count before building any text.
* Child sessions have no roles of their own, which is what keeps a delegated
* child able to delegate further.
*
* @param ctx - plugin context with the `tools` service.
* @param deps - configuration and per-session rosters.
*/
function registerGuard(ctx, deps) {
	ctx.effect(() => ctx.tools.guard((exec) => {
		const agent = exec.agent;
		if (agent === void 0) return void 0;
		const roster = deps.roster.stateOf(agent.session);
		return guardDecision({
			toolName: exec.name,
			hasRoles: roster.hasRoles(),
			mode: deps.config.officialSubagent,
			roleIds: roster.roleIds()
		});
	}));
}
// src/budget.ts
/**
* Resolve one role's budget.
*
* The role's absolute budget wins over the configured default, which wins over
* the routed window times the role's (or the configured) ratio. Without a
* window there is no ratio budget: the plugin does not guess one.
*
* @param role - stored role definition.
* @param config - validated plugin configuration.
* @param contextWindow - routed window in tokens, when known.
* @returns the budget in tokens, or `undefined` when it cannot be resolved.
*/
function resolveBudgetTokens(role, config, contextWindow) {
	if (role?.budgetTokens !== void 0) return role.budgetTokens;
	if (config.budgetTokens !== void 0) return config.budgetTokens;
	const ratio = role?.budgetRatio ?? config.budgetRatio;
	if (contextWindow === void 0 || !Number.isFinite(contextWindow) || contextWindow <= 0) return void 0;
	const budget = Math.round(contextWindow * ratio);
	return budget > 0 ? budget : void 0;
}
/**
* Classify occupancy against a budget.
* @param estimatedTokens - estimated cost of the next request.
* @param budgetTokens - resolved budget.
* @param config - provides the two band thresholds.
* @returns the band; bands are inclusive at their threshold.
*/
function bandOf(estimatedTokens, budgetTokens, config) {
	const ratio = estimatedTokens / budgetTokens;
	if (ratio >= 1) return "over";
	if (ratio >= config.approachRatio) return "approaching";
	if (ratio >= config.watchRatio) return "watch";
	return "quiet";
}
/**
* Resolve the complete usage view of one role.
* @param role - stored role definition.
* @param config - validated plugin configuration.
* @param measurement - latest measurement, when any.
* @returns usage with the band filled in, or `unknown` when it cannot be classified.
*/
function resolveUsage(role, config, measurement) {
	const budgetTokens = resolveBudgetTokens(role, config, measurement.contextWindow);
	const estimatedTokens = measurement.estimatedTokens;
	if (budgetTokens === void 0 || estimatedTokens === void 0) return {
		...measurement,
		...budgetTokens === void 0 ? {} : { budgetTokens },
		band: "unknown"
	};
	const ratio = estimatedTokens / budgetTokens;
	return {
		...measurement,
		budgetTokens,
		ratio,
		band: bandOf(estimatedTokens, budgetTokens, config)
	};
}
/**
* Render a token count the way every surface reports it: whole thousands above
* one thousand, exact below.
* @param tokens - token count.
* @returns the short form, e.g. `241k` or `900`.
*/
function formatTokens(tokens) {
	if (tokens < 1e3) return String(Math.round(tokens));
	if (tokens < 1e6) return `${Math.round(tokens / 1e3)}k`;
	return `${(tokens / 1e6).toFixed(1)}M`;
}
/**
* Render occupancy as `241k/300k (80%)` or, with a suffix, `241k/300k (80%, watch)`.
* @param usage - usage whose budget and pressure are known.
* @param suffix - optional band suffix.
* @returns the clause body.
*/
function formatOccupancy(usage, suffix) {
	const pressure = usage.estimatedTokens ?? 0;
	const budget = usage.budgetTokens ?? 0;
	const percent = budget > 0 ? Math.round(pressure / budget * 100) : 0;
	const share = percent > 999 ? `>999%` : `${percent}%`;
	const tail = suffix === void 0 ? share : `${share}, ${suffix}`;
	return `${formatTokens(pressure)}/${formatTokens(budget)} (${tail})`;
}
/**
* Render one role's notice line, or `''` when the role has nothing to report.
*
* The five versions live here. Each carries its time condition inside the
* sentence: what to do depends on whether the current task still needs the
* role, and an over-budget role is only refused at the next dispatch.
*
* @param role - current state of one role.
* @returns one line without a trailing newline, or `''`.
*/
function renderNoticeLine(role) {
	const { roleId, usage, results, resident, running } = role;
	const overBudget = usage.band === "over";
	if (resident && running && overBudget) return `Role ${roleId} is over budget${usage.budgetTokens === void 0 ? "" : ` (${formatTokens(usage.estimatedTokens ?? 0)}/${formatTokens(usage.budgetTokens)})`} and still running. Do not compact it now; compact as soon as it settles.`;
	if (resident && running && usage.band === "watch") return "";
	if (!role.returned && (usage.band === "quiet" || usage.band === "unknown")) return "";
	const context = usage.budgetTokens === void 0 ? "" : usage.band === "over" ? ` Context ${formatTokens(usage.estimatedTokens ?? 0)}/${formatTokens(usage.budgetTokens)} (over budget).` : usage.band === "approaching" ? ` Context ${formatOccupancy(usage, "approaching")}.` : ` Context ${formatOccupancy(usage)}.`;
	const head = results > 0 ? `Role ${roleId} returned (result #${results}).${context}` : `Role ${roleId} has no result yet.${context}`;
	if (usage.band === "over") return `${head} role_dispatch will be refused until you compact it. Compact it once this task's assignments are finished by passing compact: true to the next one.`;
	if (usage.band === "approaching") return `${head} If this task still needs this role, compact after its current batch of assignments; if its part is finished, compact now.`;
	return `${head} Do not compact between steps of the current task; compact once this role's assignments for the task are finished.`;
}
/**
* Render the runtime-context contribution.
* @param roles - every role of the calling session, in definition order.
* @returns the joined lines, or `''` when no role reports anything.
*/
function renderNotice(roles) {
	return roles.map(renderNoticeLine).filter((line) => line !== "").join("\n");
}
// src/card.ts
/** Role id grammar: lower-case letters, digits, or hyphens starting with a letter. */
const ROLE_ID = /^[a-z][a-z0-9-]{0,31}$/;
/** The root member name; a role must not shadow it. */
const RESERVED_ID = "lead";
/**
* Check one requested role id.
* @param value - candidate id.
* @returns `undefined` when valid, otherwise the reason shown to the model.
*/
function roleIdProblem(value) {
	if (!ROLE_ID.test(value)) return `role id must be 1-32 lower-case letters, digits, or hyphens starting with a letter; received ${JSON.stringify(value)}`;
	if (value === RESERVED_ID) return `role id "${RESERVED_ID}" is reserved for the root agent`;
}
/**
* Split one `provider/model` role route.
*
* The first `/` separates provider from model, so a model id that itself
* contains slashes survives. A bare model id keeps the parent's provider.
*
* @param value - trimmed reference such as `deepseek/deepseek-chat`.
* @returns the route, or `undefined` when the text cannot be a route.
*/
function splitRoute(value) {
	const text = value.trim();
	if (text === "" || /\s/u.test(text)) return void 0;
	const slash = text.indexOf("/");
	if (slash < 0) return { model: text };
	const provider = text.slice(0, slash);
	const model = text.slice(slash + 1);
	if (provider === "" || model === "") return void 0;
	return {
		provider,
		model
	};
}
/**
* Render the identity card prefixed to every assignment.
* @param role - stored role definition.
* @param task - the assignment text.
* @returns the complete card, `Role:` line first and `Task:` last.
*/
function renderRoleCard(role, task) {
	const lines = [`Role: ${role.roleId} — ${role.description}`];
	if (role.persona !== void 0 && role.persona.trim() !== "") lines.push(role.persona);
	lines.push("", "Task:", task);
	return lines.join("\n");
}
/**
* Render the prompt-section overview of a session's roles.
* @param roleIds - role ids in definition order.
* @returns the section text, or `''` when the session has no roles.
*/
function renderRoleSection(roleIds) {
	if (roleIds.length === 0) return "";
	return `This session has roles: ${roleIds.map((id) => `\`${id}\``).join(", ")}. Assign recurring work to them with \`role_dispatch\` instead of starting a new subagent for the same kind of task. Create a role only when a kind of task will come back; one-off work belongs to \`subagent_once\`. Check a role's budget before assigning to it. When a role is over budget, pass \`compact: true\` to its next \`role_dispatch\` rather than replacing the child.`;
}
// src/host.ts
/** Oldest `@deepseek-ai/dsh-session` the plugin record API was verified against. */
const HOST_SESSION_FLOOR = "0.2.2-rc.1";
/**
* Read the installed host's `@deepseek-ai/dsh-session` version.
*
* A version is the one thing that makes a failed load actionable, and no
* service exposes it, so it is read from the resolved package manifest. The
* lookup is best effort: an unresolvable manifest leaves the version unknown
* rather than failing the load for a diagnostic.
*
* @returns the installed version, or `'unknown'` when it cannot be read.
*/
function hostSessionVersion() {
	return readPackageVersion("@deepseek-ai/dsh-session");
}
/**
* Read one installed package version through Node's resolver.
* @param specifier - package name whose `package.json` is read.
* @returns the declared version, or `'unknown'`.
*/
function readPackageVersion(specifier) {
	try {
		const require = createRequire(import.meta.url);
		const manifest = JSON.parse(readFileSync(require.resolve(`${specifier}/package.json`), "utf8"));
		if (typeof manifest === "object" && manifest !== null && "version" in manifest) {
			const version = manifest.version;
			if (typeof version === "string") return version;
		}
		return "unknown";
	} catch {
		return "unknown";
	}
}
/**
* Build the model-facing message for a host that cannot store plugin records.
* @param version - installed host version, or `'unknown'`.
* @returns the operator-facing failure text.
*/
function missingRecordApiMessage(version) {
	return `dsh-enhanced-subagent requires @deepseek-ai/dsh-session >= ${HOST_SESSION_FLOOR} (appendPluginRecord/pluginRecordOf); this host provides @deepseek-ai/dsh-session ${version} and cannot store roles, so the plugin refuses to load instead of silently forgetting them`;
}
/**
* Build the content blocks for one plain-text child prompt.
* @param text - prompt text.
* @returns the content array a subagent start or message accepts.
*/
function textContent(text) {
	return [{
		type: "text",
		text
	}];
}
/**
* Read the host's direct-child release, when it has one.
* @param subagents - the host subagent runtime.
* @returns the method, or `undefined` on hosts that only drain whole subtrees.
*/
function hostDrainChildren(subagents) {
	if (!("drainChildren" in subagents)) return void 0;
	const drain = subagents.drainChildren;
	return typeof drain === "function" ? drain : void 0;
}
/**
* Resolve the compaction backend that owns one child's context.
*
* Web and desktop bundles disable the host-plane `compaction-basic` row and
* mount compaction inside every agent preset (`isolate: { compaction: true }`),
* so the service is reachable only through the preset mount that owns the
* Agent: `agentPresets.serviceFor(agent, 'compaction')` reads a service supplied
* inside an Agent's isolated preset group. Headless compositions keep the
* backend on the host context and have no preset registry, which is why the
* host context and the Agent's own context remain fallbacks.
*
* @param ctx - plugin context, which sees only the host-plane composition.
* @param agent - the child Agent whose surface is compacted, when it is live.
* @returns the backend, or `undefined` when this composition reaches none.
*/
function compactionFor(ctx, agent) {
	if (agent !== void 0) {
		const scoped = ctx.get("agentPresets")?.serviceFor(agent, "compaction");
		if (scoped !== void 0) return scoped;
	}
	return agent?.ctx.get("compaction") ?? ctx.get("compaction");
}
/**
* Build the model-facing failure for a composition with no reachable backend.
* @param roleId - role whose child could not be compacted.
* @returns the explanation with the composition fact and the fix.
*/
function noCompactionBackendMessage(roleId) {
	return `role "${roleId}" cannot be compacted: this composition has no reachable compaction backend. Web and desktop compositions mount compaction inside each agent preset (\`cordis:group\` with \`isolate: { compaction: true }\`) and expose it through the preset mount, which this child has none of. Mount @deepseek-ai/dsh-compaction-basic in the preset that starts the role, then retry`;
}
// src/session-api.ts
/**
* The single runtime import of a host package.
*
* Plugin records are the only host capability this plugin needs as a module
* value (`appendPluginRecord` / `pluginRecordOf`), and `SessionId` is the
* sanctioned brander for durable ids read back out of a record. Everything else
* comes through `ctx`, so no second copy of a host module can be loaded — a
* second `@deepseek-ai/dsh-session` would carry its own module-level
* plugin-record committer, which only fails on first use.
*
* The namespace import exists to make a missing export a load-time failure with
* a version in the message instead of an ESM link error: a host below the floor
* cannot be asked about `appendPluginRecord` through a named import, because the
* module would fail to link before any plugin code runs.
*
* @module dsh-enhanced-subagent/session-api
*/
const appendRecord = sessionApiNamespace.appendPluginRecord;
const readRecord = sessionApiNamespace.pluginRecordOf;
const brandSessionId = sessionApiNamespace.SessionId;
if (typeof appendRecord !== "function" || typeof readRecord !== "function" || typeof brandSessionId !== "function") throw new Error(missingRecordApiMessage(hostSessionVersion()));
/**
* Append one plugin record to a live session.
*
* The payload type is enforced by the caller's `PluginRecordMap` augmentation;
* this export only carries the host function.
*/
const appendPluginRecord = appendRecord;
/** Read one committed event as a plugin record. */
const pluginRecordOf = readRecord;
/** Brand one durable session id string. */
const SessionId = brandSessionId;
// src/measure.ts
/**
* Read a measurement out of one `contextPressure` projection.
*
* `projectedTokens` is preferred because it follows the surface, including a
* compaction; `pressureTokens` is only the fallback for a projection that has
* no repriced figure yet.
*
* @param projection - projection value, when the host served one.
* @returns the measurement, or `undefined` when the projection has no numbers.
*/
function measurementFromProjection(projection) {
	if (projection === void 0) return void 0;
	const estimatedTokens = projection.projectedTokens ?? projection.pressureTokens;
	const contextWindow = projection.contextWindow;
	if (estimatedTokens === void 0) return contextWindow === void 0 ? void 0 : { contextWindow };
	return {
		estimatedTokens,
		...contextWindow === void 0 ? {} : { contextWindow }
	};
}
/**
* Read a measurement out of one live token-meter measurement.
* @param measurement - meter output for the child's session.
* @param contextWindow - routed capacity, when known.
* @returns the measurement.
*/
function measurementFromMeter(measurement, contextWindow) {
	return {
		estimatedTokens: measurement.totalTokens,
		...contextWindow === void 0 ? {} : { contextWindow }
	};
}
/**
* Read one exact session's `contextPressure` projection without waking it.
*
* The observation is released before returning, so no lease outlives the read.
*
* @param ctx - plugin context carrying the optional `sessionQuery` service.
* @param childId - durable child session id.
* @param signal - cancellation for the read.
* @returns the measurement, or `undefined` when the projection is unavailable.
*/
async function readProjectionMeasurement(ctx, childId, signal) {
	const query = ctx.get("sessionQuery");
	if (query === void 0) return void 0;
	let observation;
	try {
		observation = await query.observeSession(childId, {
			projectionMode: "all",
			...signal === void 0 ? {} : { signal }
		});
	} catch {
		return;
	}
	try {
		return measurementFromProjection(observation.projections?.values.contextPressure);
	} finally {
		observation[Symbol.dispose]();
	}
}
/**
* Read the measurement of one child, projection first.
*
* The projection is authoritative for every child state. The live meter is only
* consulted when the projection yields nothing and a resident Agent exists —
* the deployment has no `sessionQuery`, or its projection carried no figure yet.
*
* @param ctx - plugin context carrying the optional `sessionQuery` and `tokenMeter` services.
* @param childId - durable child session id.
* @param resident - live child agent, when it is resident.
* @param signal - cancellation for the projection read.
* @returns the measurement, or `undefined` when neither source has numbers.
*/
async function measureChild(ctx, childId, resident, signal) {
	const projected = await readProjectionMeasurement(ctx, childId, signal);
	if (projected !== void 0 && projected.estimatedTokens !== void 0) return projected;
	if (resident === void 0) return projected;
	const meter = ctx.get("tokenMeter");
	if (meter === void 0) return projected;
	return measurementFromMeter(meter.measure(resident.session), meter.contextPressure(resident.session).contextWindow);
}
// src/view.ts
/**
* Describe every role of one parent session.
*
* The numbers here are the most recent projection read, cached in the roster.
* Reading the projection is asynchronous, so this synchronous view never
* measures: tool calls await `measureChild` and store the result, and a child
* settling refreshes the cache from the same projection source.
*
* @param ctx - plugin context; supplies the optional `agents` service.
* @param config - validated configuration, for budget resolution.
* @param roster - refreshed roster of the calling session.
* @returns one view per defined role, in definition order.
*/
function describeRoles(ctx, config, roster) {
	const agents = ctx.get("agents");
	return roster.roles().map((role) => {
		const slot = roster.slot(role.roleId);
		const runtime = roster.runtimeOf(role.roleId);
		const resident = slot === void 0 ? void 0 : agents?.get(SessionId(slot.childId));
		const usage = resolveUsage(role, config, roster.measurementOf(role.roleId));
		return {
			roleId: role.roleId,
			role,
			...slot === void 0 ? {} : { slot },
			...resident === void 0 ? {} : { resident },
			running: resident?.status === "running",
			pending: runtime.pending,
			results: runtime.results,
			returned: runtime.pending === 0 && runtime.results > 0,
			usage
		};
	});
}
/**
* Read one role's measurement from the shared source and cache it.
*
* This is the only place a reader refreshes a measurement, so `role_list`, the
* role panel, `role_dispatch`'s gate and compaction, and every report publish
* the number the next reader sees.
*
* @param ctx - plugin context.
* @param roster - roster of the calling session.
* @param roleId - role whose child is measured.
* @param childId - durable child session id.
* @param resident - live child agent, when it is resident.
* @param signal - cancellation for the projection read.
* @returns the fresh measurement, or `undefined` when no source has numbers.
*/
async function refreshMeasurement(ctx, roster, roleId, childId, resident, signal) {
	const measurement = await measureChild(ctx, childId, resident, signal);
	if (measurement !== void 0) roster.setMeasurement(roleId, measurement);
	return measurement;
}
/**
* Measure the selected roles and describe the result.
*
* The tool and the HTTP route both go through this one function, so the panel
* and the model cannot see two different numbers for the same state.
*
* @param ctx - plugin context.
* @param config - validated configuration, for budget resolution.
* @param roster - refreshed roster of the calling session.
* @param roleIds - roles to measure; every slotted role when absent.
* @param signal - cancellation for the projection reads.
* @returns one view per defined role, in definition order, filtered to `roleIds` when given.
*/
async function describeRolesMeasured(ctx, config, roster, roleIds, signal) {
	for (const view of describeRoles(ctx, config, roster)) {
		if (roleIds !== void 0 && !roleIds.includes(view.roleId)) continue;
		const slot = view.slot;
		if (slot === void 0) continue;
		await refreshMeasurement(ctx, roster, view.roleId, SessionId(slot.childId), view.resident, signal);
	}
	const views = describeRoles(ctx, config, roster);
	return roleIds === void 0 ? views : views.filter((view) => roleIds.includes(view.roleId));
}
/**
* Render one role's structured entry, as the model and the panel both read it.
* @param view - described role.
* @returns a JSON-safe entry.
*/
function roleEntry(view) {
	const { role, slot, usage } = view;
	return {
		roleId: role.roleId,
		description: role.description,
		...role.persona === void 0 ? {} : { persona: role.persona },
		...role.model === void 0 ? {} : { model: role.model },
		...role.preset === void 0 ? {} : { preset: role.preset },
		...role.budgetTokens === void 0 ? {} : { budgetLimitTokens: role.budgetTokens },
		...role.budgetRatio === void 0 ? {} : { budgetRatio: role.budgetRatio },
		...role.maxDepth === void 0 ? {} : { maxDepth: role.maxDepth },
		slot: slot === void 0 ? null : {
			childId: slot.childId,
			assigned: slot.assigned,
			resident: view.resident !== void 0,
			running: view.running,
			results: view.results,
			returned: view.returned
		},
		usage: {
			band: usage.band,
			...usage.estimatedTokens === void 0 ? {} : { estimatedTokens: usage.estimatedTokens },
			...usage.contextWindow === void 0 ? {} : { contextWindow: usage.contextWindow },
			...usage.budgetTokens === void 0 ? {} : { budgetTokens: usage.budgetTokens },
			...usage.ratio === void 0 ? {} : { ratio: usage.ratio }
		}
	};
}
/**
* Describe the known roles for an unknown-role error.
* @param views - described roles.
* @returns the role ids, or a phrase when there are none.
*/
function knownRoles(views) {
	return views.length === 0 ? "no roles defined" : `known roles: ${views.map((view) => view.roleId).join(", ")}`;
}
// src/prompt.ts
/**
* Order of the roles section: `SECTION_ORDERS.TOOL_SUBAGENT` (2800) plus one,
* so it follows the delegation tool sections.
*
* The numbers are literals because they come from
* `packages/core/system-prompt/src/index.ts` in the harness repository, whose
* order accessors are repository-internal; an external plugin must not depend
* on that type.
*/
const ROLE_SECTION_ORDER = 2801;
/**
* Map role views onto the notice renderer's input.
* @param views - described roles of the calling session.
* @returns notice inputs in definition order.
*/
function noticeRoles(views) {
	return views.map((view) => ({
		roleId: view.roleId,
		usage: view.usage,
		results: view.results,
		returned: view.returned,
		resident: view.resident !== void 0,
		running: view.running
	}));
}
/**
* Register the roles section and the budget context.
* @param ctx - plugin context with the `systemPrompt` service.
* @param deps - configuration and rosters.
*/
function registerPrompt(ctx, deps) {
	ctx.effect(() => [ctx.systemPrompt.section({
		name: "enhanced-subagent:roles",
		order: ROLE_SECTION_ORDER,
		text: (context) => {
			const agent = context.agent;
			if (agent === void 0) return "";
			return renderRoleSection(deps.roster.stateOf(agent.session).roleIds());
		}
	}), ctx.systemPrompt.context({
		name: "enhanced-subagent:budget",
		order: 121,
		text: (context) => {
			const agent = context.agent;
			if (agent === void 0) return "";
			const roster = deps.roster.stateOf(agent.session);
			if (!roster.hasRoles()) return "";
			return renderNotice(noticeRoles(describeRoles(ctx, deps.config, roster)));
		}
	})]);
}
// src/results.ts
/**
* Subscribe to child settlements and record them against their roles.
* @param ctx - plugin context with the `agents` service event vocabulary.
* @param roster - per-session rosters.
*/
function trackResults(ctx, roster) {
	ctx.effect(() => ctx.on("agent/status", (payload) => {
		if (payload.status !== "idle") return;
		const childKey = String(payload.agent.id);
		for (const state of roster.cached()) for (const role of state.roles()) {
			if (state.slot(role.roleId)?.childId !== childKey) continue;
			const agent = payload.agent;
			if (!state.isUnderMaintenance(role.roleId)) state.noteResult(role.roleId, void 0);
			measureChild(ctx, agent.id, agent).then((measurement) => {
				if (measurement !== void 0) state.setMeasurement(role.roleId, measurement);
			}).catch(() => {});
			return;
		}
	}));
}
// src/records.ts
/** Plugin-record type name of one role definition, upserted per role id. */
const ROLE_RECORD = "plugin:enhanced-subagent/role";
/** Plugin-record type name of one role-to-child binding, upserted per role id. */
const SLOT_RECORD = "plugin:enhanced-subagent/slot";
/** Plugin-record type name of one role tombstone. */
const REMOVED_RECORD = "plugin:enhanced-subagent/removed";
/** The record names this plugin owns. */
const OWN_RECORD_TYPES = [
	ROLE_RECORD,
	SLOT_RECORD,
	REMOVED_RECORD
];
/** Whether a value is a plain record. */
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
/** Whether a value is a non-empty string. */
function isNonEmptyString(value) {
	return typeof value === "string" && value !== "";
}
/** Whether a value is a finite non-negative number. */
function isCount(value) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
/** Read an optional positive budget number, or report it invalid. */
function optionalBudget(value) {
	if (value === void 0) return {
		ok: true,
		value: void 0
	};
	if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return { ok: false };
	return {
		ok: true,
		value
	};
}
/** Read an optional non-negative depth, or report it invalid. */
function optionalDepth(value) {
	if (value === void 0) return {
		ok: true,
		value: void 0
	};
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return { ok: false };
	return {
		ok: true,
		value
	};
}
/**
* Validate one stored role payload.
* @param data - stored JSON.
* @returns the typed payload, or `undefined` when it does not describe a role.
*/
function roleRecordOf(data) {
	if (!isRecord(data)) return void 0;
	const { roleId, description, persona, model, preset, createdAt, updatedAt } = data;
	if (!isNonEmptyString(roleId) || !isNonEmptyString(description)) return void 0;
	if (persona !== void 0 && typeof persona !== "string") return void 0;
	if (model !== void 0 && typeof model !== "string") return void 0;
	if (preset !== void 0 && typeof preset !== "string") return void 0;
	if (!isCount(createdAt) || !isCount(updatedAt)) return void 0;
	const budgetTokens = optionalBudget(data.budgetTokens);
	if (!budgetTokens.ok) return void 0;
	const budgetRatio = optionalBudget(data.budgetRatio);
	if (!budgetRatio.ok) return void 0;
	const maxDepth = optionalDepth(data.maxDepth);
	if (!maxDepth.ok) return void 0;
	return {
		roleId,
		description,
		...persona === void 0 ? {} : { persona },
		...model === void 0 ? {} : { model },
		...preset === void 0 ? {} : { preset },
		...budgetTokens.value === void 0 ? {} : { budgetTokens: budgetTokens.value },
		...budgetRatio.value === void 0 ? {} : { budgetRatio: budgetRatio.value },
		...maxDepth.value === void 0 ? {} : { maxDepth: maxDepth.value },
		createdAt,
		updatedAt
	};
}
/**
* Validate one stored slot payload.
* @param data - stored JSON.
* @returns the typed payload, or `undefined` when it does not describe a slot.
*/
function slotRecordOf(data) {
	if (!isRecord(data)) return void 0;
	const { roleId, childId, assigned, createdAt, updatedAt, pressureTokens, contextWindow } = data;
	if (!isNonEmptyString(roleId) || !isNonEmptyString(childId)) return void 0;
	if (!isCount(assigned) || !Number.isSafeInteger(assigned)) return void 0;
	if (!isCount(createdAt) || !isCount(updatedAt)) return void 0;
	if (pressureTokens !== void 0 && !isCount(pressureTokens)) return void 0;
	if (contextWindow !== void 0 && !isCount(contextWindow)) return void 0;
	return {
		roleId,
		childId,
		assigned,
		createdAt,
		updatedAt,
		...pressureTokens === void 0 ? {} : { pressureTokens },
		...contextWindow === void 0 ? {} : { contextWindow }
	};
}
/**
* Validate one stored tombstone payload.
* @param data - stored JSON.
* @returns the typed payload, or `undefined` when it does not describe a removal.
*/
function removedRecordOf(data) {
	if (!isRecord(data)) return void 0;
	const { roleId, removedAt } = data;
	if (!isNonEmptyString(roleId) || !isCount(removedAt)) return void 0;
	return {
		roleId,
		removedAt
	};
}
/**
* Convert one committed event's plugin record into a record entry when it is ours.
* @param record - the event read as a plugin record by `pluginRecordOf`.
* @returns the entry, or `undefined` for other plugins' records.
*/
function ownRecordEntry(record) {
	if (record === void 0) return void 0;
	if (!OWN_RECORD_TYPES.includes(record.type)) return void 0;
	return {
		type: record.type,
		data: record.data
	};
}
/**
* Incremental seq-ordered fold over role, slot, and tombstone records.
*
* One instance covers one parent session; {@link apply} consumes records in log
* order, so a tombstone only drops definitions that precede it and a later
* upsert of the same id re-adds it.
*/
var RosterFold = class {
	roleMap = /* @__PURE__ */ new Map();
	slotMap = /* @__PURE__ */ new Map();
	rejectedRecords = 0;
	appliedRecords = 0;
	/**
	* Fold one record entry.
	* @param entry - record type and unvalidated payload, in log order.
	* @returns whether the entry described one of this plugin's records.
	*/
	apply(entry) {
		switch (entry.type) {
			case ROLE_RECORD: {
				const role = roleRecordOf(entry.data);
				if (role === void 0) this.rejectedRecords += 1;
				else this.roleMap.set(role.roleId, role);
				return true;
			}
			case SLOT_RECORD: {
				const slot = slotRecordOf(entry.data);
				if (slot === void 0) this.rejectedRecords += 1;
				else this.slotMap.set(slot.roleId, slot);
				return true;
			}
			case REMOVED_RECORD: {
				const removed = removedRecordOf(entry.data);
				if (removed === void 0) {
					this.rejectedRecords += 1;
					return true;
				}
				this.roleMap.delete(removed.roleId);
				this.slotMap.delete(removed.roleId);
				return true;
			}
			default: return false;
		}
	}
	/**
	* Fold entries in the given order.
	* @param entries - record entries in log order.
	* @returns how many entries belonged to this plugin.
	*/
	applyAll(entries) {
		let applied = 0;
		for (const entry of entries) if (this.apply(entry)) applied += 1;
		this.appliedRecords += applied;
		return applied;
	}
	/** Drop every folded state, so the same instance can follow another log. */
	clear() {
		this.roleMap.clear();
		this.slotMap.clear();
		this.rejectedRecords = 0;
		this.appliedRecords = 0;
	}
	/** Current fold result. */
	snapshot() {
		return {
			roles: this.roleMap,
			slots: this.slotMap
		};
	}
	/** Number of folded records that failed payload validation. */
	get rejected() {
		return this.rejectedRecords;
	}
	/** Number of folded records belonging to this plugin. */
	get applied() {
		return this.appliedRecords;
	}
};
// src/roster.ts
/**
* Per-parent-session roster state: the seq fold of this plugin's records plus
* the runtime counters and measurements that never enter the log.
*
* The fold is incremental (only events appended since the previous read are
* consumed), and it is the only read path: no workspace file, no durable
* snapshot. Runtime state — outstanding assignments, observed results, latest
* measurement — is process-local by design; a reload loses counters but not
* the roles or the bindings.
*
* @module dsh-enhanced-subagent/roster
*/
/** How many parent sessions keep folded state in memory at once. */
const MAX_CACHED_SESSIONS = 64;
/**
* Folded roster of one parent session.
*
* One instance follows one `Session` object; a resumed session is a new object
* with the same id, and {@link attach} resets the fold for it rather than
* reusing a watermark that belongs to the previous log.
*/
var SessionRoster = class {
	/** Durable id of the parent session. */
	sessionId;
	/** Last read/use time, for cache eviction. */
	lastUsed = 0;
	session;
	fold = new RosterFold();
	runtime = /* @__PURE__ */ new Map();
	foldedTo = 0;
	/**
	* @param session - live parent session whose log holds the records.
	*/
	constructor(session) {
		this.session = session;
		this.sessionId = session.id;
	}
	/** Bind this roster to the exact session object currently serving the id. */
	attach(session) {
		if (session === this.session) return;
		this.session = session;
		this.fold.clear();
		this.runtime.clear();
		this.foldedTo = 0;
	}
	/** Fold events appended since the previous read. */
	refresh() {
		const end = this.session.seq;
		if (Number(end) <= this.foldedTo) return;
		const events = this.session.snapshotEvents(this.foldedTo, end);
		for (const event of events) {
			const record = pluginRecordOf(event);
			if (record === void 0) continue;
			const entry = ownRecordEntry(record);
			if (entry === void 0) continue;
			this.fold.apply(entry);
		}
		this.foldedTo = Number(end);
		for (const roleId of [...this.runtime.keys()]) if (!this.fold.snapshot().roles.has(roleId)) this.runtime.delete(roleId);
	}
	/** Role ids in definition order. */
	roleIds() {
		return [...this.fold.snapshot().roles.keys()];
	}
	/**
	* Read one role definition.
	* @param roleId - role id.
	* @returns the definition, or `undefined` when this session has no such role.
	*/
	role(roleId) {
		return this.fold.snapshot().roles.get(roleId);
	}
	/** Every role definition in definition order. */
	roles() {
		return [...this.fold.snapshot().roles.values()];
	}
	/** Every slot binding in definition order. */
	slots() {
		return [...this.fold.snapshot().slots.values()];
	}
	/**
	* Read one slot binding.
	* @param roleId - role id.
	* @returns the binding, or `undefined` while the role has no child.
	*/
	slot(roleId) {
		return this.fold.snapshot().slots.get(roleId);
	}
	/** Whether this session defines at least one role. */
	hasRoles() {
		return this.fold.snapshot().roles.size > 0;
	}
	/** Number of stored payloads the fold rejected. */
	get rejectedRecords() {
		return this.fold.rejected;
	}
	/**
	* Read one slot's runtime state, creating an empty one on first use.
	* @param roleId - role id.
	* @returns mutable runtime state owned by this roster.
	*/
	runtimeOf(roleId) {
		const existing = this.runtime.get(roleId);
		if (existing !== void 0) return existing;
		const created = {
			pending: 0,
			results: 0,
			measurement: void 0,
			maintenance: 0
		};
		this.runtime.set(roleId, created);
		return created;
	}
	/**
	* Mark a maintenance wake in flight.
	*
	* The wake exists only so compaction gets an idle Agent; the acknowledgement
	* it produces is not a result of any assignment, and counting it would tell
	* the parent that work returned when none was dispatched.
	* @param roleId - role being compacted.
	*/
	beginMaintenance(roleId) {
		this.runtimeOf(roleId).maintenance += 1;
	}
	/**
	* Clear one maintenance mark.
	* @param roleId - role whose compaction finished.
	*/
	endMaintenance(roleId) {
		const runtime = this.runtimeOf(roleId);
		runtime.maintenance = Math.max(0, runtime.maintenance - 1);
	}
	/**
	* Whether a maintenance wake is in flight for one binding.
	* @param roleId - role id.
	* @returns true while the child's idle edge belongs to maintenance.
	*/
	isUnderMaintenance(roleId) {
		return (this.runtime.get(roleId)?.maintenance ?? 0) > 0;
	}
	/**
	* Record one assignment.
	* @param roleId - role that received the assignment.
	*/
	noteDispatch(roleId) {
		const runtime = this.runtimeOf(roleId);
		runtime.pending += 1;
	}
	/**
	* Record one observed result and its measurement.
	* @param roleId - role whose child settled.
	* @param measurement - measurement taken at settle time, when any.
	*/
	noteResult(roleId, measurement) {
		const runtime = this.runtimeOf(roleId);
		if (runtime.pending > 0) runtime.pending -= 1;
		runtime.results += 1;
		if (measurement !== void 0) this.setMeasurement(roleId, measurement);
	}
	/**
	* Replace the cached measurement of one slot.
	* @param roleId - role id.
	* @param measurement - latest measurement.
	*/
	setMeasurement(roleId, measurement) {
		this.runtimeOf(roleId).measurement = measurement;
	}
	/**
	* Read the latest measurement recorded for one slot.
	*
	* Only measurements taken in this process are reported: the numbers persisted
	* with the binding came from an earlier release and a different caliber, so
	* mixing them in would silently change what a band means. A slot without a
	* fresh measurement reports `unknown` until it is measured again.
	* @param roleId - role id.
	* @returns the latest measurement, or an empty one.
	*/
	measurementOf(roleId) {
		return this.runtimeOf(roleId).measurement ?? {};
	}
	/**
	* Record that the fold no longer contains one role.
	* @param roleId - removed role id.
	*/
	forget(roleId) {
		this.runtime.delete(roleId);
	}
};
/**
* Bounded cache of rosters, one per parent session.
*
* Sessions are independent: a child's roster is simply empty, so a session
* without roles costs one empty fold and then nothing.
*/
var RosterStore = class {
	rosters = /* @__PURE__ */ new Map();
	clock = 0;
	/**
	* Read or create the roster of one session and fold its new events.
	* @param session - exact live session owned by the calling agent.
	* @returns the refreshed roster.
	*/
	stateOf(session) {
		this.clock += 1;
		const key = String(session.id);
		let roster = this.rosters.get(key);
		if (roster === void 0) {
			roster = new SessionRoster(session);
			this.rosters.set(key, roster);
			this.evict();
		} else roster.attach(session);
		roster.lastUsed = this.clock;
		roster.refresh();
		return roster;
	}
	/**
	* Read an already-known roster without creating one.
	* @param sessionId - parent session id.
	* @returns the roster, or `undefined` when this process has none for it.
	*/
	peek(sessionId) {
		return this.rosters.get(String(sessionId));
	}
	/** Every cached roster, most recently used last. */
	cached() {
		return [...this.rosters.values()];
	}
	/** Drop the least recently used rosters above the cache bound. */
	evict() {
		if (this.rosters.size <= MAX_CACHED_SESSIONS) return;
		const oldest = [...this.rosters.entries()].sort((left, right) => left[1].lastUsed - right[1].lastUsed);
		for (const [key] of oldest.slice(0, this.rosters.size - MAX_CACHED_SESSIONS)) this.rosters.delete(key);
	}
};
// src/idle-compact.ts
/**
* Raised when the idle edge was reached but the host owned the idle phase
* first, so nothing could be compacted.
*/
var IdleEdgeLostError = class extends Error {
	/** Stable class of the failure: no resident Agent was compactor-owned. */
	code = "not-resident";
	/**
	* @param source - entrance that asked for the compaction.
	* @param message - model-facing explanation with the retry path.
	* @param options - original claim failure.
	*/
	constructor(source, message, options) {
		super(`${source}: ${message}`, options);
		this.name = "IdleEdgeLostError";
	}
};
/**
* Raised when no idle edge arrived inside {@link IdleEdgeOptions.timeoutMs}.
*
* Both messages are factual about what was observed, because "it is still
* working" is a different fact from "this host never resumed it".
*/
var IdleEdgeTimeoutError = class extends Error {
	/** Whether at least one `running` transition was observed. */
	sawRunning;
	/**
	* @param source - entrance that asked for the compaction.
	* @param roleId - role whose child was watched.
	* @param childId - durable child session id.
	* @param timeoutMs - the configured bound that expired.
	* @param sawRunning - whether the child was seen working.
	*/
	constructor(source, roleId, childId, timeoutMs, sawRunning) {
		super(sawRunning ? `${source}: child ${childId} of role "${roleId}" was seen working but reported no idle edge within ${timeoutMs} ms, so it never settled and nothing was compacted` : `${source}: child ${childId} of role "${roleId}" reported no status change within ${timeoutMs} ms, so this host never resumed it and there was no idle Agent to compact; nothing was compacted. Try again, or assign work first`);
		this.name = "IdleEdgeTimeoutError";
		this.sawRunning = sawRunning;
	}
};
/** Raised when compaction itself failed after the idle phase was claimed. */
var IdleEdgeCompactionError = class extends Error {
	/**
	* @param source - entrance that asked for the compaction.
	* @param roleId - role being compacted.
	* @param childId - durable child session id.
	* @param cause - backend failure.
	*/
	constructor(source, roleId, childId, cause) {
		const detail = cause instanceof Error ? cause.message : String(cause);
		super(`${source}: compacting role "${roleId}" (child ${childId}) failed: ${detail}`, { cause });
		this.name = "IdleEdgeCompactionError";
	}
};
/**
* Whether a compaction failure means the idle phase was already owned.
*
* The compaction seam reports a lost claim as `ManualCompactionError` with code
* `busy`; other engines may instead throw the agent's own "already has active
* work" error. Both are checked structurally because the plugin must not import
* the compaction package at runtime.
* @param error - thrown or rejected value.
* @returns whether it is a claim failure rather than a compaction failure.
*/
function isIdleClaimFailure(error) {
	if (typeof error === "object" && error !== null) {
		if (("code" in error ? error.code : void 0) === "busy") return true;
	}
	const message = error instanceof Error ? error.message : "";
	return /already has active work|requires an idle agent|already active|is disposed|inactive/u.test(message);
}
/**
* Build the model-facing message for a lost idle phase.
* @param source - entrance that asked for the compaction.
* @param roleId - role being compacted.
* @param childId - durable child session id.
* @param cause - the claim failure.
* @returns the explanation with a retry path.
*/
function idleEdgeLostError(source, roleId, childId, cause) {
	return new IdleEdgeLostError(source, `child ${childId} of role "${roleId}" went idle, but the host already owned its idle phase (${cause instanceof Error ? cause.message : String(cause)}), so nothing was compacted. Try again; a retry wakes the child again`, { cause });
}
/**
* Wait for the watched child's idle edge and compact it in that same window.
*
* @param options - watch source, compaction entry point, bound, and cancellation.
* @returns the compaction result with the Agent that produced it.
* @throws {IdleEdgeLostError} when the idle phase was claimed by someone else.
* @throws {IdleEdgeTimeoutError} when no idle edge arrived inside the bound.
* @throws {IdleEdgeCompactionError} when compaction itself failed.
* @throws the caller's cancellation reason when `signal` aborts.
*/
function compactOnIdleEdge(options) {
	const { roleId, childId, timeoutMs, signal } = options;
	const source = options.source ?? "compaction";
	const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
	return new Promise((resolve, reject) => {
		let settled = false;
		let sawRunning = false;
		let release = () => {};
		const onDeadline = () => {
			if (settled) return;
			settled = true;
			release();
			if (signal.aborted) {
				reject(signal.reason instanceof Error ? signal.reason : /* @__PURE__ */ new Error(`${source}: cancelled`));
				return;
			}
			reject(new IdleEdgeTimeoutError(source, roleId, childId, timeoutMs, sawRunning));
		};
		release = options.watch((transition) => {
			if (settled) return;
			if (transition.agentId !== childId) return;
			if (transition.status !== "idle") {
				sawRunning = true;
				return;
			}
			const agent = transition.agent;
			settled = true;
			deadline.removeEventListener("abort", onDeadline);
			release();
			let pending;
			try {
				pending = options.compact(agent);
			} catch (error) {
				reject(isIdleClaimFailure(error) ? idleEdgeLostError(source, roleId, childId, error) : new IdleEdgeCompactionError(source, roleId, childId, error));
				return;
			}
			pending.then((result) => resolve({
				agent,
				result,
				sawRunning
			}), (error) => reject(isIdleClaimFailure(error) ? idleEdgeLostError(source, roleId, childId, error) : new IdleEdgeCompactionError(source, roleId, childId, error)));
		});
		if (settled) {
			release();
			return;
		}
		if (deadline.aborted) {
			onDeadline();
			return;
		}
		deadline.addEventListener("abort", onDeadline, { once: true });
	});
}
// src/args.ts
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
var ToolInputError = class extends Error {
	/**
	* @param source - tool name or route action, prefixed to the message.
	* @param message - what is wrong and what is accepted.
	*/
	constructor(source, message) {
		super(`${source}: ${message}`);
		this.name = "ToolInputError";
	}
};
/**
* Require a plain object argument root.
* @param source - tool name or route action for diagnostics.
* @param args - raw arguments from the executor or the request body.
* @returns the argument record.
*/
function readObject(source, args) {
	if (typeof args !== "object" || args === null || Array.isArray(args)) throw new ToolInputError(source, "arguments must be a JSON object");
	return args;
}
/**
* Reject undeclared fields, matching the declared `additionalProperties: false`.
* @param source - tool name or route action for diagnostics.
* @param args - validated argument record.
* @param allowed - declared field names.
*/
function rejectUnknownKeys(source, args, allowed) {
	const unknown = Object.keys(args).filter((key) => !allowed.includes(key));
	if (unknown.length === 0) return;
	throw new ToolInputError(source, `unknown ${unknown.length === 1 ? "parameter" : "parameters"} ${unknown.join(", ")}; accepted parameters are ${allowed.join(", ")}`);
}
/**
* Read a non-empty string field.
* @param source - tool name or route action for diagnostics.
* @param args - validated argument record.
* @param key - field name.
* @returns the trimmed value.
*/
function requireString(source, args, key) {
	const value = args[key];
	if (typeof value !== "string" || value.trim() === "") throw new ToolInputError(source, `"${key}" must be a non-empty string`);
	return value.trim();
}
/**
* Read an optional string field.
* @param source - tool name or route action for diagnostics.
* @param args - validated argument record.
* @param key - field name.
* @returns the trimmed value, or `undefined` when absent or blank.
*/
function optionalString(source, args, key) {
	const value = args[key];
	if (value === void 0) return void 0;
	if (typeof value !== "string") throw new ToolInputError(source, `"${key}" must be a string`);
	const trimmed = value.trim();
	return trimmed === "" ? void 0 : trimmed;
}
/**
* Read an optional boolean field.
* @param source - tool name or route action for diagnostics.
* @param args - validated argument record.
* @param key - field name.
* @returns the value, or `undefined` when absent.
*/
function optionalBoolean(source, args, key) {
	const value = args[key];
	if (value === void 0) return void 0;
	if (typeof value !== "boolean") throw new ToolInputError(source, `"${key}" must be a boolean`);
	return value;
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
function optionalNumber(source, args, key, min, max) {
	const value = args[key];
	if (value === void 0) return void 0;
	if (typeof value !== "number" || !Number.isFinite(value)) throw new ToolInputError(source, `"${key}" must be a finite number`);
	if (!(value > min && value < max)) throw new ToolInputError(source, `"${key}" must be greater than ${min} and below ${max}, received ${value}`);
	return value;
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
function optionalInteger(source, args, key, min, max) {
	const value = args[key];
	if (value === void 0) return void 0;
	if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new ToolInputError(source, `"${key}" must be an integer`);
	if (value < min || value > max) throw new ToolInputError(source, `"${key}" must be between ${min} and ${max}, received ${value}`);
	return value;
}
// src/role-fields.ts
/** Fields `role_create` accepts; the update patch shares their validation. */
const CREATE_PARAMS = [
	"id",
	"description",
	"persona",
	"model",
	"preset",
	"budget_tokens",
	"budget_ratio",
	"max_depth"
];
/** Optional role fields one update patch may change. */
const PATCH_PARAMS = [
	"persona",
	"model",
	"preset",
	"budget_tokens",
	"budget_ratio",
	"max_depth"
];
/**
* Read and validate one optional model route.
* @param source - tool or route label for diagnostics.
* @param input - argument record.
* @returns the route, or `undefined` when absent.
*/
function readModel(source, input) {
	const model = optionalString(source, input, "model");
	if (model !== void 0 && splitRoute(model) === void 0) throw new ToolInputError(source, `"model" must be "provider/model" or a model id, received ${JSON.stringify(model)}`);
	return model;
}
/**
* Read and validate the optional absolute budget.
* @param source - tool or route label for diagnostics.
* @param input - argument record.
* @returns the budget, or `undefined` when absent.
*/
function readBudgetTokens(source, input) {
	return optionalInteger(source, input, "budget_tokens", 1, Number.MAX_SAFE_INTEGER);
}
/**
* Read and validate the optional budget share.
* @param source - tool or route label for diagnostics.
* @param input - argument record.
* @returns the share, or `undefined` when absent.
*/
function readBudgetRatio(source, input) {
	return optionalNumber(source, input, "budget_ratio", 0, ENGINE_DEFAULT_THRESHOLD_RATIO);
}
/**
* Read and validate the optional delegation-depth cap.
* @param source - tool or route label for diagnostics.
* @param input - argument record.
* @returns the cap, or `undefined` when absent.
*/
function readMaxDepth(source, input) {
	return optionalInteger(source, input, "max_depth", 0, 64);
}
/**
* Read and validate one complete role definition from `role_create` arguments.
* @param source - tool label for diagnostics.
* @param input - argument record whose unknown keys were already rejected.
* @returns the definition.
*/
function readRoleDefinition(source, input) {
	const roleId = requireString(source, input, "id");
	const idProblem = roleIdProblem(roleId);
	if (idProblem !== void 0) throw new ToolInputError(source, idProblem);
	const description = requireString(source, input, "description");
	const persona = optionalString(source, input, "persona");
	const model = readModel(source, input);
	const preset = optionalString(source, input, "preset");
	const budgetTokens = readBudgetTokens(source, input);
	const budgetRatio = readBudgetRatio(source, input);
	const maxDepth = readMaxDepth(source, input);
	return {
		roleId,
		description,
		...persona === void 0 ? {} : { persona },
		...model === void 0 ? {} : { model },
		...preset === void 0 ? {} : { preset },
		...budgetTokens === void 0 ? {} : { budgetTokens },
		...budgetRatio === void 0 ? {} : { budgetRatio },
		...maxDepth === void 0 ? {} : { maxDepth }
	};
}
/**
* Read one optional patch field that clears with `null` or a blank string.
* @param source - route label for diagnostics.
* @param input - patch record.
* @param key - field name.
* @returns the trimmed value, `null` when explicitly cleared, or `undefined` when absent.
*/
function readPatchText(source, input, key) {
	const value = input[key];
	if (value === void 0) return void 0;
	if (value === null) return null;
	if (typeof value !== "string") throw new ToolInputError(source, `"${key}" must be a string or null`);
	const trimmed = value.trim();
	return trimmed === "" ? null : trimmed;
}
/**
* Read one optional patch integer.
* @param source - route label for diagnostics.
* @param input - patch record.
* @param key - field name.
* @param min - inclusive lower bound.
* @param max - inclusive upper bound.
* @returns the value, `null` when cleared, or `undefined` when absent.
*/
function readPatchInteger(source, input, key, min, max) {
	const value = input[key];
	if (value === void 0) return void 0;
	if (value === null) return null;
	if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new ToolInputError(source, `"${key}" must be an integer or null`);
	if (value < min || value > max) throw new ToolInputError(source, `"${key}" must be between ${min} and ${max}, received ${value}`);
	return value;
}
/**
* Read one optional patch number inside an open interval.
* @param source - route label for diagnostics.
* @param input - patch record.
* @param key - field name.
* @param min - exclusive lower bound.
* @param max - exclusive upper bound.
* @returns the value, `null` when cleared, or `undefined` when absent.
*/
function readPatchNumber(source, input, key, min, max) {
	const value = input[key];
	if (value === void 0) return void 0;
	if (value === null) return null;
	if (typeof value !== "number" || !Number.isFinite(value)) throw new ToolInputError(source, `"${key}" must be a finite number or null`);
	if (!(value > min && value < max)) throw new ToolInputError(source, `"${key}" must be greater than ${min} and below ${max}, received ${value}`);
	return value;
}
/**
* Read and validate one update patch.
*
* The field vocabulary is `role_create`'s, so the panel's form and the model's
* tool cannot disagree about what a role field is called or which values it
* accepts. `roleId` and the description are not patchable: the first addresses
* the record, the second is shown in every role card.
*
* @param source - route label for diagnostics.
* @param raw - patch value from the request body.
* @returns the validated patch.
*/
function readRolePatch(source, raw) {
	const input = readObject(source, raw);
	rejectUnknownKeys(source, input, PATCH_PARAMS);
	const persona = readPatchText(source, input, "persona");
	const model = readPatchText(source, input, "model");
	if (typeof model === "string" && splitRoute(model) === void 0) throw new ToolInputError(source, `"model" must be "provider/model" or a model id, received ${JSON.stringify(model)}`);
	const preset = readPatchText(source, input, "preset");
	const budgetTokens = readPatchInteger(source, input, "budget_tokens", 1, Number.MAX_SAFE_INTEGER);
	const budgetRatio = readPatchNumber(source, input, "budget_ratio", 0, ENGINE_DEFAULT_THRESHOLD_RATIO);
	const maxDepth = readPatchInteger(source, input, "max_depth", 0, 64);
	return {
		...persona === void 0 ? {} : { persona },
		...model === void 0 ? {} : { model },
		...preset === void 0 ? {} : { preset },
		...budgetTokens === void 0 ? {} : { budgetTokens },
		...budgetRatio === void 0 ? {} : { budgetRatio },
		...maxDepth === void 0 ? {} : { maxDepth }
	};
}
/**
* Keep, replace, or clear one optional stored value.
* @param stored - value on the stored record.
* @param patched - patch value, `null` to clear, `undefined` to keep.
* @returns the value the new record carries.
*/
function patched(stored, patched) {
	if (patched === void 0) return stored;
	return patched === null ? void 0 : patched;
}
/**
* Merge one validated patch into a stored definition.
* @param role - stored definition.
* @param patch - validated patch.
* @param now - timestamp of the record about to be appended.
* @returns the definition to append; `createdAt` and the description are kept.
*/
function mergeRolePatch(role, patch, now) {
	const persona = patched(role.persona, patch.persona);
	const model = patched(role.model, patch.model);
	const preset = patched(role.preset, patch.preset);
	const budgetTokens = patched(role.budgetTokens, patch.budgetTokens);
	const budgetRatio = patched(role.budgetRatio, patch.budgetRatio);
	const maxDepth = patched(role.maxDepth, patch.maxDepth);
	return {
		roleId: role.roleId,
		description: role.description,
		...persona === void 0 ? {} : { persona },
		...model === void 0 ? {} : { model },
		...preset === void 0 ? {} : { preset },
		...budgetTokens === void 0 ? {} : { budgetTokens },
		...budgetRatio === void 0 ? {} : { budgetRatio },
		...maxDepth === void 0 ? {} : { maxDepth },
		createdAt: role.createdAt,
		updatedAt: now
	};
}
/**
* Read and validate one complete role definition from `role_create` arguments.
* @param source - tool label for diagnostics.
* @param raw - raw argument value.
* @returns the definition.
* @throws {ToolInputError} when a field name, type, or value is not accepted.
*/
function readRoleCreate(source, raw) {
	const input = readObject(source, raw);
	rejectUnknownKeys(source, input, CREATE_PARAMS);
	return readRoleDefinition(source, input);
}
// src/actions.ts
/**
* Create or overwrite one role, keeping its child binding.
* @param deps - configuration and rosters.
* @param agent - owning parent agent.
* @param args - raw `role_create` arguments.
* @returns the model-facing result.
* @throws {ToolInputError} when a field is invalid or the session is at `maxRoles`.
*/
function saveRole(deps, agent, args) {
	const fields = readRoleCreate("role_create", args);
	const roster = deps.roster.stateOf(agent.session);
	const existing = roster.role(fields.roleId);
	if (existing === void 0 && roster.roleIds().length >= deps.config.maxRoles) throw new ToolInputError("role_create", `this session already defines the maximum of ${deps.config.maxRoles} roles; delete one before creating another`);
	const now = Date.now();
	const data = {
		roleId: fields.roleId,
		description: fields.description,
		...fields.persona === void 0 ? {} : { persona: fields.persona },
		...fields.model === void 0 ? {} : { model: fields.model },
		...fields.preset === void 0 ? {} : { preset: fields.preset },
		...fields.budgetTokens === void 0 ? {} : { budgetTokens: fields.budgetTokens },
		...fields.budgetRatio === void 0 ? {} : { budgetRatio: fields.budgetRatio },
		...fields.maxDepth === void 0 ? {} : { maxDepth: fields.maxDepth },
		createdAt: existing?.createdAt ?? now,
		updatedAt: now
	};
	appendPluginRecord(agent.session, ROLE_RECORD, data);
	roster.refresh();
	const slot = roster.slot(fields.roleId);
	return {
		summary: existing === void 0 ? `Created role "${fields.roleId}".${slot === void 0 ? " Call role_dispatch to start its child." : ` Its child ${slot.childId} stays bound.`}` : `Updated role "${fields.roleId}".${slot === void 0 ? " It has no child yet." : ` Its child ${slot.childId} stays bound.`}`,
		roleId: fields.roleId,
		created: existing === void 0,
		updated: existing !== void 0,
		roles: roster.roleIds().length,
		...slot === void 0 ? {} : { childId: slot.childId }
	};
}
/**
* Merge one patch into the stored definition of an existing role.
* @param ctx - plugin context, for the latest measurements the returned view carries.
* @param deps - configuration and rosters.
* @param agent - owning parent agent.
* @param roleId - role to update.
* @param patch - validated patch.
* @returns the updated role, rendered like every other view.
* @throws {ToolInputError} when the session defines no such role.
*/
function updateRole(ctx, deps, agent, roleId, patch) {
	const roster = deps.roster.stateOf(agent.session);
	const views = describeRoles(ctx, deps.config, roster);
	const view = views.find((candidate) => candidate.roleId === roleId);
	if (view === void 0) throw new ToolInputError("roles/update", `unknown role "${roleId}"; ${knownRoles(views)}`);
	const data = mergeRolePatch(view.role, patch, Date.now());
	appendPluginRecord(agent.session, ROLE_RECORD, data);
	roster.refresh();
	const updated = describeRoles(ctx, deps.config, roster).find((candidate) => candidate.roleId === roleId);
	if (updated === void 0) throw new Error(`roles/update: role "${roleId}" disappeared after its definition was appended`);
	return {
		role: roleEntry(updated),
		roles: roster.roleIds().length
	};
}
/**
* Maintenance message sent to wake a cold child for compaction.
* @param roleId - role being compacted.
* @returns the prompt text.
*/
function maintenancePrompt(roleId) {
	return `Maintenance for role ${roleId}: do not start or continue any work. Reply with one short acknowledgement and stop; the parent compacts this conversation as soon as it is idle.`;
}
/**
* Compact one role's child on the caller's decision, between assignments.
*
* A resident idle child is compacted directly. A cold child is refused unless
* `resume` is set, and then woken for one maintenance turn: on hosts that
* release a child between turns, that idle edge is the only moment a live Agent
* exists. The acknowledgement that wake produces is not a result.
*
* @param ctx - plugin context carrying `subagents`, `agents`, and the optional compaction services.
* @param deps - configuration and rosters.
* @param agent - owning parent agent.
* @param roleId - role whose child is compacted.
* @param options - entrance name, wake permission, and cancellation.
* @returns what was compacted and the usage after it.
*/
async function compactRole(ctx, deps, agent, roleId, options) {
	const { resume, signal, source } = options;
	const roster = deps.roster.stateOf(agent.session);
	const views = describeRoles(ctx, deps.config, roster);
	const view = views.find((candidate) => candidate.roleId === roleId);
	if (view === void 0) throw new ToolInputError(source, `unknown role "${roleId}"; ${views.length === 0 ? "no roles are defined in this session" : `known roles: ${views.map((candidate) => candidate.roleId).join(", ")}`}`);
	if (view.slot === void 0) throw new ToolInputError(source, `role "${roleId}" has no child yet; assign work with role_dispatch first, then compact between its assignments`);
	const childId = SessionId(view.slot.childId);
	const childKey = String(childId);
	if (view.resident !== void 0 && view.running) throw new Error(`${source}: role "${roleId}" is still running its current assignment; compaction happens between assignments, not in the middle of one`);
	let wokeChild = false;
	let result;
	let compactedAgent;
	if (view.resident !== void 0) {
		const engine = compactionFor(ctx, view.resident);
		if (engine === void 0) throw new Error(noCompactionBackendMessage(roleId));
		try {
			result = await engine.compactNow(view.resident, signal);
		} catch (error) {
			throw isIdleClaimFailure(error) ? idleEdgeLostError(source, roleId, childKey, error) : new IdleEdgeCompactionError(source, roleId, childKey, error);
		}
		compactedAgent = view.resident;
	} else {
		if (!resume) throw new ToolInputError(source, `role "${roleId}" is cold: child ${childId} has no live agent, and compaction needs one. Either assign work with role_dispatch, or ask for the wake explicitly (that costs one summary request plus one acknowledgement turn)`);
		wokeChild = true;
		roster.beginMaintenance(roleId);
		try {
			const cancelled = new AbortController();
			const edge = compactOnIdleEdge({
				source,
				roleId,
				childId: childKey,
				timeoutMs: deps.config.wakeTimeoutMs,
				signal: AbortSignal.any([signal, cancelled.signal]),
				watch: (handler) => ctx.on("agent/status", (payload) => {
					handler({
						agent: payload.agent,
						agentId: String(payload.agent.id),
						status: payload.status
					});
				}),
				compact: (idleAgent) => {
					const engine = compactionFor(ctx, idleAgent);
					if (engine === void 0) throw new Error(noCompactionBackendMessage(roleId));
					return engine.compactNow(idleAgent, signal);
				}
			});
			try {
				await ctx.subagents.sendMessage(agent, childId, textContent(maintenancePrompt(roleId)), { signal });
			} catch (error) {
				const reason = error instanceof Error ? error.message : String(error);
				cancelled.abort(new Error(reason));
				edge.catch(() => {});
				throw new Error(`${source}: could not wake child ${childId} of role "${roleId}" for compaction: ${reason}`);
			}
			const outcome = await edge;
			result = outcome.result;
			compactedAgent = outcome.agent;
		} finally {
			roster.endMaintenance(roleId);
		}
	}
	const measured = await refreshMeasurement(ctx, roster, roleId, childId, compactedAgent, signal);
	const after = resolveUsage(view.role, deps.config, measured ?? roster.measurementOf(roleId));
	const numbers = after.budgetTokens === void 0 ? "" : ` Context ${formatOccupancy(after)}.`;
	return {
		summary: result === null ? `Nothing to compact for role "${roleId}" (child ${childId}).${numbers}` : `${wokeChild ? `Woke child ${childId} and compacted` : "Compacted"} role "${roleId}".${numbers}`,
		roleId,
		childId: String(childId),
		compacted: result !== null,
		wokeChild,
		...after.band === "unknown" ? {} : { band: after.band },
		...after.estimatedTokens === void 0 ? {} : { estimatedTokens: after.estimatedTokens },
		...after.contextWindow === void 0 ? {} : { contextWindow: after.contextWindow },
		...after.budgetTokens === void 0 ? {} : { budgetTokens: after.budgetTokens }
	};
}
/**
* Render the removal summary, naming what happened to the child and what was kept.
* @param outcome - what the removal observed.
* @returns the model-facing summary.
*/
function deleteSummary(outcome) {
	const { roleId, childId, requestedStop, resident, stopped, released, stopNote } = outcome;
	if (!requestedStop) return `Removed role "${roleId}".${childId === void 0 ? "" : ` Its child session ${childId} was not stopped and its history is kept.`}`;
	if (childId === void 0) return `Removed role "${roleId}". It had no child to stop.`;
	if (!resident) return `Removed role "${roleId}". Its child ${childId} was cold, so nothing was interrupted; its history is kept.`;
	if (!stopped) return `Removed role "${roleId}". Its child ${childId} is kept, and its current work was not stopped.${stopNote}`;
	if (released) return `Removed role "${roleId}". Interrupted and released its child ${childId}; the child session is kept.`;
	return `Removed role "${roleId}". Interrupted its child ${childId}; this host cannot release one child alone, so it stays resident, and the child session is kept.`;
}
/**
* Forget one role: append its tombstone and release its binding.
*
* The child session is never deleted, and a running child keeps working unless
* the caller asks to stop it.
*
* @param ctx - plugin context carrying `agents` and `subagents`.
* @param deps - configuration and rosters.
* @param agent - owning parent agent.
* @param roleId - role to forget.
* @param stop - interrupt the child and release its live activation first.
* @returns the model-facing result.
* @throws {ToolInputError} when the session defines no such role.
*/
async function removeRole(ctx, deps, agent, roleId, stop) {
	const roster = deps.roster.stateOf(agent.session);
	const views = describeRoles(ctx, deps.config, roster);
	const view = views.find((candidate) => candidate.roleId === roleId);
	if (view === void 0) throw new ToolInputError("role_delete", `unknown role "${roleId}"; ${knownRoles(views)}`);
	let stopped = false;
	let released = false;
	let stopNote = "";
	const childId = view.slot === void 0 ? void 0 : SessionId(view.slot.childId);
	if (stop && childId !== void 0 && view.resident !== void 0) try {
		ctx.subagents.interrupt(childId, {
			kind: "ancestor",
			agent
		});
		stopped = true;
		const drain = hostDrainChildren(ctx.subagents);
		if (drain !== void 0) {
			await drain.call(ctx.subagents, agent, [childId]);
			released = true;
		}
	} catch (error) {
		stopNote = ` Stopping its child failed: ${error instanceof Error ? error.message : String(error)}.`;
	}
	appendPluginRecord(agent.session, REMOVED_RECORD, {
		roleId,
		removedAt: Date.now()
	});
	roster.refresh();
	roster.forget(roleId);
	return {
		summary: deleteSummary({
			roleId,
			childId,
			requestedStop: stop,
			resident: view.resident !== void 0,
			stopped,
			released,
			stopNote
		}),
		roleId,
		removed: true,
		stopped,
		released,
		roles: roster.roleIds().length,
		...childId === void 0 ? {} : { childId }
	};
}
// src/role-options.ts
/**
* Read the preset roster.
*
* A shipped preset publishes no name; leaving it out here is deliberate, because
* the names of the built-ins are copy the client half owns and translates. A
* preset whose activation failed keeps `broken` so the panel can list it and
* refuse to select it rather than hiding the reason.
*
* @param ctx - plugin context carrying the optional `agentPresets` service.
* @returns the roster, or `undefined` when this deployment serves none it can read.
*/
async function describePresets(ctx) {
	const presets = ctx.get("agentPresets");
	if (presets === void 0) return void 0;
	let roster;
	try {
		roster = await presets.remoteExportList();
	} catch {
		return;
	}
	const rows = [];
	for (const row of roster.presets) rows.push({
		id: row.id,
		isDefault: row.isDefault === true,
		...row.name === void 0 ? {} : { name: row.name },
		...row.description === void 0 ? {} : { description: row.description },
		...row.broken === void 0 ? {} : { broken: row.broken }
	});
	return rows.length === 0 ? void 0 : rows;
}
/**
* Read the model catalogue, grouped by provider.
*
* Only providers with a registered adapter can advertise models — the runtime's
* `listModels` resolves an adapter — so a provider that is declared in settings
* but currently dormant contributes nothing here. That is the same restriction
* the host's own subagent settings work under, and the panel's text control
* remains available for a route the catalogue does not carry.
*
* @param ctx - plugin context carrying the optional `llm` service.
* @returns the groups, or `undefined` when this deployment advertises none.
*/
async function describeModels(ctx) {
	const llm = ctx.get("llm");
	if (llm === void 0) return void 0;
	const names = new Map(llm.listConfigurableProviders().map((entry) => [entry.provider, entry.displayName]));
	const groups = [];
	for (const provider of llm.listProviders()) {
		let models;
		try {
			models = (await llm.listModels(provider.id)).map((model) => ({
				id: model.id,
				name: model.name
			}));
		} catch {
			continue;
		}
		if (models.length === 0) continue;
		groups.push({
			provider: provider.id,
			providerName: names.get(provider.id) ?? provider.name,
			models
		});
	}
	return groups.length === 0 ? void 0 : groups;
}
/**
* Read every catalogue this deployment serves.
* @param ctx - plugin context; both services are optional.
* @returns whichever catalogues are available, possibly neither.
*/
async function describeRoleOptions(ctx) {
	const [presets, models] = await Promise.all([describePresets(ctx), describeModels(ctx)]);
	return {
		...presets === void 0 ? {} : { presets },
		...models === void 0 ? {} : { models }
	};
}
// src/routes.ts
/** Path the role panel reads and writes through. */
const ROLES_PATH = "/dsh-enhanced-subagent/roles";
/**
* Path the role panel reads the host's catalogues from.
*
* Registered as its own prefix, never as `${ROLES_PATH}/options`: every path
* below {@link ROLES_PATH} is parsed as a write action.
*/
const OPTIONS_PATH = "/dsh-enhanced-subagent/options";
/** Write actions the route accepts below {@link ROLES_PATH}. */
const ROLE_ACTIONS = [
	"update",
	"compact",
	"delete"
];
/** Fields each write action accepts beyond `session` and `roleId`. */
const ACTION_FIELDS = {
	update: [
		"session",
		"roleId",
		"patch"
	],
	compact: [
		"session",
		"roleId",
		"resume"
	],
	delete: [
		"session",
		"roleId",
		"stop"
	]
};
/**
* A refusal that carries the status the route answers with.
*
* Route-level failures are decided next to their rule (unknown action, unknown
* session) rather than translated back out of a message.
*/
var RouteError = class extends Error {
	/** HTTP status the route answers with. */
	status;
	/**
	* @param status - HTTP status the route answers with.
	* @param message - client-facing explanation naming the offending field or action.
	*/
	constructor(status, message) {
		super(message);
		this.name = "RouteError";
		this.status = status;
	}
};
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
function readRouteRequest(method, target, body) {
	const url = new URL(target, "http://localhost");
	const pathname = url.pathname;
	if (pathname === "/dsh-enhanced-subagent/options") {
		if (method !== "GET") throw new RouteError(405, `${method} ${OPTIONS_PATH} is not supported; use GET`);
		const session = url.searchParams.get("session");
		if (session === null || session === "") throw new RouteError(400, `"session" query parameter is required, for example ${OPTIONS_PATH}?session=<id>`);
		return {
			kind: "options",
			session
		};
	}
	if (pathname === "/dsh-enhanced-subagent/roles") {
		if (method !== "GET") throw new RouteError(405, `${method} ${ROLES_PATH} is not supported; use GET`);
		const session = url.searchParams.get("session");
		if (session === null || session === "") throw new RouteError(400, `"session" query parameter is required, for example ${ROLES_PATH}?session=<id>`);
		return {
			kind: "list",
			session
		};
	}
	if (!pathname.startsWith(`/dsh-enhanced-subagent/roles/`)) throw new RouteError(404, `unknown route ${JSON.stringify(pathname)}; use ${ROLES_PATH}, one of its actions, or ${OPTIONS_PATH}`);
	if (method !== "POST") throw new RouteError(405, `${method} is not supported; use POST with a JSON body`);
	const action = pathname.slice(29);
	if (!ROLE_ACTIONS.includes(action)) throw new RouteError(404, `unknown action ${JSON.stringify(action)}; accepted actions are ${ROLE_ACTIONS.join(", ")}`);
	return readActionRequest(action, body);
}
/**
* Read one write action's body.
* @param action - action named by the path.
* @param body - request body text.
* @returns the parsed request.
* @throws {RouteError} when the body is not a JSON object.
* @throws {ToolInputError} naming the field that is unknown, mistyped, or out of range.
*/
function readActionRequest(action, body) {
	const source = `roles/${action}`;
	const input = readBodyObject(source, body);
	rejectUnknownKeys(source, input, ACTION_FIELDS[action]);
	const session = requireString(source, input, "session");
	const roleId = requireString(source, input, "roleId");
	switch (action) {
		case "update":
			if (input.patch === void 0 || input.patch === null) throw new ToolInputError(source, "\"patch\" must be a JSON object");
			return {
				kind: "update",
				session,
				roleId,
				patch: readRolePatch(source, input.patch)
			};
		case "compact": return {
			kind: "compact",
			session,
			roleId,
			resume: optionalBoolean(source, input, "resume") === true
		};
		case "delete": return {
			kind: "delete",
			session,
			roleId,
			stop: optionalBoolean(source, input, "stop") === true
		};
	}
}
/**
* Read one JSON body into an object.
* @param source - route label for diagnostics.
* @param body - request body text.
* @returns the body object.
* @throws {RouteError} when the body is absent, not JSON, or not an object.
*/
function readBodyObject(source, body) {
	if (body.trim() === "") throw new RouteError(400, `${source}: a JSON object body is required`);
	let parsed;
	try {
		parsed = JSON.parse(body);
	} catch {
		throw new RouteError(400, `${source}: body must be JSON`);
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new RouteError(400, `${source}: body must be a JSON object`);
	return readObject(source, parsed);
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
function liveAgent(ctx, session) {
	const agent = ctx.agents.get(SessionId(session));
	if (agent === void 0) throw new RouteError(404, `session ${JSON.stringify(session)} is not a live agent; the role panel can only read a running session`);
	return agent;
}
/**
* Refuse a write that names a role the session does not define.
* @param ctx - plugin context.
* @param deps - configuration and rosters.
* @param roster - refreshed roster of the named session.
* @param roleId - role the request names.
* @throws {RouteError} with status 404 when the session has no such role.
*/
function requireRole(ctx, deps, roster, roleId) {
	const views = describeRoles(ctx, deps.config, roster);
	if (views.some((view) => view.roleId === roleId)) return;
	throw new RouteError(404, `unknown role ${JSON.stringify(roleId)}; ${knownRoles(views)}`);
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
async function runRouteRequest(ctx, deps, request, signal) {
	if (request.kind === "options") return {
		session: request.session,
		...await describeRoleOptions(ctx)
	};
	const agent = liveAgent(ctx, request.session);
	const roster = deps.roster.stateOf(agent.session);
	switch (request.kind) {
		case "list": {
			const views = await describeRolesMeasured(ctx, deps.config, roster, void 0, signal);
			return {
				session: request.session,
				roles: views.map(roleEntry)
			};
		}
		case "update":
			requireRole(ctx, deps, roster, request.roleId);
			return {
				ok: true,
				...updateRole(ctx, deps, agent, request.roleId, request.patch)
			};
		case "compact":
			requireRole(ctx, deps, roster, request.roleId);
			return {
				ok: true,
				...await compactRole(ctx, deps, agent, request.roleId, {
					resume: request.resume,
					signal,
					source: "roles/compact"
				})
			};
		case "delete":
			requireRole(ctx, deps, roster, request.roleId);
			return {
				ok: true,
				...await removeRole(ctx, deps, agent, request.roleId, request.stop)
			};
		default: throw new RouteError(404, `unhandled role request ${JSON.stringify(request)}`);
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
function registerRoleRoutes(ctx, deps) {
	ctx.inject(["webServer", "connection"], (scoped) => {
		scoped.effect(() => {
			const routes = [ROLES_PATH, OPTIONS_PATH].map((path) => scoped.webServer.register({
				kind: "prefix",
				path,
				handler: (request, response) => handleRequest(scoped, deps, request, response)
			}));
			return () => {
				for (const dispose of routes) dispose();
			};
		}, "dsh-enhanced-subagent: role routes");
	});
}
/**
* Serve one HTTP request.
* @param ctx - plugin context carrying `webServer` and `connection`.
* @param deps - configuration and rosters.
* @param request - the request.
* @param response - the response this handler owns.
*/
async function handleRequest(ctx, deps, request, response) {
	const rejection = ctx.connection.requestRejection(request);
	if (rejection !== void 0) {
		response.writeHead(rejection, { "Content-Type": "text/plain" });
		response.end(rejection === 401 ? "Unauthorized" : "Forbidden");
		return;
	}
	const controller = new AbortController();
	response.on("close", () => controller.abort(/* @__PURE__ */ new Error("the role panel closed the request")));
	try {
		const body = request.method === "POST" ? await readBody(request) : "";
		respond(response, 200, await runRouteRequest(ctx, deps, readRouteRequest(request.method ?? "GET", request.url ?? "/", body), controller.signal));
	} catch (error) {
		const failure = refusal(error);
		respond(response, failure.status, {
			ok: false,
			error: failure.message
		});
	}
}
/**
* Read one request body as text.
* @param request - the request carrying it.
* @returns the body, empty when there is none.
*/
async function readBody(request) {
	const chunks = [];
	for await (const chunk of request) chunks.push(chunk);
	return Buffer.concat(chunks).toString("utf8");
}
/**
* Map a thrown value onto the status and message the panel reads.
* @param error - what the action or the parser threw.
* @returns the refusal.
*/
function refusal(error) {
	if (error instanceof RouteError) return {
		status: error.status,
		message: error.message
	};
	if (error instanceof ToolInputError) return {
		status: 400,
		message: error.message
	};
	return {
		status: 409,
		message: error instanceof Error ? error.message : String(error)
	};
}
/**
* Write one JSON response.
* @param response - the response to write.
* @param status - HTTP status.
* @param body - JSON-serializable body.
*/
function respond(response, status, body) {
	response.writeHead(status, {
		"Content-Type": "application/json",
		"Cache-Control": "no-store"
	});
	response.end(JSON.stringify(body));
}
// src/settings.ts
/**
* Declare the page policy for this plugin's configuration form.
* @param ctx - plugin context.
*/
function installSettingsPolicy(ctx) {
	ctx.inject(["settings"], (child) => {
		child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), "dsh-enhanced-subagent: settings page policy");
	});
}
// src/tools/definition.ts
/**
* Read the model-facing summary out of a tool's canonical value.
* @param value - canonical result value.
* @returns its `summary`, or a neutral fallback.
*/
function summaryOf(value) {
	if (typeof value === "object" && value !== null && !Array.isArray(value)) {
		const summary = value.summary;
		if (typeof summary === "string") return summary;
	}
	return "done";
}
/**
* Complete one tool definition with the shared output declaration.
* @param definition - schema and execution of one tool.
* @returns the registrable definition.
*/
function toolDefinition(definition) {
	return {
		...definition,
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render: (_args, value) => [{
				type: "text",
				text: summaryOf(value)
			}]
		}
	};
}
// src/activation.ts
/**
* Build one activation spec readable by both host generations.
* @param request - task fields of one activation.
* @returns the spec to hand to `ctx.subagents.startActivation`.
*/
function activationSpec(request) {
	const task = {
		prompt: request.prompt,
		parent: request.parent,
		...request.cwd === void 0 ? {} : { cwd: request.cwd },
		...request.agentPreset === void 0 ? {} : { agentPreset: request.agentPreset },
		...request.agentOptions === void 0 ? {} : { agentOptions: request.agentOptions },
		...request.maxDepth === void 0 ? {} : { maxDepth: request.maxDepth }
	};
	return {
		provider: request.provider,
		label: request.label,
		signal: request.signal,
		delivery: "parent",
		...task,
		request: task
	};
}
/**
* Start one child and return its activation.
* @param ctx - plugin context with the `subagents` service.
* @param request - task fields of one activation.
* @returns the published activation.
*/
async function startChild(ctx, request) {
	return ctx.subagents.startActivation(activationSpec(request));
}
// src/tools/dispatch.ts
/** Parameter names of `role_dispatch`. */
const DISPATCH_PARAMS = [
	"role",
	"task",
	"force",
	"restart",
	"compact"
];
/**
* Build the model override for one stored route.
* @param model - stored `provider/model` reference, when the role has one.
* @returns an `agentOptions` fragment, or an empty object.
*/
function routeOptions(model) {
	if (model === void 0) return {};
	const route = splitRoute(model);
	if (route === void 0) return {};
	return { agentOptions: {
		...route.provider === void 0 ? {} : { provider: route.provider },
		model: route.model
	} };
}
/**
* Register `role_dispatch`.
* @param ctx - plugin context with `tools`, `subagents`, `agents`, and the optional `compaction`.
* @param deps - configuration and rosters.
* @returns the disposers, for the caller's `ctx.effect`.
*/
function registerDispatchTools(ctx, deps) {
	const dispatch = toolDefinition({
		name: "role_dispatch",
		timeoutMs: deps.config.wakeTimeoutMs + 6e4,
		description: "Assign work to a role. The first assignment starts the role's child; later assignments continue the same conversation, and the role card is repeated every time. Returns before the child finishes; its result arrives as a completion notice. An over-budget role is refused unless \"force\" is true. Pass \"compact\": true when this assignment shares little with the previous one while the role's own accumulation is still worth keeping: the child's history is condensed before it sees the task. That costs one summary request, discards the child's prompt cache, and delays this call until it finishes.",
		parameters: {
			type: "object",
			additionalProperties: false,
			required: ["role", "task"],
			properties: {
				role: {
					type: "string",
					description: "Role id created by role_create."
				},
				task: {
					type: "string",
					description: "The assignment, appended under the role card."
				},
				force: {
					type: "boolean",
					description: "Dispatch even though the role is over budget."
				},
				restart: {
					type: "boolean",
					description: "Start a fresh child and bind the role to it, keeping the old one."
				},
				compact: {
					type: "boolean",
					description: "Condense the child's existing history before it sees this task. Use it when this task shares little with the previous one but the role's accumulated context is still worth keeping; work with nothing worth keeping belongs to subagent_once, which costs no summary."
				}
			}
		},
		execute: async (args, exec) => {
			const agent = exec.agent;
			if (agent === void 0) throw new Error("role_dispatch requires an owning agent session");
			const input = readObject("role_dispatch", args);
			rejectUnknownKeys("role_dispatch", input, DISPATCH_PARAMS);
			const roleId = requireString("role_dispatch", input, "role");
			const task = requireString("role_dispatch", input, "task");
			const force = optionalBoolean("role_dispatch", input, "force") === true;
			const restart = optionalBoolean("role_dispatch", input, "restart") === true;
			const compact = optionalBoolean("role_dispatch", input, "compact") === true;
			const roster = deps.roster.stateOf(agent.session);
			const views = describeRoles(ctx, deps.config, roster);
			const view = views.find((candidate) => candidate.roleId === roleId);
			if (view === void 0) throw new ToolInputError("role_dispatch", `unknown role "${roleId}"; ${views.length === 0 ? "no roles are defined in this session" : `known roles: ${views.map((candidate) => candidate.roleId).join(", ")}`}`);
			const existing = restart ? void 0 : view.slot;
			if (compact && restart) throw new ToolInputError("role_dispatch", "restart starts a fresh child, so there is no history to compact; drop compact, or omit restart to compact the existing child");
			let compaction;
			if (compact && existing !== void 0) try {
				compaction = await compactRole(ctx, deps, agent, roleId, {
					resume: true,
					signal: exec.signal,
					source: "role_dispatch"
				});
			} catch (error) {
				const reason = error instanceof Error ? error.message : String(error);
				throw new Error(`${reason} The task was not sent.`, { cause: error });
			}
			let measurement = roster.measurementOf(roleId);
			if (existing !== void 0) measurement = await refreshMeasurement(ctx, roster, roleId, SessionId(existing.childId), view.resident, exec.signal) ?? measurement;
			const usage = resolveUsage(view.role, deps.config, measurement);
			if (existing !== void 0 && usage.band === "over" && !force) {
				const numbers = usage.budgetTokens === void 0 ? "" : ` (${formatOccupancy(usage)})`;
				throw new ToolInputError("role_dispatch", compaction === void 0 ? `role "${roleId}" is over budget${numbers}; pass compact: true to condense its history first, or force: true to assign anyway` : `role "${roleId}" is still over budget${numbers} after compacting its history; pass force: true to assign anyway`);
			}
			const content = textContent(renderRoleCard(view.role, task));
			let childId;
			let kind;
			if (existing !== void 0) {
				childId = SessionId(existing.childId);
				try {
					await ctx.subagents.sendMessage(agent, childId, content, { signal: exec.signal });
				} catch (error) {
					const reason = error instanceof Error ? error.message : String(error);
					throw new Error(`role_dispatch could not reach the child of role "${roleId}" (${childId}): ${reason}. Pass restart: true to start a fresh child for this role`);
				}
				kind = "reused";
			} else {
				childId = (await startChild(ctx, {
					provider: deps.config.provider,
					label: `role:${roleId}`,
					prompt: content,
					parent: agent,
					signal: exec.signal,
					...routeOptions(view.role.model),
					...view.role.preset === void 0 ? {} : { agentPreset: view.role.preset },
					...view.role.maxDepth === void 0 ? {} : { maxDepth: view.role.maxDepth }
				})).childId;
				kind = "started";
			}
			const now = Date.now();
			const record = {
				roleId,
				childId: String(childId),
				assigned: (roster.slot(roleId)?.assigned ?? 0) + 1,
				createdAt: roster.slot(roleId)?.createdAt ?? now,
				updatedAt: now
			};
			appendPluginRecord(agent.session, SLOT_RECORD, record);
			roster.refresh();
			roster.noteDispatch(roleId);
			const summary = kind === "started" ? `Started role "${roleId}" in child ${childId}. Its result arrives as a completion notice.` : `Reused role "${roleId}" (child ${childId}). Its result arrives as a completion notice.`;
			return {
				summary: compaction === void 0 ? summary : `${compaction.summary} ${summary}`,
				kind,
				roleId,
				childId: String(childId),
				assigned: record.assigned,
				...compaction === void 0 ? {} : { compacted: compaction.compacted },
				...usage.band === "unknown" ? {} : { band: usage.band }
			};
		}
	});
	return [ctx.effect(() => ctx.tools.register(dispatch))];
}
// src/tools/once.ts
/** Parameter names of `subagent_once`. */
const ONCE_PARAMS = [
	"description",
	"prompt",
	"cwd"
];
/**
* Register `subagent_once`.
* @param ctx - plugin context with `tools` and `subagents`.
* @param deps - configuration.
* @returns the disposer, for the caller's `ctx.effect`.
*/
function registerOnceTool(ctx, deps) {
	const once = toolDefinition({
		name: "subagent_once",
		description: "Start a one-shot subagent for work that does not belong to a role. It runs independently, its result arrives as a completion notice, and it cannot be assigned a second task.",
		parameters: {
			type: "object",
			additionalProperties: false,
			required: ["description", "prompt"],
			properties: {
				description: {
					type: "string",
					description: "Short label for this delegation."
				},
				prompt: {
					type: "string",
					description: "The complete task for the child."
				},
				cwd: {
					type: "string",
					description: "Optional child working directory; relative paths resolve from here."
				}
			}
		},
		execute: async (args, exec) => {
			const agent = exec.agent;
			if (agent === void 0) throw new Error("subagent_once requires an owning agent session");
			const input = readObject("subagent_once", args);
			rejectUnknownKeys("subagent_once", input, ONCE_PARAMS);
			const description = requireString("subagent_once", input, "description");
			const prompt = requireString("subagent_once", input, "prompt");
			const cwd = optionalString("subagent_once", input, "cwd");
			const started = await startChild(ctx, {
				provider: deps.config.provider,
				label: description,
				prompt: textContent(prompt),
				parent: agent,
				signal: exec.signal,
				...cwd === void 0 ? {} : { cwd }
			});
			return {
				summary: `Started one-shot subagent ${started.childId}. Its result arrives as a completion notice.`,
				childId: String(started.childId)
			};
		}
	});
	return [ctx.effect(() => ctx.tools.register(once))];
}
// src/tools/roles.ts
/** Parameter names of `role_list`. */
const LIST_PARAMS = ["role"];
/** Parameter names of `role_delete`. */
const DELETE_PARAMS = ["role", "stop"];
/**
* Render one line of the human-readable role list.
* @param view - described role.
* @returns one line without a trailing newline.
*/
function roleLine(view) {
	const head = `role ${view.roleId} — ${view.role.description}`;
	if (view.slot === void 0) return `${head} (no child yet)`;
	const state = view.resident === void 0 ? "cold" : view.running ? "running" : "resident, idle";
	const usage = view.usage.band === "unknown" ? "no measurement" : view.usage.band === "over" ? `${formatOccupancy(view.usage)}, over budget` : `${formatOccupancy(view.usage)}, ${view.usage.band}`;
	return `${head} (child ${view.slot.childId}, ${state}, ${usage})`;
}
/**
* Register `role_create`, `role_list`, and `role_delete`.
* @param ctx - plugin context with `tools`, `subagents`, and `agents`.
* @param deps - configuration and rosters.
* @returns the disposers, for the caller's `ctx.effect`.
*/
function registerRoleTools(ctx, deps) {
	const create = toolDefinition({
		name: "role_create",
		description: "Create or update a reusable subagent role, addressed by name on every later assignment. An update keeps the role's existing child. Use one role per kind of recurring work; role_dispatch starts the child and can compact its history first, role_list reports its budget, role_delete forgets it.",
		parameters: {
			type: "object",
			additionalProperties: false,
			required: ["id", "description"],
			properties: {
				id: {
					type: "string",
					description: "Role id: 1-32 lower-case letters, digits, or hyphens starting with a letter, not \"lead\"."
				},
				description: {
					type: "string",
					description: "One line saying what this role is for."
				},
				persona: {
					type: "string",
					description: "Optional persona repeated in every role card sent to the child."
				},
				model: {
					type: "string",
					description: "Optional child route: \"provider/model\" or a bare model id that keeps the parent provider."
				},
				preset: {
					type: "string",
					description: "Optional agent preset id for the child."
				},
				budget_tokens: {
					type: "integer",
					description: "Optional absolute context budget in tokens."
				},
				budget_ratio: {
					type: "number",
					description: "Optional budget share of the routed context window; below 0.8 so this plugin acts before the compaction engine."
				},
				max_depth: {
					type: "integer",
					description: "Optional absolute delegation-depth cap for the child."
				}
			}
		},
		execute: (args, exec) => {
			const agent = exec.agent;
			if (agent === void 0) throw new Error("role_create requires an owning agent session");
			return Promise.resolve(saveRole(deps, agent, args));
		}
	});
	const list = toolDefinition({
		name: "role_list",
		description: "List this session's roles with their child, measured usage, and budget band. Pass \"role\" for one role with a freshly read measurement.",
		parameters: {
			type: "object",
			additionalProperties: false,
			properties: { role: {
				type: "string",
				description: "Optional role id to report in full."
			} }
		},
		execute: async (args, exec) => {
			const agent = exec.agent;
			if (agent === void 0) throw new Error("role_list requires an owning agent session");
			const input = readObject("role_list", args);
			rejectUnknownKeys("role_list", input, LIST_PARAMS);
			const roleId = optionalString("role_list", input, "role");
			const roster = deps.roster.stateOf(agent.session);
			const views = describeRoles(ctx, deps.config, roster);
			if (roleId !== void 0 && !views.some((view) => view.roleId === roleId)) throw new ToolInputError("role_list", `unknown role "${roleId}"; ${knownRoles(views)}`);
			const reported = await describeRolesMeasured(ctx, deps.config, roster, roleId === void 0 ? void 0 : [roleId], exec.signal);
			const entries = reported.map(roleEntry);
			const lines = reported.map(roleLine);
			const summary = lines.length === 0 ? "No roles are defined in this session." : lines.join("\n");
			const single = roleId === void 0 ? void 0 : entries[0];
			return {
				summary,
				roles: entries,
				...single === void 0 ? {} : { role: single }
			};
		}
	});
	const remove = toolDefinition({
		name: "role_delete",
		description: "Forget a role. The child session is kept (its history stays available to the workspace), and a running child keeps working unless \"stop\" is true.",
		parameters: {
			type: "object",
			additionalProperties: false,
			required: ["role"],
			properties: {
				role: {
					type: "string",
					description: "Role id to forget."
				},
				stop: {
					type: "boolean",
					description: "Interrupt the child and release its live activation first."
				}
			}
		},
		execute: async (args, exec) => {
			const agent = exec.agent;
			if (agent === void 0) throw new Error("role_delete requires an owning agent session");
			const input = readObject("role_delete", args);
			rejectUnknownKeys("role_delete", input, DELETE_PARAMS);
			return removeRole(ctx, deps, agent, requireString("role_delete", input, "role"), optionalBoolean("role_delete", input, "stop") === true);
		}
	});
	return [
		ctx.effect(() => ctx.tools.register(create)),
		ctx.effect(() => ctx.tools.register(list)),
		ctx.effect(() => ctx.tools.register(remove))
	];
}
// src/index.ts
/** Cordis plugin name; matches the row id in `cordis.patch.yml`. */
const name = "enhanced-subagent";
/**
* Services this plugin cannot work without.
*
* `tokenMeter`, `sessionQuery`, and `compaction` are deliberately absent: the
* first two are optional measurement sources, and a deployment without a
* compaction backend still gets every other tool, with `role_dispatch`'s
* `compact` parameter reporting the missing service instead of guessing. `webServer` and `connection` are
* absent too: the panel routes are registered through `ctx.inject` where both
* exist, so a headless composition keeps every tool and loses only the panel.
* `settings` is absent for the same reason: the page policy says this plugin
* ships its own page, and a composition with no settings service has no page to
* say it for.
*/
const inject = [
	"tools",
	"systemPrompt",
	"agents",
	"subagents"
];
/**
* Install the plugin.
* @param ctx - plugin context.
* @param config - raw `cordis.yml` config; validated here, never defaulted silently.
* @throws {import('./config.ts').ConfigError} when the config has an unknown key or an out-of-range value.
*/
function apply(ctx, config) {
	const resolved = resolveConfig(config);
	const roster = new RosterStore();
	const deps = {
		config: resolved,
		roster
	};
	registerPrompt(ctx, deps);
	registerGuard(ctx, deps);
	trackResults(ctx, roster);
	registerRoleTools(ctx, deps);
	registerDispatchTools(ctx, deps);
	registerOnceTool(ctx, deps);
	registerRoleRoutes(ctx, deps);
	installSettingsPolicy(ctx);
}
export { Config, apply, inject, name };

//# sourceMappingURL=index.js.map