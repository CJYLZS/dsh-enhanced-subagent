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
		/** Activity → the word its accessible name uses. */
		const ACTIVITY_KEYS = {
			running: "stateRunning",
			idle: "stateIdle",
			dormant: "stateDormant"
		};
		/** The accessible word for one activity. */
		function activityLabelKey(activity) {
			return ACTIVITY_KEYS[activity];
		}
		/** One role's band, as the host classified it. */
		function bandOf(role) {
			return role.usage.band;
		}
		/**
		* What the role is doing: inside a turn, resident and waiting, or without a
		* live child.
		*
		* The host derives `running` from the resident agent, so `running` without
		* `resident` cannot come from it; treating that pair as dormant keeps the row
		* honest if an older or partial payload ever sends it — the row would
		* otherwise show a spinner for a child nobody can address, and hide the
		* compaction that is in fact available.
		*/
		function activityOf(role) {
			if (role.slot === null) return "dormant";
			if (!role.slot.resident) return "dormant";
			return role.slot.running ? "running" : "idle";
		}
		/** Results this role's child has returned in this process. */
		function resultsOf(role) {
			return role.slot === null ? 0 : role.slot.results;
		}
		/**
		* The one thing the header chip reports about a session.
		*
		* Over budget outranks running: a session that is both still has to see the
		* state that changes what the next dispatch does. No roles at all is `null`,
		* because the chip renders nothing in that case.
		* @param roles - roles of one session.
		* @returns the state to draw, or `null` when the chip has nothing to report.
		*/
		function chipState(roles) {
			if (roles.length === 0) return null;
			if (roles.some((role) => bandOf(role) === "over")) return "over";
			if (roles.some((role) => activityOf(role) === "running")) return "running";
			return "none";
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
		* One role's usage reading on a row: the share when there is one, the estimate
		* when the share is unanswerable, and a dash when nothing is measurable.
		*
		* The row has room for one number, and the share is the one that answers "how
		* close is it". Both absolute readings stay in the expanded area, where the
		* sentence `18k / 300k (80%)` is spelled out.
		* @param usage - the role's resolved usage.
		* @returns e.g. `80%`, `241k`, or `—`.
		*/
		function rowUsage(usage) {
			if (usage.ratio !== void 0) return percentOf(usage.ratio);
			const estimated = usage.estimatedTokens;
			if (estimated === void 0) return "—";
			return formatTokens(estimated);
		}
		/**
		* One role's full usage reading, for the expanded area.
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
		/** The copy key for the chip's one full sentence, by what it has to report. */
		function chipAriaKey(state) {
			return state === "over" ? "chipAriaOver" : state === "running" ? "chipAriaRunning" : "chipAria";
		}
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
		/**
		* Every editable field's copy, so a new field cannot arrive unlabelled.
		*
		* `model` and `preset` have no hint: they are lists taken from the host, and a
		* list explains itself in a way a sentence about a text field does not. The
		* budget's labels are used only by the form that shows the chosen form's one
		* number, because the two fields are never on screen at once.
		*/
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
			maxDepth: {
				label: "roleFieldMaxDepth",
				hint: "roleFieldMaxDepthHint"
			}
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
		* Which budget form one role is set to.
		*
		* An absolute cap wins over a share (`resolveUsage` decides the same way), so a
		* role carrying both is shown on the cap. `role_create` can still produce that
		* pair; the panel path cannot, because switching the form writes both keys.
		*/
		function budgetModeOf(role) {
			return role.budgetLimitTokens === void 0 ? "ratio" : "tokens";
		}
		/**
		* The patch that makes one budget form the role's own.
		*
		* Two keys, always: the chosen form's value and `null` for the other. Writing
		* only one would leave a role carrying both forms, which is the state the single
		* control exists to make unreachable.
		* @param mode - the form the user picked.
		* @param value - its value, or `null` while it is empty.
		* @returns the patch body.
		*/
		function budgetPatchOf(mode, value) {
			return mode === "tokens" ? {
				budget_tokens: value,
				budget_ratio: null
			} : {
				budget_ratio: value,
				budget_tokens: null
			};
		}
		/** The percent one stored share shows in the control. */
		function percentTextOf(ratio) {
			return ratio === void 0 ? "" : String(Math.round(ratio * 100));
		}
		/** The text one stored field shows. */
		function fieldText(role, field) {
			const value = role[field];
			return value === void 0 ? "" : String(value);
		}
		/**
		* Read what a field's text means, using the bounds the host's own reader
		* enforces (`src/role-fields.ts`): an integer budget of at least one, a share
		* strictly inside the engine threshold, and a depth cap up to 64.
		*
		* The share is read as the **percent** the control shows: `50` means half the
		* window, and the ratio it returns is `0.5`. Nobody types `0.5` at a form that
		* prints `%`, and a control that accepted both would be two answers to one
		* question.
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
					const percent = Number(trimmed);
					if (!Number.isFinite(percent) || percent < 1 || percent > 79) return { kind: "invalid" };
					return {
						kind: "set",
						value: Math.round(percent) / 100
					};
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
		/** Whether compaction of this role has to wake a dormant child first. */
		function compactWakesChild(role) {
			return activityOf(role) === "dormant";
		}
		/** Whether deleting this role offers to stop a child that is running right now. */
		function deleteOffersStop(role) {
			return activityOf(role) === "running";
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
		/**
		* One band name, defaulting to `unknown` for a name this build does not know.
		*
		* `unknown` is the host's own word for "no comparable reading", and it is also
		* what a newer host's band degrades to here. The panel draws such a row as a
		* dash rather than a word, so the degradation costs a number, not a mystery.
		*/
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
		/** One optional string on a catalogue row; a wrong type drops the row. */
		function catalogueText(record, key) {
			const value = record[key];
			return typeof value === "string" && value !== "" ? value : void 0;
		}
		/** Read the presets half of the options body, dropping rows it cannot use. */
		function readPresetOptions(raw) {
			if (!Array.isArray(raw)) return void 0;
			const presets = [];
			for (const entry of raw) {
				if (!isRecord(entry)) continue;
				const id = catalogueText(entry, "id");
				if (id === void 0) continue;
				const name = catalogueText(entry, "name");
				const description = catalogueText(entry, "description");
				const broken = catalogueText(entry, "broken");
				presets.push({
					id,
					isDefault: entry.isDefault === true,
					...name === void 0 ? {} : { name },
					...description === void 0 ? {} : { description },
					...broken === void 0 ? {} : { broken }
				});
			}
			return presets;
		}
		/** Read the models half of the options body, dropping rows it cannot use. */
		function readModelOptions(raw) {
			if (!Array.isArray(raw)) return void 0;
			const groups = [];
			for (const entry of raw) {
				if (!isRecord(entry)) continue;
				const provider = catalogueText(entry, "provider");
				if (provider === void 0) continue;
				const providerName = catalogueText(entry, "providerName") ?? provider;
				const models = [];
				if (Array.isArray(entry.models)) for (const model of entry.models) {
					if (!isRecord(model)) continue;
					const id = catalogueText(model, "id");
					if (id === void 0) continue;
					models.push({
						id,
						name: catalogueText(model, "name") ?? id
					});
				}
				if (models.length > 0) groups.push({
					provider,
					providerName,
					models
				});
			}
			return groups;
		}
		/**
		* Read the options route's body.
		*
		* Nothing here throws: the route is a convenience in front of a form, and a
		* catalogue the host could not produce is simply absent. A malformed body is
		* the same absence, because the alternative is a panel that cannot be used to
		* change a role at all.
		* @param payload - the parsed response, or anything else.
		* @returns whichever catalogues the body carries.
		*/
		function readRoleOptions(payload) {
			if (!isRecord(payload)) return {};
			const presets = payload.presets === void 0 ? void 0 : readPresetOptions(payload.presets);
			const models = payload.models === void 0 ? void 0 : readModelOptions(payload.models);
			return {
				...presets === void 0 ? {} : { presets },
				...models === void 0 ? {} : { models }
			};
		}
		/**
		* The names of the shipped presets, which publish no name of their own.
		*
		* Only the four ids this build knows get a word. A preset the host adds later
		* shows up under its id until a copy key is added here — a degradation worth
		* naming in a comment rather than mistaking for a defect.
		*/
		const PRESET_NAME_KEYS = {
			standard: "rolePresetStandard",
			ptc: "rolePresetPtc",
			minimal: "rolePresetMinimal",
			cordis: "rolePresetCordis"
		};
		/** The label one preset shows. */
		function presetLabel(preset, t) {
			const fallback = PRESET_NAME_KEYS[preset.id];
			return preset.name ?? (fallback === void 0 ? preset.id : t(fallback));
		}
		/**
		* The presets a role's control offers.
		*
		* Two things the catalogue cannot say on its own: a preset that failed to
		* activate is listed but not selectable (with the reason in its label), and a
		* role pinned to a preset this deployment no longer declares keeps its current
		* value as an extra option — silently jumping the role to the default would be
		* a change nobody asked for.
		* @param presets - the catalogue, or `undefined` when the deployment serves none.
		* @param current - the role's own preset, when it has one.
		* @param t - copy for this namespace.
		* @returns the choices, empty when there is no catalogue to offer.
		*/
		function presetChoices(presets, current, t) {
			if (presets === void 0) return [];
			const choices = presets.map((preset) => {
				const label = presetLabel(preset, t);
				return {
					value: preset.id,
					label: preset.broken === void 0 ? label : `${label} · ${t("rolePresetBroken")}`,
					...preset.description === void 0 ? {} : { description: preset.description },
					...preset.broken === void 0 ? {} : { disabled: true }
				};
			});
			if (current !== void 0 && !presets.some((preset) => preset.id === current)) choices.push({
				value: current,
				label: current
			});
			return choices;
		}
		/**
		* The models a role's control offers.
		*
		* Each value is the `provider/model` route the role field stores; the label
		* carries the model's name and the route beside it, which is how the host's own
		* subagent settings present a model. A route the catalogue does not carry (the
		* provider was removed, or the role pins a bare model id) is kept as an
		* ungrouped first option instead of being dropped.
		* @param groups - the catalogue, or `undefined` when the deployment serves none.
		* @param current - the role's own route, when it has one.
		* @returns the choices, empty when there is no catalogue to offer.
		*/
		function modelChoices(groups, current) {
			if (groups === void 0) return [];
			const choices = [];
			const seen = /* @__PURE__ */ new Set();
			for (const group of groups) for (const model of group.models) {
				const value = `${group.provider}/${model.id}`;
				if (seen.has(value)) continue;
				seen.add(value);
				choices.push({
					value,
					label: `${model.name} · ${value}`,
					group: group.providerName
				});
			}
			if (current !== void 0 && !seen.has(current)) choices.unshift({
				value: current,
				label: current
			});
			return choices;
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
		/**
		* The host path the panel reads the host's catalogues from.
		*
		* A second prefix on the host side, never `/roles/options`: everything below
		* `/roles/` is a write action. Reconciled against `src/routes.ts` by the same
		* test that checks {@link ROLES_PATH}.
		*/
		const OPTIONS_PATH = "/dsh-enhanced-subagent/options";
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
		* The catalogues one session's panel has already read.
		*
		* Keyed by session and holding the promise, so two rows expanded in a row share
		* one request. The catalogues do not change while a page lives (they are the
		* deployment's declarations), which is why nothing re-reads them after a write.
		*/
		const optionReads = /* @__PURE__ */ new Map();
		/**
		* Read the host's model and preset catalogues, once per session.
		*
		* A failure is not cached: the field falls back to its text control for now,
		* and expanding a row again asks once more. Nothing here throws, because the
		* panel must stay usable when a catalogue is not.
		* @param sessionId - the session whose panel is asking.
		* @returns whichever catalogues the host could report.
		*/
		function loadOptions(sessionId) {
			const existing = optionReads.get(sessionId);
			if (existing !== void 0) return existing;
			const read = (async () => {
				try {
					const response = await fetch(`${OPTIONS_PATH}?session=${encodeURIComponent(sessionId)}`, {
						headers: { Accept: "application/json" },
						cache: "no-store"
					});
					const payload = await response.json().catch(() => void 0);
					if (!response.ok) throw new Error(messageOf(payload, `${response.status} ${response.statusText}`));
					return readRoleOptions(payload);
				} catch {
					optionReads.delete(sessionId);
					return {};
				}
			})();
			optionReads.set(sessionId, read);
			return read;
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
		/**
		* The conversation header's role chip.
		*
		* It answers one question before a click: does this conversation have roles,
		* and is there anything about them that changes what I do next? The count comes
		* from the same store the role panel reads, so the chip and the panel cannot
		* disagree about it.
		*
		* What it deliberately does not do is name a state. The header is a row of
		* text actions — the host's own subagent count sits in the same row — and a
		* bordered pill with a status word in it was the one control there that spoke
		* another vocabulary. So the chip reports a number and, when the session is not
		* calm, one glyph: a red dot for "over budget" (which outranks everything,
		* because it changes whether the next assignment is accepted) and a spinner for
		* "something is running". The sentence behind the glyph is the accessible name
		* and the tooltip, exactly where the host puts its own state words.
		*
		* A conversation without roles renders nothing at all, which is why the header
		* looks untouched in every session that never used the plugin. A read that has
		* not landed yet, or one the host refused, also renders nothing: an empty
		* header is honest, an error chip is not what a header is for (the panel is
		* where that failure is explained).
		*/
		/**
		* The chip's materials: the same text action the header's other counts use.
		*
		* No border and no fill, 12px/18px, 28px tall — the host's subagent count in
		* this row sets that bar. Colour and background are inline state, because a
		* bundle with no stylesheet has no `:hover` (see the component below).
		*/
		const styles$2 = {
			chip: {
				display: "inline-flex",
				gap: "5px",
				alignItems: "center",
				boxSizing: "border-box",
				minHeight: "28px",
				maxWidth: "100%",
				minWidth: 0,
				border: 0,
				borderRadius: "var(--dsw-radius-md)",
				background: "transparent",
				padding: "3px 6px",
				font: "inherit",
				fontSize: "12px",
				lineHeight: "1.5",
				cursor: "pointer"
			},
			label: {
				overflow: "hidden",
				textOverflow: "ellipsis",
				whiteSpace: "nowrap"
			},
			over: {
				display: "inline-block",
				width: "6px",
				height: "6px",
				borderRadius: "50%",
				background: "var(--dsw-alias-state-error-primary)",
				flex: "0 0 auto"
			},
			running: {
				display: "inline-block",
				flex: "0 0 auto",
				color: "var(--dsw-alias-label-secondary)"
			}
		};
		/** Whether this page asks for reduced motion, when it can be asked at all. */
		function prefersReducedMotion$1() {
			if (typeof window === "undefined") return false;
			return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
		}
		/**
		* The "something is running" glyph: a 12px arc, turning unless the page asked
		* for less motion.
		*
		* SMIL rather than a CSS animation because the bundle ships no stylesheet, so
		* there is nowhere to declare `@keyframes`. The arc alone still reads as a
		* spinner's track-to-head shape when motion is off, which is why the static
		* fallback is this glyph and not nothing.
		* @param props.motion - whether to animate.
		* @returns the glyph.
		*/
		function RunningGlyph({ motion }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				width: "12",
				height: "12",
				viewBox: "0 0 24 24",
				"aria-hidden": "true",
				style: styles$2.running,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("g", { children: [motion ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("animateTransform", {
					attributeName: "transform",
					type: "rotate",
					from: "0 12 12",
					to: "360 12 12",
					dur: "1s",
					repeatCount: "indefinite"
				}) : null, /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: "M 12 3 A 9 9 0 0 1 21 12",
					fill: "none",
					stroke: "currentColor",
					strokeWidth: "3",
					strokeLinecap: "round"
				})] })
			});
		}
		/**
		* The session-header role chip.
		* @param props - the slot's standard session props plus the bound copy and navigation.
		* @returns the chip, or `null` when this conversation has no roles to report.
		*/
		function RolesChip({ sessionId, t, openTab }) {
			const snapshot = useRolesSnapshot(sessionId, true);
			const [hovered, setHovered] = (0, react.useState)(false);
			const [focused, setFocused] = (0, react.useState)(false);
			const state = chipState(snapshot.roles);
			if (state === null) return null;
			const roles = snapshot.roles;
			const count = roles.length;
			const running = roles.filter((role) => activityOf(role) === "running").length;
			const over = roles.filter((role) => bandOf(role) === "over").length;
			const sentence = t(chipAriaKey(state)).replace("{count}", String(count)).replace("{running}", String(running)).replace("{over}", String(over));
			const lit = hovered || focused;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				style: {
					...styles$2.chip,
					color: lit ? "var(--dsw-alias-label-primary)" : "var(--dsw-alias-label-tertiary)",
					background: hovered ? "var(--dsw-alias-interactive-bg-hover)" : "transparent"
				},
				title: sentence,
				"aria-label": sentence,
				onPointerEnter: () => {
					setHovered(true);
				},
				onPointerLeave: () => {
					setHovered(false);
				},
				onFocus: () => {
					setFocused(true);
				},
				onBlur: () => {
					setFocused(false);
				},
				onClick: () => {
					openTab(sessionId);
				},
				children: [state === "over" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: styles$2.over,
					"aria-hidden": "true"
				}) : state === "running" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RunningGlyph, { motion: !prefersReducedMotion$1() }) : null, /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: styles$2.label,
					children: t(chipKey(count)).replace("{count}", String(count))
				})]
			});
		}
		// src/client/panel.tsx
		/**
		* The 角色 tab of the right Sidebar.
		*
		* One 40px row per role the conversation defines, and one expanded row to see
		* and edit a role's own settings. The panel never dispatches work: delegating
		* stays with the model, so a person and the model cannot both push assignments
		* at one child.
		*
		* The row is deliberately small. It answers three questions — who, is it
		* working, how full is it — with a disclosure arrow, a glyph, a name, and a
		* percentage. Everything else (the description, the child session, the result
		* count, the actions) waits behind the expansion, because a list of four roles
		* has to fit on one screen and a reader should not have to learn a state
		* machine to skim it.
		*
		* Every value the settings fields accept comes from a control: the model and
		* the preset are lists the host reports, the budget is a choice of form plus one
		* number, and the depth cap is a small integer. A role's own value is the only
		* text a person can still type — the persona (and, on a deployment with no
		* catalogues, the model and preset routes, which is where the fallback says so).
		*
		* Numbers come from the host's own view (`role_list`'s), through the shared
		* store the header chip also reads, so the two surfaces never show two
		* readings. A write goes to the route, and the table is re-read in the same
		* interaction that wrote it rather than up to one poll later.
		*
		* Which activity a role is in, what a usage reading says on a row, how the
		* budget is edited and how a catalogue becomes choices are decided in
		* `panel-model.ts`; this file only turns those answers into controls. That split
		* is why the tests can reach the decisions without a React renderer.
		*/
		/**
		* The materials this panel draws with.
		*
		* A row is a line, not a card: no border, 40px, a hover wash and `radius-md`.
		* The only rule left in the panel separates the expanded editor from the row it
		* belongs to.
		*/
		const styles$1 = {
			page: {
				display: "flex",
				flexDirection: "column",
				gap: "4px",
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
				margin: 0,
				padding: 0,
				listStyle: "none"
			},
			row: {
				display: "flex",
				alignItems: "center",
				gap: "8px",
				boxSizing: "border-box",
				width: "100%",
				minHeight: "40px",
				padding: "4px 6px",
				border: 0,
				borderRadius: "var(--dsw-radius-md)",
				background: "transparent",
				font: "inherit",
				textAlign: "left",
				color: "var(--dsw-alias-label-primary)",
				cursor: "pointer"
			},
			chevron: {
				flex: "0 0 auto",
				fontSize: "10px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)"
			},
			glyph: {
				display: "inline-flex",
				flex: "0 0 auto",
				alignItems: "center",
				justifyContent: "center",
				width: "14px",
				height: "14px"
			},
			dot: {
				display: "inline-block",
				width: "6px",
				height: "6px",
				borderRadius: "50%"
			},
			hollow: {
				display: "inline-block",
				boxSizing: "border-box",
				width: "6px",
				height: "6px",
				borderRadius: "50%",
				border: "0.5px solid var(--dsw-alias-border-l4)"
			},
			spinning: {
				display: "inline-block",
				color: "var(--dsw-alias-label-secondary)"
			},
			name: {
				flex: "1 1 auto",
				minWidth: 0,
				fontSize: "13px",
				fontWeight: 500,
				lineHeight: 1.5,
				overflow: "hidden",
				textOverflow: "ellipsis",
				whiteSpace: "nowrap"
			},
			usage: {
				flex: "0 0 auto",
				fontSize: "12px",
				lineHeight: 1.5,
				textAlign: "right",
				whiteSpace: "nowrap",
				color: "var(--dsw-alias-label-tertiary)",
				fontVariantNumeric: "tabular-nums"
			},
			rowAction: {
				flex: "0 0 auto",
				border: 0,
				background: "none",
				padding: 0,
				font: "inherit",
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)",
				cursor: "pointer"
			},
			detail: {
				display: "flex",
				flexDirection: "column",
				gap: "10px",
				padding: "2px 6px 12px 28px"
			},
			description: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)",
				overflowWrap: "anywhere"
			},
			fact: {
				display: "flex",
				flexWrap: "wrap",
				gap: "2px 6px",
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)",
				fontVariantNumeric: "tabular-nums"
			},
			separator: { color: "var(--dsw-alias-label-tertiary)" },
			over: {
				margin: 0,
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-state-error-primary)"
			},
			actions: {
				display: "flex",
				gap: "12px",
				alignItems: "center",
				justifyContent: "flex-end"
			},
			action: {
				border: 0,
				background: "none",
				padding: 0,
				font: "inherit",
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)",
				cursor: "pointer"
			},
			danger: {
				border: 0,
				background: "none",
				padding: 0,
				font: "inherit",
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-state-error-primary)",
				cursor: "pointer"
			},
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
			fieldMeta: {
				display: "inline-flex",
				gap: "8px",
				alignItems: "baseline",
				flex: "0 0 auto"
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
			reset: {
				border: 0,
				background: "none",
				padding: 0,
				font: "inherit",
				fontSize: "11px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-secondary)",
				cursor: "pointer",
				textDecoration: "underline"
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
			numberRow: {
				display: "flex",
				gap: "6px",
				alignItems: "center"
			},
			suffix: {
				fontSize: "12px",
				lineHeight: 1.5,
				color: "var(--dsw-alias-label-tertiary)"
			},
			choices: {
				display: "flex",
				flexDirection: "column",
				gap: "2px"
			},
			choice: {
				display: "flex",
				gap: "6px",
				alignItems: "center",
				fontSize: "12px",
				lineHeight: 1.5,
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
				borderRadius: "var(--dsw-radius-md)",
				border: "0.5px solid var(--dsw-alias-border-l2)",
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
		/** One glyph size for every state the row can be in. */
		const GLYPH_SIZE = 12;
		/**
		* The row's activity glyph: a spinner while the child is inside a turn, a
		* filled dot for a resident-but-idle child, and a hollow dot when there is no
		* live agent at all.
		*
		* The three shapes are the host's own vocabulary (`StateDot`'s ongoing/idle
		* states, plus the hollow variant this plugin needs for "no child right now").
		* The words behind them live in the row's accessible name.
		* @param props.activity - what the role is doing.
		* @param props.motion - whether the page allows the spinner to turn.
		* @returns the glyph.
		*/
		function ActivityGlyph({ activity, motion }) {
			if (activity === "dormant") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				style: styles$1.hollow,
				"aria-hidden": "true"
			});
			if (activity === "idle") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				style: {
					...styles$1.dot,
					background: "var(--dsw-alias-label-tertiary)"
				},
				"aria-hidden": "true"
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				width: GLYPH_SIZE,
				height: GLYPH_SIZE,
				viewBox: "0 0 24 24",
				"aria-hidden": "true",
				style: styles$1.spinning,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("g", { children: [motion ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("animateTransform", {
					attributeName: "transform",
					type: "rotate",
					from: "0 12 12",
					to: "360 12 12",
					dur: "1s",
					repeatCount: "indefinite"
				}) : null, /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: "M 12 3 A 9 9 0 0 1 21 12",
					fill: "none",
					stroke: "currentColor",
					strokeWidth: "3",
					strokeLinecap: "round"
				})] })
			});
		}
		/** Whether this page asks for reduced motion, when it can be asked at all. */
		function prefersReducedMotion() {
			if (typeof window === "undefined") return false;
			return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
		}
		/**
		* The label row of one field: its name, whether it is overridden, and the way
		* back to the default.
		*
		* The reset button only exists while there is something to reset, which is what
		* makes "leave it empty to inherit" a rule a person never has to remember.
		*/
		function FieldHead(props) {
			const { t, label, source, busy, onReset } = props;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: styles$1.fieldHead,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: styles$1.fieldLabel,
					children: t(label)
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
					style: styles$1.fieldMeta,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: source === "overridden" ? styles$1.overridden : styles$1.inherited,
						children: t(fieldSourceKey(source))
					}), source === "overridden" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						style: styles$1.reset,
						disabled: busy,
						onClick: onReset,
						children: t("roleReset")
					}) : null]
				})]
			});
		}
		/** The hint and the validation line under one control. */
		function FieldFoot(props) {
			const { t, hint, invalid, note } = props;
			if (hint === void 0 && !invalid && note === void 0) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				hint === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: styles$1.hint,
					children: t(hint)
				}),
				note === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: styles$1.hint,
					children: note
				}),
				invalid ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: styles$1.failed,
					children: t("roleInvalidValue")
				}) : null
			] });
		}
		/**
		* One free-text field: the persona, the depth cap, and the model/preset routes
		* on a deployment that serves no catalogue for them.
		*
		* The draft is local so a half-typed number is not a write; the host stays the
		* source of truth, so a re-read that returns a different value replaces it.
		*/
		function TextField(props) {
			const { t, role, field, busy, multiline, stored, note, onCommit } = props;
			const copy = ROLE_FIELD_COPY[field];
			const [draft, setDraft] = (0, react.useState)(stored);
			const [invalid, setInvalid] = (0, react.useState)(false);
			const [sent, setSent] = (0, react.useState)(void 0);
			(0, react.useEffect)(() => {
				setDraft(stored);
				setInvalid(false);
				setSent(void 0);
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
			const control = multiline ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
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
				type: "text",
				inputMode: field === "model" || field === "preset" || field === "persona" ? void 0 : "numeric",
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
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: styles$1.field,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(FieldHead, {
						t,
						label: copy.label,
						source,
						busy,
						onReset: () => {
							onCommit({ kind: "clear" });
						}
					}),
					control,
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(FieldFoot, {
						t,
						hint: copy.hint,
						invalid,
						note
					})
				]
			});
		}
		/**
		* The choices one `<select>` shows, grouped when the catalogue said how.
		*
		* A native select is the host's own control for a finite list (the settings
		* form reaches for one whenever a field has choices), and an `<optgroup>` is
		* how it shows two providers' models without inventing a second column.
		* @param props.t - copy for this namespace.
		* @param props.label - the control's accessible name.
		* @param props.value - the current value, or `''` for "follow the default".
		* @param props.choices - every choice, in catalogue order.
		* @param props.busy - whether a write is in flight.
		* @param props.onPick - called with the chosen value; `''` means clear.
		* @returns the select.
		*/
		function ChoiceSelect(props) {
			const { t, label, value, choices, busy, onPick } = props;
			/** Choices in group order, with the ungrouped ones first. */
			const grouped = [];
			for (const choice of choices) {
				const last = grouped.find((entry) => entry.group === choice.group);
				if (last === void 0) grouped.push({
					group: choice.group,
					options: [choice]
				});
				else last.options.push(choice);
			}
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
				style: styles$1.input,
				"aria-label": t(label),
				disabled: busy,
				value,
				onChange: (event) => {
					onPick(event.target.value);
				},
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
					value: "",
					children: t("rolePickDefault")
				}), grouped.map((entry) => entry.group === void 0 ? entry.options.map((choice) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
					value: choice.value,
					title: choice.description,
					disabled: choice.disabled === true,
					children: choice.label
				}, choice.value)) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("optgroup", {
					label: entry.group,
					children: entry.options.map((choice) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
						value: choice.value,
						title: choice.description,
						disabled: choice.disabled === true,
						children: choice.label
					}, choice.value))
				}, entry.group))]
			});
		}
		/** The one field whose value is a choice of form rather than a number. */
		function BudgetField(props) {
			const { t, role, busy, onMode, onCommit, onReset } = props;
			const [chosen, setChosen] = (0, react.useState)(void 0);
			const mode = chosen ?? budgetModeOf(role);
			const field = mode === "tokens" ? "budgetLimitTokens" : "budgetRatio";
			const stored = mode === "tokens" ? fieldText(role, "budgetLimitTokens") : percentTextOf(role.budgetRatio);
			const copy = ROLE_FIELD_COPY[field];
			const [draft, setDraft] = (0, react.useState)(stored);
			const [invalid, setInvalid] = (0, react.useState)(false);
			const [sent, setSent] = (0, react.useState)(void 0);
			(0, react.useEffect)(() => {
				setDraft(stored);
				setInvalid(false);
				setSent(void 0);
			}, [stored]);
			const overridden = role.budgetRatio !== void 0 || role.budgetLimitTokens !== void 0;
			/** Write the number, or report that this field cannot hold it. */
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
				onCommit(field, input);
			};
			/** Both forms side by side would be two answers to one question; radios pick one. */
			const radio = (option, label) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
				style: styles$1.choice,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
					type: "radio",
					name: `budget-form-${role.roleId}`,
					checked: mode === option,
					disabled: busy,
					onChange: () => {
						setChosen(option);
						onMode(option);
					}
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t(label) })]
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: styles$1.field,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(FieldHead, {
						t,
						label: "roleBudgetMode",
						source: overridden ? "overridden" : "inherited",
						busy,
						onReset: () => {
							setChosen(void 0);
							onReset();
						}
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						style: styles$1.choices,
						children: [radio("ratio", "roleBudgetModeRatio"), radio("tokens", "roleBudgetModeTokens")]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						style: styles$1.numberRow,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							style: styles$1.input,
							"aria-label": t(copy.label),
							type: "text",
							inputMode: "numeric",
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
						}), mode === "ratio" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							style: styles$1.suffix,
							children: "%"
						}) : null]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(FieldFoot, {
						t,
						hint: copy.hint,
						invalid
					})
				]
			});
		}
		/**
		* One role: the collapsed line, and behind it everything a person came for.
		*/
		function RoleRow(props) {
			const { t, role, open, busy, options, confirmation, onToggle, onWrite, onBudgetMode, onResetBudget, onPick, onCompact, onDelete, onConfirm } = props;
			const [hovered, setHovered] = (0, react.useState)(false);
			const activity = activityOf(role);
			const usage = rowUsage(role.usage);
			const over = bandOf(role) === "over";
			const results = resultsOf(role);
			const presets = presetChoices(options.presets, role.preset, t);
			const models = modelChoices(options.models, role.model);
			const rowLabel = t("roleRowAria").replace("{role}", role.roleId).replace("{state}", t(activityLabelKey(activity))).replace("{usage}", usage);
			const roleId = role.roleId;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					role: "button",
					tabIndex: 0,
					style: {
						...styles$1.row,
						background: hovered ? "var(--dsw-alias-interactive-bg-hover)" : "transparent"
					},
					"aria-expanded": open,
					"aria-label": rowLabel,
					onPointerEnter: () => {
						setHovered(true);
					},
					onPointerLeave: () => {
						setHovered(false);
					},
					onClick: onToggle,
					onKeyDown: (event) => {
						if (event.key !== "Enter" && event.key !== " ") return;
						event.preventDefault();
						onToggle();
					},
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							style: styles$1.chevron,
							"aria-hidden": "true",
							children: open ? "▾" : "▸"
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							style: styles$1.glyph,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ActivityGlyph, {
								activity,
								motion: !prefersReducedMotion()
							})
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							style: styles$1.name,
							children: roleId
						}),
						over && canCompact(role) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							style: styles$1.rowAction,
							disabled: busy,
							"aria-label": t("roleCompactRole").replace("{role}", roleId),
							onClick: (event) => {
								event.stopPropagation();
								onCompact();
							},
							children: t("roleCompact")
						}) : null,
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							style: styles$1.usage,
							title: usage === "—" ? t("roleUsageNone") : usageLabel(role.usage),
							children: usage
						})
					]
				}),
				open ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					style: styles$1.detail,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							style: styles$1.description,
							children: role.description
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
							style: styles$1.fact,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: usageLabel(role.usage) }),
								role.slot === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									style: styles$1.separator,
									"aria-hidden": "true",
									children: "·"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("roleDetailChild").replace("{id}", shortId(role.slot.childId)) })] }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									style: styles$1.separator,
									"aria-hidden": "true",
									children: "·"
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t(resultsKey(results)).replace("{count}", String(results)) })
							]
						}),
						over ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							style: styles$1.over,
							children: t("roleOverNote")
						}) : null,
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							style: styles$1.editor,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									style: styles$1.editorHint,
									children: t("roleEditHint")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextField, {
									t,
									role,
									field: "persona",
									busy,
									multiline: true,
									stored: fieldText(role, "persona"),
									onCommit: (input) => {
										onWrite("persona", input);
									}
								}),
								presets.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextField, {
									t,
									role,
									field: "preset",
									busy,
									multiline: false,
									stored: fieldText(role, "preset"),
									note: t("roleFieldPresetCatalogUnavailable"),
									onCommit: (input) => {
										onWrite("preset", input);
									}
								}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									style: styles$1.field,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(FieldHead, {
										t,
										label: "roleFieldPreset",
										source: fieldSource(role, "preset"),
										busy,
										onReset: () => {
											onWrite("preset", { kind: "clear" });
										}
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ChoiceSelect, {
										t,
										label: "roleFieldPreset",
										value: role.preset ?? "",
										choices: presets,
										busy,
										onPick: (value) => {
											onPick("preset", value);
										}
									})]
								}),
								models.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextField, {
									t,
									role,
									field: "model",
									busy,
									multiline: false,
									stored: fieldText(role, "model"),
									note: t("roleFieldModelCatalogUnavailable"),
									onCommit: (input) => {
										onWrite("model", input);
									}
								}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									style: styles$1.field,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(FieldHead, {
											t,
											label: "roleFieldModel",
											source: fieldSource(role, "model"),
											busy,
											onReset: () => {
												onWrite("model", { kind: "clear" });
											}
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ChoiceSelect, {
											t,
											label: "roleFieldModel",
											value: role.model ?? "",
											choices: models,
											busy,
											onPick: (value) => {
												onPick("model", value);
											}
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											style: styles$1.hint,
											children: t("roleFieldModelHint")
										})
									]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(BudgetField, {
									t,
									role,
									busy,
									onMode: onBudgetMode,
									onCommit: (field, input) => {
										onWrite(field, input);
									},
									onReset: onResetBudget
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextField, {
									t,
									role,
									field: "maxDepth",
									busy,
									multiline: false,
									stored: fieldText(role, "maxDepth"),
									onCommit: (input) => {
										onWrite("maxDepth", input);
									}
								}),
								budgetFormsClash(role) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									style: styles$1.note,
									children: t("roleBudgetBothSet")
								}) : null
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							style: styles$1.actions,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								style: styles$1.action,
								disabled: busy || !canCompact(role),
								"aria-label": t("roleCompactRole").replace("{role}", roleId),
								title: role.slot === null ? t("roleCompactNoChild") : activity === "running" ? t("roleCompactRunning") : void 0,
								onClick: onCompact,
								children: t("roleCompact")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								style: styles$1.action,
								disabled: busy,
								"aria-label": t("roleDeleteRole").replace("{role}", roleId),
								onClick: onDelete,
								children: t("roleDelete")
							})]
						})
					]
				}) : null,
				confirmation === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: styles$1.detail,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						style: styles$1.confirm,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								style: styles$1.confirmText,
								children: confirmation.kind === "compact" ? t("roleCompactColdConfirm") : t("roleDeleteConfirm").replace("{role}", roleId)
							}),
							confirmation.kind === "delete" && deleteOffersStop(role) ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								style: styles$1.check,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									type: "checkbox",
									checked: confirmation.stop,
									onChange: (event) => {
										onConfirm({
											...confirmation,
											stop: event.target.checked
										});
									}
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("roleDeleteStop") })]
							}) : null,
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								style: styles$1.confirmActions,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									style: confirmation.kind === "delete" ? styles$1.danger : styles$1.action,
									disabled: busy,
									onClick: () => {
										onConfirm(confirmation);
									},
									children: t("roleConfirm")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									style: styles$1.action,
									onClick: () => {
										onConfirm(void 0);
									},
									children: t("roleCancel")
								})]
							})
						]
					})
				})
			] });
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
			const [options, setOptions] = (0, react.useState)({});
			(0, react.useEffect)(() => {
				if (expanded === void 0) return;
				let cancelled = false;
				loadOptions(sessionId).then((loaded) => {
					if (!cancelled) setOptions(loaded);
				});
				return () => {
					cancelled = true;
				};
			}, [expanded, sessionId]);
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
			/** Send one patch of raw wire keys, re-reading the table in the same interaction. */
			const writePatch = (role, patch) => {
				run(role.roleId, async () => {
					await sendAction("update", {
						session: sessionId,
						roleId: role.roleId,
						patch
					});
					await refresh(sessionId);
				});
			};
			/** Compact one role, waking a dormant child only when asked to. */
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
			/** Ask before a write that does something a person cannot take back cheaply. */
			const askCompact = (role) => {
				if (compactWakesChild(role)) setConfirmation({
					roleId: role.roleId,
					kind: "compact",
					stop: false
				});
				else compact(role, false);
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: styles$1.page,
				children: [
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
						children: snapshot.roles.map((role) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RoleRow, {
							t,
							role,
							open: expanded === role.roleId,
							busy: busy === role.roleId,
							options,
							confirmation: confirmation?.roleId === role.roleId ? confirmation : void 0,
							onToggle: () => {
								setExpanded((current) => current === role.roleId ? void 0 : role.roleId);
								setConfirmation(void 0);
							},
							onWrite: (field, input) => {
								writeField(role, field, input);
							},
							onBudgetMode: (mode) => {
								writePatch(role, budgetPatchOf(mode, mode === "tokens" ? role.budgetLimitTokens ?? null : role.budgetRatio ?? null));
							},
							onResetBudget: () => {
								writePatch(role, budgetPatchOf(budgetModeOf(role), null));
							},
							onPick: (field, value) => {
								writeField(role, field, value === "" ? { kind: "clear" } : {
									kind: "set",
									value
								});
							},
							onCompact: () => {
								askCompact(role);
							},
							onDelete: () => {
								setConfirmation({
									roleId: role.roleId,
									kind: "delete",
									stop: false
								});
							},
							onConfirm: (pending) => {
								setConfirmation(void 0);
								if (pending === void 0) return;
								if (pending.kind === "compact") compact(role, true);
								else remove(role, pending.stop);
							}
						}, role.roleId))
					}) : snapshot.status === "loading" || snapshot.status === "idle" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles$1.intro,
						children: t("panelLoading")
					}) : snapshot.status === "error" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles$1.intro,
						children: t("panelEmpty")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						style: styles$1.intro,
						children: t("panelEmptyHint")
					})] }),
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
		* The percent one stored share shows.
		* @param ratio - the configured share.
		* @returns the whole percent the input holds.
		*/
		function percentOfRatio(ratio) {
			return Math.round(ratio * 100);
		}
		/**
		* The share a typed percent stands for.
		*
		* An empty or unreadable field is no value at all, which is what keeps a
		* half-cleared input from writing `0` over a working default.
		* @param text - the input's current text.
		* @returns the share, or `undefined` when the text is not a number.
		*/
		function ratioOfPercent(text) {
			const percent = numberFrom(text);
			return percent === void 0 ? void 0 : percent / 100;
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
			/**
			* One share's control, printed as a percentage.
			*
			* The stored value is a share (the arithmetic and the host's own bounds are
			* written in those), and the label says so in percent: `50` is half the
			* window. The fraction is the one unit the user never has to see.
			* @param field - the share being edited.
			* @param max - the highest whole percent this field accepts.
			* @returns the input.
			*/
			const ratioControl = (field, max) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
				style: styles.number,
				"aria-label": t(FIELD_COPY[field].label),
				type: "number",
				min: 1,
				max,
				step: 1,
				value: percentOfRatio(value[field]),
				onChange: (event) => {
					const ratio = ratioOfPercent(event.target.value);
					if (ratio !== void 0) write(field, ratio);
				}
			});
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
					case "budgetRatio": return ratioControl("budgetRatio", 79);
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
					case "watchRatio": return ratioControl("watchRatio", 99);
					case "approachRatio": return ratioControl("approachRatio", 99);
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
		*
		* What this file must not contain is just as much a contract: the wire names of
		* the usage bands (`quiet`, `watch`, `approaching`, `over`, `unknown`), of the
		* role lifecycle (`running`, `idle`, `cold`), the word `band`, and every tool
		* name (`role_create`, `role_dispatch`, `role_list`, `role_compact`,
		* `role_delete`, `subagent_once`). Those belong to the model-visible surface —
		* `role_list`, the runtime notice, a tool refusal — and a person reading the
		* panel meets the state as a glyph, not as a name. `test/panel-model.test.ts`
		* greps both dictionaries for them.
		*
		* The only Latin text a Chinese value may carry is `token`, `Agent`, `PTC`, and
		* `DSH`: they are the host's own nouns inside Chinese sentences, not a second
		* vocabulary for the plugin's states.
		*/
		/** This plugin's copy namespace. */
		const NS = "dshEnhancedSubagent";
		/** English dictionary; the key set is the contract. */
		const en = {
			settingsTitle: "Roles",
			settingsIntro: "Defaults for every conversation",
			settingsAdvanced: "Advanced",
			settingsAdvancedHint: "The defaults work without changing any of these.",
			settingsAdvancedOverridden: "{count} changed",
			settingsGroupBands: "Reporting thresholds",
			settingsGroupBandsHint: "When a role starts being reported on.",
			settingsGroupLimits: "Limits and timers",
			settingsGroupLimitsHint: "How many roles one conversation may define, and how long a wake may wait.",
			settingsOfficialSubagent: "Official subagent tool",
			settingsOfficialGuide: "Point at roles",
			settingsOfficialAllow: "Allow alongside roles",
			settingsOfficialGuideConsequence: "While a conversation has roles, the model is refused the official subagent tool and pointed at the roles; one-off work still gets its own throwaway subagent.",
			settingsOfficialAllowConsequence: "The official subagent tool stays available; the model is only advised to reuse its roles.",
			settingsBudgetRatio: "Budget share (%)",
			settingsBudgetRatioHint: "Percent of the model window; must stay below 80%, or a subagent may be compacted before its next task.",
			settingsBudgetRatioInactive: "Not in force: an absolute budget is set.",
			settingsBudgetTokens: "Absolute budget (tokens)",
			settingsBudgetTokensHint: "Filled in, this is the default cap for every role and the ratio stops applying. A role's own budget still wins over it.",
			settingsWatchRatio: "Start reporting usage (%)",
			settingsWatchRatioHint: "Results start carrying usage at this share.",
			settingsApproachRatio: "Start suggesting compaction (%)",
			settingsApproachRatioHint: "At this share the model is told to compact after the current batch; must exceed the reporting threshold above.",
			settingsMaxRoles: "Roles per conversation",
			settingsMaxRolesHint: "The most roles one conversation may define.",
			settingsWakeTimeout: "Wake timeout (seconds)",
			settingsWakeTimeoutHint: "How long compaction may wait for a woken subagent to go idle. Stored in milliseconds, shown here in seconds.",
			settingsModified: "Overridden",
			settingsRestore: "Restore defaults",
			settingsRejected: "The host did not accept that value",
			settingsSaveFailed: "Could not save: {error}",
			settingsLoading: "Loading settings…",
			settingsUnavailable: "This deployment does not serve these settings; the composed configuration is in force.",
			settingsApplied: "Changes apply from the next delegation; no reload is needed.",
			settingsDeploymentProvider: "Subagent backend",
			settingsDeploymentProviderHint: "Set by the deployment's own composition row, not from this page.",
			panelTitle: "Roles",
			panelGuideHint: "This conversation's roles and their usage",
			panelEmpty: "No roles in this conversation yet",
			panelEmptyHint: "The main agent creates them when it delegates",
			panelLoading: "Loading roles…",
			panelLoadFailed: "Could not read the roles: {error}",
			panelActionFailed: "The host refused that change: {error}",
			panelRetry: "Try again",
			stateRunning: "running",
			stateIdle: "idle",
			stateDormant: "not running",
			roleExpand: "Show {role}",
			roleCollapse: "Hide {role}",
			roleRowAria: "{role}, {state}, usage {usage}",
			roleUsageNone: "No reading yet",
			roleDetailChild: "Child session {id}",
			roleOverNote: "Over budget: compact first, or the next assignment is refused",
			roleCompact: "Compact",
			roleCompactRole: "Compact {role}",
			roleCompactRunning: "A running role cannot be compacted: wait for its current batch to finish",
			roleCompactNoChild: "This role has no subagent yet; the first delegation starts one",
			roleCompactColdConfirm: "Compacting wakes it first, costing one summary request and one acknowledgement turn. Compact anyway?",
			roleDelete: "Delete",
			roleDeleteRole: "Delete {role}",
			roleDeleteConfirm: "Delete role {role}? Its child session and history are kept",
			roleDeleteStop: "Also stop the running subagent",
			roleConfirm: "Confirm",
			roleCancel: "Cancel",
			roleResultsOne: "1 result",
			roleResultsOther: "{count} results",
			roleFieldInherited: "Default",
			roleFieldOverridden: "Overridden",
			roleReset: "Reset to default",
			rolePickDefault: "Default",
			roleFieldPersona: "Persona",
			roleFieldModel: "Model",
			roleFieldModelHint: "Applies to the next start or delegation; a child that is already running keeps its current model",
			roleFieldModelCatalogUnavailable: "This deployment provides no model list",
			roleFieldPreset: "Agent preset",
			roleFieldPresetCatalogUnavailable: "This deployment provides no preset list",
			rolePresetBroken: "Failed to load",
			rolePresetStandard: "Standard",
			rolePresetPtc: "PTC",
			rolePresetMinimal: "Minimal",
			rolePresetCordis: "Creator",
			roleBudgetMode: "Budget",
			roleBudgetModeRatio: "Share of the model window",
			roleBudgetModeTokens: "Fixed cap",
			roleFieldBudgetRatio: "Budget share",
			roleFieldBudgetRatioHint: "Percent of the model window; must stay below 80%",
			roleFieldBudgetTokens: "Budget cap",
			roleFieldBudgetTokensHint: "In tokens; replaces the share when set",
			roleFieldMaxDepth: "Max depth",
			roleFieldMaxDepthHint: "0 = this role cannot delegate further",
			roleEditHint: "Leave a field empty or reset it to use the default; changes apply from the next delegation",
			roleBudgetBothSet: "Both budget forms are set: the cap is in force",
			roleInvalidValue: "That value is outside what this field accepts",
			chipLabelOne: "1 role",
			chipLabelOther: "{count} roles",
			chipAria: "Open the roles panel ({count} roles)",
			chipAriaRunning: "Open the roles panel ({count} roles; {running} running)",
			chipAriaOver: "Open the roles panel ({count} roles; {over} over budget)"
		};
		/** Chinese dictionary. */
		const zh = {
			settingsTitle: "角色",
			settingsIntro: "对所有会话生效的默认值",
			settingsAdvanced: "高级设置",
			settingsAdvancedHint: "不改这些也能正常使用。",
			settingsAdvancedOverridden: "{count} 项已覆盖",
			settingsGroupBands: "提醒起点",
			settingsGroupBandsHint: "角色离上限还有多远时开始提醒。",
			settingsGroupLimits: "上限与等待",
			settingsGroupLimitsHint: "一个会话最多能建几个角色，以及一次唤醒最多等多久。",
			settingsOfficialSubagent: "官方子智能体工具",
			settingsOfficialGuide: "指向角色",
			settingsOfficialAllow: "允许并存",
			settingsOfficialGuideConsequence: "会话有角色时，拒绝官方子智能体工具，并把模型指向角色；一次性任务仍可交给一个用完即弃的子智能体。",
			settingsOfficialAllowConsequence: "官方子智能体工具照常可用，只在提示里建议优先复用角色。",
			settingsBudgetRatio: "预算比例（%）",
			settingsBudgetRatioHint: "占模型窗口的百分比，必须低于 80%，否则子智能体可能在新任务开始前被自动压缩。",
			settingsBudgetRatioInactive: "未生效：已设置绝对预算。",
			settingsBudgetTokens: "绝对预算（token）",
			settingsBudgetTokensHint: "填了就以它作为每个角色的默认上限，比例不再生效；角色自带的预算仍优先于它。",
			settingsWatchRatio: "用量提醒起点（%）",
			settingsWatchRatioHint: "子智能体用到这个比例时，结果行开始带用量。",
			settingsApproachRatio: "压缩提醒起点（%）",
			settingsApproachRatioHint: "用到这个比例时，模型会被告知在这批任务结束后压缩；必须高于上面的提醒起点。",
			settingsMaxRoles: "每会话角色数",
			settingsMaxRolesHint: "一个会话最多能定义多少个角色。",
			settingsWakeTimeout: "唤醒等待（秒）",
			settingsWakeTimeoutHint: "压缩最多等被唤醒的子智能体多久进入空闲。存的是毫秒，这里按秒显示。",
			settingsModified: "已覆盖",
			settingsRestore: "恢复默认",
			settingsRejected: "宿主没有接受这个值",
			settingsSaveFailed: "保存失败：{error}",
			settingsLoading: "正在载入设置…",
			settingsUnavailable: "当前部署没有提供这些设置，使用组合配置。",
			settingsApplied: "改动从下一次派活开始生效，不需要重载。",
			settingsDeploymentProvider: "子智能体后端",
			settingsDeploymentProviderHint: "由部署自己的组合行设置，本页不改。",
			panelTitle: "角色",
			panelGuideHint: "这个会话的角色与用量",
			panelEmpty: "这个会话还没有角色",
			panelEmptyHint: "派活时由主代理创建",
			panelLoading: "正在载入角色…",
			panelLoadFailed: "读不到角色：{error}",
			panelActionFailed: "宿主拒绝了这次改动：{error}",
			panelRetry: "重试",
			stateRunning: "正在运行",
			stateIdle: "空闲",
			stateDormant: "未运行",
			roleExpand: "展开 {role}",
			roleCollapse: "收起 {role}",
			roleRowAria: "{role}，{state}，用量 {usage}",
			roleUsageNone: "暂无量数据",
			roleDetailChild: "子会话 {id}",
			roleOverNote: "已超预算：先压缩，否则下一次派活会被拒",
			roleCompact: "压缩",
			roleCompactRole: "压缩 {role}",
			roleCompactRunning: "正在跑的角色不能压缩：等这批任务结束再压",
			roleCompactNoChild: "这个角色还没有子智能体，第一次派活时才会创建",
			roleCompactColdConfirm: "压缩会先唤醒它，消耗一次总结请求和一个确认回合。仍要压缩？",
			roleDelete: "删除",
			roleDeleteRole: "删除 {role}",
			roleDeleteConfirm: "删除角色 {role}？它的子会话和历史都会保留",
			roleDeleteStop: "同时停掉正在跑的子智能体",
			roleConfirm: "确认",
			roleCancel: "取消",
			roleResultsOne: "1 个结果",
			roleResultsOther: "{count} 个结果",
			roleFieldInherited: "默认",
			roleFieldOverridden: "已覆盖",
			roleReset: "恢复默认",
			rolePickDefault: "跟随默认",
			roleFieldPersona: "角色设定",
			roleFieldModel: "模型",
			roleFieldModelHint: "只影响下一次启动或下一次派活；已经在跑的子智能体不会换模型",
			roleFieldModelCatalogUnavailable: "这个部署没有提供模型清单",
			roleFieldPreset: "Agent 预设",
			roleFieldPresetCatalogUnavailable: "这个部署没有提供预设清单",
			rolePresetBroken: "加载失败",
			rolePresetStandard: "标准模式",
			rolePresetPtc: "PTC 模式",
			rolePresetMinimal: "极简模式",
			rolePresetCordis: "创造模式",
			roleBudgetMode: "预算",
			roleBudgetModeRatio: "按模型窗口的比例",
			roleBudgetModeTokens: "固定上限",
			roleFieldBudgetRatio: "预算比例",
			roleFieldBudgetRatioHint: "占模型窗口的百分比，必须低于 80%",
			roleFieldBudgetTokens: "预算上限",
			roleFieldBudgetTokensHint: "按 token 计；填了就不再用比例",
			roleFieldMaxDepth: "最大深度",
			roleFieldMaxDepthHint: "0 = 这个角色不能再派活",
			roleEditHint: "留空或「恢复默认」即回到默认值；改动从下一次派活开始",
			roleBudgetBothSet: "两个预算都设了：以上限为准",
			roleInvalidValue: "这个值不在这字段允许的范围内",
			chipLabelOne: "1 个角色",
			chipLabelOther: "{count} 个角色",
			chipAria: "打开角色面板（{count} 个角色）",
			chipAriaRunning: "打开角色面板（{count} 个角色，{running} 个正在运行）",
			chipAriaOver: "打开角色面板（{count} 个角色，{over} 个已超预算）"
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