# Agent Note: 预算口径是"下一次请求的估算"，不是上一次样本

Status: implemented

## Problem

预算闸门（`role_dispatch` 拒绝）、自动通知、`role_list` 原先都读 `contextPressure` 的 `pressureTokens`。那是 **provider 上报的上一次请求**大小，只有真的发出一次请求才会变；而压缩只替换 surface，不产生新的 provider 样本。

结果是闭环断在压缩这一步：角色一旦越线，`role_dispatch` 被拒 → 子代理不再被唤醒 → 不再产生新样本 → `pressureTokens` 永远停在越线值 → 即使 `role_dispatch({ compact: true })` 成功压缩，下一次派活仍然被拒。除非手动 `force`，这个角色就永久废了。真机已复现：压缩前后 `role_list` 都是 `8k/1 (over budget)`。

## Decision

统一口径为**下一次请求的估算**，并统一到**单一来源**：

- 默认（常驻与冷会话一样）：`ctx.sessionQuery.observeSession(id, { projectionMode: 'all' })` 的 `projections.values.contextPressure.projectedTokens`，缺失才退回同投影里的 `pressureTokens`。契约本来就是 live or prepared，所以常驻不需要另一条读法。
- 兜底：profile 没挂 `sessionQuery`、或投影读不出数字时，才在常驻 Agent 上用 `ctx.tokenMeter.measure(session).totalTokens`（窗口取 `contextPressure(session).contextWindow`）。两种来源实测会相差约 1k（同一次压缩后 8k vs 7k），所以不能让它们同时给同一个状态报数。
- 压缩成功后立刻重读投影并写回：`role_dispatch({ compact: true })` 的回报与紧随其后的 `role_list` 因此逐字一致（实测 `7k/9k (79%)` 两次相同）。

绑定记录里的 `pressureTokens?` / `contextWindow?` 不再写入、也不再参与判定：它们是早期版本写的样本口径，跨进程读取会把旧数字当成本轮测量。

## Alternatives considered

- **继续用 `pressureTokens`，压缩后清掉缓存**：清缓存不会产生新样本，`pressureTokens` 依旧不变；问题不在缓存而在口径。否决。
- **压缩后把测量置为 unknown，等下一次请求重新采样**：`unknown` 不触发拒绝（band 未知），闸门会放行，但同一份会话里会出现"压完先 unknown、跑一次再 over"的抖动，且 unknown 期间通知没有数字。否决。
- **对样本按压缩比例做近似折减**：等于自己造一个宿主没有的数字，无法与 `role_list`、引擎阈值对齐。否决。
- **常驻用 `measure()`、冷用投影（两套来源）**：两种读法对同一状态会差约 1k（实测压缩后 8k vs 7k），模型先看到 88%、紧接着看到 75%，会误判成“还得再压一次”。收敛到投影后两处逐字一致；`measure()` 只当投影不可用时的兜底。否决。
- **按 child session 的 `seq` 缓存常驻估算**：那是在两套来源并存时为 O(surface) 付的账。单源之后装配读的是快照、工具调用各 await 一次投影读，缓存与失配逻辑没有存在的必要，删掉。否决。

## Consequences

- 压缩带来的下降立即可见：实测同一角色 `12k/9k (130%, over)` → 压缩 → `7k/9k (75%, watch)`，随后的 `role_dispatch` 无需 `force` 通过。`projectedTokens` 在本宿主上确实随压缩下降（不是近似值）。
- 只有一个来源，所以同一个动作不会出现两个数字：实测 `role_dispatch({ compact: true })` 回报 `Context 7k/9k (79%)`，紧接着的 `role_list` 也是 `7k/9k (79%)`。
- 提示装配是同步的，读的是上次写入的快照（同一来源）；工具调用各自 await 一次投影读。压缩后的快照由 `role_dispatch({ compact: true })` 写入，子代理 settle 时由 `agent/status` 监听异步补写。
- 没有缓存：投影读本身就是一次 observation，成本可接受，"失效逻辑"整块删掉了。
- 早期会话里的 slot 记录仍带旧字段；读取时忽略，不需要迁移。
