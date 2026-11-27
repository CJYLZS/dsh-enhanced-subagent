# Agent Note: 角色面板与会话头部 chip 的界面规格（对照 DSH 自身）

Status: implemented

## Problem

判据只有一条：**用户不认识任何内部术语，也能看懂这一屏在说什么、下一步该做什么。** 现在这一屏过不了。

屏幕上实际出现的字（`src/client/locales.ts` 的 zh 表，逐条对回内部名字）：

| 位置 | 现在显示 | 它其实是 |
|---|---|---|
| 行 · 元数据 | `偏高（结果行开始报用量，留意即可）` | 内部枚举 `watch` 的中文包装 |
| 行 · 元数据 | `接近上限（这批任务结束后压缩）` | `approaching` |
| 行 · 元数据 | `休眠（没有常驻代理：没派过活，或已被宿主释放；下次派活自动接上）` | `cold` |
| 行 · 元数据 | `无数据（没派过活，或宿主没有测量源）` | `unknown` |
| chip | `3 个角色` + `接近上限` | 会话内最差的档位 `approaching` |
| 展开区 | `Persona` / `Agent preset` / `绝对预算（token）` | 六个自由输入框 |
| 空态 | `让主代理用 role_create 建一个，之后 role_dispatch 会复用同一个子代理` | 工具名 + 参数语义 |

为什么是问题（三条，都能被用户一句话复述出来）：

1. **一行放了四段元数据**（子代理短 id、状态词、用量 + 档位词、结果数，`src/client/panel.tsx:405-418`），其中两段是状态机的名字。读者要先学会 `quiet → watch → approaching → over` 这台机器，才知道"现在要不要做事"。
2. **chip 与面板共用一套"长词/短词"**：`test/panel-model.test.ts:370-387` 钉住"chip 上的词必须是面板那一行的前缀"——这等于把一个内部枚举做成了一套词汇表，并且要求两个界面同步维护它。
3. **编辑区把"合法值"当自由文本**：`model` 要背 `provider/model`，`preset` 要背 id，比例要把 `0.5` 自己换算成"一半窗口"。

这不是"没翻译"：现有实现已经把 5 个档位、3 个状态翻成了中文，还有测试禁止英文枚举出现在中文文案里（`test/panel-model.test.ts:389-406`）。问题是**把枚举本身搬上了屏**——翻译状态机，屏幕还是一个状态机。

相关既有决定见 [角色管理面板与设置页](2026-11-27-role-console-and-settings.md)：本篇**部分取代**它的「右栏」行内容与「UI 风格」两节，不改它的其余取舍（两个面职责不重叠、不提供派活、HTTP 路由而非常驻 RPC、共享动作层）。

## Decision

### 0. 对照材料

本机宿主 `0.2.2-rc.5`。为读源码新增的 devDependencies（只作对照材料，运行时不引用）：`dsh-client-ui-subagent`、`dsh-client-ui-jobs`、`dsh-client-ui-primitives`、`dsh-client-ui-settings-subagent`、`dsh-client-ui-agent-preset`；`dsh-client-ui-sidebar-right` / `ui-settings` / `ui-conversation` 本来就在 devDependencies 里。

| 包 | 读的文件 | 它给出的东西 |
|---|---|---|
| `@deepseek-ai/dsh-client-ui-subagent` | `SubagentHeaderLineage.tsx`、`SubagentHeaderLineage.module.css`、`src/client/locales.ts`、`src/client/index.ts` | 会话头部的子智能体计数控件；每个子代理一行；状态只有字形（这会话头部 `actions` 槽位里 `order: 10`，我们的是 30） |
| `@deepseek-ai/dsh-client-ui-jobs` | `JobListAction.tsx`、`locales.ts` | 同一槽位的「计数 + 弹层」；状态词与点位语义；**停止按钮只在 running 行出现** |
| `@deepseek-ai/dsh-client-ui-conversation` | `skeleton/ContextMeter.tsx`、`ContextMeter.module.css`、`skeleton/ConversationSession.tsx` | 同一个"占了多少"的问题：官方只给环 + 百分比，明细在点击后的浮层 |
| `@deepseek-ai/dsh-client-ui-settings-subagent` | `SubagentLimitsFields.tsx`、`SubagentModelSelectionFields.tsx`、`locales.ts` | 限制项 = 数字 + 说明 + 已覆盖/恢复默认；模型 = 目录清单（按提供方分组，不可用单列一组） |
| `@deepseek-ai/dsh-client-ui-primitives` | `ConfigField.tsx`、`settings-form/fields.tsx`、`settings-form/form-model.ts`、`StateDot.tsx` | 有限取值 → `select`（第一项是"默认"）；数字 → 文本 + `inputMode="numeric"`；无效草稿只在下面报错；点位的五个语义 |
| `@deepseek-ai/dsh-client-ui-agent-preset` | `AgentPresetSeat.tsx`、`locales.ts`、`dsh-agent-preset-registry/lib/types/display.js` | 预设是带名称 + 描述的菜单；内置预设走字典，id 只作兜底；内置 id 是 `standard` / `ptc` / `minimal` / `cordis` |
| 已在 devDependencies 里的三个包 | `ui-sidebar-right/src/client/shell/SidebarRight.module.css`、`ui-settings/src/client/index.ts`、`ui-conversation/src/client/contract/slots.ts` | 面板内边距 12px、二级字号 13px；设置写走带 revision 的设置文档 + describe mirror（这是 DSH 之所以「暂存 + 保存」的原因）；`conversation.session.header.actions` 是 list 槽 |

### 1. DSH 的八条惯例（每条一句 + 出处）

- **H1 头部动作是"文字动作"，不是胶囊按钮。** 无边框、透明底、12px/18px、`min-height: 28px`、`gap: 4px`、tertiary 墨色，hover/`focus-visible` 才提色（`SubagentHeaderLineage.module.css:14-41`）。我们的 chip 现在是 `border + bg-layer-3 + padding: 2px 8px`（`src/client/chip.tsx:39-45`），是这一排里唯一的按钮。
- **H2 头部动作只说数量，"在跑"只给字形。** `{count} 个子智能体` / `{count} 个后台任务`；在跑时加一个 14px 转圈 + 一个 `aria-describedby` 指向隐藏的「正在运行」（`SubagentHeaderLineage.tsx:722-781`、`JobListAction.tsx:587-594`）。
- **H3 位置不够时先丢字，保留图标。** 容器查询 460px 以下，计数文字 `display: none`，控件收成 28×28 图标（`SubagentHeaderLineage.module.css:107-150`）。
- **H4 一行就是一行。** 状态字形 + 名称 +（可选副标题）+ 右对齐数字；40px 行高、`radius-md`、hover 底色，**没有卡片边框**（`SubagentHeaderLineage.tsx:354-402`、同文件 `.css:247-391`）。
- **H5 状态只有字形，词只进 `aria-label`。** `正在运行` / `已完成` / `当前未运行` 三个词由 `activity.*` 提供，只拼进 `aria-label`；可见处只有 `StateDot`（`running → ongoing` 转圈、`completed → done`、否则 `idle`）（`SubagentHeaderLineage.tsx:294-305`、`361-382`；`primitives/StateDot.tsx:44-77`）。破坏性动作按需出现：停止按钮只在 running 行渲染（`JobListAction.tsx:555-562`）。
- **H6 同一个"占了多少"，官方只给环 + 百分比。** 触发件是 14px 环 + `45%`，没有任何档位词、也没有按严重度换色；`~241k / 300k` 与分项明细在点击后的浮层里，`tabular-nums`（`ContextMeter.tsx:82-145`、`.module.css:45-50`、`93-98`）。
- **H7 设置控件的分工。** 有限取值 → `select`，且第一项是「默认（继承）」；自由文本 → `textarea`；数字 → 文本 + `inputMode="numeric"`（不用步进器，也不悄悄改写用户输入）；无效只在控件下方报错并挡住保存；`已覆盖` 用 Tag + 就近的「恢复默认」；批量目录值（模型）是**清单**，按提供方分组、不可用的单列一组标「当前不可用」；预设是**菜单**，每项是名称 + 描述（`primitives/ConfigField.tsx:40-50`、`settings-form/fields.tsx:79-113`、`settings-subagent/SubagentModelSelectionFields.tsx:44-119`、`agent-preset/AgentPresetSeat.tsx:164-203`、`display.js:9-38`）。
- **H8 空态是一句话名词短语。** `暂无子智能体` / `No subagents`，不给操作指引（`ui-subagent/src/client/locales.ts:9`）。

### 2. 会话头部 chip

**规格**（`src/client/chip.tsx`）：

```
[字形 12px] [3 个角色]        ← 无边框、透明底、12px/18px、gap 5px、padding 3px 6px
```

- 文案只有 `{count} 个角色`（单个用 `1 个角色`）。**不放百分比、不放档位词、不放"最紧张的一档"。**
- 字形只有三态，按优先级取第一条成立的：

| 会话状态 | 字形 | token |
|---|---|---|
| 任一角色 `band === 'over'` | 6px 实心点 | `--dsw-alias-state-error-primary` |
| 否则任一角色在跑 | 12px 弧线 + 匀速旋转 | `--dsw-alias-label-secondary` |
| 否则 | 不画 | — |

- 旋转用 SVG `animateTransform`（bundle 里没有样式表，`@keyframes` 无处安放）；`matchMedia('(prefers-reduced-motion: reduce)')` 命中时退化成静态弧。
- hover / `focus-visible` 用 `onPointerEnter`/`onPointerLeave` + `onFocus`/`onBlur` 改内联样式的 `color` 与 `background`（`--dsw-alias-interactive-bg-hover`）——内联样式没有 `:hover`，这是 H1 在我们这边的实现方式。
- 可访问名与 `title` 是同一句完整的话（H2 的做法）：`打开角色面板（3 个角色，1 个正在运行）`。三个变体：无特殊状态 / 有在跑 / 有超预算。
- 没有角色 → 仍然渲染 `null`（既定决定，不动）。
- 点击仍然 `openTabIn(sessionId, TAB_KIND)`（维持既有决定：弹出层已被 [既有笔记](2026-11-27-role-console-and-settings.md) 否决，面板才是详情面）。

**逐项对照**：

| DSH 的做法 | 我们 | 理由 |
|---|---|---|
| H1 无边框文字动作 | **照做** | 同一条 28px 高的动作排里，一个带边框的胶囊会让"我们的东西"看起来是另一种控件类别 |
| H2 只说数量 | **照做** | 数量回答"这会话有没有角色"，是 chip 唯一必须自答的问题 |
| H2 在跑用转圈 | **照做（格式换成 12px 弧 + SMIL）** | 不能引 primitives（运行时只允许 react），但可以内联同义的 SVG |
| H6 环 + 百分比 | **不照做** | 环属于"单值常驻"的控件（composer 底下只有一个）；chip 已经承载计数，两个数字会互相挤，且百分比在面板里一步就能看到 |
| H3 窄容器丢字留图标 | **不照做（本轮）** | 需要容器查询，而我们没有样式表；header 变窄时按 `max-width` + 省略号兜底。代价记入 Risks |
| jobs 的「计数 + 弹层」 | **不照做** | 弹层要再写一份只读行渲染；面板已经存在，弹层只会把同一份数据画第二遍 |

### 3. 面板行（折叠态）

**一行，40px，无卡片边框**：

```
▸  ◐  角色名 ……………………………………………  80%
```

- 布局：`flex`、`gap: 8px`、`min-height: 40px`、`padding: 4px 6px`、`radius-md`；展开时叠一层 hover 底色（H4）。
- 第 1 列：12px 折叠箭头（`▸`/`▾`，`aria-hidden`），整行是展开按钮。
- 第 2 列：14px 字形槽，**只有字形，没有词**（H5）：

| 角色真实状态 | 字形 | token |
|---|---|---|
| 在跑（resident 且在 turn 内） | 14px 弧线 + 旋转 | `--dsw-alias-label-secondary` |
| 常驻空闲 | 6px 实心点 | `--dsw-alias-label-tertiary` |
| 无常驻代理（休眠 / 从未派活） | 6px 空心点（0.5px 描边） | `--dsw-alias-border-l4` |

- 第 3 列：角色名，13px/500，`ellipsis`，`flex: 1 1 auto; min-width: 0`。
- 第 4 列：**只有百分比**，12px、`tabular-nums`、tertiary、右对齐。没有读数时是 `—`（`title` = 「暂无量数据」）。
- 描述、子会话 id、结果数**全部移到展开区**：折叠行只回答"有谁、在不在跑、离上限多远"。

**逐项对照**：

| DSH 的做法 | 我们 | 理由 |
|---|---|---|
| H4 一行 + 右对齐数字 | **照做** | 现在一行塞四段元数据（约 120px 高），四行就要滚动 |
| H5 状态只给字形 | **照做** | 这就是用户抱怨的正中心：`cold`/`running` 是线协议词，不该出现在屏幕上 |
| 副标题行（名称/模式/活动） | **不照做** | DSH 的副标题在区分"同名不同物"；我们的名字是唯一的，描述属于展开区 |
| 行上 `{value} tok` + 时长 | **部分照做** | 它行上放 token 总量是因为那是它唯一的口径；我们有两个口径（估算 / 上限），行上只留百分比，两个绝对值进展开区 |
| 行上 hover 出现「在侧栏打开」 | **不照做** | 我们没有第二个落点（面板就是终点） |
| 压缩 / 删除常驻在行上 | **不照做，改成按需** | 照 H5 的 jobs 先例：压缩只在 `band === 'over'` 时出现在行尾（`已超预算` 时它才是"下一步"）；删除只在展开区 |

### 4. 展开区

四段，顺序固定：

1. **描述**：12px secondary，允许换行（`overflow-wrap: anywhere`）。只读——`roleId` 与 `description` 不在 `readRolePatch` 的可写字段里（`src/role-fields.ts:29`），这是有意的：描述进每一张角色卡。
2. **一行事实**（12px tertiary，用 ` · ` 分隔，`tabular-nums`）：
   `估算 241k / 上限 300k (80%) · 子会话 a1b2c3d4 · 4 个结果`
   - 用量串沿用 `usageLabel()` 现有的降级（有估算无预算 → `18k/40k`；什么都没有 → `—`），不新增口径。
   - 超预算时在这行下面加一句 `已超预算：先压缩，否则下一次派活会被拒`（`roleOverNote`）。这是屏幕上**唯一**会出现的"状态句"，因为它改变下一步能做什么。
3. **字段**（见 §6）。
4. **动作**（12px 文本按钮，右对齐或行尾）：`压缩` + `删除`。压缩沿用既有规则（在跑 → 禁用并给 title；冷 → 二次确认；无子代理 → 禁用），删除走既有确认条。确认条的文案去掉状态名（见 §8）。

### 5. 术语处理

| 词 | 现在出现在 | 结论 | 理由 |
|---|---|---|---|
| `quiet` `watch` `approaching` `over` `unknown` | 面板行、chip、设置页阈值名 | **只在 `role_list` / 运行时通知 / `role_dispatch` 拒绝语里出现**，屏幕上零出现 | 它们是模型可见面的词（`AGENTS.md`「模型可见表面的纪律」要求同源同词），不是界面词 |
| `running` `idle` `cold` `resident` | 面板行 | **降级成字形**；三个词只留在 `aria-label` 与 `title` 里（`正在运行` / `空闲` / `未运行`） | 照 H5：DSH 的同样的词也只在 aria 里 |
| `band` / `档位` | 面板行、设置页分组名 | 界面不出现 | 它是分类器的名字，不是用户的事 |
| **角色** | tab 标题、chip、面板 | **保留** | 本插件自己的名词，一屏只出现一个名字；tab、chip、guide 三处必须同词 |
| **子智能体** | 面板行、确认语 | **保留（并把现有 `子代理` 统一成它）** | 同一块屏幕上，宿主的 chip 说「3 个子智能体」；我们再说「子代理」就是同一个东西两个名字。改界面文案与 `README.zh.md` / `docs/DESIGN.zh.md` 同一次做完 |
| **压缩 / 删除 / 取消 / 确认** | 动作 | 保留 | 动作词，不是状态词 |
| **用量 / 估算 / 上限 / 上下文 / 结果** | 数字标签 | 保留 | 数字必须有名，这几个是日常词 |
| `provider/model`、`provider`、`preset id`、`budget_tokens` | 编辑区 | **不再要求用户书写**；模型下拉的选项副文本里可以出现路由（DSH 也这么显示），但它是"读的"不是"填的" | H7 |
| `role_create` / `role_dispatch` / `role_list` / `subagent_once` | 空态、提示 | **界面不出现** | 内部工具名；要写就写"主代理会在派活时创建" |
| `Persona` / `Agent preset` | 编辑区标签 | 中文改「角色设定」「Agent 预设」；英文保留 `Persona` / `Agent preset` | 宿主中文文案里 `Agent` 保留英文（`settings.agentPreset` 的 `nav: 'Agent 预设'`）；`Persona` 不是宿主名词，中文不该留着 |
| `profile` / `组合行` | 设置页（`provider` 字段，未渲染） | 随该字段一起不可达，不处理 | 页面不渲染就不占屏 |

**允许在中文文案里出现的英文词**（写进测试的白名单）：`token`、`Agent`、`PTC`、`DSH`。其余一律中文。

### 6. 编辑控件（逐字段）

先给两条铁律：

- **能选就不让人打。** 合法值有来源（目录 / 声明清单）的字段，一律控件化。
- **一个字段一个控件，不并列两个答案。** 预算的两种形态现在同时铺在界面上（`roleBudgetBothSet` 就是在给这个设计擦屁股），改成"先选形态，再填一个数"。

| 字段 | 控件 | 合法值从哪来 | 缺值 / 降级 |
|---|---|---|---|
| `description` | **只读文本** | `role_create` 定 | 无（不可编辑，见 §4） |
| `persona` | **文本域**（3 行） | 自由文本 | 空 = 清除覆盖 |
| `preset` | **下拉**（原生 `select`），第一项「跟随默认」= 清空；选项 = `名称`，`title` 带描述；加载失败项带「加载失败」后缀且不可选 | 宿主 `ctx.agentPresets`：`list()` 的显示元数据 / `remoteExportList()` 的 `AgentPresetRoster`（`{ id, isDefault, name?, description?, broken? }`）；内置 id `standard`/`ptc`/`minimal`/`cordis` 由我们自己的字典给名字 | 目录不可达（组成里没有 `agentPresets`、或读失败）→ 退回**文本输入**，并在下面一行说明「这个部署没有提供预设清单」；当前值不在清单里 → 额外插入一项 `名称 ?? id`，不静默跳回默认 |
| `model` | **下拉**（原生 `select` + `<optgroup>` 按提供方分组），第一项「跟随默认」= 清空；选项文本 `模型名 · provider/model` | 宿主 LLM 目录：`llm.listConfigurableProviders()` / `listModels(provider)`（`@deepseek-ai/dsh-llm/lib/types/index.d.ts:175-184`），按 DSH 的清单形态（`providerName` 分组、不可用单列一组） | 同上：目录不可达 → 文本输入 + 说明；当前值是目录外路由 → 额外插一项并保留 |
| 预算形态 | **单选两个**：`按模型窗口的比例` / `固定上限` | 固定两项 | 都没有设定时默认选中「比例」（与 `resolveConfig` 的现有优先级一致） |
| `budgetRatio` | 形态 = 比例时：**数字（百分比）**，`min 1 max 79 step 5`，右侧固定 `%` 后缀 | 宿主校验是开区间 `(0, 0.8)`（`src/role-fields.ts:102-104`），UI 收在 1–79% | 空 = 清除 |
| `budgetLimitTokens` | 形态 = 上限时：**整数**，`min 1` | 宿主 `readPatchInteger(…, 1, MAX_SAFE) ` | 空 = 清除 |
| `maxDepth` | **整数**，`min 0 max 64`；hint 抄 DSH 的深度表：`0 = 这个角色不能再派活` | 宿主 `readPatchInteger(…, 0, 64)` | 空 = 清除 |

两条与现有实现不同、必须一起改的细节：

- **切形态要一次写完两个键**：选「固定上限」时 patch 是 `{ budget_tokens: <n|null>, budget_ratio: null }`，反之亦然。这样 `roleBudgetBothSet` 在面板路径上不会再出现（`role_create` 仍可能同时给两个值，此时保留那句提示）。
- **「恢复默认」就近放**：字段覆盖时标签右侧出现 `已覆盖` + `恢复默认`（H7 的形态），点它就是清空这个字段，而不是要求用户把输入框擦干净。

**不照做的一条**：DSH 的设置卡是「暂存草稿 + 保存/放弃」。我们不做（理由见 Alternatives 3）。

### 7. 宿主侧要补的唯一一件东西

面板现在只读 `GET /dsh-enhanced-subagent/roles?session=`，里面没有"合法值"。新增一条**懒加载**的只读路由，避免把目录塞进 1.5s 轮询：

```
GET /dsh-enhanced-subagent/options?session=<id>
→ { presets?: { id, isDefault, name?, description?, broken? }[],
    models?:  { provider, providerName, models: { id, name }[] }[] }
```

- 挂在 `/dsh-enhanced-subagent/options`，**不能**挂 `/roles/options`：`readRouteRequest` 把 `/roles/` 下的一切当写动作（`src/routes.ts:141-152`）。
- 两个目录各自可选：`ctx.get('agentPresets')` / `ctx.get('llm')` 缺失时那一项不出现，客户端据此退回文本输入。这是"部署里没有这个服务"的正常路径，不是错误。
- 只在**展开某一行**时读一次，按 session 缓存；写完之后不重读（目录不变）。
- 字段写入的契约**一个字都不改**：`readRolePatch` 仍是唯一校验点（`src/role-fields.ts:229-249`）。面板只是不再让人手打。

### 8. 文案清单（zh/en 同键）

新增 / 改成（键名沿用现有命名）：

```
panelTitle           角色 / Roles
panelGuideHint       这个会话的角色与用量 / This conversation's roles and their usage
panelEmpty           这个会话还没有角色 / No roles in this conversation yet
panelEmptyHint       派活时由主代理创建 / The main agent creates them when it delegates
panelLoading         正在载入角色… / Loading roles…
panelLoadFailed      读不到角色：{error} / Could not read the roles: {error}
panelActionFailed    宿主拒绝了这次改动：{error} / The host refused that change: {error}
panelRetry           重试 / Try again

roleExpand           展开 {role} / Show {role}
roleCollapse         收起 {role} / Hide {role}
roleRowAria          {role}，{state}，用量 {usage} / {role}, {state}, usage {usage}
stateRunning         正在运行 / running
stateIdle            空闲 / idle
stateDormant         未运行 / not running
roleUsageNone        暂无量数据 / No reading yet
roleDetailChild      子会话 {id} / Child session {id}
roleOverNote         已超预算：先压缩，否则下一次派活会被拒 / Over budget: compact first, or the next assignment is refused
roleResultsOne       1 个结果 / 1 result
roleResultsOther     {count} 个结果 / {count} results

roleCompact          压缩 / Compact
roleCompactRole      压缩 {role} / Compact {role}
roleCompactRunning   正在跑的角色不能压缩：等这批任务结束再压 / A running role cannot be compacted; wait for its current batch to finish
roleCompactNoChild   这个角色还没有子智能体，第一次派活时才会创建 / This role has no subagent yet; the first delegation starts one
roleCompactColdConfirm  压缩会先唤醒它，消耗一次总结请求和一个确认回合。仍要压缩？ / Compacting wakes it first, costing one summary request and one acknowledgement turn. Compact anyway?
roleDelete           删除 / Delete
roleDeleteRole       删除 {role} / Delete {role}
roleDeleteConfirm    删除角色 {role}？它的子会话和历史都会保留 / Delete role {role}? Its child session and history are kept
roleDeleteStop       同时停掉正在跑的子智能体 / Also stop the running subagent
roleConfirm          确认 / Confirm
roleCancel           取消 / Cancel

roleFieldInherited   默认 / Default
roleFieldOverridden  已覆盖 / Overridden
roleReset            恢复默认 / Reset to default
rolePickDefault      跟随默认 / Default
roleFieldPersona     角色设定 / Persona
roleFieldModel       模型 / Model
roleFieldModelCatalogUnavailable  这个部署没有提供模型清单 / This deployment provides no model list
roleFieldPreset      Agent 预设 / Agent preset
roleFieldPresetCatalogUnavailable 这个部署没有提供预设清单 / This deployment provides no preset list
rolePresetBroken     加载失败 / Failed to load
rolePresetStandard   标准模式 / Standard
rolePresetPtc        PTC 模式 / PTC
rolePresetMinimal    极简模式 / Minimal
rolePresetCordis     创造模式 / Creator
roleBudgetMode      预算 / Budget
roleBudgetModeRatio  按模型窗口的比例 / Share of the model window
roleBudgetModeTokens 固定上限 / Fixed cap
roleFieldBudgetRatio 预算比例 / Budget share
roleFieldBudgetRatioHint 占模型窗口的百分比，必须低于 80% / Percent of the model window; must stay below 80%
roleFieldBudgetTokens 预算上限 / Budget cap
roleFieldBudgetTokensHint 按 token 计；填了就不再用比例 / In tokens; replaces the share when set
roleFieldMaxDepth    最大深度 / Max depth
roleFieldMaxDepthHint 0 = 这个角色不能再派活 / 0 = this role cannot delegate further
roleEditHint         留空或「恢复默认」即回到默认值；改动从下一次派活开始 / Leave a field empty or reset it to use the default; changes apply from the next delegation
roleInvalidValue     这个值不在这字段允许的范围内 / That value is outside what this field accepts

chipLabelOne         1 个角色 / 1 role
chipLabelOther       {count} 个角色 / {count} roles
chipAria             打开角色面板（{count} 个角色）/ Open the roles panel ({count} roles)
chipAriaRunning      打开角色面板（{count} 个角色，{running} 个正在运行）/ Open the roles panel ({count} roles; {running} running)
chipAriaOver         打开角色面板（{count} 个角色，{over} 个已超预算）/ Open the roles panel ({count} roles; {over} over budget)
```

设置页跟着改的（只动词，不动结构）：

```
settingsIntro         对所有会话生效的默认值 / Defaults for every conversation
settingsGroupBands    提醒起点 / Reporting thresholds
settingsGroupBandsHint 角色离上限还有多远时开始提醒 / When a role starts being reported on
settingsBudgetRatio   预算比例（%） / Budget share (%)
settingsBudgetRatioHint 占模型窗口的百分比，必须低于 80%，否则子智能体可能在新任务开始前被自动压缩 / Percent of the model window; must stay below 80%, or a subagent may be compacted before its next task
settingsWatchRatio    用量提醒起点（%） / Start reporting usage (%)
settingsWatchRatioHint 子智能体用到这个比例时，结果行开始带用量 / Results start carrying usage at this share
settingsApproachRatio 压缩提醒起点（%） / Start suggesting compaction (%)
settingsApproachRatioHint 用到这个比例时，模型会被告知在这批任务结束后压缩；必须高于上面的提醒起点 / At this share the model is told to compact after the current batch; must exceed the reporting threshold above
settingsModified      已覆盖 / Overridden
settingsAdvancedOverridden {count} 项已覆盖 / {count} overridden
settingsRejected      宿主没有接受这个值 / The host did not accept that value
```

**删除的键**（连同它们的测试断言）：`bandQuiet` `bandQuietShort` `bandWatch` `bandWatchShort` `bandApproaching` `bandApproachingShort` `bandOver` `bandOverShort` `bandUnknown` `bandUnknownShort` `statusRunning` `statusIdle` `statusCold` `panelIntro` `chipAria`（旧版）`roleNoChild`。以下两个键保留但只服务 `role_create` 的这一种情况：`roleBudgetBothSet`（措辞改成「两个预算都设了：以上限为准」，只在角色确实同时带两个值时出现在展开区）。

## Alternatives considered

1. **只把档位词缩短（over 才给词），其余照旧。** 否决：只要还有一个档位词出现在行上，读者就会认为其余三档也存在同一个词表里；而"已超预算"真正需要的是"所以下一步要压缩"，这句更适合放在展开区下一步动作的旁边（§4 的 `roleOverNote`）。
2. **chip 做成 DSH 那样的下拉（计数 + 弹层）。** 否决：这与 [既有笔记](2026-11-27-role-console-and-settings.md) 已经否决过的"顶部弹出面板"是同一类方案，而且弹层要再写一份只读行渲染，能力为零、面积翻倍；面板本来就是详情面，chip 只负责"有/没有、要不要看"。
3. **角色编辑改成 DSH 设置卡那样的「暂存 + 保存」。** 否决：DSH 暂存是因为它的写是带 revision 的设置文档变更（`ui-settings/src/client/index.ts:31-53`：`ConfigForms` + `SettingsDescribeMirror`），一次保存是一个原子事务；我们的写是会话级 record 的逐字段 patch，写完立刻重读（`src/client/panel.tsx:283-293`），引入草稿只会让屏幕与真实子代理状态可以不一致——而"看到的就是现在"正是这个面板存在的理由。
4. **继续翻译档位词（现状），只是把括号说明改短。** 否决：用户的原话是"不要搞太多没用的术语"，抱怨的不是译得不好，而是屏幕上有一张 8 个取值（5 个档位 + 3 个生命周期）的状态表要学。翻译不解决"需要学习"。
5. **预算保持两个并列输入框。** 否决：两个框回答同一个问题，必须靠一句「两个都填了：以上限为准」来收尾；改成先选形态再填一个数，这句话和它背后的优先级规则就一起从屏幕上消失了。
6. **模型 / 预设继续用文本框 + 校验。** 否决：合法值在宿主手里（LLM 目录、预设名册），让人背 `provider/model` 与预设 id 是本末倒置；DSH 自己的子智能体设置页用的就是目录清单。
7. **把角色表做成父子树（照 subagent catalog 的层级）。** 否决：角色是同一个父会话下的兄弟，深度是每个角色身上的一个数字，不是树；子代理自己的下级导航在宿主的 lineage 里已经有了。

## Acceptance criteria

**A. 屏幕上没有内部词（可 grep、可测）**

1. `src/client/locales.ts` 的两份字典里，不存在任何一条包含 `quiet|watch|approaching|cold|unknown|band|档位` 的文案（大小写不敏感）。`role_list` 侧的中文不属于该文件，不受影响。
2. 中文文案里的英文只允许 `token`、`Agent`、`PTC`、`DSH`；用这条白名单替换 `test/panel-model.test.ts:389-406` 现有的"选中若干键不含 A-Za-z"断言，并覆盖**全部** zh 值。
3. 两份字典里不出现 `/role_(create|dispatch|list|compact|delete)|subagent_once/`。
4. `test/panel-model.test.ts:345-387`（"每个档位都有长词和短词、短词是长词前缀"）整段删除；改成"每个**状态字形**都有 aria 词、且两语言同键"。

**B. 决策仍可在 `node --test` 里覆盖（纯函数，无 React）**

5. `rowUsage(usage)`：有比值 → `80%`；只有估算 → `241k`；什么都没有 → `—`。沿用 `percentOf`/`formatTokens` 的既有边界（`>999%` 的截断、负值 → `—`）。
6. `activityOf(role)`：`running` / `idle` / `dormant`；`slot === null` 与"绑定在但没有 Agent"都归 `dormant`（现有 `statusOf` 的判定保留，只换输出名）。
7. `chipState(roles)`：`over` 优先于 `running` 优先于 `none`；零角色 → `null`（不渲染）。
8. `budgetModeOf(role)`：`tokens` 仅当 `budgetLimitTokens !== undefined`；`budgetPatchOf(mode, value)` 产出**两个键**（一个值 + 另一个 `null`）。
9. `readRoleOptions(payload)`：`options` 缺失、`presets` 缺失、`models` 缺失三种情况都不抛错，各自得到 `undefined`；目录外当前值能被表示（不被静默丢弃）。

**C. 宿主侧**

10. `GET /dsh-enhanced-subagent/options` 在没有 `agentPresets` / 没有 `llm` 的组成里返回 `200` 且缺对应键（不是 500）；在两者都在的组成里返回两份清单。
11. `readRolePatch` 与所有工具的字段契约零改动：`test/routes.test.ts`、`test/actions.test.ts` 不需要为字段名改一行。

**D. 样式与构建**

12. `test/client-style.test.ts` 的 token 名单同步更新：新增 `--dsw-alias-interactive-bg-hover`；不再使用的 token（如果去掉档位配色后 `--dsw-alias-state-warn-primary` / `-secondary` 无人使用）从名单里删掉。双向断言保持。
13. `pnpm run typecheck && pnpm test && pnpm run build` 全绿，`lib/` 重新构建并提交。

**E. 走查（隔离 `DSH_HOME` 的 Web profile）**

14. 无角色：chip 不出现；面板只有一句空态 + 一句提示。
15. 三个角色（一个休眠、一个空闲、一个在跑）：chip 显示 `3 个角色` + 转圈；三行高度一致，都只有一行字 + 一个百分比。
16. 把一个角色压到超预算：chip 变成红点（即使还有角色在跑），行尾出现 `压缩`，展开区出现 `已超预算…` 那一句。
17. 展开编辑：预设下拉列出标准/PTC/极简/创造（或该部署实际的名册），模型下拉按提供方分组；把预算从比例切到固定上限，`role_list` 的返回值里 `budgetRatio` 消失、`budgetLimitTokens` 出现。
18. 关掉 `agentPresets`（或换一个没有它的组成）：预设字段退回文本输入并说明原因，不报错、不白屏。
19. 窄窗口（右栏打开、会话头变窄）：chip 不换行、不压到标题；超出时省略。

## Risks

- **"超预算"这件事会变得更安静。** 现在它有一个词（`超出预算（先压缩…）`），改完只剩红点 + 百分比 + 展开区那一句。缓解：红点用 error token（全屏只有这一处会用红色）、`title`/`aria-label` 是完整句子、行尾在超预算时会出现 `压缩` 按钮。这是有意的取舍——用一次点击换掉一个词表。
- **字形语义靠约定。** 转圈/实心/空心三态是 DSH 的既有语义，但我们的"空心 = 没有常驻代理"是延伸。可访问名兜住它；如果走查里出现"这个空心点是什么"，退路是把它也变成实心灰点，只保留"跑/没跑"两态。
- **内联 hover 是手写的。** 没有样式表就没有 `:hover`，只能靠指针/焦点事件改状态；组件多一次重渲染，且键盘与触摸路径要各自验证（走查 14–19 只看可见状态；hover 与 `focus-visible` 各自点一遍）。
- **SMIL 旋转**是一次新依赖（浏览器特性），Safari/Chrome 支持，但 `prefers-reduced-motion` 要在渲染时读 `matchMedia`；如果团队不接受 SMIL，退化成静态弧，代价是"在跑"不再有动感。
- **`options` 路由引入第二个失败面。** 目录读失败不该让面板不能用：缺就是缺，该字段退回文本输入（`readRoleOptions` 从不抛错，路由在目录读失败时丢掉那一份）。
- **内置预设名要我们自己维护。** 我们只带四个内置 id 的中文名（`standard`/`ptc`/`minimal`/`cordis`）。宿主将来加一个内置预设时，选项会以 id 出现，直到我们补一条文案——这是可接受的降级，`panel-model.ts` 的 `PRESET_NAME_KEYS` 旁边写明了。

## Consequences

- 屏幕上的内部词清零：两份字典里没有 band 名、没有生命周期名、没有 `band` / `档位`、没有工具名（`test/panel-model.test.ts` 的"the vocabulary on screen"三条 grep 钉住）；中文值里的拉丁字母只允许 `token` / `Agent` / `PTC` / `DSH`。
- `子代理` → `子智能体` 已按建议机械替换 `src/client/locales.ts`、`README.zh.md`、`docs/DESIGN.zh.md`；根 `AGENTS.md` 仍用旧词（它是常驻规则、不在这次改名的三个文件里）。
- `docs/DESIGN.zh.md` 里那句与本次冲突的"band 名在两种语言里都保持 `quiet` / `watch` / …"已改成"band 名只属于模型可见面"；同一节还顺手记了 40px 行、三态字形、预算两形态与 `options` 路由。
- 多花的一处改动：设置页三个比例字段（`budgetRatio` / `watchRatio` / `approachRatio`）的控件改成百分比显示（`PERCENT_FIELDS`）。原因是 §8 把标签改成了`（%）`，而控件若仍显示 `0.5` 就是标签在骗自己的控件——这一条超出了"只动词、不动结构"。
- 面板折叠行不再显示"这个面板不派活"的说明段（`panelIntro` 已删，空态只剩两句话）；这条约束改为写在 `docs/DESIGN.zh.md` §10.5。
- 走查 14–19 仍待真机：隔离 `DSH_HOME` 的 Web profile + 内置浏览器，hover 与 `focus-visible` 各点一遍。
