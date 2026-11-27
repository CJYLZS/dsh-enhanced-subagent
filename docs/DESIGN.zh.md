# 设计：dsh-enhanced-subagent

> 状态：设计定稿，工具面已实现（`src/`、`test/`、`lib/`）；界面已实现三个面：宿主 HTTP 路由、设置页、右侧栏「角色」tab + 会话头部 chip（第 10 节）。改动本文件时同步 `AGENTS.md` 的常驻规则与 `.agents/notes/` 的决定记录；三处不要复述同一件事。

## 1. 问题

DSH 的官方委派模型是**一次一个子智能体**：

- `subagent` 每次调用都新建一个 child，复用它必须记住 UUID 再 `send_message`；
- 父会话自己一压缩，手里那串 UUID 就没了（生态里 `dsh-compaction-carryover` 就是为补这个洞存在的）；
- 子智能体会在**自己的步骤边界**按 `compaction-basic` 的阈值（默认 `thresholdRatio 0.8`）自动压缩，父代理拦不住，任务中途被打断；
- 官方 `maxActiveSubagents`（默认 8）只管同时存活数，不管"这个会话一共开了多少个子智能体、每个还剩多少上下文"。

结论：让子智能体可复用，必须同时解决**名字**、**预算**、**时机**三件事。本插件只做这三件，不新增运行时。

## 2. 概念

| 概念 | 定义 | 不是什么 |
|---|---|---|
| **role** | 一个有名字、可寻址、可复用的子智能体**槽位**：id + 描述 + persona + 可选的模型路由/预设/预算 | 不是新 provider，不是新生命周期，不是 preset 的替代品 |
| **slot** | role 与一个具体 child session 的绑定，属于**某个父会话** | 不是跨会话共享的资源 |
| **budget** | 这个 role 的上下文预算（token） | 不是引擎的压缩阈值（必须低于它） |
| **band** | budget 占用的档位：`quiet` / `watch` / `approaching` / `over` | 不是动作，只是措辞与通知的开关 |
| **result count** | 这个 role 已经收到过多少个任务 | 不是"任务是否完成"（那只有模型知道） |

角色是**给模型看的外形**，子智能体是**实现**。没有角色概念也能做复用，但模型就得记住一串 UUID；有角色概念，压缩、跨任务、跨轮次都还认得它。

## 3. 数据模型

### 3.1 会话级 plugin record

角色与槽位**只写进父会话的日志**，用 DSH 的 plugin record 机制（`appendPluginRecord` / `pluginRecordOf`，`plugin:` 前缀、`ignorable`、log-only）。

| 记录类型 | 载荷 | 语义 |
|---|---|---|
| `plugin:enhanced-subagent/role` | `{ roleId, description, persona?, model?, preset?, budgetTokens?, budgetRatio?, maxDepth?, createdAt, updatedAt }` | upsert：同 id 以最后一条为准 |
| `plugin:enhanced-subagent/slot` | `{ roleId, childId, assigned, createdAt, updatedAt }`（早期的 `pressureTokens?` / `contextWindow?` 仍可读，但**不再写入、也不参与判定**） | upsert：父会话 × roleId 唯一；`assigned` 是派活次数，也是通知里 `result #N` 的持久锚点。测量是“下一次请求的估算”，随 surface 变化，落盘只会让旧数字看起来像当前的（§7.4） |
| `plugin:enhanced-subagent/removed` | `{ roleId, removedAt }` | 墓碑：解绑该 role 的槽位，读取时折叠掉 |

**折叠规则**：按 seq 顺序扫描，维护 `roles: Map` 与 `slots: Map`；`removed` 生效后把该 roleId 从两者删除。读取只认折叠结果，不做"落盘快照"。

**读取面**：每次访问只折叠 `foldedTo` 之后的新事件（`Session.snapshotEvents(fromSeq)`），所以一轮对话的多次访问是增量的。该 API 在 0.2.2 线被标了 `@deprecated`（禁止**仓库内**新增调用）；外部插件没有等价的同步读取面，而 plugin record 还没有 projection 单元可挂，因此这是当前的唯一选择。宿主一旦提供外部可注册的 projection 面，折叠应迁过去，并删掉这里的说明。

### 3.2 为什么是日志，不是文件

| 方案 | 结果 |
|---|---|
| 工作区文件（`<cwd>/.dsh/...`） | 跨会话天然共享，但要处理并发写、漂移、"文件改了但会话没记"；而且父会话压缩后无法从日志重建名册 |
| 塞进对话历史（一条用户消息） | 会被压缩摘要掉；模型可见内容与实际状态会分叉 |
| **plugin record** | 会话级隔离天然成立；resume / replay 精确还原；**父会话压缩不影响**（压缩只替换 surface 节点，log-only 记录留在原始日志里）；append-only，无并发写 |

代价：不能跨会话共享（v1 有意如此），删除只能靠墓碑。

### 3.3 宿主依赖（对 `0.2.2-rc.5` 实测）

| 包 | 依赖的导出 | 核实结果 |
|---|---|---|
| `@deepseek-ai/dsh-session` | `appendPluginRecord`、`pluginRecordOf`、`PluginRecordMap` | 均在 `lib/types/index.d.ts` 中 |
| `@deepseek-ai/dsh-tools` | `ToolDefinition`、`ToolGuard` | `ToolGuard = (exec) => string \| ToolGuardDenial \| undefined`，`ToolGuardDenial = { reason, info? }` |

加载时仍要检查 `appendPluginRecord`：宿主低于地板版本必须带版本号报错退出，不静默降级。

### 3.4 槽位的兜底推导（v1 未实现）

`subagent/catalog` 已经记录了父会话的直接子智能体成员，且本插件派活时把 label 写成 `role:<id>`。因此槽位记录丢失时（插件中途安装、记录损坏）可以从 catalog 反推"这个 role 上一次绑的是哪个 child"。

v1 **不做**这件事：读 catalog 需要 `ctx.subagents.listChildren`，而该方法在 0.2.1-rc.2 从发布线移除（只有 0.2.2 开发线重新加回），把它设成硬依赖会让插件在发布宿主上直接不可用。槽位丢失时 `role_dispatch` 按"没有槽位"处理（新建一个 child），旧 child 留在父会话的 catalog 里。

### 3.5 宿主 API 的差异面（按能力判定，不按版本推断）

`ctx.subagents` 有两处差异，插件对两种形态都必须能跑：

| 面 | 只有旧形态 | 新旧都有 |
|---|---|---|
| `startActivation` 的任务字段 | 平铺在 spec 上（`prompt` / `parent` / `maxDepth` …） | 另收进 `spec.request` |
| 单 child 释放 | 只有 `drainDescendants(parents)` | 另有 `drainChildren(parent, childIds)` |

**实测**：0.2.2-rc.5 上 `drainChildren` 不存在（`role_delete(stop: true)` 返回 `released: false`），0.2.2 开发线上存在——所以判据必须是运行时探测，不是版本号，否则会误以为"0.2.2 一定有"。

做法：派活构造的 spec 同时带平铺字段与 `request`（各自读自己认识的那一份，互不冲突）；`role_delete(stop: true)` 探测 `drainChildren`，没有时只 `interrupt` 并在结果里说明"无法只释放这一个 child"——绝不用 `drainDescendants` 顶替，那会连带停掉同父会话的其它角色。

## 4. 工具面（五个）

| 工具 | 作用 | 关键参数 | 失败模式 |
|---|---|---|---|
| `role_create` | 建/改角色；同 id 覆盖，**保留槽位** | `id, description, persona?, model?, preset?, budget_tokens?, budget_ratio?, max_depth?` | id 非法、超出 `maxRoles`、预算越界 |
| `role_list` | 概览；传 `role` 时返回该角色的完整测量 | `role?` | 未知 role |
| `role_dispatch` | 派活：首次建子智能体，之后续同一会话；`compact: true` 先压再交 | `role, task, force?, restart?, compact?` | 超预算且无 `compact`/`force`、未知 role、子会话不可恢复、压缩失败或没抢到 idle 边缘（任务不发出） |
| `role_delete` | 删角色（墓碑），可选停掉子智能体 | `role, stop?` | 未知 role |
| `subagent_once` | 一次性子智能体（守卫的逃生门） | `description, prompt, cwd?` | 与官方 `subagent` 一致的启动失败 |

**为什么压缩不是一个工具**：一次工具调用必然带回一条进模型历史的结果（`ToolResult.content` 必填，`finalizeContent` 只能改写），所以"压缩完成"这件事只要开一次口，就必然占用主代理的注意力，插件拦不掉。压缩本身是主代理本来就要做的动作（派活）的一部分，做成参数以后主代理一次调用、一条结果，没有第二条通知。面板压缩走 HTTP 路由，不经过工具面，因此动作层 `compactRole` 保留、工具入口去掉。DSH 自己也刻意不提供模型可见的压缩工具（`command-compact` 的 README 把它列为开放问题），理由相同：压缩是人的决定或自动策略，不是一次对话。

### 4.1 角色卡

每次派活都在消息头重复一次：

```
Role: <id> — <description>
<persona，若有>

Task:
<task>
```

理由：子智能体自己的历史会被压缩，只写在首条消息里的角色会丢。重复的是一张卡片，不是整段对话。

### 4.2 `role_dispatch` 的执行顺序

1. 校验 role 存在；
2. `restart` 与 `compact` 同时出现 → **拒绝**：新 child 没有历史可压，旧 child 又不是这次任务的对象，压它只是花掉一次总结请求；
3. `restart: true` 时先解绑旧槽位；
4. `compact: true` 且有槽位 → 先压缩（见 4.3）。**此时任务还没写进子会话**，所以摘要不可能把任务吞掉；压缩抛错时任务不发出，参数不是建议；
5. 有槽位则测量（常驻读活 Agent，冷读持久化），解析 budget，超线且无 `force` → **拒绝**（没压过时文案指向 `compact: true`，压过还是超线时改指 `force`）；
6. 有槽位 → `sendMessage`；无槽位 → `startActivation({ provider, label: 'role:<id>', delivery: 'parent' })`；
7. 写 slot 记录，刷新通知快照。

返回 `{ kind: 'started' | 'reused', roleId, childId, compacted? }`，不等待执行结果；带 `compact` 时 `summary` 以压缩报告开头，所以一次调用只产生一条结果。

### 4.3 压缩：`compact: true`

1. 取槽位；无槽位（首次派活）→ 跳过：新 child 本来就是干净的，这就是参数想要的初始状态；
2. 子智能体**在跑** → 拒绝（不允许任务中途压缩），文案给出路：不带 `compact` 派活把这个任务排进去，或等这次结果返回再带 `compact` 派；
3. 常驻且空闲 → 从该 Agent 的 preset mount 取压缩后端，调 `compactNow(agent, signal)`；
4. 冷 → 唤醒后压缩（派活本来就要唤醒它，所以这里不再有 `resume` 这个开关）：先订阅 `agent/status`，再发一条维护消息唤醒；收到该 child 的 `idle` 事件时，**在事件处理器里同步**调用 `compactNow`，然后把它的 promise 交出去等结果。成本是**一次总结请求 + 一个确认回合**，返回值里标明 `wokeChild`。确认回合是插件自己造的，不算结果：唤醒期间给角色打维护标记，settlement 只更新测量、不递增结果序号。

**后端在哪里**：web、desktop 的 bundle 关掉了宿主平面的 `compaction-basic` 行，改成每个 agent preset 在 `cordis:group` + `isolate: { compaction: true }` 里各挂一份。服务因此不在宿主 ctx 上——`ctx.get('compaction')` 在 web/desktop 组成里恒为 `undefined`，只在 headless 组成里成立（那里没有 preset，后端留在宿主平面）。preset 注册表的 `serviceFor(agent, name)` 按 mount 读隔离区里的服务，是唯一可达路径；冷子智能体必须先唤醒、拿到 Agent 才读得到。读到 `undefined` 时错误文案直接写明这一组成事实与修法（在启动该角色的 preset 里挂 `@deepseek-ai/dsh-compaction-basic`）。

**为什么必须同步占槽**：宿主自己在同一个 idle 边缘结算——`subagent` manager 的 `watchLocalSettlement` 在 `await whenIdle()` 之后还有若干 `await` 才调用 `agent.runMaintenance` 关闭 activation。`runMaintenance` 是**同步占槽**的，先占者拥有该 idle 阶段：抢到 → 压缩期间 Agent 不会被释放，压缩能跑完；抢输 → `compactNow` 抛 `busy`，宿主的重试只是它自己的重试，插件立即返回明确的 `not-resident` 失败并给出重试路径，**绝不**退化成等到 `wakeTimeoutMs`。

据此 `wakeTimeoutMs` 只兜"没有 idle 事件"这一种情况，超时文案区分"见到过 `running` 但没等到 idle"与"从未收到任何状态变化"（后者说明宿主没把 child 恢复成常驻 Agent）。

## 5. 官方工具守卫

### 5.1 机制

`ctx.tools.guard(exec => reason | ToolGuardDenial | undefined)`：只能拒绝、不能放行（monotonic），作用于**模型发起的工具调用**，插件内部直接调 `ctx.subagents.*` 不受影响。返回结构化拒绝（`{ reason, info }`），把稳定的错误码写进 `info`，不要只给一句裸字符串。

### 5.2 策略

| `officialSubagent` | 行为 |
|---|---|
| `guide`（默认） | 当前会话**已有角色**时拒绝官方 `subagent`，返回可执行指引：列出角色、指向 `role_dispatch`，并说明一次性任务用 `subagent_once`。会话还没有角色时**放行**（否则模型永远建不出第一个角色）。 |
| `allow` | 只注入提示，不拦截。 |

`subagent_fork` **不动**：它继承父会话上下文，角色给不了这个语义。

### 5.3 为什么不做"接管/隐藏"

工具是分层遮蔽的：官方 `subagent` 注册在 preset 层，比插件的全局层更内层，所以是它顶插件、不是插件顶它。要接管必须改 preset 行或 bundle patch——随用户 preset 结构变化而断裂，还会和同生态插件抢名字。守卫是等价目的下唯一可逆、无组成改动的方案。

## 6. 提示层

| 贡献 | 名字与位置 | 内容 |
|---|---|---|
| 系统提示段 | `enhanced-subagent:roles`，order = `TOOL_SUBAGENT + 1` | 约 4 句：有匹配角色就复用；某类任务会重复才建角色；派活前看预算；超预算先压不换人。固定成本，会话里没有角色时返回空串。 |
| 运行时上下文 | `enhanced-subagent:budget`，order = `SUBAGENT_DELEGATION + 1` | 只在该会话有角色、且到达 `watch` 档位或刚返回结果时出现；按 `context.agent` 分辨调用者，子智能体与无角色会话零成本。 |

### 6.1 通知的五个版本

时间条件写进句子，不做无条件祈使：

| 状态 | 文本 |
|---|---|
| 刚返回 / 冷 / `watch` | `Role <id> returned (result #N). Context 241k/300k (80%). Do not compact between steps of the current task; compact once this role's assignments for the task are finished.` |
| 刚返回 / 冷 / `approaching` | `… (95%, approaching). If this task still needs this role, compact after its current batch of assignments; if its part is finished, compact now.` |
| `over` / 冷 | `… (over budget). role_dispatch will be refused until you compact it. Compact it once this task's assignments are finished by passing compact: true to the next one.` |
| `over` / 常驻且在跑 | `Role <id> is over budget (312k/300k) and still running. Do not compact it now; compact as soon as it settles.` |
| `watch` / 常驻在跑 | 不出现（跑完自然会有第一条） |

**稳定性锚点**：文本只有在"又来了一次结果"或"档位/常驻态变化"时才变，所以快照去重会把没变化的轮次压掉、把每一次结果留下来——这正是"每次返回父代理都知道用量"的实现方式，而不是每轮刷一条。

"来了一次结果"的判定是**子智能体的 Agent 转入 `idle`**：常驻角色跨多次派活只持有一个 activation，`subagent/end` 只在它被释放时发一次，所以不能用它计数。派活时 `pending + 1`，一次 `idle` 把它减回去；`pending === 0` 且收到过结果才算"刚返回"。进程重启后计数从零开始，因此还没返回过的角色行把 `result #N` 换成 `has no result yet`，避免出现 `result #0`。

## 7. 预算与压缩

### 7.1 预算解析

```
budget = role.budgetTokens
      ?? config.budgetTokens
      ?? round(contextWindow × (role.budgetRatio ?? config.budgetRatio))
```

`contextWindow` 来自路由模型；拿不到窗口就**没有预算**（不猜）。

### 7.2 档位

按 budget 的占用比例：

| band | 条件 | 行为 |
|---|---|---|
| `quiet` | < 75% | 不出现 |
| `watch` | ≥ 75% | 结果行里标 `watch` |
| `approaching` | ≥ 90% | 追加"该压了"的条件句 |
| `over` | ≥ 100% | 预告 `role_dispatch` 会被拒；调用即拒（除非 `force`） |

默认 `budgetRatio 0.5`：`approaching` 落在窗口的 45%，离引擎 0.8 的自动压缩还有大段缓冲。

### 7.3 与引擎的关系

`compaction-basic` 在每个步骤边界跑 `compactIfNeeded`，策略按 provider/model 配置、**不按会话**。插件无法抬高某个子智能体的阈值，所以只能更早介入；预算高于引擎阈值等于把决定权交还给引擎。

### 7.4 测量来源

**口径统一为“下一次请求的估算”**，不是 provider 上报的上一次样本。原因：provider 样本只在真的跑了一次请求后才变，而压缩只改 surface；用样本判 band 会让压缩后的角色永远停在 `over`，闸门永久拒绝派活，子会话再也跑不起来、也就再也拿不到新样本。

**来源也只有一个**：`ctx.sessionQuery.observeSession(id, { projectionMode: 'all' })` 的 `projections.values.contextPressure.projectedTokens`。这条读法对**常驻与冷会话都成立**（契约就是 live or prepared），所以 `role_dispatch(compact: true)` 的压缩报告、`role_list`、自动通知、闸门看到的是同一个数——同一个动作不会出现“88% 之后紧跟 75%”这种自相矛盾。读后释放 lease，不唤醒子智能体；`pressureTokens` 只在投影还没有重定价数字时退回。

| 情况 | 读法 |
|---|---|
| 默认（常驻 / 冷都一样） | `observeSession(...).projections.values.contextPressure.projectedTokens`，缺失退回 `pressureTokens` |
| 兜底：profile 没挂 `sessionQuery`，或投影读不出数字 | 常驻 Agent 上用 `ctx.tokenMeter.measure(session).totalTokens`，窗口取 `contextPressure(session).contextWindow` |

两种来源的差异是实测过的（同一次压缩后常驻 `measure()` 报 8k、投影报 7k），所以兜底只在投影不可用时才用，不让两个数字在同一状态上打架。

`measure()` 是 O(surface)，投影读是异步的：**不做缓存**。同步的提示装配读上次写入的快照（同一来源）；工具调用（`role_list`、派活闸门、带 `compact` 的派活）各自 await 一次投影读并写回，所以一个动作的回报与紧随其后的读取必然一致。压缩成功后立刻重读投影，数字随 surface 下降。

快照不落盘：绑定记录里的旧字段是早期版本写的样本口径，读取时不参与判定（见 §3.1），免得把旧口径当成本轮测量。

## 8. 生命周期

- **首次派活**：`startActivation` 建 child，label `role:<id>`，`delivery: 'parent'`；activation 的 `result` 自行 settle，父代理通过完成通知得知。
- **后续派活**：`sendMessage(parent, childId, …)`；冷子智能体由服务自动 cold-resume。
- **settle**：更新快照，下一次父请求带上新的用量行。
- **`restart`**：解绑槽位、新建 child（旧的留着由父会话自行决定）。
- **`delete`**：墓碑 + 解绑；`stop: true` 时先 `interrupt` 再 `drainChildren`（宿主没有该方法时只 interrupt，见 §3.5）。**不删子会话**。
- **容量**：常驻角色占用 `maxActiveSubagents` 槽位（默认 8）。角色越多，能同时开展的一次性子智能体越少——这是角色复用的直接代价，README 要写。

## 9. 配置

| 键 | 默认 | 含义 |
|---|---|---|
| `provider` | `spawn` | 起角色的后端 |
| `budgetRatio` | `0.5` | 未单独配置时的预算占比 |
| `budgetTokens` | — | 绝对预算默认值 |
| `watchRatio` | `0.75` | `watch` 档起点（相对 budget） |
| `approachRatio` | `0.9` | `approaching` 档起点 |
| `officialSubagent` | `guide` | 官方 `subagent` 的处置 |
| `maxRoles` | `32` | 单会话角色上限 |
| `wakeTimeoutMs` | `120000` | `compact: true` 等子智能体空闲的上限 |

配置由导出的 `Config` schema 做逐字段的类型、默认值与范围校验（loader 用它校验、设置页用它渲染表单），未知键与跨字段约束在 `resolveConfig` 里 fail loud；每个字段都是 volatile 引用，`resolveConfig` 返回的包装按字段读取当前值，所以设置页的改动不需要重载插件。`budgetRatio` 的上界是压缩引擎默认的 `thresholdRatio`（0.8），取到 0.8 或更高等于把决定权交还引擎，因此加载即拒绝；引擎阈值调高的部署改用绝对 `budgetTokens`。

## 10. 界面与宿主 HTTP 面

界面分两个面，职责不重叠：设置页（`settings.section`，root 作用域）管全局默认值；右侧栏「角色」tab（会话作用域）+ 会话头部 chip 管当前会话的角色与用量。两个面都已实现。本节记录它们共用的宿主侧基础、设置页与角色面板各自的客户端半边。

### 10.1 设置页的 schema 与实时值

`Config`（schemastery）从 `src/config.ts` 导出，由 loader 校验配置、由设置外壳渲染表单。schema 只放类型、默认值与逐字段范围：设置外壳用 JSON 往返重建 schema，`transform` / `.check()` 的 callback 会以源码字符串重新求值，里头的模块级名字都不存在。

| 字段 | schema 范围 | 备注 |
|---|---|---|
| `provider` | 非空字符串 | 部署级，设置页不显示 |
| `budgetRatio` | 0.01–0.79，step 0.01 | `resolveConfig` 仍复查 `< 0.8` |
| `budgetTokens` | ≥ 1 的整数，可缺省 | 缺省 = 不配置 |
| `watchRatio` / `approachRatio` | 0–1（闭区间） | 开区间与两者顺序由 `resolveConfig` 保证 |
| `officialSubagent` | `guide` / `allow` | |
| `maxRoles` | ≥ 1 的整数 | |
| `wakeTimeoutMs` | 1000–600000 的整数 | |

每个字段都 `.volatile()`：loader 交给插件的是稳定引用，设置页原地改写它。`resolveConfig` 返回的是按字段读引用的包装对象，调用点不变（仍写 `config.budgetRatio`），而设置页改完下一次调用就读到新值；未知键、类型、范围与跨字段顺序仍在那里 fail loud。

### 10.2 共享动作层

`src/role-fields.ts` 是工具与路由共用的字段词表、范围校验与补丁合并（缺省保持、`null` / 空串清除）；`src/actions.ts` 是共用的写入路径：建/改角色、压缩、删除（墓碑 + 解绑 + 可选停止）。工具保留自己的模型可见文案与参数名；路由复用同一份校验，所以不会出现"面板能写、工具拒收"。

### 10.3 宿主 HTTP 路由

与 `dsh-browser` 的 `/dsh-browser/status` 同一种做法：插件自己持有路由，处理器先调 `ctx.connection.requestRejection(request)` 做 Host/Origin 与浏览器鉴权，再读请求。

```
GET  /dsh-enhanced-subagent/roles?session=<id>
POST /dsh-enhanced-subagent/roles/update   { session, roleId, patch }
POST /dsh-enhanced-subagent/roles/compact  { session, roleId, resume? }
POST /dsh-enhanced-subagent/roles/delete   { session, roleId, stop? }
GET  /dsh-enhanced-subagent/options?session=<id>
```

- 最后一条是**独立前缀**，不是 `/roles/options`：`readRouteRequest` 把 `/roles/` 之下的一切当写动作，读路径挂在那里只差一次改动就会被当成写。
- `options` 回答面板下拉要用的两份目录：`{ presets?: {id,isDefault,name?,description?,broken?}[], models?: {provider,providerName,models:{id,name}[]}[] }`。两份各自可选——没有 `agentPresets` / 没有 `llm` 的组成只是缺那个键，不是 500，客户端据此退回文本框。目录读不出来（registry 未就绪、某个 provider 的适配器报错）就丢掉那一份，绝不让它挡住整个面板。它**不要求** `session` 是活 Agent：目录属于部署，不属于某个会话，会话正在关闭时面板仍要能改下一个角色。
- `session` 必须是活着的 Agent（`ctx.agents.get(SessionId)`）；否则 404，不猜别的会话。
- 请求体逐字段校验：未知字段、错误类型、未知角色、越界值都回 `{ ok: false, error }`，文案点名该字段。
- `GET` 的 `roles` 与 `role_list` 的 `roles` 是同一份 `describeRoles` 视图（定义字段、槽位状态、band 与测量），面板与模型不会看到两个数字。
- `patch` 的键与 `role_create` 的参数同名（`persona` / `model` / `preset` / `budget_tokens` / `budget_ratio` / `max_depth`）：字段缺省表示保持，`null` 或空串表示清除。`id` 与 `description` 不可改——前者是记录键，后者进每一张角色卡。
- `compact` 的 `resume` 是**面板专用**：冷角色必须先由面板二次确认才允许唤醒，唤醒是一次真实的模型请求。模型那侧没有这个开关——`role_dispatch({ compact: true })` 本来就要唤醒子智能体才能交付任务，所以它总是允许唤醒。
- 路由是**可选的**：`ctx.inject(['webServer', 'connection'])` 等到两个服务才注册，headless 组成只是没有面板，工具全在。

### 10.4 设置页（客户端半边）

客户端半边是第二个构建块：`src/client/index.ts` 进 tsdown 的 client 块，产出 `lib/client.js`（CJS factory + `window.__ModuleLoader__.load`，平台模块表 external），与 `lib/index.js` 一样随仓库提交。插件在 `package.json` 的 `dsh.client` 里声明 `platform: web` 与它依赖的两个客户端包。

**两个 id 不是同一个。** 设置命名空间是 profile entry id，客户端 bundle 的注册 id 与 `settings.section` 的 id 是包名。写错任何一个的表现都是"设置页不出现"，没有报错可读：entry id 错了，`configForms.get(...)` 拿到的是注定空着的表单（`whileServed` 永不触发）；bundle id 错了，harness 的 boot row 匹配不上注册，整个条目进 `FAILED`。常量只有一处（`src/client/ids.ts`），`test/client-ids.test.ts` 对着 `cordis.patch.yml` 的 `id:` 与 `package.json` 的 `name` 收账。

| id | 值 | 用在哪 |
|---|---|---|
| entry id | `enhanced-subagent` | 设置命名空间、`configForms.get(...)` |
| 包名 | `dsh-enhanced-subagent` | client bundle 注册 id、`settings.section` 的 id、`plugins.*` 的 key |

**页面策略**：设置服务存在时插件声明 `configure({ auto: false }, ctx.fiber)`（`src/settings.ts`）。每个表单默认报 `autoGenerate: true`，含义是"客户端可以按 schema 生成页面"；本页是手写的，留着这个默认值等于给同一个命名空间预告第二个页面。`settings` 不在 `inject` 里：没有它的组成照常跑，只是没有页面需要声明。

**字段表就是 schema 的 volatile 集合。** `src/client/settings-layout.ts` 持有分组、顺序与文案键；`test/settings-layout.test.ts` 拿导出的 `Config` 的 volatile 字段与这张表逐项对账，所以新增配置字段而不登记会让测试变红；控件那侧由 `unreachableField(field: never)` 兜底，漏写控件 `tsc` 直接失败。

| 分组 | 字段 | 控件 |
|---|---|---|
| 常显 | `officialSubagent` | 单选 guide / allow，行下写出所选模式的后果 |
| 常显 | `budgetRatio` | 百分比整数 1–79（存 0.01–0.79，界面换算；`PERCENT_FIELDS`）；设了绝对预算时这一行改说"未生效" |
| 常显 | `budgetTokens` | 可空整数；留空即清除，回到比例 |
| 高级 | `watchRatio` / `approachRatio` | 百分比整数 1–99（同样存小数），提示 approach 必须高于 watch |
| 高级 | `maxRoles` | 整数 ≥ 1 |
| 高级 | `wakeTimeoutMs` | 按秒显示，写回毫秒 |
| 不渲染 | `provider` | —（部署级，由组合行决定；登记在 `deployment` 组里只为让字段表是全集） |

**写入即生效**：每个字段都是 volatile，写入走 `configForms` 的 `form.set`，`resolveConfig` 的包装按字段读引用（§10.1），所以下一次派活就读到新值，不需要重载插件。写入被宿主拒绝（越界）与传输失败都在页面上显示，不静默。**恢复默认**用 `form.unset` 清掉本页显示的每一个字段，`provider` 不在其中——清一个页面从没显示过的值，等于背着用户改配置。

**比例按百分比显示**：配置里存的是份额（`0.5`，因为预算算术与宿主自己的上下界都写在份额上），但一行标着`（%）`却填 `0.5` 等于标签在骗自己的控件，所以三个比例字段（`PERCENT_FIELDS`）的控件都按整数百分比显示与读写，换算只在 `settings-layout.ts` 的两个纯函数里（`percentOfRatio` / `ratioOfPercent`）。副作用是"必须低于 80%"这类提示与控件上的 `max` 说的是同一个单位。

**折叠要自报家门**：折叠会把控件一起藏起来，所以 summary 上带"n 项已覆盖"的计数。判定看用户层里有没有这个键，不比数值：一个等于默认值的覆盖仍然是一次覆盖，比数值看不出来。每行的"已改"标记同理。设置页不提供派活，也不显示角色列表——那是右栏的事。

**样式**：只用内联样式与 ui-theme 的 `--dsw-*` 语义 token，`var()` 里不写兜底，也不写任何字面色值（`test/client-style.test.ts` 双向盯住 token 名单）。材料照官方设置卡片：控件 `bg-layer-3` + `border-l4` 0.5px + `radius-md`，标签 13px/500 primary，说明 12px tertiary。

### 10.5 角色面板与会话头部 chip（客户端半边）

**交付面**：右栏 tab 由两段注册组成，都进 `ctx.effect`。

| 段 | 调用 | 关键值 |
|---|---|---|
| 类型 | `ctx.sidebarRightTabs.register` | `id` = 包名，`kind` = `dshRoles`，`multiple: false`，`keepMounted: true`，`priority: 'extension'`，guide `order: 41` |
| 面板体 | `ctx.slots.register({ name: 'sidebar.right.pane.tab', key })` | `key` 必须等于类型的 `id`（同一个 `PLUGIN_ID`），否则台账册找不到身体，表现为"tab 打开是空的" |
| 头部 chip | `ctx.slots.register({ name: 'conversation.session.header.actions', id, order: 30 })` | 无角色时渲染 `null`，点击 `ctx.sidebarRight.openTabIn(sessionId, 'dshRoles')` |

**三个 id 不是同一个**：entry id（设置命名空间）、包名（bundle 注册 id、tab 类型的 `id`、面板体的 `key`）、tab kind（内容族，`openTab` 与 chip 用它）。前两个由 `test/client-ids.test.ts` 对着 `cordis.patch.yml` 与 `package.json` 收账；第三个只有一处常量。

**服务缺失的降级**：客户端 `inject` 只写 `slots` + `locale`。右栏的两个服务各自用 `ctx.inject([...])` 等，因为 `inject` 是全有全无——把右栏服务写进必需项，一个没有右栏的组成会连设置页一起不加载。三个面因此互不牵连。

**数据只有一条路**：面板与 chip 读同一个 store（`src/client/roles-store.ts`），按 session 引用计数订阅：首个订阅者立刻读一次、每 1500ms 轮询，最后一个退订就停表。面板收起时 `tab.visible` 为假，停止自身订阅；chip 常驻所以会话头开着就有一次 1.5s 的读——这是"chip 必须知道有没有角色"的代价，不是泄漏。下拉要用的目录走另一条**懒加载**的路：`GET /dsh-enhanced-subagent/options` 只在展开某一行时读一次，按 session 缓存；目录是部署的声明，写完不重读。

**屏幕上不出现内部词**：band 名（`quiet` / `watch` / `approaching` / `over`）与生命周期名（`running` / `idle` / `cold`）只属于**模型可见面**——`role_list`、运行时通知、`role_dispatch` 的拒绝语。界面上它们是：行上一枚 14px 字形（转圈 = 在跑，实心点 = 常驻空闲，空心点 = 没有常驻代理）、一个右对齐百分比，以及只进 `aria-label` / `title` 的三个词（`正在运行` / `空闲` / `未运行`，即 `stateRunning` / `stateIdle` / `stateDormant`）。`band` / `档位` 两个词两个界面都不出现；设置页的阈值行改叫「用量提醒起点」「压缩提醒起点」。这条由 `test/panel-model.test.ts` 的两条 grep 钉住：两份字典里不许出现 band/生命周期名，也不许出现 `role_*` / `subagent_once` 工具名；中文值里的拉丁字母只允许 `token` / `Agent` / `PTC` / `DSH`。

**面板行是一行**：40px、无边框、`radius-md`、hover 底色，顺序固定为 `折叠箭头 · 字形 · 角色名 · 百分比`。角色名之外的一切——描述、子会话 id、结果数、动作——都进展开区，因为一屏要放下四个角色。百分比复用 `rowUsage()`：有比值给 `80%`，只有估算给 `241k`，什么都测到给 `—`（`title` 是「暂无量数据」）。展开区第一行是事实串 `估算 241k/上限 300k (80%) · 子会话 a1b2c3d4 · 4 个结果`，超预算时它下面才多一句 `已超预算：先压缩，否则下一次派活会被拒`——这是屏幕上唯一会出现的"状态句"，因为它改变下一步能做什么。压缩动作因此也只在超预算时出现在行尾（`job` 的"停止按钮只在 running 行出现"是同一个先例）。

**头部 chip 是文字动作**：与宿主自己的子智能体计数同一排、同一形态——无边框、透明底、12px/18px、28px 高、tertiary 墨色，hover/focus 才提色并加 `interactive-bg-hover` 底（内联样式没有 `:hover`，用 `onPointerEnter`/`onFocus` 改状态实现）。文案只有 `{count} 个角色`；字形只有三态，优先级 `任一角色超预算 → 6px 红点` > `任一角色在跑 → 12px 弧 + SMIL 旋转` > `不画`；`prefers-reduced-motion` 命中时退化成静态弧。可访问名与 `title` 是同一句完整的话（`chipAria` / `chipAriaRunning` / `chipAriaOver`）。

**编辑控件能选就不让人打**：`preset` 与 `model` 是原生 `<select>`（第一项「跟随默认」= 清空），选项来自 `options` 路由；`model` 按提供方 `<optgroup>` 分组、选项文本是 `模型名 · provider/model`。目录缺任一份时该字段退回文本输入并在下面写明原因（`roleField*CatalogUnavailable`），当前值不在目录里则额外插一项保留，绝不静默跳回默认。预算先选形态（`按模型窗口的比例` / `固定上限`）再填一个数：切换形态**一次写两个键**（`budgetPatchOf` 产出一个值 + 另一个 `null`），所以面板路径再也产不出"两个预算都填了"的角色（`role_create` 仍可能，那条提示保留）；比例按百分比显示（1–79%）。`maxDepth` 是整数 0–64。字段覆盖时标签右侧出现 `已覆盖` + `恢复默认`，点它就是清空这个字段。

**数字同源同词**：用量文案复用宿主 `src/budget.ts` 的 `formatTokens` / `MAX_RENDERED_PERCENT`（整千为 `18k`，与 `role_list`、自动通知逐字一致）。`test/panel-model.test.ts` 钉住这些读数与各降级分支：只有窗口没有预算时给 `18k/40k`（不给百分比，因为窗口不是预算），什么都没测到给 `—`。

**面板不派活**：派活仍由模型驱动，避免人与模型同时往同一个 child 派。面板只做四件人该做的事：看（角色名、在不在跑、用量、结果数）、改（persona / model / preset / 预算 / maxDepth，清空即回默认）、压缩（没有常驻代理时先二次确认，文案写明"会唤醒一次、一个总结请求 + 一个确认回合"）、删除（默认不杀在跑的子智能体，`stop` 才是显式杀）。写操作走 §10.3 的同一个动作层，完成后立即重读。

**已知表现**：在面板里改 `model` 只影响下一次派活或下一次启动，不影响已在跑的 child——`roleEditHint` 在展开区写清楚了，否则会被当成缺陷。

## 11. 失败模式

| 情况 | 表现与出路 |
|---|---|
| 超预算派活 | 工具拒绝，提示 `compact: true` 或 `force` |
| `compact: true` 但子智能体在跑 | 拒绝，提示"不带 compact 把任务排进去"或等结果返回再带 |
| `compact: true` 与 `restart: true` 同时出现 | 拒绝：新 child 没有历史可压，旧 child 不接这次任务 |
| 压缩失败（含没抢到 idle 边缘） | 明确报错并说明**任务没有发出**；不静默继续 |
| 等到 idle 边缘但维护槽被宿主抢先 | 立即报 `not-resident`（带 claim 原因与重试路径），不等待 |
| 唤醒后宿主从未恢复出本地 Agent | 等到 `wakeTimeoutMs` 后报"没有任何状态变化"，并区分于"仍在跑" |
| 未挂压缩后端 | `compact: true` 报错，不静默降级 |
| 未挂 `tokenMeter` / `sessionQuery` | 测量缺失：通知只给状态不给数字，`role_list` 标 `unknown` |
| 宿主缺 `appendPluginRecord` | 加载即失败，带版本号说明 |
| 槽位指向不可恢复的子会话 | `role_dispatch` 报错并建议 `restart: true` |
| 宿主没有 `drainChildren` | `role_delete(stop: true)` 只 interrupt，结果里说明 child 仍驻留；绝不用 `drainDescendants` 顶替 |
| 同角色并发派活 | 第二次为普通 `sendMessage`，由子智能体 inbox 排序；不额外加锁 |
| 父会话删除/归档 | 角色随之消失（会话级状态的预期行为） |

## 12. 已知限制与延后

- **会话级隔离**：新会话要重建角色。`role_export` / `role_import` 延后。
- **不自动唤醒压缩**：v1 只在常驻空闲、或派活自己唤醒出来的 idle 边缘压缩；不会因为到点而自己压，也不会在模型没要求时静默压掉它的历史。
- **不绑定工具集/skill**：v1 只有 persona；精确的工具集需要角色绑定 agent preset，延后。
- **不接管官方工具名**：`allow` 档下无法保证模型使用角色工具。
- **不跨进程**：同一 profile 单进程假设，与 DSH 现状一致。
- **右侧栏 chip 不做窄容器收起**：宿主的同类控件在 460px 以下丢字留图标，靠的是容器查询；本插件的客户端 bundle 没有样式表，所以本轮只按 `max-width` + 省略号兜底，不做收起后的纯图标态。
- **字形语义靠约定**：转圈 / 实心 / 空心三态沿用宿主的既有语义，其中"空心 = 没有常驻代理"是本插件的延伸；可访问名兜住它，若实测里出现"这个空心点是什么"，退路是把它也变成实心灰点，只留"跑 / 没跑"两态。

## 13. 验证计划

**单元（`node --test`，不需要宿主）**：record 折叠与墓碑、band 判定、角色卡拼装、路由拆分（`provider/model`）、守卫判定（有无角色 / 工具名 / 子智能体调用者）、五版通知文案的纯函数渲染、配置实时读取与 schema 的 JSON 往返、HTTP 路由的参数校验与补丁合并（含与 `role_list` 的同源对账）、`options` 路由的两份目录与其缺失/读失败降级、面板的纯决策（行上百分比的三级降级、活动三态、chip 优先级、预算形态与两个键、目录→选项含目录外当前值）、两份字典的内部词与工具名 grep、中文值拉丁字母白名单、设置页字段表与 schema 的 volatile 对账（含纯布局助手）、两个 id 与各自的来源文件对账、两条客户端路由路径与 `src/routes.ts` 对账、客户端 bundle 的注册 id 与宿主产物导出、客户端样式只引用主题 token。

**真机（Web profile，独立 `DSH_HOME`）**：角色建好后跨轮次复用同一 child、结果后通知数字与 `role_list` 一致、越线后 `role_dispatch` 被拒且文案指向 `compact: true`、`compact: true` 冷/热两条路径（热路径压完再交付、冷路径先唤醒再压再交付，且任务不能被摘要吞掉）、压缩失败时任务不发出、`role_delete` 后不再列出、父会话压缩后名册仍在、`officialSubagent: guide` 下官方工具被拒且 `subagent_once` 可用。界面走查见 [对齐规格](../.agents/notes/implemented/feature/2026-11-27-panel-ui-align.md) 的 E 组（空态、三行等高、超预算红点与行尾压缩、预设/模型下拉、切预算形态后的 `role_list`、无 `agentPresets` 时的回落、窄窗口不换行），hover 与 `focus-visible` 各自点一遍。
