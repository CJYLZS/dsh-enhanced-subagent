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
export const NS = 'dshEnhancedSubagent'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Settings page copy. */
    dshEnhancedSubagent: EnhancedSubagentKey
  }
}

/** English dictionary; the key set is the contract. */
export const en = {
  settingsTitle: 'Roles',
  settingsIntro: 'Defaults for every conversation. A role may carry its own budget when it is created; whatever is set here applies wherever it does not.',
  settingsAdvanced: 'Advanced',
  settingsAdvancedHint: 'The defaults work without changing any of these.',
  settingsAdvancedOverridden: '{count} changed',
  settingsGroupBands: 'Usage bands',
  settingsGroupBandsHint: 'How close a role is to its budget when it starts being reported.',
  settingsGroupLimits: 'Limits and timers',
  settingsGroupLimitsHint: 'How many roles one conversation may define, and how long a wake may wait.',
  settingsOfficialSubagent: 'Official subagent tool',
  settingsOfficialGuide: 'Point at roles',
  settingsOfficialAllow: 'Allow alongside roles',
  settingsOfficialGuideConsequence: 'While a conversation has roles, the model is refused the official subagent tool and pointed at the roles; one-off work still goes through subagent_once.',
  settingsOfficialAllowConsequence: 'The official subagent tool stays available; the model is only advised to reuse its roles.',
  settingsBudgetRatio: 'Budget ratio',
  settingsBudgetRatioHint: 'Share of the model window a role may fill. It must stay below the compaction engine\'s 0.8 threshold, or the engine compacts the child mid-task.',
  settingsBudgetRatioInactive: 'Not in force: an absolute budget is set.',
  settingsBudgetTokens: 'Absolute budget (tokens)',
  settingsBudgetTokensHint: 'Filled in, this is the default cap for every role and the ratio stops applying. A role\'s own budget still wins over it.',
  settingsWatchRatio: 'Watch band starts at',
  settingsWatchRatioHint: 'Share of the budget at which a result starts reporting usage.',
  settingsApproachRatio: 'Approaching band starts at',
  settingsApproachRatioHint: 'Share of the budget at which the model is told to compact once the current batch is finished. It must stay above the watch band.',
  settingsMaxRoles: 'Roles per conversation',
  settingsMaxRolesHint: 'The most roles one conversation may define.',
  settingsWakeTimeout: 'Wake timeout (seconds)',
  settingsWakeTimeoutHint: 'How long compaction may wait for a woken subagent to go idle. Stored in milliseconds, shown here in seconds.',
  settingsModified: 'changed',
  settingsRestore: 'Restore defaults',
  settingsRejected: 'The host did not accept that value; it is probably outside the range this field allows.',
  settingsSaveFailed: 'Could not save: {error}',
  settingsLoading: 'Loading settings…',
  settingsUnavailable: 'This deployment does not serve these settings; the composed configuration is in force.',
  settingsApplied: 'Changes apply from the next delegation; no reload is needed.',
  settingsDeploymentProvider: 'Subagent backend',
  settingsDeploymentProviderHint: 'Set by the profile\'s own composition row, not from this page.',
}

/** Chinese dictionary. */
export const zh: typeof en = {
  settingsTitle: '角色',
  settingsIntro: '对所有会话生效的默认值。角色创建时可以自带预算；没有自带的，就用这里的值。',
  settingsAdvanced: '高级设置',
  settingsAdvancedHint: '不改这些也能正常使用。',
  settingsAdvancedOverridden: '{count} 项已改',
  settingsGroupBands: '用量档位',
  settingsGroupBandsHint: '角色离预算还有多远时开始提醒。',
  settingsGroupLimits: '上限与等待',
  settingsGroupLimitsHint: '一个会话最多能建几个角色，以及一次唤醒最多等多久。',
  settingsOfficialSubagent: '官方 subagent 工具',
  settingsOfficialGuide: '指向角色',
  settingsOfficialAllow: '允许并存',
  settingsOfficialGuideConsequence: '会话有角色时，拒绝官方 subagent 工具，并把模型指向角色；一次性任务仍可走 subagent_once。',
  settingsOfficialAllowConsequence: '官方 subagent 工具照常可用，只在提示里建议优先复用角色。',
  settingsBudgetRatio: '预算比例',
  settingsBudgetRatioHint: '角色可占用模型窗口的份额。必须低于压缩引擎 0.8 的阈值，否则引擎会在任务中途压掉子代理。',
  settingsBudgetRatioInactive: '未生效：已设置绝对预算。',
  settingsBudgetTokens: '绝对预算（token）',
  settingsBudgetTokensHint: '填了就以它作为每个角色的默认上限，比例不再生效；角色自带的预算仍优先于它。',
  settingsWatchRatio: 'watch 档起点',
  settingsWatchRatioHint: '预算用到这里时，结果行开始报告用量。',
  settingsApproachRatio: 'approaching 档起点',
  settingsApproachRatioHint: '预算用到这里时，提示模型在这批任务结束后压缩。必须高于 watch 档起点。',
  settingsMaxRoles: '每会话角色数',
  settingsMaxRolesHint: '一个会话最多能定义多少个角色。',
  settingsWakeTimeout: '唤醒等待（秒）',
  settingsWakeTimeoutHint: '压缩最多等被唤醒的子代理多久进入空闲。存的是毫秒，这里按秒显示。',
  settingsModified: '已改',
  settingsRestore: '恢复默认',
  settingsRejected: '宿主没有接受这个值，可能超出了这个字段允许的范围。',
  settingsSaveFailed: '保存失败：{error}',
  settingsLoading: '正在载入设置…',
  settingsUnavailable: '当前部署没有提供这些设置，使用组合配置。',
  settingsApplied: '改动从下一次派活开始生效，不需要重载。',
  settingsDeploymentProvider: '子代理后端',
  settingsDeploymentProviderHint: '由 profile 自己的组合行设置，本页不改。',
}

/** One copy key of this namespace. */
export type EnhancedSubagentKey = keyof typeof en
