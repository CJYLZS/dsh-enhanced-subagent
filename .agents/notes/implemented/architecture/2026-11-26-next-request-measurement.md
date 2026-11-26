# Agent Note: 预算口径是"下一次请求的估算"，不是上一次样本

Status: implemented

## Problem

预算闸门（`role_dispatch` 拒绝）、自动通知、`role_list` 原先都读 `contextPressure` 的 `pressureTokens`。那是 **provider 上报的上一次请求**大小，只有真的发出一次请求才会变；而压缩只替换 surface，不产生新的 provider 样本。

结果是闭环断在压缩这一步：角色一旦越线，`role_dispatch` 被拒 → 子代理不再被唤醒 → 不再产生新样本 → `pressureTokens` 永远停在越线值 → 即使 `role_compact` 成功压缩，下一次派活仍然被拒。除非手动 `force`，这个角色就永久废了。真机已复现：压缩前后 `role_list` 都是 `8k/1 (over budget)`。

## Decision

统一口径为**下一次请求的估算**，三处（闸门、通知、`role_list`）共用同一份测量：

- 常驻：`ctx.tokenMeter.measure(session).totalTokens`——引擎判自己的阈值用的是同一个数。它是 O(surface)，所以**按 child session 的 `seq` 缓存**，只在有新事件（含压缩标记）时重算；装配一轮多次读不重复计费。
- 冷：`observeSession` 的 `projections.values.contextPressure.projectedTokens`，缺失才退回 `pressureTokens`（同为免费读取）。
- 压缩成功后立刻用返回的 Agent 重测：压缩追加了标记、`seq` 已变，缓存必失效，数字随 surface 下降。

绑定记录里的 `pressureTokens?` / `contextWindow?` 不再写入、也不再参与判定：它们是早期版本写的样本口径，跨进程读取会把旧数字当成本轮测量。

## Alternatives considered

- **继续用 `pressureTokens`，压缩后清掉缓存**：清缓存不会产生新样本，`pressureTokens` 依旧不变；问题不在缓存而在口径。否决。
- **压缩后把测量置为 unknown，等下一次请求重新采样**：`unknown` 不触发拒绝（band 未知），闸门会放行，但同一份会话里会出现"压完先 unknown、跑一次再 over"的抖动，且 unknown 期间通知没有数字。否决。
- **对样本按压缩比例做近似折减**：等于自己造一个宿主没有的数字，无法与 `role_list`、引擎阈值对齐。否决。
- **常驻每次装配都 `measure()`**：O(surface) 在每个 step 的 section + runtime-context + 工具里各跑一遍。按 `seq` 缓存即可。否决。

## Consequences

- 压缩带来的下降立即可见：实测同一角色 `12k/9k (130%, over)` → 压缩 → `7k/9k (75%, watch)`，随后的 `role_dispatch` 无需 `force` 通过。`projectedTokens` 在本宿主上确实随压缩下降（不是近似值）。
- 常驻路径的实时估算与冷读投影可能相差几个百分点（实测压缩后立刻读 8k，下一次冷读 7k）：两者都锚在最近样本上，只是重定价的输入略有差异；判 band 都用同一个口径，不存在"一处 over、一处 watch"。
- 缓存以 `seq` 为键，任何新事件都会重算；代价是每次新事件一次 O(surface) 测量，与引擎自己每步一次量级相同。
- 早期会话里的 slot 记录仍带旧字段；读取时忽略，不需要迁移。
