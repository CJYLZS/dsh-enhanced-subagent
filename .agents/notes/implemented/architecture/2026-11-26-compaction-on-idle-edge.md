# Agent Note: 在 child 的 idle 边缘抢维护槽做压缩

Status: implemented

## Problem

`role_dispatch({ compact: true })` 要在父代理的决定下压缩一个 role 的 child。可本宿主（0.2.2-rc.5 实测）上子代理的 Agent **只在 turn 内存在**：跑着时 `agents.get()` 拿得到且 `status === 'running'`，turn 一结束 Agent 就被释放。于是 `role_dispatch({ compact: true })` 的两条路都不通：

- 拿得到 Agent 时它一定在跑 → 按设计拒绝（不允许任务中途压缩）；
- turn 结束后是 cold → `compactNow` 没有可用的 Agent。

原先的冷路径用 `waitForChildIdle` 轮询 `agents.get()`，判据是"存在且不在跑"——这个合取在当前宿主上永不成立，必然等满 `wakeTimeoutMs`（实测 120 s，而子代理的确认回合只跑了 2.0 s）。更要命的是超时文案写"it is still working"，与事实相反，会诱导模型反复重试。

## Decision

`role_dispatch({ compact: true })` 改为**事件驱动的 idle 边缘压缩**：

1. 先订阅 `agent/status`，再发维护消息唤醒 child（订阅必须在发送之前，否则可能错过 idle）；
2. 收到该 child 的 `idle` 事件时，**在事件处理器里同步**调用 `ctx.compaction.compactNow(agent, signal)`，再把它的 promise 交出去等结果——处理器里在调用前不得有任何 `await`；
3. 抢输（`runMaintenance` 已持有 / `ManualCompactionError` 的 `busy`）立即返回 `not-resident` 类失败并给重试路径，绝不退化成等待；
4. `wakeTimeoutMs` 只兜"没有 idle 事件"，文案区分"见到过 `running`"与"从未收到状态变化"。

依据：宿主自己在同一个边缘结算——`subagent` manager 的 `watchLocalSettlement()` 在 `await whenIdle()` 之后还有 `locks.run` / `flushFinalState` / `locks.run` 若干 `await` 才 `runMaintenance`。`runMaintenance` 是**同步占槽**（`packages/core/agent/src/agent.ts` 的 `runMaintenance` 在 phase 非 idle 时同步抛错），而 `compactNow` 是非 async 方法、同步调用 `runMaintenance`。谁先同步占槽谁拥有该 idle 阶段；宿主抢输时把它当 `'retry'` 继续循环，不会死锁。

## Alternatives considered

- **保留轮询、只放宽判据（例如 "曾经 running 过就算 idle"）**：判据与真实生命周日脱节，且拿到 Agent 时它可能已经被释放；仍然要等固定间隔，最坏情况与超时同量级。否决。
- **在 idle 之后 `await` 一下再压**（例如先 `flush`、先量一次再压）：跨过微任务就把槽让给宿主结算器，实测必输。否决。
- **抢不到就自动重试唤醒**：每次重试都是一次真实模型回合，且与宿主结算器反复掷硬币，会把一次工具调用变成不确定的循环。改为立即报 `not-resident` 让调用方决定。否决。
- **改为"下一次派活的边缘压缩"**（把压缩挂在 `role_dispatch` 的 idle 上）：实现更简单，但压缩时机由派活触发，而不是父代理的决定，违背"预算压在主代理手里"。否决。

## Consequences

- 压缩真的在同一进程里跑完：实测 `turn/end` 之后 **1–2 ms** 就出现 `compaction/start`，随后 `compaction/summary`（真实模型请求，约 5–8 s）与无错误的 `compaction/end`。
- 压缩期间 Agent 由我们的维护槽持有，宿主结算器等我们让出；压缩后立刻 `measureLive` 仍能读到 child 的 session。
- 这条路径依赖宿主"idle 边缘可达且祖先作用域收得到 `agent/status`"。后者已由 `trackResults` 的结果计数独立证实；若某宿主不恢复本地 Agent（外部后端），则只会得到"没有任何状态变化"的超时文案，而不是假装在跑。
- 抢输路径在真机上没有复现（每次都在 1–2 ms 内赢下），只有单测覆盖；若未来宿主把结算提到 idle emit 之前，`not-resident` 文案会如实冒出来，不会挂住。
