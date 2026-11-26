# 决定记录：角色槽位建在会话 plugin record 上

Status: proposed

## Problem

"可复用的子代理"需要一份**角色名册**（角色定义 + 每个角色绑定的子会话）和一份**上下文预算状态**。这三样东西必须满足：

1. **会话级隔离**——不同会话有不同角色；
2. **可重放**——resume 之后行为与压缩前一致，不能"文件变了但日志没变"；
3. **父会话压缩后仍在**——名册不能被摘要掉；
4. **不引入跨进程协调**。

同时要决定角色与官方 `subagent` 工具的关系：是接管它，还是并存。

## Proposal

- 角色与槽位写成父会话的 **plugin record**：`plugin:enhanced-subagent/role`（upsert）、`plugin:enhanced-subagent/slot`（upsert）、`plugin:enhanced-subagent/removed`（墓碑）。读取时按 seq 折叠。
- 官方 `subagent` 工具**不接管、不改名、不隐藏 schema**；用 `ctx.tools.guard` 在"会话已有角色"时拒绝它，并指向 `role_dispatch` / `subagent_once`。
- 提示层走"自己的工具描述 + 一段 section + 一段 runtime context"，不动官方 `tool:subagent` 段。

## 已核实（0.2.2-rc.5）

- `@deepseek-ai/dsh-session` 导出 `appendPluginRecord`、`pluginRecordOf`、`PluginRecordMap`、`PluginRecordType`。
- `@deepseek-ai/dsh-tools` 的 `ToolGuard` 返回 `string | ToolGuardDenial | undefined`，`ToolGuardDenial` 带 `reason` 与可选 `info`——守卫可以返回结构化拒绝，而不是裸字符串。
- 插件 record 的类型参数受 `PluginRecordMap` 约束，本仓库需要在本地做一次 `declare module` 增补来登记自己的记录名；运行时只校验 `plugin:` 语法。

## Alternatives considered

- **工作区文件存角色**（`<cwd>/.dsh/roles/*.json`）：跨会话共享是优点，但会话级隔离要靠额外的"激活"概念；并发写、文件漂移、"日志与磁盘不一致"都没有天然答案。父会话压缩后也无法从日志重建名册。否决。
- **把名册当一条对话消息塞进历史**：会被压缩摘要掉，模型可见内容与真实状态会分叉。否决。
- **只做"子代理增强"，不引入角色概念**（治理 + 控制两个工具，按 UUID 操作）：生态里已有实现（governor / control）。缺点是模型必须记住 UUID，父会话一压缩就失忆，生态里 `dsh-compaction-carryover` 正是为补这个洞存在。否决。
- **接管官方 `subagent` 工具名**（禁用官方行 + 注册同名）：最彻底，但官方行在 preset 层，遮蔽方向是 preset 顶全局，插件必须改 preset 或走 bundle patch；随用户 preset 结构变化而断裂，还会与同生态插件抢名字。否决，保留 `guide` 档作为引导。
- **用 skill 承载机制**：skill 是模型主动加载的内容，发生在"已经决定要委派"之后，不能注册工具、不能拦截调用、不能每轮刷新数字。skill 只能承载方法论。否决。
- **阈值自动压缩**（角色空闲且超预算就自动压）：省事，但决定权从主代理手里拿走，且压缩发生在"空闲"这个与任务边界无关的时刻。否决；预算通知把决定权留给主代理。

## Acceptance criteria

- 同一会话内 `role_create` 之后，`role_list` 能读回角色；新会话读不到。
- 父会话执行一次压缩后，`role_list` 仍列出全部角色。
- `role_delete` 之后角色不再出现，且 `role_list` 的历史不受影响（append-only）。
- 会话日志里不出现工作区文件写入。
- `officialSubagent: guide` 下，有角色的会话调用官方 `subagent` 被拒并给出可用替代；无角色的会话不被拦。

## Risks

- **`appendPluginRecord` 的版本依赖**：宿主没有该导出时插件无法工作。缓解：加载时检查，失败即报错并给出宿主版本。
- **plugin record 的可见性**：`ignorable` 记录对不认识的读取方是"可跳过"的；如果后续有其它插件也写同名记录，折叠规则要能共存（类型带插件前缀，天然隔离）。
- **守卫的覆盖面**：只拦模型发起的调用；其它插件直接调 `ctx.subagents.startActivation` 不受影响。这是有意的——守卫的目的是引导模型，不是限制插件。
