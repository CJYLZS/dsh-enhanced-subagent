window.__ModuleLoader__.load({
	id: "dsh-enhanced-subagent",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		// src/budget.ts
		/**
		* Render a token count the way every surface reports it: whole thousands above
		* one thousand, exact below.
		* @param tokens - token count.
		* @returns the short form, e.g. `241k` or `900`.
		*/
		function formatTokens$1(tokens) {
			if (tokens < 1e3) return String(Math.round(tokens));
			if (tokens < 1e6) return `${Math.round(tokens / 1e3)}k`;
			return `${(tokens / 1e6).toFixed(1)}M`;
		}
		/**
		* Band → presentation.
		*
		* The band names are the vocabulary `role_list` and the runtime notice use, so
		* the panel never invents a second word for the same state. The colours go from
		* quiet (muted) through watch (soft warning) to over (error); `unknown` borrows
		* the muted ink because it is the absence of a reading, not a good one.
		*/
		const BAND_TONES = {
			quiet: {
				color: "var(--dsw-alias-label-tertiary)",
				labelKey: "bandQuiet"
			},
			watch: {
				color: "var(--dsw-alias-state-warn-secondary)",
				labelKey: "bandWatch"
			},
			approaching: {
				color: "var(--dsw-alias-state-warn-primary)",
				labelKey: "bandApproaching"
			},
			over: {
				color: "var(--dsw-alias-state-error-primary)",
				labelKey: "bandOver"
			},
			unknown: {
				color: "var(--dsw-alias-label-tertiary)",
				labelKey: "bandUnknown"
			}
		};
		/** Ascending severity; the chip reports the maximum over a session's roles. */
		const BAND_SEVERITY = {
			unknown: 0,
			quiet: 1,
			watch: 2,
			approaching: 3,
			over: 4
		};
		/** Status → copy key. */
		const STATUS_KEYS = {
			running: "statusRunning",
			idle: "statusIdle",
			cold: "statusCold"
		};
		/** The status copy key for one status. */
		function statusLabelKey(status) {
			return STATUS_KEYS[status];
		}
		/** The band's colour and name. */
		function bandTone(band) {
			return BAND_TONES[band];
		}
		/** One role's band, as the host classified it. */
		function bandOf(role) {
			return role.usage.band;
		}
		/** What the role is doing: inside a turn, resident and waiting, or without a live child. */
		function statusOf(role) {
			if (role.slot === null) return "cold";
			if (role.slot.running) return "running";
			return role.slot.resident ? "idle" : "cold";
		}
		/** Results this role's child has returned in this process. */
		function resultsOf(role) {
			return role.slot === null ? 0 : role.slot.results;
		}
		/**
		* The worst band among a set of roles.
		* @param roles - roles of one session.
		* @returns the highest severity present; `unknown` for no roles.
		*/
		function worstBand(roles) {
			let worst = "unknown";
			for (const role of roles) {
				const band = bandOf(role);
				if (BAND_SEVERITY[band] > BAND_SEVERITY[worst]) worst = band;
			}
			return worst;
		}
		/** The first eight characters of a child session id, as the panel shows it. */
		function shortId(childId) {
			return childId.slice(0, 8);
		}
		/**
		* Render a token count with the host's own formatter, guarded for wire values.
		*
		* The panel must print the very reading `role_list` and the runtime notice print
		* — whole thousands and all — or a reader comparing the two finds one
		* measurement at two scales. The guard is the only thing added here: a number
		* the route could not have meant has no reading to show.
		* @param tokens - token count.
		* @returns the short form, e.g. `241k`, `900`, or `—` for a value that is not a count.
		*/
		function formatTokens(tokens) {
			return Number.isFinite(tokens) && tokens >= 0 ? formatTokens$1(tokens) : "—";
		}
		/**
		* The share a ratio stands for, as the panel prints it.
		* @param ratio - occupancy share, when the host computed one.
		* @returns e.g. `4%`, or `>999%` past the readable bound.
		*/
		function percentOf(ratio) {
			const percent = Math.round(ratio * 100);
			if (!Number.isFinite(percent) || percent < 0) return "—";
			return percent > 999 ? `>999%` : `${percent}%`;
		}
		/**
		* One role's usage reading.
		*
		* Three readings degrade in order, and each one says what it is:
		* - estimate and budget → `18.2k/500k (4%)`
		* - estimate and a window but no budget → `18.2k/40k` (no share: the budget is
		*   what a share would be a share of)
		* - estimate alone → `18.2k`, and no reading at all → `—`.
		* @param usage - the role's resolved usage.
		* @returns the reading, never empty.
		*/
		function usageLabel(usage) {
			const estimated = usage.estimatedTokens;
			if (estimated === void 0) return "—";
			const estimate = formatTokens(estimated);
			const denominator = usage.budgetTokens ?? usage.contextWindow;
			if (denominator === void 0) return estimate;
			const pair = `${estimate}/${formatTokens(denominator)}`;
			if (usage.budgetTokens === void 0) return pair;
			return `${pair} (${percentOf(usage.ratio ?? (usage.budgetTokens > 0 ? estimated / usage.budgetTokens : 0))})`;
		}
		/** The copy key for a result count; English needs the singular, Chinese does not. */
		function resultsKey(count) {
			return count === 1 ? "roleResultsOne" : "roleResultsOther";
		}
		/** The copy key for the chip's role count. */
		function chipKey(count) {
			return count === 1 ? "chipLabelOne" : "chipLabelOther";
		}
		/** The role fields the panel edits, named as the wire reports them. */
		const ROLE_FIELDS = [
			"persona",
			"model",
			"preset",
			"budgetLimitTokens",
			"budgetRatio",
			"maxDepth"
		];
		/** Whether the role carries its own value for one field. */
		function fieldSource(role, field) {
			return role[field] === void 0 ? "inherited" : "overridden";
		}
		/** The copy key for one field's source marker. */
		function fieldSourceKey(source) {
			return source === "overridden" ? "roleFieldOverridden" : "roleFieldInherited";
		}
		/** Whether the role pins both budget forms, in which case the absolute one wins. */
		function budgetFormsClash(role) {
			return role.budgetLimitTokens !== void 0 && role.budgetRatio !== void 0;
		}
		/** Every editable field's copy, so a new field cannot arrive unlabelled. */
		const ROLE_FIELD_COPY = {
			persona: { label: "roleFieldPersona" },
			model: {
				label: "roleFieldModel",
				hint: "roleFieldModelHint"
			},
			preset: { label: "roleFieldPreset" },
			budgetLimitTokens: {
				label: "roleFieldBudgetTokens",
				hint: "roleFieldBudgetTokensHint"
			},
			budgetRatio: {
				label: "roleFieldBudgetRatio",
				hint: "roleFieldBudgetRatioHint"
			},
			maxDepth: { label: "roleFieldMaxDepth" }
		};
		/**
		* The `patch` key one field writes.
		*
		* The panel speaks the wire's field names; the patch body uses the tool's
		* names, which `readRolePatch` validates. Keeping the mapping here means the
		* component never spells a host field name itself.
		*/
		const PATCH_KEYS = {
			persona: "persona",
			model: "model",
			preset: "preset",
			budgetLimitTokens: "budget_tokens",
			budgetRatio: "budget_ratio",
			maxDepth: "max_depth"
		};
		/** The patch key for one field. */
		function patchKeyOf(field) {
			return PATCH_KEYS[field];
		}
		/**
		* The lowest and highest ratio the settings form offers, mirrored here so the
		* batch control can stop at the same bounds.
		*
		* The host's `readRolePatch` is the authority: it accepts any ratio strictly
		* between 0 and the compaction engine's 0.8 threshold. A value inside these
		* bounds that the host still refuses is reported as a refusal, not silently
		* dropped.
		*/
		const BUDGET_RATIO_MIN = .01;
		/** Highest ratio the panel's control offers; still below the engine's 0.8. */
		const BUDGET_RATIO_MAX = .79;
		/** The text one stored field shows. */
		function fieldText(role, field) {
			const value = role[field];
			return value === void 0 ? "" : String(value);
		}
		/**
		* Read what a field's text means, using the bounds the host's own reader
		* enforces (`src/role-fields.ts`): an integer budget of at least one, a ratio
		* strictly between zero and the engine threshold, and a depth cap up to 64.
		* An empty field is a clear, which the route encodes as `null`.
		* @param field - the field being edited.
		* @param text - the control's current text.
		* @returns what to write, or that the text is not a value this field accepts.
		*/
		function readFieldInput(field, text) {
			const trimmed = text.trim();
			if (trimmed === "") return { kind: "clear" };
			switch (field) {
				case "persona":
				case "model":
				case "preset": return {
					kind: "set",
					value: trimmed
				};
				case "budgetLimitTokens": {
					const value = Number(trimmed);
					return Number.isSafeInteger(value) && value >= 1 ? {
						kind: "set",
						value
					} : { kind: "invalid" };
				}
				case "budgetRatio": {
					const value = Number(trimmed);
					return Number.isFinite(value) && value > 0 && value < .8 ? {
						kind: "set",
						value
					} : { kind: "invalid" };
				}
				case "maxDepth": {
					const value = Number(trimmed);
					return Number.isSafeInteger(value) && value >= 0 && value <= 64 ? {
						kind: "set",
						value
					} : { kind: "invalid" };
				}
			}
			return { kind: "invalid" };
		}
		/** Whether the panel may offer compaction for a role. */
		function canCompact(role) {
			return role.slot !== null && !role.slot.running;
		}
		/** Whether compaction of this role has to wake a cold child first. */
		function compactWakesChild(role) {
			return statusOf(role) === "cold";
		}
		/** Whether deleting this role offers to stop a child that is running right now. */
		function deleteOffersStop(role) {
			return statusOf(role) === "running";
		}
		/** Whether a value is a plain object. */
		function isRecord(value) {
			return typeof value === "object" && value !== null && !Array.isArray(value);
		}
		/** One optional string field, refusing a present value of another type. */
		function optionalText(record, key, roleId) {
			const value = record[key];
			if (value === void 0) return void 0;
			if (typeof value !== "string") throw new Error(`role ${roleId} has a non-string ${key}`);
			return value;
		}
		/** One optional finite number field, refusing a present value of another type. */
		function optionalNumber(record, key, roleId) {
			const value = record[key];
			if (value === void 0) return void 0;
			if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`role ${roleId} has a non-numeric ${key}`);
			return value;
		}
		/** One band name, defaulting to `unknown` for a name this build does not know. */
		function readBand(value) {
			return value === "quiet" || value === "watch" || value === "approaching" || value === "over" ? value : "unknown";
		}
		/** One usage block, tolerant of a host that measures less than this build reads. */
		function readUsage(raw, roleId) {
			if (!isRecord(raw)) throw new Error(`role ${roleId} has no usage block`);
			const estimatedTokens = optionalNumber(raw, "estimatedTokens", roleId);
			const contextWindow = optionalNumber(raw, "contextWindow", roleId);
			const budgetTokens = optionalNumber(raw, "budgetTokens", roleId);
			const ratio = optionalNumber(raw, "ratio", roleId);
			return {
				band: readBand(raw.band),
				...estimatedTokens === void 0 ? {} : { estimatedTokens },
				...contextWindow === void 0 ? {} : { contextWindow },
				...budgetTokens === void 0 ? {} : { budgetTokens },
				...ratio === void 0 ? {} : { ratio }
			};
		}
		/** One child binding, or `null` when the role has no child. */
		function readSlot(raw, roleId) {
			if (raw === null || raw === void 0) return null;
			if (!isRecord(raw)) throw new Error(`role ${roleId} has a malformed slot`);
			const childId = raw.childId;
			if (typeof childId !== "string" || childId === "") throw new Error(`role ${roleId} has a slot without a childId`);
			const count = (value) => typeof value === "number" && Number.isFinite(value) ? value : 0;
			return {
				childId,
				assigned: count(raw.assigned),
				resident: raw.resident === true,
				running: raw.running === true,
				results: count(raw.results),
				returned: raw.returned === true
			};
		}
		/**
		* Read one role entry from the route's JSON.
		* @param raw - one element of the `roles` array.
		* @returns the validated entry.
		* @throws {Error} when the entry is not a role, so a broken host is visible.
		*/
		function readRoleEntry(raw) {
			if (!isRecord(raw)) throw new Error("a role entry is not a JSON object");
			const roleId = raw.roleId;
			const description = raw.description;
			if (typeof roleId !== "string" || roleId === "") throw new Error("a role entry has no roleId");
			if (typeof description !== "string") throw new Error(`role ${roleId} has no description`);
			const persona = optionalText(raw, "persona", roleId);
			const model = optionalText(raw, "model", roleId);
			const preset = optionalText(raw, "preset", roleId);
			const budgetLimitTokens = optionalNumber(raw, "budgetLimitTokens", roleId);
			const budgetRatio = optionalNumber(raw, "budgetRatio", roleId);
			const maxDepth = optionalNumber(raw, "maxDepth", roleId);
			return {
				roleId,
				description,
				...persona === void 0 ? {} : { persona },
				...model === void 0 ? {} : { model },
				...preset === void 0 ? {} : { preset },
				...budgetLimitTokens === void 0 ? {} : { budgetLimitTokens },
				...budgetRatio === void 0 ? {} : { budgetRatio },
				...maxDepth === void 0 ? {} : { maxDepth },
				slot: readSlot(raw.slot, roleId),
				usage: readUsage(raw.usage, roleId)
			};
		}
		/**
		* Read the role list route's body.
		* @param payload - the parsed response.
		* @returns every role, in definition order.
		* @throws {Error} when the body is not `{ roles: [...] }`.
		*/
		function readRoleList(payload) {
			if (!isRecord(payload) || !Array.isArray(payload.roles)) throw new Error("the role list response has no roles array");
			return payload.roles.map(readRoleEntry);
		}
		// src/client/roles-store.ts
		/**
		* One polling read of a session's roles, shared by the panel and the chip.
		*
		* The panel cannot derive a role table from the session log: occupancy is a
		* runtime measurement, and the host owns it. This store therefore reads the
		* plugin's own HTTP route — the same views `role_list` reports — and hands both
		* client surfaces one snapshot, so the chip's count and the panel's rows can
		* never disagree.
		*
		* Reading is opt-in and reference-counted: nothing polls until something
		* subscribes, the first subscriber starts one immediate read followed by a
		* 1.5s interval, and the last one to leave stops the timer. The snapshot is
		* kept afterwards, because `getSnapshot` has to return a stable reference
		* between changes and a remount reads the last known table before the next
		* read lands.
		*
		* A failed read is a state, not an absence: the snapshot keeps the last table
		* and gains `status: 'error'` with the message, so the panel can say the host
		* refused or the network failed while still showing what it last knew. The chip
		* treats a failed read as "nothing to show" and stays out of the header.
		*/
		/**
		* The host path this store reads and writes.
		*
		* Spelled again rather than imported from `src/routes.ts`: the client half
		* imports nothing from the host half at runtime, and pulling that module in
		* would drag the whole host graph into the browser bundle. `test/panel-model.test.ts`
		* reconciles the two spellings.
		*/
		const ROLES_PATH = "/dsh-enhanced-subagent/roles";
		/** How often an open panel re-reads the role table. */
		const POLL_INTERVAL_MS = 1500;
		/** Sessions watched at least once during this page's life. */
		const entries = /* @__PURE__ */ new Map();
		/** The state a session has before anything is read. */
		function initial(sessionId) {
			return {
				sessionId,
				status: "idle",
				roles: []
			};
		}
		/** The entry for one session, created on first use. */
		function entryOf(sessionId) {
			const existing = entries.get(sessionId);
			if (existing !== void 0) return existing;
			const created = {
				snapshot: initial(sessionId),
				listeners: /* @__PURE__ */ new Set(),
				timer: void 0,
				inFlight: false
			};
			entries.set(sessionId, created);
			return created;
		}
		/**
		* Replace one session's snapshot and wake its listeners.
		*
		* The snapshot object only changes when its content does, which is what keeps
		* `getSnapshot` a legal `useSyncExternalStore` source.
		* @param entry - the session's state.
		* @param next - the state after this change.
		*/
		function publish(entry, next) {
			entry.snapshot = next;
			for (const listener of [...entry.listeners]) listener();
		}
		/** The message a refused or failed read carries. */
		function messageOf(value, fallback) {
			if (typeof value === "object" && value !== null && "error" in value) {
				const error = value.error;
				if (typeof error === "string" && error !== "") return error;
			}
			return fallback;
		}
		/**
		* Read one session's roles once.
		*
		* A request already in flight absorbs this one: the caller wants the newest
		* table, and the outstanding request will produce it.
		* @param sessionId - the session whose table is read.
		* @returns a promise resolving once the read settled.
		*/
		async function load(sessionId) {
			const entry = entryOf(sessionId);
			if (entry.inFlight) return;
			entry.inFlight = true;
			if (entry.snapshot.status === "idle") publish(entry, {
				...entry.snapshot,
				status: "loading"
			});
			try {
				const response = await fetch(`${ROLES_PATH}?session=${encodeURIComponent(sessionId)}`, {
					headers: { Accept: "application/json" },
					cache: "no-store"
				});
				const payload = await response.json().catch(() => void 0);
				if (!response.ok) throw new Error(messageOf(payload, `${response.status} ${response.statusText}`));
				publish(entry, {
					sessionId,
					status: "ready",
					roles: readRoleList(payload),
					readAt: Date.now()
				});
			} catch (error) {
				publish(entry, {
					...entry.snapshot,
					status: "error",
					error: error instanceof Error ? error.message : String(error)
				});
			} finally {
				entry.inFlight = false;
			}
		}
		/**
		* The current snapshot of one session's role table.
		* @param sessionId - the session to read.
		* @returns a reference-stable snapshot until the table or its state changes.
		*/
		function getSnapshot(sessionId) {
			return entryOf(sessionId).snapshot;
		}
		/**
		* Watch one session's role table.
		*
		* The first subscriber starts the poll; the last one to leave stops it. The
		* returned disposer is idempotent.
		* @param sessionId - the session to watch.
		* @param listener - called synchronously after every snapshot change.
		* @returns the unsubscribe function.
		*/
		function subscribe(sessionId, listener) {
			const entry = entryOf(sessionId);
			entry.listeners.add(listener);
			if (entry.listeners.size === 1) {
				load(sessionId);
				entry.timer = setInterval(() => {
					load(sessionId);
				}, POLL_INTERVAL_MS);
			}
			return () => {
				if (!entry.listeners.delete(listener)) return;
				if (entry.listeners.size > 0) return;
				if (entry.timer !== void 0) clearInterval(entry.timer);
				entry.timer = void 0;
			};
		}
		/**
		* Read the table again now, whether or not anyone is watching.
		*
		* Every write goes through this so a change is visible in the same interaction
		* that made it, instead of up to one poll interval later.
		* @param sessionId - the session to re-read.
		* @returns a promise resolving once the read settled.
		*/
		function refresh(sessionId) {
			return load(sessionId);
		}
		/**
		* Send one write and report a refusal.
		*
		* The body is built by the caller from the same field names the tools use; the
		* host validates it against the one reader the tools share, so a value the
		* panel can send is a value `role_create` would have accepted.
		* @param action - the route action to call.
		* @param body - the JSON body, including `session` and `roleId`.
		* @returns a promise resolving to the host's answer.
		* @throws {Error} with the host's message when it refuses.
		*/
		async function sendAction(action, body) {
			const response = await fetch(`${ROLES_PATH}/${action}`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Accept: "application/json"
				},
				body: JSON.stringify(body)
			});
			const payload = await response.json().catch(() => void 0);
			if (!response.ok) throw new Error(messageOf(payload, `${response.status} ${response.statusText}`));
			if (typeof payload === "object" && payload !== null && payload.ok !== true) throw new Error(messageOf(payload, "the host did not accept that change"));
			return typeof payload === "object" && payload !== null ? payload : {};
		}
		// src/client/use-roles.ts
		/**
		* The one subscription both client surfaces share.
		*
		* The panel and the chip read the same store, so they also leave it the same
		* way: a `useSyncExternalStore` binding over `roles-store.ts`, with an
		* `enabled` flag so a mounted-but-hidden panel (the tab type keeps its body
		* mounted) does not keep a poll alive on its own. The chip is always enabled:
		* it has to know the role count to decide whether it renders at all.
		*
		* The snapshot the store returns is reference-stable between changes, which is
		* what lets the two surfaces re-render on a new reading and stay still
		* otherwise.
		*/
		/**
		* Watch one session's role table.
		* @param sessionId - the session whose table is shown.
		* @param enabled - whether this reader needs the table kept fresh right now.
		* @returns the latest snapshot.
		*/
		function useRolesSnapshot(sessionId, enabled) {
			const bind = (0, react.useCallback)((listener) => enabled ? subscribe(sessionId, listener) : () => {}, [sessionId, enabled]);
			return (0, react.useSyncExternalStore)(bind, () => getSnapshot(sessionId));
		}
		// src/client/chip.tsx
		/** The chip's materials: the compact button the header's other actions use. */
		const styles$2 = {
			chip: {
				display: "inline-flex",
				gap: "5px",
				alignItems: "center",
				border: "0.5px solid var(--dsw-alias-border-l2)",
				borderRadius: "var(--dsw-radius-md)",
				background: "var(--dsw-alias-bg-layer-3)",
				padding: "2px 8px",
				font: "inherit",
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)",
				cursor: "pointer"
			},
			dot: {
				display: "inline-block",
				width: "6px",
				height: "6px",
				borderRadius: "50%",
				flex: "0 0 auto"
			},
			band: { color: "var(--dsw-alias-label-tertiary)" }
		};
		/**
		* The session-header role chip.
		* @param props - the slot's standard session props plus the bound copy and navigation.
		* @returns the chip, or `null` when this conversation has no roles to report.
		*/
		function RolesChip({ sessionId, t, openTab }) {
			const snapshot = useRolesSnapshot(sessionId, true);
			if (snapshot.roles.length === 0) return null;
			const tone = bandTone(worstBand(snapshot.roles));
			const count = snapshot.roles.length;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				style: styles$2.chip,
				"aria-label": t("chipAria").replace("{count}", String(count)).replace("{band}", t(tone.labelKey)),
				onClick: () => {
					openTab(sessionId);
				},
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: {
							...styles$2.dot,
							background: tone.color
						},
						"aria-hidden": "true"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t(chipKey(count)).replace("{count}", String(count)) }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: styles$2.band,
						children: t(tone.labelKey)
					})
				]
			});
		}
		// src/client/panel.tsx
		/**
		* The 角色 tab of the right Sidebar.
		*
		* One row per role the conversation defines, and one expanded row to edit a
		* role's own fields. The panel never dispatches work: delegating stays with the
		* model, so a person and the model cannot both push assignments at one child.
		*
		* Numbers come from the host's own view (`role_list`'s), through the shared
		* store the header chip also reads, so the two surfaces never show two
		* readings. A write goes to the route, and the table is re-read in the same
		* interaction that wrote it rather than up to one poll later.
		*
		* Which band a reading is, whether a role is running, idle, or cold, and what a
		* field's text means are decided in `panel-model.ts`; this file only turns
		* those answers into controls. That split is why the tests can reach the
		* decisions without a React renderer.
		*/
		/** The materials this panel draws with, matching the settings page. */
		const styles$1 = {
			page: {
				display: "flex",
				flexDirection: "column",
				gap: "10px",
				padding: "12px",
				minWidth: 0
			},
			intro: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.6,
				color: "var(--dsw-alias-label-tertiary)"
			},
			list: {
				display: "flex",
				flexDirection: "column",
				gap: "8px",
				margin: 0,
				padding: 0,
				listStyle: "none"
			},
			rowCard: {
				display: "flex",
				flexDirection: "column",
				gap: "6px",
				border: "0.5px solid var(--dsw-alias-border-l2)",
				borderRadius: "var(--dsw-radius-md)",
				padding: "10px 12px"
			},
			rowTop: {
				display: "flex",
				gap: "8px",
				alignItems: "center",
				justifyContent: "space-between"
			},
			expand: {
				display: "flex",
				gap: "6px",
				alignItems: "baseline",
				minWidth: 0,
				flex: "1 1 auto",
				border: "none",
				background: "none",
				padding: 0,
				font: "inherit",
				textAlign: "left",
				cursor: "pointer"
			},
			chevron: {
				fontSize: "10px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)"
			},
			roleName: {
				fontSize: "13px",
				fontWeight: 500,
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-primary)",
				overflow: "hidden",
				textOverflow: "ellipsis",
				whiteSpace: "nowrap"
			},
			rowActions: {
				display: "flex",
				gap: "8px",
				flex: "0 0 auto"
			},
			action: {
				border: "none",
				background: "none",
				padding: 0,
				font: "inherit",
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)",
				cursor: "pointer"
			},
			danger: {
				border: "none",
				background: "none",
				padding: 0,
				font: "inherit",
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-state-error-primary)",
				cursor: "pointer"
			},
			description: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)",
				overflowWrap: "anywhere"
			},
			meta: {
				display: "flex",
				flexWrap: "wrap",
				gap: "4px 10px",
				alignItems: "center"
			},
			metaItem: {
				display: "inline-flex",
				gap: "4px",
				alignItems: "center",
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)"
			},
			dot: {
				display: "inline-block",
				width: "6px",
				height: "6px",
				borderRadius: "50%",
				flex: "0 0 auto"
			},
			band: { color: "var(--dsw-alias-label-secondary)" },
			editor: {
				display: "flex",
				flexDirection: "column",
				gap: "10px",
				borderTop: "0.5px solid var(--dsw-alias-border-l2)",
				paddingTop: "10px"
			},
			editorHint: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)"
			},
			field: {
				display: "flex",
				flexDirection: "column",
				gap: "3px"
			},
			fieldHead: {
				display: "flex",
				gap: "8px",
				alignItems: "baseline",
				justifyContent: "space-between"
			},
			fieldLabel: {
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-primary)"
			},
			inherited: {
				fontSize: "11px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)"
			},
			overridden: {
				fontSize: "11px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)"
			},
			input: {
				boxSizing: "border-box",
				width: "100%",
				padding: "6px 10px",
				font: "inherit",
				fontSize: "12px",
				lineHeight: 1.5,
				border: "0.5px solid var(--dsw-alias-border-l4)",
				borderRadius: "var(--dsw-radius-md)",
				background: "var(--dsw-alias-bg-layer-3)",
				color: "var(--dsw-alias-label-primary)"
			},
			hint: {
				margin: 0,
				fontSize: "11px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)"
			},
			note: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)"
			},
			confirm: {
				display: "flex",
				flexDirection: "column",
				gap: "6px",
				border: "0.5px solid var(--dsw-alias-border-l2)",
				borderRadius: "var(--dsw-radius-md)",
				padding: "8px 10px"
			},
			confirmText: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)"
			},
			confirmActions: {
				display: "flex",
				gap: "12px",
				alignItems: "center"
			},
			check: {
				display: "flex",
				gap: "6px",
				alignItems: "center",
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-primary)"
			},
			failed: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-state-error-primary)",
				overflowWrap: "anywhere"
			}
		};
		/** One editable field: the control, its source marker, and its own draft. */
		function Field(props) {
			const { t, role, field, busy, onCommit } = props;
			const copy = ROLE_FIELD_COPY[field];
			const stored = fieldText(role, field);
			const [draft, setDraft] = (0, react.useState)(stored);
			const [invalid, setInvalid] = (0, react.useState)(false);
			const [sent, setSent] = (0, react.useState)(void 0);
			(0, react.useEffect)(() => {
				setDraft(stored);
				setInvalid(false);
			}, [stored]);
			const source = fieldSource(role, field);
			/** Write the draft, or report that this field cannot hold it. */
			const commit = () => {
				if (sent === draft) return;
				if (draft === stored) {
					setInvalid(false);
					return;
				}
				const input = readFieldInput(field, draft);
				if (input.kind === "invalid") {
					setInvalid(true);
					return;
				}
				setInvalid(false);
				setSent(draft);
				onCommit(input);
			};
			const head = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: styles$1.fieldHead,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: styles$1.fieldLabel,
					children: t(copy.label)
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: source === "overridden" ? styles$1.overridden : styles$1.inherited,
					children: t(fieldSourceKey(source))
				})]
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: styles$1.field,
				children: [
					head,
					field === "persona" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
						style: styles$1.input,
						"aria-label": t(copy.label),
						rows: 3,
						disabled: busy,
						value: draft,
						onChange: (event) => {
							setDraft(event.target.value);
						},
						onBlur: commit
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						style: styles$1.input,
						"aria-label": t(copy.label),
						type: field === "model" || field === "preset" ? "text" : "number",
						...field === "model" || field === "preset" ? {} : {
							min: minimumOf(field),
							max: maximumOf(field)
						},
						step: field === "budgetRatio" ? .01 : 1,
						disabled: busy,
						value: draft,
						onChange: (event) => {
							setDraft(event.target.value);
						},
						onBlur: commit,
						onKeyDown: (event) => {
							if (event.key === "Enter") {
								event.preventDefault();
								commit();
							}
						}
					}),
					copy.hint === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: styles$1.hint,
						children: t(copy.hint)
					}),
					invalid ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: styles$1.failed,
						children: t("roleInvalidValue")
					}) : null
				]
			});
		}
		/** The lowest whole number one numeric field accepts. */
		function minimumOf(field) {
			return field === "budgetRatio" ? BUDGET_RATIO_MIN : field === "maxDepth" ? 0 : 1;
		}
		/** The highest number one numeric field accepts, as the control should offer it. */
		function maximumOf(field) {
			if (field === "budgetRatio") return BUDGET_RATIO_MAX;
			if (field === "maxDepth") return 64;
		}
		/**
		* The 角色 tab body.
		* @param props - the tab's standard props plus the bound copy.
		* @returns the panel.
		*/
		function RolesPanel({ sessionId, useTabInfo, t }) {
			const { tab } = useTabInfo();
			const snapshot = useRolesSnapshot(sessionId, tab.visible);
			const [expanded, setExpanded] = (0, react.useState)(void 0);
			const [confirmation, setConfirmation] = (0, react.useState)(void 0);
			const [busy, setBusy] = (0, react.useState)(void 0);
			const [actionError, setActionError] = (0, react.useState)(void 0);
			/**
			* Run one write, keep the control it came from disabled until it settles, and
			* report a refusal instead of dropping it.
			* @param roleId - role the write addresses.
			* @param operation - the write plus the re-read that follows it.
			*/
			const run = (roleId, operation) => {
				setActionError(void 0);
				setBusy(roleId);
				operation().catch((error) => {
					setActionError(error instanceof Error ? error.message : String(error));
				}).finally(() => {
					setBusy((current) => current === roleId ? void 0 : current);
				});
			};
			/** Write one field, re-reading the table in the same interaction. */
			const writeField = (role, field, input) => {
				if (input.kind === "invalid") return;
				run(role.roleId, async () => {
					await sendAction("update", {
						session: sessionId,
						roleId: role.roleId,
						patch: { [patchKeyOf(field)]: input.kind === "clear" ? null : input.value }
					});
					await refresh(sessionId);
				});
			};
			/** Compact one role, waking a cold child only when asked to. */
			const compact = (role, resume) => {
				run(role.roleId, async () => {
					await sendAction("compact", {
						session: sessionId,
						roleId: role.roleId,
						resume
					});
					await refresh(sessionId);
				});
			};
			/** Forget one role, leaving its child running unless asked to stop it. */
			const remove = (role, stop) => {
				run(role.roleId, async () => {
					await sendAction("delete", {
						session: sessionId,
						roleId: role.roleId,
						stop
					});
					await refresh(sessionId);
				});
			};
			/** The inline strip that asks before a cold compaction or a deletion. */
			const confirmStrip = (role, pending) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: styles$1.confirm,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles$1.confirmText,
						children: pending.kind === "compact" ? t("roleCompactColdConfirm") : t("roleDeleteConfirm").replace("{role}", role.roleId)
					}),
					pending.kind === "delete" && deleteOffersStop(role) ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
						style: styles$1.check,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							type: "checkbox",
							checked: pending.stop,
							onChange: (event) => {
								setConfirmation({
									...pending,
									stop: event.target.checked
								});
							}
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("roleDeleteStop") })]
					}) : null,
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						style: styles$1.confirmActions,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							style: pending.kind === "delete" ? styles$1.danger : styles$1.action,
							disabled: busy === role.roleId,
							onClick: () => {
								setConfirmation(void 0);
								if (pending.kind === "compact") compact(role, true);
								else remove(role, pending.stop);
							},
							children: t("roleConfirm")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							style: styles$1.action,
							onClick: () => {
								setConfirmation(void 0);
							},
							children: t("roleCancel")
						})]
					})
				]
			});
			/** One role's row. */
			const row = (role) => {
				const open = expanded === role.roleId;
				const status = statusOf(role);
				const tone = bandTone(bandOf(role));
				const pending = confirmation?.roleId === role.roleId ? confirmation : void 0;
				const disabled = busy === role.roleId;
				const results = resultsOf(role);
				return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
					style: styles$1.rowCard,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							style: styles$1.rowTop,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								style: styles$1.expand,
								"aria-expanded": open,
								"aria-label": t(open ? "roleCollapse" : "roleExpand").replace("{role}", role.roleId),
								onClick: () => {
									setExpanded(open ? void 0 : role.roleId);
									setConfirmation(void 0);
								},
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									style: styles$1.chevron,
									"aria-hidden": "true",
									children: open ? "▾" : "▸"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									style: styles$1.roleName,
									children: role.roleId
								})]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								style: styles$1.rowActions,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									style: styles$1.action,
									disabled: disabled || !canCompact(role),
									"aria-label": t("roleCompactRole").replace("{role}", role.roleId),
									title: role.slot === null ? t("roleCompactNoChild") : status === "running" ? t("roleCompactRunning") : void 0,
									onClick: () => {
										if (compactWakesChild(role)) setConfirmation({
											roleId: role.roleId,
											kind: "compact",
											stop: false
										});
										else compact(role, false);
									},
									children: t("roleCompact")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									style: styles$1.action,
									disabled,
									"aria-label": t("roleDeleteRole").replace("{role}", role.roleId),
									onClick: () => {
										setConfirmation({
											roleId: role.roleId,
											kind: "delete",
											stop: false
										});
									},
									children: t("roleDelete")
								})]
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							style: styles$1.description,
							children: role.description
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							style: styles$1.meta,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									style: styles$1.metaItem,
									children: role.slot === null ? t("roleNoChild") : shortId(role.slot.childId)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									style: styles$1.metaItem,
									children: t(statusLabelKey(status))
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									style: styles$1.metaItem,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											style: {
												...styles$1.dot,
												background: tone.color
											},
											"aria-hidden": "true"
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: usageLabel(role.usage) }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											style: styles$1.band,
											children: t(tone.labelKey)
										})
									]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									style: styles$1.metaItem,
									children: t(resultsKey(results)).replace("{count}", String(results))
								})
							]
						}),
						open ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							style: styles$1.editor,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									style: styles$1.editorHint,
									children: t("roleEditHint")
								}),
								ROLE_FIELDS.map((field) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
									t,
									role,
									field,
									busy: disabled,
									onCommit: (input) => {
										writeField(role, field, input);
									}
								}, field)),
								budgetFormsClash(role) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									style: styles$1.note,
									children: t("roleBudgetBothSet")
								}) : null
							]
						}) : null,
						pending === void 0 ? null : confirmStrip(role, pending)
					]
				}, role.roleId);
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: styles$1.page,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles$1.intro,
						children: t("panelIntro")
					}),
					actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles$1.failed,
						children: t("panelActionFailed").replace("{error}", actionError)
					}),
					snapshot.status === "error" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles$1.failed,
						children: t("panelLoadFailed").replace("{error}", snapshot.error ?? "")
					}) : null,
					snapshot.roles.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
						style: styles$1.list,
						children: snapshot.roles.map(row)
					}) : snapshot.status === "loading" || snapshot.status === "idle" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles$1.intro,
						children: t("panelLoading")
					}) : snapshot.status === "error" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles$1.intro,
						children: t("panelEmpty")
					}),
					snapshot.status === "error" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						style: styles$1.action,
						onClick: () => {
							refresh(sessionId);
						},
						children: t("panelRetry")
					}) : null
				]
			});
		}
		// src/client/settings-layout.ts
		/** The block the page always shows, above the fold. */
		const VISIBLE_GROUP = "everyday";
		/**
		* The blocks inside the fold, in page order.
		*
		* This list is the page's structure, not a hint: a group missing from it would
		* have its fields placed but never rendered, which the tests reject.
		*/
		const ADVANCED_GROUPS = ["bands", "limits"];
		/**
		* Every editable field, in the order the page renders it.
		*
		* The set is exactly the volatile half of the configuration schema — the fields
		* the loader lets the settings page write. A field with no placement renders
		* nowhere and is invisible to the user, which is why the reconciliation test
		* compares this list against the schema itself.
		*/
		const FIELD_PLACEMENTS = [
			{
				field: "officialSubagent",
				group: VISIBLE_GROUP
			},
			{
				field: "budgetRatio",
				group: VISIBLE_GROUP
			},
			{
				field: "budgetTokens",
				group: VISIBLE_GROUP
			},
			{
				field: "watchRatio",
				group: "bands"
			},
			{
				field: "approachRatio",
				group: "bands"
			},
			{
				field: "maxRoles",
				group: "limits"
			},
			{
				field: "wakeTimeoutMs",
				group: "limits"
			},
			{
				field: "provider",
				group: "deployment"
			}
		];
		/**
		* Copy for every placed field.
		*
		* A total record, so a new field cannot appear unlabelled. A field whose
		* explanation depends on another field's value has no fixed `hint` here; see
		* {@link hintKeyFor}.
		*/
		const FIELD_COPY = {
			officialSubagent: { label: "settingsOfficialSubagent" },
			budgetRatio: { label: "settingsBudgetRatio" },
			budgetTokens: {
				label: "settingsBudgetTokens",
				hint: "settingsBudgetTokensHint"
			},
			watchRatio: {
				label: "settingsWatchRatio",
				hint: "settingsWatchRatioHint"
			},
			approachRatio: {
				label: "settingsApproachRatio",
				hint: "settingsApproachRatioHint"
			},
			maxRoles: {
				label: "settingsMaxRoles",
				hint: "settingsMaxRolesHint"
			},
			wakeTimeoutMs: {
				label: "settingsWakeTimeout",
				hint: "settingsWakeTimeoutHint"
			},
			provider: {
				label: "settingsDeploymentProvider",
				hint: "settingsDeploymentProviderHint"
			}
		};
		/** The heading and one-line explanation of a block inside the fold. */
		const GROUP_COPY = {
			bands: {
				title: "settingsGroupBands",
				hint: "settingsGroupBandsHint"
			},
			limits: {
				title: "settingsGroupLimits",
				hint: "settingsGroupLimitsHint"
			}
		};
		/**
		* The placements of one block, in page order.
		* @param group - the block to render.
		* @returns its fields, in the order they are declared.
		*/
		function placementsIn(group) {
			return FIELD_PLACEMENTS.filter((placement) => placement.group === group);
		}
		/** The fields above the fold, in page order. */
		function visiblePlacements() {
			return placementsIn(VISIBLE_GROUP);
		}
		/** The fields behind the fold, in page order. */
		function foldedPlacements() {
			return ADVANCED_GROUPS.flatMap((group) => placementsIn(group));
		}
		/**
		* The fields the page renders at all.
		*
		* What "restore defaults" covers: a cleared deployment value would be a write
		* the page never showed the user.
		*/
		function renderedPlacements() {
			return [...visiblePlacements(), ...foldedPlacements()];
		}
		/**
		* The fields "restore defaults" clears.
		* @returns one field name per rendered placement.
		*/
		function restoreFields() {
			return renderedPlacements().map((placement) => placement.field);
		}
		/**
		* How many of these fields the user layer holds.
		*
		* A field is overridden when the user layer names it, not when its value
		* differs: an override that happens to equal the composed default still pins the
		* field, and comparing values could not see that.
		* @param user - the user's own settings layer, as the form reports it.
		* @param placements - the fields to look at.
		* @returns the number of them the user has overridden.
		*/
		function overriddenCount(user, placements) {
			return placements.filter((placement) => Object.hasOwn(user, placement.field)).length;
		}
		/**
		* How many fields on the whole page the user has overridden.
		* @param user - the user's own settings layer, as the form reports it.
		* @returns the count across both tiers.
		*/
		function pageOverridden(user) {
			return overriddenCount(user, renderedPlacements());
		}
		/**
		* The line the fold shows while closed.
		*
		* The fold hides its fields' controls, so a change made inside it would
		* otherwise be invisible from the collapsed page.
		* @param t - copy for this namespace.
		* @param overridden - how many hidden fields the user has changed.
		* @returns the summary, mentioning them when there are any.
		*/
		function advancedSummary(t, overridden) {
			const title = t("settingsAdvanced");
			if (overridden === 0) return title;
			return `${title} · ${t("settingsAdvancedOverridden").replace("{count}", String(overridden))}`;
		}
		/**
		* Which budget field decides a role's cap.
		*
		* The two fields answer one question, so the page must not present them as two
		* independent knobs: when an absolute cap is set, the ratio row says it is not
		* in force rather than asking the same question a second time.
		* @param value - the current section.
		* @returns `tokens` when an absolute budget is configured, `ratio` otherwise.
		*/
		function budgetFieldInForce(value) {
			return value.budgetTokens === void 0 ? "ratio" : "tokens";
		}
		/**
		* The hint the ratio row carries.
		* @param value - the current section.
		* @returns the ratio's explanation, or the reason it has no effect.
		*/
		function ratioHintKey(value) {
			return budgetFieldInForce(value) === "tokens" ? "settingsBudgetRatioInactive" : "settingsBudgetRatioHint";
		}
		/**
		* The one-line consequence of an official-tool mode.
		* @param mode - the configured mode.
		* @returns the sentence the mode row shows under its radios.
		*/
		function consequenceOf(mode) {
			return mode === "guide" ? "settingsOfficialGuideConsequence" : "settingsOfficialAllowConsequence";
		}
		/**
		* The hint one placed field's row carries.
		*
		* Two fields explain themselves through another field's value: the ratio says
		* whether it is in force, and the official-tool row states what the selected
		* mode does. Both answers belong to the page's decisions, so they are answered
		* here rather than inside the component.
		* @param field - the placed field.
		* @param value - the current section.
		* @returns the copy key for its hint, or `undefined` when the label suffices.
		*/
		function hintKeyFor(field, value) {
			if (field === "officialSubagent") return consequenceOf(value.officialSubagent);
			if (field === "budgetRatio") return ratioHintKey(value);
			return FIELD_COPY[field].hint;
		}
		/**
		* A number typed into a numeric field.
		*
		* An empty field is no value at all, not zero: writing zero for a field the user
		* is still clearing would send a value the host rejects.
		* @param text - the input's current text.
		* @returns the number, or `undefined` when the field holds no readable number.
		*/
		function numberFrom(text) {
			const trimmed = text.trim();
			if (trimmed === "") return void 0;
			const value = Number(trimmed);
			return Number.isFinite(value) ? value : void 0;
		}
		/**
		* A whole number typed into a numeric field.
		* @param text - the input's current text.
		* @returns the integer, or `undefined` when the field holds no readable integer.
		*/
		function integerFrom(text) {
			const value = numberFrom(text);
			return value !== void 0 && Number.isSafeInteger(value) ? value : void 0;
		}
		/**
		* The wake timeout in the unit the page shows.
		* @param milliseconds - the stored value.
		* @returns the same duration in seconds.
		*/
		function secondsOf(milliseconds) {
			return milliseconds / 1e3;
		}
		/**
		* The wake timeout in the unit the configuration stores.
		*
		* Rounded, because the schema requires a whole number of milliseconds and a
		* browser's step-less arithmetic can land on `119999.99999999999`.
		* @param seconds - the value the page shows.
		* @returns the same duration in milliseconds.
		*/
		function millisecondsOf(seconds) {
			return Math.round(seconds * 1e3);
		}
		// src/client/settings.tsx
		/**
		* The 角色 settings section.
		*
		* Values arrive from the plugin's settings namespace — the composition entry
		* with the user's overrides resolved over it — and every control writes one
		* field back through the bound scope, so the page never holds a draft that can
		* disagree with what the next delegation reads.
		*
		* Which fields exist, where they sit, what they are called, and which of them
		* explain themselves through another field's value all come from
		* `settings-layout.ts`: this file only turns each placement into a control. That
		* split is what keeps a new configuration field from slipping onto the page
		* unlabelled or missing entirely, and it is what the tests can reach.
		*
		* The two budget fields are one question. An absolute budget wins over the
		* ratio, so the ratio row says it is not in force instead of inviting the user
		* to answer the same question twice.
		*
		* Styles are inline and every value is a `--dsw-*` token: this plugin builds its
		* client bundle outside the repository's stylesheet pipeline, so a CSS import
		* would have no owner — and a token name is the only thing between the theme and
		* a colour, which is why none is ever given a fallback.
		*/
		/**
		* A control is missing.
		*
		* This only compiles while the caller's switch covers every field of
		* {@link EnhancedSubagentSettingsView}, so adding a configuration field fails
		* the build here until it gets a control — the runtime throw is a backstop that
		* never runs in a build that passed.
		* @param field - the field nothing renders.
		* @returns never.
		*/
		function unreachableField(field) {
			throw new Error(`no control for ${String(field)}`);
		}
		/** One labelled control. */
		function Row(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: styles.row,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					style: styles.label,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: styles.name,
						children: props.label
					}), props.hint === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: styles.hint,
						children: props.hint
					})]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					style: styles.control,
					children: [props.children, props.marker]
				})]
			});
		}
		/** One block inside the fold: what it covers, then its rows. */
		function Block(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				"aria-label": props.title,
				style: props.divided ? styles.blockDivided : styles.block,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						style: styles.blockTitle,
						children: props.title
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles.blockHint,
						children: props.hint
					}),
					props.children
				]
			});
		}
		/** The materials this page draws with, matching the harness's own settings cards. */
		const styles = {
			page: {
				display: "flex",
				flexDirection: "column",
				gap: "14px",
				maxWidth: "720px"
			},
			intro: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.6,
				color: "var(--dsw-alias-label-tertiary)"
			},
			group: {
				display: "flex",
				flexDirection: "column",
				gap: "4px"
			},
			row: {
				display: "flex",
				gap: "12px",
				alignItems: "flex-start",
				justifyContent: "space-between",
				padding: "10px 0"
			},
			label: {
				display: "flex",
				flexDirection: "column",
				gap: "2px",
				flex: "1 1 auto",
				minWidth: 0
			},
			name: {
				fontSize: "13px",
				fontWeight: 500,
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-primary)"
			},
			modified: {
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)"
			},
			hint: {
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)"
			},
			control: {
				display: "flex",
				gap: "8px",
				alignItems: "center",
				flex: "0 0 auto"
			},
			number: {
				boxSizing: "border-box",
				padding: "6px 12px",
				width: "84px",
				font: "inherit",
				fontSize: "13px",
				lineHeight: 1.5,
				border: "0.5px solid var(--dsw-alias-border-l4)",
				borderRadius: "var(--dsw-radius-md)",
				background: "var(--dsw-alias-bg-layer-3)",
				color: "var(--dsw-alias-label-primary)"
			},
			wide: {
				boxSizing: "border-box",
				padding: "6px 12px",
				width: "120px",
				font: "inherit",
				fontSize: "13px",
				lineHeight: 1.5,
				border: "0.5px solid var(--dsw-alias-border-l4)",
				borderRadius: "var(--dsw-radius-md)",
				background: "var(--dsw-alias-bg-layer-3)",
				color: "var(--dsw-alias-label-primary)"
			},
			radios: {
				display: "flex",
				flexDirection: "column",
				gap: "6px"
			},
			radio: {
				display: "flex",
				gap: "6px",
				alignItems: "center",
				fontSize: "13px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-primary)"
			},
			fold: {
				display: "flex",
				flexDirection: "column",
				gap: "10px",
				borderTop: "0.5px solid var(--dsw-alias-border-l2)",
				paddingTop: "12px"
			},
			foldSummary: {
				cursor: "pointer",
				fontSize: "13px",
				fontWeight: 500,
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-primary)"
			},
			block: {
				display: "flex",
				flexDirection: "column",
				gap: "10px"
			},
			blockDivided: {
				display: "flex",
				flexDirection: "column",
				gap: "10px",
				borderTop: "0.5px solid var(--dsw-alias-border-l2)",
				paddingTop: "12px"
			},
			blockTitle: {
				margin: 0,
				fontSize: "13px",
				fontWeight: 500,
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-primary)"
			},
			blockHint: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)"
			},
			footer: {
				display: "flex",
				gap: "12px",
				alignItems: "center",
				justifyContent: "space-between",
				borderTop: "0.5px solid var(--dsw-alias-border-l2)",
				paddingTop: "12px"
			},
			restore: {
				border: "none",
				background: "none",
				padding: 0,
				font: "inherit",
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)",
				cursor: "pointer"
			},
			note: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)"
			},
			failed: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-state-error-primary)"
			}
		};
		/**
		* The 角色 settings page.
		* @param props - section owner props plus the bound namespace face.
		* @returns the section element.
		*/
		function EnhancedSubagentSettingsSection(props) {
			const { form, t } = props;
			const subscribe = (0, react.useCallback)((listener) => form.subscribe(listener), [form]);
			const snapshot = (0, react.useSyncExternalStore)(subscribe, () => form.getSnapshot());
			const [saveError, setSaveError] = (0, react.useState)(void 0);
			/** Report one write: a refusal and a transport failure both have to be visible. */
			const report = (0, react.useCallback)((operation) => {
				setSaveError(void 0);
				operation.then((accepted) => {
					if (!accepted) setSaveError(t("settingsRejected"));
				}).catch((error) => {
					setSaveError(t("settingsSaveFailed").replace("{error}", error instanceof Error ? error.message : String(error)));
				});
			}, [setSaveError, t]);
			if (snapshot.status === "loading") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				style: styles.intro,
				children: t("settingsLoading")
			});
			const value = snapshot.value;
			if (value === void 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				style: styles.intro,
				children: t("settingsUnavailable")
			});
			const user = typeof snapshot.user === "object" && snapshot.user !== null ? snapshot.user : {};
			/**
			* Write one field.
			* @param field - the configuration field.
			* @param next - its new value.
			*/
			const write = (field, next) => {
				report(form.set(field, next));
			};
			/**
			* Clear every field this page shows, so each falls back to the composition
			* value. The deployment field is not cleared: the page never displayed it.
			*/
			const restore = () => {
				report(Promise.all(restoreFields().map((field) => form.unset(field))).then((results) => results.every(Boolean)));
			};
			/** One numeric control's write, ignoring text that is not yet a number. */
			const writeNumber = (field, text, parse = numberFrom) => {
				const next = parse(text);
				if (next !== void 0) write(field, next);
			};
			/** The control one placed field renders. */
			const control = (field) => {
				const name = t(FIELD_COPY[field].label);
				switch (field) {
					case "officialSubagent": return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						style: styles.radios,
						role: "radiogroup",
						"aria-label": name,
						children: ["guide", "allow"].map((mode) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
							style: styles.radio,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
								type: "radio",
								name: "dsh-enhanced-subagent-official",
								checked: value.officialSubagent === mode,
								onChange: () => {
									write("officialSubagent", mode);
								}
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t(mode === "guide" ? "settingsOfficialGuide" : "settingsOfficialAllow") })]
						}, mode))
					});
					case "budgetRatio": return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						style: styles.number,
						"aria-label": name,
						type: "number",
						min: .01,
						max: .79,
						step: .01,
						value: value.budgetRatio,
						onChange: (event) => {
							writeNumber("budgetRatio", event.target.value);
						}
					});
					case "budgetTokens": return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						style: styles.wide,
						"aria-label": name,
						type: "number",
						min: 1,
						step: 1,
						value: value.budgetTokens === void 0 ? "" : String(value.budgetTokens),
						onChange: (event) => {
							const text = event.target.value.trim();
							if (text === "") {
								report(form.unset("budgetTokens"));
								return;
							}
							writeNumber("budgetTokens", text, integerFrom);
						}
					});
					case "watchRatio": return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						style: styles.number,
						"aria-label": name,
						type: "number",
						min: .01,
						max: .99,
						step: .01,
						value: value.watchRatio,
						onChange: (event) => {
							writeNumber("watchRatio", event.target.value);
						}
					});
					case "approachRatio": return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						style: styles.number,
						"aria-label": name,
						type: "number",
						min: .01,
						max: .99,
						step: .01,
						value: value.approachRatio,
						onChange: (event) => {
							writeNumber("approachRatio", event.target.value);
						}
					});
					case "maxRoles": return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						style: styles.number,
						"aria-label": name,
						type: "number",
						min: 1,
						step: 1,
						value: value.maxRoles,
						onChange: (event) => {
							writeNumber("maxRoles", event.target.value, integerFrom);
						}
					});
					case "wakeTimeoutMs": return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						style: styles.number,
						"aria-label": name,
						type: "number",
						min: 1,
						max: 600,
						step: 1,
						value: secondsOf(value.wakeTimeoutMs),
						onChange: (event) => {
							const seconds = integerFrom(event.target.value);
							if (seconds !== void 0) write("wakeTimeoutMs", millisecondsOf(seconds));
						}
					});
					case "provider": return null;
				}
				return unreachableField(field);
			};
			/** One placed field as a labelled row. */
			const placedRow = (placement) => {
				const copy = FIELD_COPY[placement.field];
				const hint = hintKeyFor(placement.field, value);
				return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Row, {
					label: t(copy.label),
					hint: hint === void 0 ? void 0 : t(hint),
					marker: Object.hasOwn(user, placement.field) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: styles.modified,
						children: t("settingsModified")
					}) : null,
					children: control(placement.field)
				});
			};
			const hiddenChanges = overriddenCount(user, foldedPlacements());
			const changed = pageOverridden(user);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: styles.page,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles.intro,
						children: t("settingsIntro")
					}),
					saveError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles.failed,
						children: saveError
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						style: styles.group,
						children: visiblePlacements().map((placement) => placedRow(placement))
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", {
						style: styles.fold,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("summary", {
								style: styles.foldSummary,
								children: advancedSummary(t, hiddenChanges)
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								style: styles.note,
								children: t("settingsAdvancedHint")
							}),
							ADVANCED_GROUPS.map((group, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Block, {
								title: t(GROUP_COPY[group].title),
								hint: t(GROUP_COPY[group].hint),
								divided: index > 0,
								children: placementsIn(group).map((placement) => placedRow(placement))
							}, group))
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						style: styles.footer,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							style: styles.note,
							children: t("settingsApplied")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							style: styles.restore,
							disabled: changed === 0,
							onClick: restore,
							children: t("settingsRestore")
						})]
					})
				]
			});
		}
		// src/client/ids.ts
		/**
		* The identifiers this plugin is addressed by, and what each one names.
		*
		* They are not interchangeable, and neither failure is a message: the profile
		* entry id is what the Host names the settings namespace after, while the
		* package name keys the client boot row and the bundle's own registration.
		* Swapping them reads as "the page never appears". The tab kind is a third
		* value again — it is the content family, not the implementation — so the three
		* stay separate constants here rather than literals at their call sites.
		*
		* Two of them are pinned to their real source by `test/client-ids.test.ts`: the
		* entry id against `cordis.patch.yml`, the package name against `package.json`.
		*/
		/** The profile entry id: the settings namespace this page edits, and nothing else. */
		const SETTINGS_NAMESPACE = "enhanced-subagent";
		/** The package name: the client bundle registration id and the settings section id. */
		const PLUGIN_ID = "dsh-enhanced-subagent";
		/**
		* The right Sidebar tab kind this plugin owns.
		*
		* A kind is the tab type's discriminator — what `openTab` names and what the
		* header chip opens — and it is not the package name: the tab-type registry
		* keys the implementation by `id` (the package name) and the content by `kind`,
		* so one extension can take a builtin's kind over without losing its own
		* identity. Both the tab-type registration and the guide entry use this one
		* value.
		*/
		const TAB_KIND = "dshRoles";
		// src/client/locales.ts
		/**
		* Copy for the client half — the settings page, the role panel, and the header
		* chip — in both shipped languages.
		*
		* Client UI text is locale-owned, so every string those surfaces render comes
		* from here rather than from a component body. A key a surface reads but the
		* dictionaries lack is a compile error at the registration site, because the
		* namespace is declared below and the typed `register` requires the full key
		* set in every baseline language.
		*/
		/** This plugin's copy namespace. */
		const NS = "dshEnhancedSubagent";
		/** English dictionary; the key set is the contract. */
		const en = {
			settingsTitle: "Roles",
			settingsIntro: "Defaults for every conversation. A role may carry its own budget when it is created; whatever is set here applies wherever it does not.",
			settingsAdvanced: "Advanced",
			settingsAdvancedHint: "The defaults work without changing any of these.",
			settingsAdvancedOverridden: "{count} changed",
			settingsGroupBands: "Usage bands",
			settingsGroupBandsHint: "How close a role is to its budget when it starts being reported.",
			settingsGroupLimits: "Limits and timers",
			settingsGroupLimitsHint: "How many roles one conversation may define, and how long a wake may wait.",
			settingsOfficialSubagent: "Official subagent tool",
			settingsOfficialGuide: "Point at roles",
			settingsOfficialAllow: "Allow alongside roles",
			settingsOfficialGuideConsequence: "While a conversation has roles, the model is refused the official subagent tool and pointed at the roles; one-off work still goes through subagent_once.",
			settingsOfficialAllowConsequence: "The official subagent tool stays available; the model is only advised to reuse its roles.",
			settingsBudgetRatio: "Budget ratio",
			settingsBudgetRatioHint: "Share of the model window a role may fill. It must stay below the compaction engine's 0.8 threshold, or the engine compacts the child mid-task.",
			settingsBudgetRatioInactive: "Not in force: an absolute budget is set.",
			settingsBudgetTokens: "Absolute budget (tokens)",
			settingsBudgetTokensHint: "Filled in, this is the default cap for every role and the ratio stops applying. A role's own budget still wins over it.",
			settingsWatchRatio: "Watch band starts at",
			settingsWatchRatioHint: "Share of the budget at which a result starts reporting usage.",
			settingsApproachRatio: "Approaching band starts at",
			settingsApproachRatioHint: "Share of the budget at which the model is told to compact once the current batch is finished. It must stay above the watch band.",
			settingsMaxRoles: "Roles per conversation",
			settingsMaxRolesHint: "The most roles one conversation may define.",
			settingsWakeTimeout: "Wake timeout (seconds)",
			settingsWakeTimeoutHint: "How long compaction may wait for a woken subagent to go idle. Stored in milliseconds, shown here in seconds.",
			settingsModified: "changed",
			settingsRestore: "Restore defaults",
			settingsRejected: "The host did not accept that value; it is probably outside the range this field allows.",
			settingsSaveFailed: "Could not save: {error}",
			settingsLoading: "Loading settings…",
			settingsUnavailable: "This deployment does not serve these settings; the composed configuration is in force.",
			settingsApplied: "Changes apply from the next delegation; no reload is needed.",
			settingsDeploymentProvider: "Subagent backend",
			settingsDeploymentProviderHint: "Set by the profile's own composition row, not from this page.",
			panelTitle: "Roles",
			panelGuideHint: "This conversation's roles, their usage, and each role's own settings.",
			panelIntro: "The roles this conversation defines. Delegating stays with the model: this panel never assigns work, so a person and the model cannot push tasks at the same child at once.",
			panelEmpty: "No roles in this conversation yet. Ask the main agent to create one with role_create; role_dispatch then reuses the same child.",
			panelLoading: "Loading roles…",
			panelLoadFailed: "Could not read the roles: {error}",
			panelActionFailed: "The host refused that change: {error}",
			panelRetry: "Try again",
			bandQuiet: "quiet",
			bandWatch: "watch",
			bandApproaching: "approaching",
			bandOver: "over",
			bandUnknown: "unknown",
			statusRunning: "running",
			statusIdle: "idle",
			statusCold: "cold",
			roleNoChild: "no child yet",
			roleExpand: "Show {role} details",
			roleCollapse: "Hide {role} details",
			roleCompact: "Compact",
			roleCompactRole: "Compact {role}",
			roleCompactRunning: "A running role cannot be compacted; compact it between assignments, once its current batch finishes.",
			roleCompactNoChild: "This role has no child yet; the first delegation starts one.",
			roleCompactColdConfirm: "This role is cold: compacting wakes its child once, costing one summary request plus one acknowledgement turn. Compact anyway?",
			roleDelete: "Delete",
			roleDeleteRole: "Delete {role}",
			roleDeleteConfirm: "Delete role {role}? Its child session and its history are kept.",
			roleDeleteStop: "Also stop its running child",
			roleConfirm: "Confirm",
			roleCancel: "Cancel",
			roleResultsOne: "1 result",
			roleResultsOther: "{count} results",
			roleFieldInherited: "Default",
			roleFieldOverridden: "Overridden",
			roleFieldPersona: "Persona",
			roleFieldModel: "Model",
			roleFieldModelHint: "Applies to the next start or delegation; a child that is already running keeps its current model.",
			roleFieldPreset: "Agent preset",
			roleFieldBudgetTokens: "Absolute budget (tokens)",
			roleFieldBudgetTokensHint: "Filled in, this wins and the ratio below stops applying.",
			roleFieldBudgetRatio: "Budget ratio",
			roleFieldBudgetRatioHint: "Share of the model window. It must stay below the compaction engine's 0.8 threshold.",
			roleFieldMaxDepth: "Max delegation depth",
			roleEditHint: "Clearing a field removes the override. Changes apply from the next delegation.",
			roleBudgetBothSet: "Both budget forms are set: the absolute budget is in force.",
			roleInvalidValue: "That value is outside what this field accepts.",
			chipLabelOne: "1 role",
			chipLabelOther: "{count} roles",
			chipAria: "Open the roles panel ({count} roles, worst band {band})"
		};
		/** Chinese dictionary. */
		const zh = {
			settingsTitle: "角色",
			settingsIntro: "对所有会话生效的默认值。角色创建时可以自带预算；没有自带的，就用这里的值。",
			settingsAdvanced: "高级设置",
			settingsAdvancedHint: "不改这些也能正常使用。",
			settingsAdvancedOverridden: "{count} 项已改",
			settingsGroupBands: "用量档位",
			settingsGroupBandsHint: "角色离预算还有多远时开始提醒。",
			settingsGroupLimits: "上限与等待",
			settingsGroupLimitsHint: "一个会话最多能建几个角色，以及一次唤醒最多等多久。",
			settingsOfficialSubagent: "官方 subagent 工具",
			settingsOfficialGuide: "指向角色",
			settingsOfficialAllow: "允许并存",
			settingsOfficialGuideConsequence: "会话有角色时，拒绝官方 subagent 工具，并把模型指向角色；一次性任务仍可走 subagent_once。",
			settingsOfficialAllowConsequence: "官方 subagent 工具照常可用，只在提示里建议优先复用角色。",
			settingsBudgetRatio: "预算比例",
			settingsBudgetRatioHint: "角色可占用模型窗口的份额。必须低于压缩引擎 0.8 的阈值，否则引擎会在任务中途压掉子代理。",
			settingsBudgetRatioInactive: "未生效：已设置绝对预算。",
			settingsBudgetTokens: "绝对预算（token）",
			settingsBudgetTokensHint: "填了就以它作为每个角色的默认上限，比例不再生效；角色自带的预算仍优先于它。",
			settingsWatchRatio: "watch 档起点",
			settingsWatchRatioHint: "预算用到这里时，结果行开始报告用量。",
			settingsApproachRatio: "approaching 档起点",
			settingsApproachRatioHint: "预算用到这里时，提示模型在这批任务结束后压缩。必须高于 watch 档起点。",
			settingsMaxRoles: "每会话角色数",
			settingsMaxRolesHint: "一个会话最多能定义多少个角色。",
			settingsWakeTimeout: "唤醒等待（秒）",
			settingsWakeTimeoutHint: "压缩最多等被唤醒的子代理多久进入空闲。存的是毫秒，这里按秒显示。",
			settingsModified: "已改",
			settingsRestore: "恢复默认",
			settingsRejected: "宿主没有接受这个值，可能超出了这个字段允许的范围。",
			settingsSaveFailed: "保存失败：{error}",
			settingsLoading: "正在载入设置…",
			settingsUnavailable: "当前部署没有提供这些设置，使用组合配置。",
			settingsApplied: "改动从下一次派活开始生效，不需要重载。",
			settingsDeploymentProvider: "子代理后端",
			settingsDeploymentProviderHint: "由 profile 自己的组合行设置，本页不改。",
			panelTitle: "角色",
			panelGuideHint: "这个会话里的角色：用量、状态，以及每个角色自己的参数。",
			panelIntro: "这个会话定义的角色。派活仍由模型决定：面板不派活，免得人和模型同时往同一个子代理推任务。",
			panelEmpty: "这个会话还没有角色。让主代理用 role_create 建一个，之后 role_dispatch 会复用同一个子代理。",
			panelLoading: "正在载入角色…",
			panelLoadFailed: "读不到角色表：{error}",
			panelActionFailed: "宿主拒绝了这次改动：{error}",
			panelRetry: "重试",
			bandQuiet: "quiet",
			bandWatch: "watch",
			bandApproaching: "approaching",
			bandOver: "over",
			bandUnknown: "unknown",
			statusRunning: "运行中",
			statusIdle: "空闲",
			statusCold: "冷",
			roleNoChild: "还没有子代理",
			roleExpand: "展开 {role}",
			roleCollapse: "收起 {role}",
			roleCompact: "压缩",
			roleCompactRole: "压缩 {role}",
			roleCompactRunning: "正在跑的角色不能压缩：等它这批任务结束、在两次派活之间再压。",
			roleCompactNoChild: "这个角色还没有子代理，第一次派活时才会创建。",
			roleCompactColdConfirm: "这个角色是冷的：压缩会先唤醒它一次，花掉一个总结请求加一个确认回合。仍然压缩？",
			roleDelete: "删除",
			roleDeleteRole: "删除 {role}",
			roleDeleteConfirm: "删除角色 {role}？它的子会话和历史都会保留。",
			roleDeleteStop: "同时停掉正在跑的子代理",
			roleConfirm: "确认",
			roleCancel: "取消",
			roleResultsOne: "1 个结果",
			roleResultsOther: "{count} 个结果",
			roleFieldInherited: "继承默认",
			roleFieldOverridden: "已覆盖",
			roleFieldPersona: "Persona",
			roleFieldModel: "模型",
			roleFieldModelHint: "只影响下一次启动或下一次派活；已经在跑的子代理不会换模型。",
			roleFieldPreset: "Agent preset",
			roleFieldBudgetTokens: "绝对预算（token）",
			roleFieldBudgetTokensHint: "填了就以它为准，下面的比例不再生效。",
			roleFieldBudgetRatio: "预算比例",
			roleFieldBudgetRatioHint: "占模型窗口的份额。必须低于压缩引擎 0.8 的阈值。",
			roleFieldMaxDepth: "最大委派深度",
			roleEditHint: "清空一个字段就回到默认（不再覆盖）。改动从下一次派活开始生效。",
			roleBudgetBothSet: "两个预算都填了：以绝对预算为准。",
			roleInvalidValue: "这个值不在这字段允许的范围内。",
			chipLabelOne: "1 个角色",
			chipLabelOther: "{count} 个角色",
			chipAria: "打开角色面板（{count} 个角色，最差档位 {band}）"
		};
		// src/client/index.ts
		/**
		* Required client services: the slot registry and copy — nothing more.
		*
		* The right Sidebar's two services are deliberately absent. `inject` is
		* all-or-nothing: naming one a composition does not serve would keep this
		* plugin's entire client half from applying, and the settings page would vanish
		* along with the panel. Each right-Sidebar surface waits for its own service
		* below instead.
		*/
		const inject = ["slots", "locale"];
		/**
		* Client plugin body: register the dictionaries, the settings page, the role
		* tab panel, and the header chip.
		* @param ctx - client root context carrying the registries, the navigation face, and copy.
		*/
		function apply(ctx) {
			const t = ctx.locale.bind(NS);
			ctx.effect(() => ctx.locale.register(NS, {
				zh,
				en
			}), "dsh-enhanced-subagent: dictionaries");
			ctx.inject(["configForms"], (settingsCtx) => {
				const form = settingsCtx.configForms.get(SETTINGS_NAMESPACE);
				settingsCtx.effect(() => settingsCtx.configForms.whileServed([SETTINGS_NAMESPACE], () => settingsCtx.slots.inject("settings.section", () => settingsCtx.slots.register({
					name: "settings.section",
					id: PLUGIN_ID,
					order: 47,
					label: () => t("settingsTitle"),
					inject: () => ({
						form,
						t
					})
				}, EnhancedSubagentSettingsSection))), "dsh-enhanced-subagent: settings section");
			});
			ctx.inject(["sidebarRightTabs"], (tabsCtx) => {
				tabsCtx.effect(() => tabsCtx.sidebarRightTabs.register({
					id: PLUGIN_ID,
					kind: TAB_KIND,
					multiple: false,
					keepMounted: true,
					priority: "extension",
					title: () => t("panelTitle"),
					guide: [{
						id: TAB_KIND,
						order: 41,
						title: () => t("panelTitle"),
						description: () => t("panelGuideHint")
					}]
				}), "dsh-enhanced-subagent: roles tab type");
			});
			ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
				name: "sidebar.right.pane.tab",
				key: PLUGIN_ID,
				inject: () => ({ t })
			}, RolesPanel)), "dsh-enhanced-subagent: roles panel");
			ctx.inject(["sidebarRight"], (rightCtx) => {
				rightCtx.effect(() => rightCtx.slots.inject("conversation.session.header.actions", () => rightCtx.slots.register({
					name: "conversation.session.header.actions",
					id: PLUGIN_ID,
					order: 30,
					inject: () => ({
						t,
						openTab: (sessionId) => {
							rightCtx.sidebarRight.openTabIn(sessionId, TAB_KIND);
						}
					})
				}, RolesChip)), "dsh-enhanced-subagent: roles chip");
			});
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map