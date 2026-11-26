# 验收记录：v0（2026-11-26）

被验收的提交：`474849a`（`refactor: read every measurement from the session projection`）。
验收人：主控；依据是**原始会话日志**，不是子代理的总结。

## 检查

```text
pnpm run typecheck    exit 0
pnpm test             98 tests / 18 suites, 98 pass, 0 fail
pnpm run build        lib/index.js 78.97 kB, 构建后 git status 干净
```

产物运行时宿主 import 只有 `@deepseek-ai/dsh-session` 一行；`cachedMeasurement` / `rememberMeasurement` / `measuredSeq` / `measureResident` 已无残留（`rg` 无命中），说明返工时承诺删掉的缓存确实删了。

## 证据（从 zstd 会话日志解码）

会话：父 `session-23715c54…`、子 `24e16d44…`，隔离 `DSH_HOME`，宿主 `0.2.2-rc.5`。

### 1. 闸门闭环与"同一动作同一数字"

```text
SEQ 202  role_list      (cold, 10k/9k (111%), over budget)
SEQ 218  role_dispatch  Error: … is over budget (10k/9k (111%)) …            ← 拒绝
SEQ 224  role_compact   Woke child … and compacted … Context 7k/9k (79%).    ← 压缩
SEQ 231  role_list      (cold, 7k/9k (79%), watch)                           ← 逐字相同
SEQ 239  role_dispatch  Reused role "budgeted" …                             ← 无 force 放行
SEQ 245  role_list      (running, 8k/9k (89%), watch)                        ← 新派活开始跑，数字回升
```

压缩与 `role_list` 报的是同一个数（`7k/9k (79%)`）；上一轮这里还是 `8k/9k (88%)` → `7k/9k (75%)`，口径分裂已消除。

### 2. 压缩确实发生在 idle 边缘

子会话日志：

```text
seq 88 turn/end           compactor 触发前
seq 89 compaction/start   (+2 ms)
seq 90 compaction/summary
seq 92 compaction/end     无 error
```

更早一次实测是 `turn/end` → `compaction/start` 相距 **1 ms**，说明维护槽是在 idle 事件的同一同步窗口里抢到的，宿主结算器没有先把 Agent 释放掉。

### 3. 通知的五个版本都在真实快照里出现

| 版本 | 实例 |
|---|---|
| 返回 + watch | `Role budgeted returned (result #1). Context 241k…` |
| 返回 + approaching | `… (98%, approaching). If this task still needs this role, …` |
| 返回 + over | `… (over budget). role_dispatch will be refused until you compact it. …` |
| 尚未返回 | `Role budgeted has no result yet. …` |
| 常驻在跑 + watch | 不出现（符合设计） |

同一条通知的文本只在"结果计数 / 档位 / 常驻态 / 数字"变化时更新，快照去重把没变化的轮次压掉了。

### 4. 首次功能验证的其余结论仍然成立

A/B/C/D/E/G/H/I 的证据在 `2026-11-26-functional.md`（守卫拒绝、同一 child 复用、预算拒绝、删除墓碑、父压缩后名册仍在、重启恢复）。本次验收没有改动这些路径的代码。

### 5. Web 组合启动冒烟

隔离 profile（`base` + `web-app` + 插件）启动成功：`dsh web: http://127.0.0.1:11514/?token=…`，stderr 为空，日志里没有插件加载错误。

## 判定

**接受 v0。** 六个工具、会话级名册、守卫引导、预算闸门、idle 边缘压缩、单源测量均已落地并有单测 + 真机证据。

## 仍未验证（不阻塞 v0，下一轮优先）

1. **抢输分支**（`not-resident`）只在单测覆盖：三次真机都在 1–2 ms 内赢下维护槽。
2. **压缩进行中的调用方取消**（`exec.signal`）没有构造出来。
3. **兜底测量**（无 `sessionQuery` 时退回 `tokenMeter.measure()`）只有单测覆盖。
4. **人类 `/compact` 命令**没有被驱动；场景 H 用的是引擎的步骤边界自动压缩（同引擎、同 surface 替换）。
5. **Web GUI 里的交互式对话**没有跑；Web 组合只做了启动冒烟，工具面走的是 headless profile（host 层工具，同一套）。

## 复现方式

1. 隔离 `DSH_HOME`，复制 `~/.dsh` 的 `.credentials.yaml` 与 `settings.yaml`；
2. profile：`bundles = [@deepseek-ai/dsh-base, (@deepseek-ai/dsh-web-app), dsh-enhanced-subagent]`，依赖 `link:D:/code/deepseek-harness/lib/dsh-enhanced-subagent`；
3. `dsh plugin --profile <name> install`，`dsh --profile <name> --dump-config` 确认插件行；
4. 用 `node decode-session.mjs <session>/session.v4.jsonl.zstd --jsonl` 解码后按上表的事件序核对。
