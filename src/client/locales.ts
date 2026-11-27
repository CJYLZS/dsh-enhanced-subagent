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
  settingsIntro: 'Defaults for every conversation',
  settingsAdvanced: 'Advanced',
  settingsAdvancedHint: 'The defaults work without changing any of these.',
  settingsAdvancedOverridden: '{count} changed',
  settingsGroupBands: 'Reporting thresholds',
  settingsGroupBandsHint: 'When a role starts being reported on.',
  settingsGroupLimits: 'Limits and timers',
  settingsGroupLimitsHint: 'How many roles one conversation may define, and how long a wake may wait.',
  settingsOfficialSubagent: 'Official subagent tool',
  settingsOfficialGuide: 'Point at roles',
  settingsOfficialAllow: 'Allow alongside roles',
  settingsOfficialGuideConsequence: 'While a conversation has roles, the model is refused the official subagent tool and pointed at the roles; one-off work still gets its own throwaway subagent.',
  settingsOfficialAllowConsequence: 'The official subagent tool stays available; the model is only advised to reuse its roles.',
  settingsBudgetRatio: 'Budget share (%)',
  settingsBudgetRatioHint: 'Percent of the model window; must stay below 80%, or a subagent may be compacted before its next task.',
  settingsBudgetRatioInactive: 'Not in force: an absolute budget is set.',
  settingsBudgetTokens: 'Absolute budget (tokens)',
  settingsBudgetTokensHint: 'Filled in, this is the default cap for every role and the ratio stops applying. A role\'s own budget still wins over it.',
  settingsWatchRatio: 'Start reporting usage (%)',
  settingsWatchRatioHint: 'Results start carrying usage at this share.',
  settingsApproachRatio: 'Start suggesting compaction (%)',
  settingsApproachRatioHint: 'At this share the model is told to compact after the current batch; must exceed the reporting threshold above.',
  settingsMaxRoles: 'Roles per conversation',
  settingsMaxRolesHint: 'The most roles one conversation may define.',
  settingsWakeTimeout: 'Wake timeout (seconds)',
  settingsWakeTimeoutHint: 'How long compaction may wait for a woken subagent to go idle. Stored in milliseconds, shown here in seconds.',
  settingsModified: 'Overridden',
  settingsRestore: 'Restore defaults',
  settingsRejected: 'The host did not accept that value',
  settingsSaveFailed: 'Could not save: {error}',
  settingsLoading: 'Loading settings…',
  settingsUnavailable: 'This deployment does not serve these settings; the composed configuration is in force.',
  settingsApplied: 'Changes apply from the next delegation; no reload is needed.',
  settingsDeploymentProvider: 'Subagent backend',
  settingsDeploymentProviderHint: 'Set by the deployment\'s own composition row, not from this page.',
  panelTitle: 'Roles',
  panelGuideHint: 'This conversation\'s roles and their usage',
  panelEmpty: 'No roles in this conversation yet',
  panelEmptyHint: 'The main agent creates them when it delegates',
  panelLoading: 'Loading roles…',
  panelLoadFailed: 'Could not read the roles: {error}',
  panelActionFailed: 'The host refused that change: {error}',
  panelRetry: 'Try again',
  // The lifecycle is drawn, not named: these three words only reach a screen as
  // a glyph's accessible name or a tooltip, which is how the host's own
  // subagent list does it. `dormant` covers both "never dispatched" and "the
  // host released the child", because neither changes what a person does next.
  stateRunning: 'running',
  stateIdle: 'idle',
  stateDormant: 'not running',
  roleExpand: 'Show {role}',
  roleCollapse: 'Hide {role}',
  roleRowAria: '{role}, {state}, usage {usage}',
  roleUsageNone: 'No reading yet',
  roleDetailChild: 'Child session {id}',
  roleOverNote: 'Over budget: compact first, or the next assignment is refused',
  roleCompact: 'Compact',
  roleCompactRole: 'Compact {role}',
  roleCompactRunning: 'A running role cannot be compacted: wait for its current batch to finish',
  roleCompactNoChild: 'This role has no subagent yet; the first delegation starts one',
  roleCompactColdConfirm: 'Compacting wakes it first, costing one summary request and one acknowledgement turn. Compact anyway?',
  roleDelete: 'Delete',
  roleDeleteRole: 'Delete {role}',
  roleDeleteConfirm: 'Delete role {role}? Its child session and history are kept',
  roleDeleteStop: 'Also stop the running subagent',
  roleConfirm: 'Confirm',
  roleCancel: 'Cancel',
  roleResultsOne: '1 result',
  roleResultsOther: '{count} results',
  roleFieldInherited: 'Default',
  roleFieldOverridden: 'Overridden',
  roleReset: 'Reset to default',
  rolePickDefault: 'Default',
  roleFieldPersona: 'Persona',
  roleFieldModel: 'Model',
  roleFieldModelHint: 'Applies to the next start or delegation; a child that is already running keeps its current model',
  roleFieldModelCatalogUnavailable: 'This deployment provides no model list',
  roleFieldPreset: 'Agent preset',
  roleFieldPresetCatalogUnavailable: 'This deployment provides no preset list',
  rolePresetBroken: 'Failed to load',
  rolePresetStandard: 'Standard',
  rolePresetPtc: 'PTC',
  rolePresetMinimal: 'Minimal',
  rolePresetCordis: 'Creator',
  roleBudgetMode: 'Budget',
  roleBudgetModeRatio: 'Share of the model window',
  roleBudgetModeTokens: 'Fixed cap',
  roleFieldBudgetRatio: 'Budget share',
  roleFieldBudgetRatioHint: 'Percent of the model window; must stay below 80%',
  roleFieldBudgetTokens: 'Budget cap',
  roleFieldBudgetTokensHint: 'In tokens; replaces the share when set',
  roleFieldMaxDepth: 'Max depth',
  roleFieldMaxDepthHint: '0 = this role cannot delegate further',
  roleEditHint: 'Leave a field empty or reset it to use the default; changes apply from the next delegation',
  roleBudgetBothSet: 'Both budget forms are set: the cap is in force',
  roleInvalidValue: 'That value is outside what this field accepts',
  chipLabelOne: '1 role',
  chipLabelOther: '{count} roles',
  chipAria: 'Open the roles panel ({count} roles)',
  chipAriaRunning: 'Open the roles panel ({count} roles; {running} running)',
  chipAriaOver: 'Open the roles panel ({count} roles; {over} over budget)',
}

/** Chinese dictionary. */
export const zh: typeof en = {
  settingsTitle: '角色',
  settingsIntro: '对所有会话生效的默认值',
  settingsAdvanced: '高级设置',
  settingsAdvancedHint: '不改这些也能正常使用。',
  settingsAdvancedOverridden: '{count} 项已覆盖',
  settingsGroupBands: '提醒起点',
  settingsGroupBandsHint: '角色离上限还有多远时开始提醒。',
  settingsGroupLimits: '上限与等待',
  settingsGroupLimitsHint: '一个会话最多能建几个角色，以及一次唤醒最多等多久。',
  settingsOfficialSubagent: '官方子智能体工具',
  settingsOfficialGuide: '指向角色',
  settingsOfficialAllow: '允许并存',
  settingsOfficialGuideConsequence: '会话有角色时，拒绝官方子智能体工具，并把模型指向角色；一次性任务仍可交给一个用完即弃的子智能体。',
  settingsOfficialAllowConsequence: '官方子智能体工具照常可用，只在提示里建议优先复用角色。',
  settingsBudgetRatio: '预算比例（%）',
  settingsBudgetRatioHint: '占模型窗口的百分比，必须低于 80%，否则子智能体可能在新任务开始前被自动压缩。',
  settingsBudgetRatioInactive: '未生效：已设置绝对预算。',
  settingsBudgetTokens: '绝对预算（token）',
  settingsBudgetTokensHint: '填了就以它作为每个角色的默认上限，比例不再生效；角色自带的预算仍优先于它。',
  settingsWatchRatio: '用量提醒起点（%）',
  settingsWatchRatioHint: '子智能体用到这个比例时，结果行开始带用量。',
  settingsApproachRatio: '压缩提醒起点（%）',
  settingsApproachRatioHint: '用到这个比例时，模型会被告知在这批任务结束后压缩；必须高于上面的提醒起点。',
  settingsMaxRoles: '每会话角色数',
  settingsMaxRolesHint: '一个会话最多能定义多少个角色。',
  settingsWakeTimeout: '唤醒等待（秒）',
  settingsWakeTimeoutHint: '压缩最多等被唤醒的子智能体多久进入空闲。存的是毫秒，这里按秒显示。',
  settingsModified: '已覆盖',
  settingsRestore: '恢复默认',
  settingsRejected: '宿主没有接受这个值',
  settingsSaveFailed: '保存失败：{error}',
  settingsLoading: '正在载入设置…',
  settingsUnavailable: '当前部署没有提供这些设置，使用组合配置。',
  settingsApplied: '改动从下一次派活开始生效，不需要重载。',
  settingsDeploymentProvider: '子智能体后端',
  settingsDeploymentProviderHint: '由部署自己的组合行设置，本页不改。',
  panelTitle: '角色',
  panelGuideHint: '这个会话的角色与用量',
  panelEmpty: '这个会话还没有角色',
  panelEmptyHint: '派活时由主代理创建',
  panelLoading: '正在载入角色…',
  panelLoadFailed: '读不到角色：{error}',
  panelActionFailed: '宿主拒绝了这次改动：{error}',
  panelRetry: '重试',
  // 生命周期只画不说：这三个词只作为字形的可访问名与提示出现，与宿主自己的
  // 子智能体列表同一处理。「未运行」同时覆盖"没派过活"与"宿主释放了 child"，
  // 因为这两种情况下一个人要做的事一样。
  stateRunning: '正在运行',
  stateIdle: '空闲',
  stateDormant: '未运行',
  roleExpand: '展开 {role}',
  roleCollapse: '收起 {role}',
  roleRowAria: '{role}，{state}，用量 {usage}',
  roleUsageNone: '暂无量数据',
  roleDetailChild: '子会话 {id}',
  roleOverNote: '已超预算：先压缩，否则下一次派活会被拒',
  roleCompact: '压缩',
  roleCompactRole: '压缩 {role}',
  roleCompactRunning: '正在跑的角色不能压缩：等这批任务结束再压',
  roleCompactNoChild: '这个角色还没有子智能体，第一次派活时才会创建',
  roleCompactColdConfirm: '压缩会先唤醒它，消耗一次总结请求和一个确认回合。仍要压缩？',
  roleDelete: '删除',
  roleDeleteRole: '删除 {role}',
  roleDeleteConfirm: '删除角色 {role}？它的子会话和历史都会保留',
  roleDeleteStop: '同时停掉正在跑的子智能体',
  roleConfirm: '确认',
  roleCancel: '取消',
  roleResultsOne: '1 个结果',
  roleResultsOther: '{count} 个结果',
  roleFieldInherited: '默认',
  roleFieldOverridden: '已覆盖',
  roleReset: '恢复默认',
  rolePickDefault: '跟随默认',
  roleFieldPersona: '角色设定',
  roleFieldModel: '模型',
  roleFieldModelHint: '只影响下一次启动或下一次派活；已经在跑的子智能体不会换模型',
  roleFieldModelCatalogUnavailable: '这个部署没有提供模型清单',
  roleFieldPreset: 'Agent 预设',
  roleFieldPresetCatalogUnavailable: '这个部署没有提供预设清单',
  rolePresetBroken: '加载失败',
  rolePresetStandard: '标准模式',
  rolePresetPtc: 'PTC 模式',
  rolePresetMinimal: '极简模式',
  rolePresetCordis: '创造模式',
  roleBudgetMode: '预算',
  roleBudgetModeRatio: '按模型窗口的比例',
  roleBudgetModeTokens: '固定上限',
  roleFieldBudgetRatio: '预算比例',
  roleFieldBudgetRatioHint: '占模型窗口的百分比，必须低于 80%',
  roleFieldBudgetTokens: '预算上限',
  roleFieldBudgetTokensHint: '按 token 计；填了就不再用比例',
  roleFieldMaxDepth: '最大深度',
  roleFieldMaxDepthHint: '0 = 这个角色不能再派活',
  roleEditHint: '留空或「恢复默认」即回到默认值；改动从下一次派活开始',
  roleBudgetBothSet: '两个预算都设了：以上限为准',
  roleInvalidValue: '这个值不在这字段允许的范围内',
  chipLabelOne: '1 个角色',
  chipLabelOther: '{count} 个角色',
  chipAria: '打开角色面板（{count} 个角色）',
  chipAriaRunning: '打开角色面板（{count} 个角色，{running} 个正在运行）',
  chipAriaOver: '打开角色面板（{count} 个角色，{over} 个已超预算）',
}

/** One copy key of this namespace. */
export type EnhancedSubagentKey = keyof typeof en
