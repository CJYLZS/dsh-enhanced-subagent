# dsh-enhanced-subagent

给 DeepSeek Harness 的子智能体加"角色"：主 agent 建一次，之后一直派给同一个子智能体，并且在合适的时机自己决定压缩它的上下文。

> **状态：第一版实现。** 五个工具、提示层贡献与守卫均已落地并有单测；真机行为（通知进入快照、守卫真的拒绝、压缩真的执行）在真实 profile 上验证，不在单测里伪造。

[English](README.md) · 简体中文

## 它解决什么

DSH 官方的委派是"一次一个子智能体"：

- `subagent` 每次调用都新建一个 child；想复用，得自己记住那串 UUID；
- 主会话一压缩，手里的 UUID 就没了，于是又开一个同类的子智能体，上下文从头再来；
- 子智能体会在自己的步骤边界按阈值（默认窗口 80%）**自动**压缩，主 agent 拦不住，任务中途被打断。

本插件把**复用**变成默认工作单位：

| 没有它 | 有它 |
|---|---|
| 每次派活开新子智能体 | 一个角色一个子智能体，跨任务复用 |
| 靠 UUID 找上次那个 | 靠角色名（`code-reviewer`）寻址 |
| 不知道子智能体还剩多少上下文 | 每次返回都带下一次请求的用量估算，越线前有提醒 |
| 压缩由子智能体自己触发，可能在任务中途 | 预算压在主 agent 手里，任务之间压 |

## 安装

```sh
# Web / CLI profile
dsh plugin --profile <你的 profile> add /absolute/path/to/lib/dsh-enhanced-subagent
```

安装后重启该 profile。插件只新增工具名，不覆盖官方 `subagent`，因此可以和现有委派工具并存。

## 工具

| 工具 | 作用 |
|---|---|
| `role_create` | 建/改角色：id、用途描述、persona、可选模型路由/预设/预算 |
| `role_list` | 列出角色、槽位状态与上下文预算；传 `role` 看单个角色的完整测量 |
| `role_dispatch` | 派活：第一次建子智能体，之后续同一个会话；`compact: true` 先压缩再交给它 |
| `role_delete` | 删除角色（不删子会话；默认不停在跑的子智能体） |
| `subagent_once` | 一次性子智能体（角色不合适时用，语义对齐官方 `subagent`） |

典型流程：

1. 主 agent 发现某类任务会重复 → `role_create({ id: "code-reviewer", description: "…", persona: "…" })`；
2. 派活 → `role_dispatch({ role: "code-reviewer", task: "…" })`；
3. 子智能体完成后主 agent 收到通知，通知里带它下一次请求的上下文估算（压缩后立刻下降）；
4. 快到预算时通知会提醒，主 agent 在下一个任务的第一条派活上带 `compact: true`，先压缩再交付；
5. 超过预算后 `role_dispatch` 直接拒绝，除非先 `compact: true` 或显式 `force`。

## 行为要点

- **会话级**：角色属于创建它的会话，新会话不继承（v1 不做导入导出）。
- **预算低于引擎阈值**：默认预算为窗口的 50%，`compaction-basic` 默认 80% 才自动压缩——主 agent 有缓冲时间先动手。
- **角色卡每次重贴**：每次派活都带一行角色身份，子智能体自己被压缩后也不会忘记自己是谁。
- **不接管官方工具**：会话里已有角色时，官方 `subagent` 会被拦下并指路（可配 `allow` 关闭）；`subagent_fork` 不受影响。

## 配置

写在 profile 的 `cordis.patch.yml`（或插件设置）里：

```yaml
- id: enhanced-subagent
  config:
    provider: spawn          # 起角色的后端
    budgetRatio: 0.5         # 预算占窗口比例
    budgetTokens: 300000     # 或用绝对预算覆盖
    watchRatio: 0.75         # watch 档起点（相对预算）
    approachRatio: 0.9       # approaching 档起点
    officialSubagent: guide  # guide | allow
    maxRoles: 32
    wakeTimeoutMs: 120000
```

## 已知限制

- 角色不跨会话共享。
- 冷子智能体没有常驻 Agent：`role_dispatch({ compact: true })` 会先唤醒它，在这次唤醒回合的 idle 边缘压缩，再把任务交下去——在"回合结束就释放 child"的宿主上，那是唯一存在常驻 Agent 的时刻。代价是一次总结请求加一个确认回合；抢不到那个边缘时立即报 `not-resident`，任务不会发出，也不会干等。
- 常驻角色占用 `maxActiveSubagents`（默认 8）的名额。
- v1 只有 persona 与预算，不支持"角色绑定工具集 / skill"。

## 依赖前提

- `@deepseek-ai/dsh-session` 不低于 `0.2.2-rc.1`：角色与槽位是会话 plugin record，宿主无法存储时插件直接拒绝加载，并在错误里带出宿主版本。
- 压缩参数需要压缩后端：web、desktop 组成把它按 agent preset 挂在 `isolate: { compaction: true }` 里，通过 `agentPresets.serviceFor(agent, 'compaction')` 读取；没有 preset 的组成（headless）才用 `ctx.compaction`。其余工具不受影响，缺后端时 `compact: true` 明确报错而不是静默降级。
- `ctx.tokenMeter` 与 `ctx.sessionQuery` 是可选的测量来源：缺了就只报状态不报数字（`unknown`），不猜。

## 开发

见 [`AGENTS.md`](AGENTS.md)（常驻规则）、[`docs/DESIGN.zh.md`](docs/DESIGN.zh.md)（设计）、[`.agents/notes/`](.agents/notes/README.md)（决定记录）。
