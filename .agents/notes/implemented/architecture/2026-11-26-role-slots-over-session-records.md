# Agent Note: 角色槽位建在会话 plugin record 上

Status: implemented

## Problem

"可复用的子代理"需要一份**角色名册**（角色定义 + 每个角色绑定的子会话）和一份**上下文预算状态**。这几样东西必须同时满足：

1. **会话级隔离**——不同会话有不同角色；
2. **可重放**——resume 之后行为与压缩前一致，不能"文件变了但日志没变"；
3. **父会话压缩后仍在**——名册不能被摘要掉；
4. **不引入跨进程协调**。

同时要决定角色与官方 `subagent` 工具的关系：接管它，还是并存。

## Decision

- 角色与槽位写成父会话的 **plugin record**：`plugin:enhanced-subagent/role`（upsert）、`plugin:enhanced-subagent/slot`（upsert）、`plugin:enhanced-subagent/removed`（墓碑）。读取时按 seq 折叠；删除只追加墓碑，从不改写历史。
- 官方 `subagent` 工具**不接管、不改名、不隐藏 schema**；用 `ctx.tools.guard` 在"当前会话已有角色"时拒绝它，并指向 `role_dispatch` / `subagent_once`。`subagent_fork` 不受影响。
- 提示层走"自己的六个工具描述 + 一段 section（order 2801）+ 一段 runtime context（order 121）"，不动官方 `tool:subagent` 段。
- 工具的测量值不写进绑定记录：绑定只记 `childId` 与派活次数，测量每次现读（见[下一次请求的估算](2026-11-26-next-request-measurement.md)）。

## 核实过的宿主事实（0.2.2-rc.5）

- `@deepseek-ai/dsh-session` 导出 `appendPluginRecord`、`pluginRecordOf`、`PluginRecordMap`、`PluginRecordType`；`PluginRecordMap` 可以在本仓库用 `declare module` 增补登记自己的记录名，运行时只校验 `plugin:` 语法。
- `@deepseek-ai/dsh-tools` 的 `ToolGuard` 返回 `string | ToolGuardDenial | undefined`，`ToolGuardDenial` 带 `reason` 与可选 `info`，因此守卫能返回结构化拒绝而不是裸字符串。
- 官方工具注册在 preset 层，比插件的全局层更内层；插件无法靠同名注册顶掉它——这正是用守卫而不是接管的原因。

## 实测结论

- 名册在父会话压缩后仍在（压缩只替换 surface 节点，log-only 记录留在原始日志里）。
- 换进程用 `--session-id` 恢复后，名册与槽位的 `childId` 完全一致。
- 有角色的会话调用官方 `subagent` 被拒且 `info = { name, code: USE_ROLE_TOOLS }`；无角色的新会话不被拦。

## Alternatives considered

- **工作区文件存角色**（`<cwd>/.dsh/roles/*.json`）：跨会话共享是优点，但会话级隔离要靠额外的"激活"概念；并发写、文件漂移、"日志与磁盘不一致"都没有天然答案。父会话压缩后也无法从日志重建名册。否决。
- **把名册当一条对话消息塞进历史**：会被压缩摘要掉，模型可见内容与真实状态会分叉。否决。
- **只做"子代理增强"，不引入角色概念**（治理 + 控制两个工具，按 UUID 操作）：生态里已有实现（governor / control）。缺点是模型必须记住 UUID，父会话一压缩就失忆，生态里 `dsh-compaction-carryover` 正是为补这个洞存在。否决。
- **接管官方 `subagent` 工具名**（禁用官方行 + 注册同名）：最彻底，但官方行在 preset 层，遮蔽方向是 preset 顶全局，插件必须改 preset 或走 bundle patch；随用户 preset 结构变化而断裂，还会与同生态插件抢名字。否决，保留 `guide` 档作为引导。
- **用 skill 承载机制**：skill 是模型主动加载的内容，发生在"已经决定要委派"之后，不能注册工具、不能拦截调用、不能每轮刷新数字。skill 只能承载方法论。否决。
- **阈值自动压缩**（角色空闲且超预算就自动压）：省事，但决定权从主代理手里拿走，且压缩发生在"空闲"这个与任务边界无关的时刻。否决；预算通知把决定权留给主代理。

## Consequences

- **得到**：会话级隔离天然成立；resume / replay 精确还原；父会话压缩不影响名册；没有工作区文件，也没有跨进程协调。
- **代价**：角色不跨会话共享（v1 不做导入导出）；删除只能是墓碑，日志只增不减；读取面依赖 `Session.snapshotEvents`（0.2.2 线标了 deprecated，外部插件没有等价的同步读取面）。
- **加载期约束**：宿主缺 `appendPluginRecord` 时插件带版本号报错退出，不静默降级——否则会出现"看起来能用但角色记不住"。
- **守卫的边界**：只拦模型发起的调用；其它插件直接调 `ctx.subagents.startActivation` 不受影响。这是有意的——守卫用于引导模型，不是限制插件。
