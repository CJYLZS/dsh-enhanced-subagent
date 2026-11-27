window.__ModuleLoader__.load({
	id: "dsh-enhanced-subagent",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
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
		* The two identifiers this plugin is addressed by, and what each one names.
		*
		* They are not interchangeable, and neither failure is a message: the profile
		* entry id is what the Host names the settings namespace after, while the
		* package name keys the client boot row and the bundle's own registration.
		* Swapping them reads as "the page never appears".
		*
		* Both are pinned to their real source by `test/client-ids.test.ts`: the entry
		* id against `cordis.patch.yml`, the package name against `package.json`.
		*/
		/** The profile entry id: the settings namespace this page edits, and nothing else. */
		const SETTINGS_NAMESPACE = "enhanced-subagent";
		/** The package name: the client bundle registration id and the settings section id. */
		const PLUGIN_ID = "dsh-enhanced-subagent";
		// src/client/locales.ts
		/**
		* Copy for the settings page, in both shipped languages.
		*
		* Client UI text is locale-owned, so every string the page renders comes from
		* here rather than from the component body. A key the page reads but the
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
			settingsDeploymentProviderHint: "Set by the profile's own composition row, not from this page."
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
			settingsDeploymentProviderHint: "由 profile 自己的组合行设置，本页不改。"
		};
		// src/client/index.ts
		/** Required client services: the slot registry and copy. */
		const inject = ["slots", "locale"];
		/**
		* Client plugin body: register the dictionaries and the settings page.
		* @param ctx - client root context carrying the registries and copy.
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
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map