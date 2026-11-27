# Agent Note: 角色管理面板与设置页

Status: implemented

> 「右栏」与「UI 风格」两节的行内容/文案已被 [角色面板与会话头部 chip 的界面规格（对照 DSH 自身）](2026-11-27-panel-ui-align.md) 部分取代；其余取舍仍然有效。

## Problem

角色目前只有模型侧入口：人要看"这个会话有哪些角色、各占多少、什么时候该压"，只能让模型调 `role_list` 转述；要改一个角色的预算或 persona，也只能让模型重新 `role_create`。默认值（预算比例、官方 `subagent` 策略）只能改 profile 的 patch 文件。

同时产品里没有本插件的客户端半边：设置页、侧栏都不可达。

## Decision

### 两个面，职责不重叠

1. **Settings → 角色**（`settings.section`，root 作用域）：全局默认值与策略，对所有会话生效。
2. **右侧栏「角色」tab**（会话作用域）+ 会话头部 chip：当前会话的角色表、用量、单角色参数编辑、压缩/删除。

设置页管"默认"，右栏管"这个会话里的这个角色"。单角色值优先于默认值（沿用 `resolveBudgetTokens` 的既有优先级：role.budgetTokens > config.budgetTokens > 比例）。

### 设置页字段

| 分组 | 字段 | 控件 | 说明 |
|---|---|---|---|
| 委托策略 | `officialSubagent` | 单选 guide / allow | 只影响"会话已有角色时的官方 `subagent`"；`subagent_fork` 不动 |
| 角色预算 | `budgetRatio` | 数字 0.01–0.79，step 0.01 | 必须低于引擎 0.8 |
| | `budgetTokens` | 可选整数 | 填了覆盖比例；UI 必须标出"当前以绝对上限为准" |
| 高级 | `watchRatio` / `approachRatio` | 两个数字 | 约束 approach > watch |
| 高级 | `maxRoles` | 整数 1–64 | |
| | `wakeTimeoutMs` | 秒 | 1–600 |
| 操作 | 恢复默认 | 按钮 | 写回默认值 |

不放进设置页：单角色字段（会话级）、角色导出/导入（未实现）、`provider`（部署级，只读或隐藏）、官方工具接管（设计不做）。

### 右栏

- tab 类型：`kind: 'dshRoles'`、`id: 'dsh-enhanced-subagent'`、`multiple: false`、`keepMounted: true`、`priority: 'extension'`、guide 条目（order 41）。
- 每行：角色 id + 描述、child 短 id、状态（running / resident idle / cold）、`18k/500k (4%)` + band 色点、结果数。
- 展开行：编辑 persona / model / preset / 预算（绝对或比例）/ max_depth；每个字段标"继承默认 / 已覆盖"；清空即回到默认。
- 行操作：压缩（冷角色需二次确认，说明"会唤醒一次、花一个回合"）、删除（默认不杀在跑的子代理）。
- 空态：一句话说明怎么建角色。
- **不提供派活**：派活仍由模型驱动，避免人与模型同时往同一个 child 派活。
- 会话头部 chip：注册到 `conversation.session.header.actions`（order 30），**没有角色时渲染 null**；显示角色数与最差 band，点击 `ctx.sidebarRight.openTabIn(sessionId, 'dshRoles')`。

### 宿主 API

客户端的角色数据不能从日志折叠出来：用量是运行时测量。所以新增三个只读 + 三个写操作，走宿主 HTTP 路由（与 `dsh-browser` 的 `/dsh-browser/status` 同一种做法，同源 cookie 鉴权）：

```
GET  /dsh-enhanced-subagent/roles?session=<id>
POST /dsh-enhanced-subagent/roles/update   { session, roleId, patch }
POST /dsh-enhanced-subagent/roles/compact  { session, roleId }
POST /dsh-enhanced-subagent/roles/delete   { session, roleId, stop? }
```

- `session` 必须是**正在运行的会话**（`ctx.agents.get(SessionId)`）；否则返回明确错误，不猜。
- 请求体是客户端边界：逐字段验证，未知字段与越界值拒绝并回显。
- 响应里的角色视图与 `role_list` 同源（同一个 `describeRoles`），避免面板与模型看到两个数字。
- 轮询：面板打开时每 1.5s 读一次；每次写操作完成后立即重读。v1 不做流。

### 共享动作层

把工具 body 里的核心逻辑抽到 `src/actions.ts`（create/update/compact/remove），工具与路由共用同一份；路由不得绕过 `role_dispatch` 的预算闸门语义（面板不派活，所以闸门不受影响），更新路径沿用 `role_create` 的字段校验。

### Config schema 与实时值

设置页要可写，就必须有 schema（`configForms` 按 namespace 建立表单）。这推翻了"不导出 `Config` schema"的既有规则，理由与代价：

- schema 只承担表单与类型/范围校验，**不放 transform/check**（设置外壳会 JSON 往返重建 schema，回调里的模块级名字会消失）。
- 跨字段约束（`approachRatio > watchRatio`、`budgetRatio < 0.8`）仍在 `resolveConfig` 里 fail loud。
- 暴露字段用 `.volatile()`；`resolveConfig` 返回一个**读取时才取值**的包装（每次访问 `.get()`），现有调用点（`deps.config.budgetRatio` 等）不变。
- 设置页的 namespace 是**profile entry id**（`enhanced-subagent`），不是包名。

### 三个 id 不是同一个

- **entry id** `enhanced-subagent`：settings namespace、`configForms.get(...)`。
- **包名** `dsh-enhanced-subagent`：client bundle 注册 id（`__ModuleLoader__.load({ id })`）、`plugins.*` 的 key、tab 类型的 `id`、面板体的 `key`。
- **tab kind** `dshRoles`：内容族，`openTab` / `openTabIn` 与头部 chip 用它。

写错前两个的表现都是"页面不出现"，不是报错；面板体的 `key` 与 tab 类型的 `id` 不一致时，tab 能打开但是空的。

### UI 风格

- 只用 `--dsw-*` 语义 token + 内联样式（客户端外层没有样式表管线，照 `dsh-browser` 的做法）；材料、字号、圆角与官方设置页一致。
- 文案全部走 `ctx.locale.register(NS, { zh, en })`，不写死。
- 客户端构建照 `dsh-browser` 的 `tsdown.config.ts`：CJS factory + `window.__ModuleLoader__.load` 的 banner/footer/intro，平台模块 external。
- 窄屏（<768px）右栏自动全屏，不需要额外适配。

## Alternatives considered

- **只做 `plugins.bundle.config`（Plugins 页）不做 Settings 页**：产品里 bundle 配置确实在那里，但用户明确要 Settings 入口；而且本页是"默认值"，与 bundle 的安装/开关不是同一件事。否决。
- **顶部弹出面板（像 jobs/subagent 那样）**：角色是长期对象 + 可编辑表单，弹出层容不下，且点别处就关，无法"改完预算顺手看下一次派活的变化"。否决。
- **只读、不可编辑的第一版**：能看到但改不了，仍要模型代劳，价值有限；字段编辑是这次的主要诉求。否决。
- **面板直接写 plugin record（客户端拼事件）**：会话日志只能由宿主写；客户端写入会破坏 append-only 与投影。否决。
- **新开一个 Remote/Typert 服务而非 HTTP 路由**：本插件现在没有任何 RPC 面，HTTP 路由 + 同源 cookie 是最小代价，`dsh-browser` 已证明可行。将来若要被别的插件消费再升级为服务。

## Consequences

**已落地**：设置页（`src/client/settings.tsx` + `settings-layout.ts`）、右栏「角色」tab（`panel.tsx`）、会话头部 chip（`chip.tsx`）、共用的轮询 store（`roles-store.ts`）与决策层（`panel-model.ts`）。宿主侧在前一步就位（§10.2–10.3）。接线细节与代价写在 `docs/DESIGN.zh.md` §10.4–10.5，这里只留取舍。

**两处偏离提案的地方**：

- 客户端 `inject` 没有把 `sidebarRightTabs` / `sidebarRight` 写进必需项。提案默认"有右栏"，但 `inject` 是全有全无：写进去等于让一个没有右栏的组成连设置页都不加载。改成每个面各自 `ctx.inject([...])` 等自己的服务，三个面互不牵连。
- header chip 从"有会话头就有 1.5s 一次读"这个事实出发：chip 必须知道有没有角色，所以它在会话头开着时不会静默。要彻底静默需要宿主侧推送，v1 不做。

**残留下来的取舍**：

- schema 与本插件的手工校验仍是两份定义，靠"schema 只管范围、`resolveConfig` 管跨字段"划清，由 `test/settings-layout.test.ts` 对账；面板的写入也走同一份 `role-fields.ts`，所以不会出现"面板能写、工具拒收"。
- 面板与 chip 的数字复用宿主 `budget.ts` 的 `formatTokens`（整千），与 `role_list`、自动通知逐字一致；`test/panel-model.test.ts` 钉住读数与降级分支。
- 人在面板里改 `model` 不影响已在跑的 child，只影响下一次启动或下一次派活；这一点写进了面板文案，否则会被当成缺陷。

**尚未验证**：真机（活宿主上的写请求、压缩、删除、chip 跳转）没有跑过，只做了产物级接线冒烟（按 loader 契约加载 `lib/client.js`，假 ctx 跑 `apply()`，核对三处注册与 disposer）。真机需要隔离 `DSH_HOME`（`D:\dsh-verify\`），清单见 `AGENTS.md`「真机验证」。
