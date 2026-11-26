# 真机功能验证报告 — dsh-enhanced-subagent

- 被测对象：`D:\code\deepseek-harness\lib\dsh-enhanced-subagent`，HEAD `29a0750`（`fix: report the wake deadline as the actionable timeout`），产物 `lib/index.js`（73 125 B，2026-11-26 16:57 构建）
- 验证人：subagent `role-test`
- 验证时间：2026-11-26 17:00–17:30 (+08:00)
- 验证方式：只读源码 + 隔离 `DSH_HOME` 下真实 profile 跑模型驱动的工具调用；**未修改插件仓库任何文件，未 `git commit`**

---

## 0. 结论摘要

| | |
|---|---|
| 能否接受 | **可以接受，但必须先修一条**：`role_compact` 在本宿主上**没有任何一条能成功的路径**（缺陷 D1）。其余 8 个场景（A、B、C、D、E、G、H、I）全部通过，证据充分。 |
| 证据充分 | A、B、C、D、E、G、H、I；未知项 1、2、4 |
| 没观察到失败（非证明） | `role_dispatch` 的 `restart: true`（未测）；`subagent_fork` 在**有角色**会话里只是"没被拦"，未断言其子代理语义；`officialSubagent: allow` 档未测 |
| 完全没验证 | 未知项 3（`compactNow(Agent, signal)` 的 `ManualCompactAgentContext` 契约）—— 被 D1 挡住，BLOCKED |

---

## 1. 环境与准备

### 1.1 宿主与运行时

| 事实 | 值 | 取证方式 |
|---|---|---|
| DSH CLI | `D:\tools\dsh\resources\runtime\cli\bin\dsh.cmd` | `where.exe dsh` |
| 宿主版本 | **0.2.2-rc.5** | `dsh --version`；`resources\runtime\primary-runtime\runtime.json` 的 `desktopVersion` |
| 运行时 Node | 24.21.0（`zlib.zstdDecompressSync` 可用） | `versions.json`；解码脚本实跑 |
| 模型通道 | 本机 magpie 网关 `http://127.0.0.1:3425/v1`，模型 `opencode-go/deepseek-v4.1-flash`（`contextWindow: 1000000`） | profile `cordis.patch.yml`；`request/context` 事件 |
| 凭据 | 从 `C:\Users\rookie\.dsh\.credentials.yaml` / `settings.yaml` / `.env` **复制**到隔离 `DSH_HOME`，全程未打印内容 | `Copy-Item` |

### 1.2 隔离目录

```
D:\dsh-verify\                 工作根（会话 cwd）
  home-roletest\               ← $env:DSH_HOME（唯一被写入的 .dsh 形态目录）
    .credentials.yaml          复制品
    settings.yaml              复制品
    .env                       复制品
    profiles\roletest\         Web profile（base + web-app + 插件）
    profiles\rolecheck\        headless profile（base + headless + 插件）
    sessions\--D-dsh-verify--\<sessionId>\session.v4.jsonl.zstd
  logs\                        每次运行的 --json 事件流 + 解码后的 *.jsonl
  tasks\  patches\  tools\  data\  reports\
```

`C:\Users\rookie\.dsh` 只被读取（两个文件被复制），**没有写入、没有删除任何东西**（第 5 节有收尾核对）。

### 1.3 profile 与安装

`profiles\rolecheck\package.json`（headless 用于脚本化跑任务；加 `@deepseek-ai/dsh-headless` 才有 CLI 入口）：

```jsonc
{ "name": "dsh-profile-rolecheck", "private": true,
  "dependencies": { "dsh-enhanced-subagent": "link:D:/code/deepseek-harness/lib/dsh-enhanced-subagent" },
  "dsh": { "profile": { "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-headless", "dsh-enhanced-subagent"] } } }
```

`profiles\roletest` 同形，把 `dsh-headless` 换成 `@deepseek-ai/dsh-web-app`。

安装：

```
D:\dsh-verify\home-roletest\profiles\rolecheck> dsh plugin --profile rolecheck install
+ dsh-enhanced-subagent 0.1.0 <- ..\..\..\..\code\deepseek-harness\lib\dsh-enhanced-subagent
```

`--dump-config` 里插件行已经进组合（两个 profile 都在**用户 patch 层之前、bundle 层之后**插入）：

```yaml
# == dsh-enhanced-subagent
- id: enhanced-subagent
  name: dsh-enhanced-subagent
  config:
    provider: spawn
    budgetRatio: 0.5
    officialSubagent: guide
```

（`D:\dsh-verify\rolecheck-dump.txt` 第 522–527 行；`roletest-dump.txt` 第 1418–1423 行。）

**模型工具面确认**：`request/header` 里 29 个工具，六个都注册成功且与官方工具并存：

```
role_compact, role_create, role_delete, role_dispatch, role_list, subagent_once,
subagent, subagent_fork, …（另有 20 个通用工具）
```

### 1.4 会话日志解码方法（后续回归请复用这一套）

日志是 append-only 的 **zstd 帧序列**，每帧解出来是若干行 JSON 事件。解码器 `D:\dsh-verify\tools\decode-session.mjs`：

1. `readFileSync` 整文件；
2. 逐字节扫描 **zstd 帧魔数 `0xFD2FB528`（小端）** 得到每帧起点；
3. 每帧 `zlib.zstdDecompressSync(buf.subarray(start, next))`（不要一次解整个文件：Node 的 zstd 解压只吐第一帧）；
4. 按行 `JSON.parse`，坏行计入 `undecoded`；
5. `--jsonl --out <file>` 落地成可 grep 的单行 JSON。

```powershell
node D:\dsh-verify\tools\decode-session.mjs `
  'D:\dsh-verify\home-roletest\sessions\--D-dsh-verify--\<sessionId>\session.v4.jsonl.zstd' `
  --jsonl --out D:\dsh-verify\logs\<name>.jsonl
```

本报告所有会话都是 `undecoded=0`（各次 `# frames=N events=M undecoded=0`）。

**注意两个 Windows 坑（踩过）**：

- PowerShell 5.1 的 `>` / `| Out-File` 默认写 **UTF-16LE**，直接 `>` 重定向会得到半二进制文件；一律用 `Out-File -Encoding utf8`。
- `dsh <task>` 走 argv 时**换行会被吃掉**，多行任务脚本必须用 stdin：`Get-Content -Raw task.txt | dsh --profile rolecheck --json -`。
- 启动器参数（`--patch`、`--profile`）必须放在 app 参数之前，否则被转发给 app 报 `unknown option '--patch'`。

### 1.5 本次覆盖的入口

- headless（`rolecheck`）：所有场景的主动体，可用 `--session-id` 恢复同一会话 ⇒ 直接验证"重启/恢复"。
- Web（`roletest`，`--port 12399 --no-open`）：起得来、拿到 URL；但本会话的 browser 工具因 profile 模式不可用（见 §2.H），最终未用它做交互。

---

## 2. 场景表

先给总表，逐场景证据在 2.1–2.9。

| 场景 | 期望 | 实际 | 结论 |
|---|---|---|---|
| **A** 角色创建与可见性 | `role_create` 后可 `role_list`，日志出现 `plugin:enhanced-subagent/role` | 全部成立 | **PASS** |
| **B** 复用同一个 child | 第二次 `slot.childId` 与第一次相同、`assigned` 递增、子会话真收到第二条 | 全部成立 | **PASS** |
| **C** 官方 `subagent` 守卫 | 有角色→拒绝且 `info.code=USE_ROLE_TOOLS`、列出角色、指向 `role_dispatch`/`subagent_once`；`subagent_fork` 不拦；`subagent_once` 可用；无角色新会话不拦 | 全部成立 | **PASS** |
| **D** 预算闸门 | `budget_tokens:1` 角色第二次派活被拒，`force:true` 放行 | 全部成立 | **PASS** |
| **E** 结果通知 | 下一次请求出现 `Role <id> returned (result #N).`，同一文本不重复追加 | 全部成立（11 步只有 2 条快照） | **PASS** |
| **F** `role_compact` 两条路径 | 冷+无 `resume` 明确拒绝并给两条出路；`resume:true` 先唤醒再压缩 | 拒绝路径成立；**`resume:true` 必然超时失败**；缺后端报错成立 | **FAIL** |
| **G** `role_delete` | `role_list` 不再列出、日志有墓碑、子会话文件仍在、`stop:true` 中断在跑子代理 | 全部成立；`released: false`（本宿主无 `drainChildren`），如实记录 | **PASS** |
| **H** 父会话压缩后名册仍在 | 压缩后 `role_list` 仍能看到角色 | 引擎在父会话真实发起 6 次压缩（4 次成功、2 次因窗口过小而失败），之后 `role_list` 仍列出 | **PASS**（路径替代，见 2.8） |
| **I** 重启/恢复 | 重启并恢复同一会话，`role_list` 仍列出、槽位仍指同一 child | 全部成立 | **PASS** |

所有运行的 `--json` 事件流都在 `D:\dsh-verify\logs\r*.out.txt`，解码产物在 `logs\r*.jsonl`。

### 2.1 场景 A — 角色创建与可见性（PASS）

会话 `session-bc5b4fc3-b401-42f6-bfb5-dcf3893a5a4d`（`logs\r1.jsonl`）。

- 期望：`role_create` 返回成功；`role_list` 能看到；日志里出现 `plugin:enhanced-subagent/role`。
- 实际：

```
seq 17  CALL role_list {}
seq 18  RESULT  No roles are defined in this session.
seq 22  CALL role_create {"id":"reviewer","description":"Reviews diffs for correctness"}
seq 23  plugin:enhanced-subagent/role
        {"roleId":"reviewer","description":"Reviews diffs for correctness",
         "createdAt":1795683979471,"updatedAt":1795683979471}
seq 24  RESULT  Created role "reviewer". Call role_dispatch to start its child.
```

- 证据：`logs\r1.jsonl` seq 23（record 本身带 `ignorable: true`，`plugin:` 前缀）；`logs\r1.out.txt` 第 5–6 行。
- 结论：**PASS**。record 类型名、载荷字段与 DESIGN §3.1 的表一致。

### 2.2 场景 B — 复用同一个 child（PASS）

同一会话。两次派活：

```
seq 31  subagent/catalog {"childId":"d1b566f5-6ecd-4b49-9337-9ae1398e29dd","mode":"continuable",
                          "label":"role:reviewer","name":"agent-1"}
seq 32  plugin:enhanced-subagent/slot {"roleId":"reviewer","childId":"d1b566f5-…","assigned":1,…}
seq 47  plugin:enhanced-subagent/slot {"roleId":"reviewer","childId":"d1b566f5-…","assigned":2,
        "pressureTokens":7776,"contextWindow":1000000}
```

工具文本：

```
Started role "reviewer" in child d1b566f5-6ecd-4b49-9337-9ae1398e29dd. Its result arrives as a completion notice.
Reused  role "reviewer" (child d1b566f5-6ecd-4b49-9337-9ae1398e29dd). Its result arrives as a completion notice.
```

子会话 `d1b566f5-…` 自己收到了第二条消息（`logs\r1-child.jsonl`）：

```
seq 8   USER (source=user)          'Role: reviewer — Reviews diffs for correctness\n\nTask:\nReply with exactly: ACK-ONE. …'
seq 22  USER (source=agent-message) 'Agent lead sent a message: Role: reviewer — Reviews diffs for correctness\n\nTask:\nReply with exactly: ACK-TWO. …'
```

- 断言：`childId` 相同 ✓、`assigned` 1→2 ✓、没有新建 child（`subagent/catalog` 只有一条 reviewer 记录）✓、子会话真收到第二条且角色卡重贴 ✓。
- 结论：**PASS**。

### 2.3 场景 C — 官方 `subagent` 守卫（PASS）

**(a) 有角色的会话里官方 `subagent` 被拒**（`session-bc5b4fc3`，seq 67–68）：

模型可见文本：

```
Error: This session has roles ("reviewer"); assign recurring work with
role_dispatch({ role, task }) and one-off work with subagent_once({ description, prompt }).
The official subagent tool starts an unrelated child that cannot be addressed again.
```

同一事件的结构化拒绝（`tool/result.data.error`）：

```json
"error": { "name": "dsh-enhanced-subagent", "code": "USE_ROLE_TOOLS" }
```

断言逐条：`USE_ROLE_TOOLS` 出现在 `info.code` ✓；列出角色（`"reviewer"`）✓；指向 `role_dispatch` ✓；指向 `subagent_once` ✓。

**(b) `subagent_fork` 不被拦**（`session-693bd273`，`logs\r3.jsonl`）：模型调用 `subagent_fork` 得到 `started subagent agent-2`，子代理跑完回 `FORK-OK`。

**(c) `subagent_once` 能起一次性子代理**（`session-bc5b4fc3`，seq 72–74）：`Started one-shot subagent c976518f-…`，子代理回 `ONCE-OK.`。

**(d) 没有角色的新会话里官方 `subagent` 不被拦**（`session-8c272d90`，`logs\r2-no-roles-subagent.out.txt`）：

```
CALL subagent {"description":"plain","prompt":"Reply with exactly: PLAIN-ALLOWED. Then stop."}
RES  completed   started subagent agent-1
FINAL            PLAIN-ALLOWED.
```

- 结论：**PASS**（含防死锁的那条：无角色放行）。

### 2.4 场景 D — 预算闸门（PASS）

会话 `session-693bd273`（`logs\r3-budget-force-fork.out.txt`）。建角色 `gated`（`budget_tokens: 1`），先派一次让其必然越线，再派第二次：

```
CALL role_dispatch {"role":"gated","task":"… G-ONE …"}
RES  completed  Started role "gated" in child fc1371d7-…
CALL role_dispatch {"role":"gated","task":"… G-TWO …"}
RES  error      Error: role_dispatch: role "gated" is over budget (8k/1 (777300%));
                compact it with role_compact({ role: "gated" }) between assignments,
                or pass force: true to assign anyway
CALL role_dispatch {"force":true,"role":"gated","task":"… G-TWO-FORCED …"}
RES  completed  Reused role "gated" (child fc1371d7-…).
```

- 断言：超预算被**工具拒绝**（不是提示词）✓；拒绝文本给出 `role_compact` 与 `force` 两条出路 ✓；`force: true` 放行 ✓。
- 附带证据：越线后的 runtime-context 五版文案都出现了（`logs\r5.jsonl`）：

```
seq 47  Role gated returned (result #1). Context 8k/1 (over budget). role_dispatch will be refused until you compact it. …
seq 59  Role gated is over budget (8k/1) and still running. Do not compact it now; compact as soon as it settles.
seq 68  Role gated returned (result #2). Context 8k/1 (over budget). …
seq 92  Role gated has no result yet. Context 8k/1 (over budget). …      ← 进程重启后，不出现 result #0
```

- 结论：**PASS**。文案与 DESIGN §6.1 的五版一致，`watch`/`approaching`/`over` 三档都实测到（`approaching` 见 §2.8 的 `8k/10k (78%)… watch` 与 97% 那次）。

### 2.5 场景 E — 结果通知（PASS）

同一会话 `session-bc5b4fc3` 解码后，`user/message` 里 `source.kind = 'runtime-context'` 且 `sections[].name = 'enhanced-subagent:budget'` 的快照共 **2 条**，而该 turn 有 **11 个 step**：

```
seq 44  form=snapshot
  "Role reviewer returned (result #1). Context 8k/500k (2%). Do not compact between steps of the current task; compact once this role's assignments for the task are finished."
seq 60  form=snapshot
  "Role reviewer returned (result #2). Context 8k/500k (2%). Do not compact between steps of the current task; compact once this role's assignments for the task are finished."
```

- 断言：结果后父代理的**下一次请求**里出现 `Role <id> returned (result #N).` ✓（`result #N` 就是 slot 的 `assigned` 锚点）；同一文本**不重复追加** ✓（11 次请求只有 2 条快照，`dupes=0`）；数字口径与 `role_list` 同源同词（都是 `8k/500k (2%)`、`quiet`）✓。
- 结论：**PASS**。

### 2.6 场景 F — `role_compact` 两条路径（FAIL）

会话 `session-693bd273`，**新进程**（`--session-id` 恢复）后用 `logs\r5-resume-compact.out.txt`。

**(a) 冷子代理 + 不传 `resume` → 明确拒绝，给两条出路**：

```
Error: role_compact: role "gated" is cold: child fc1371d7-f183-4173-a795-1344268a73f1 has no live agent,
and compaction needs one. Either call role_dispatch to start its next assignment, or pass resume: true to
wake it just for compaction (that costs one summary request plus one acknowledgement turn)
```

✓ 两条出路都在。

**(b) 缺压缩后端 → 报错而不是静默**（`session-7fee2582`，profile 加 `--patch patches\no-compaction.yml` 关掉 `compaction-basic` 与 `command-compact`）：

```
Error: role_compact: no compaction backend is mounted (ctx.compaction);
install a compaction plugin for this profile before compacting a role
```

✓ 明确报错。

**(c) `resume: true` → 先唤醒再压缩：FAIL**

```
Error: role_compact waited 120000 ms for child fc1371d7-f183-4173-a795-1344268a73f1 to go idle;
it is still working, so its context was not compacted
```

工具**阻塞满 120 000 ms（默认 `wakeTimeoutMs`）后失败**，压缩从未执行。而子会话日志证明它**已经**被唤醒、**已经**结束回合，且只用了 2.4 秒（`logs\r3-child.jsonl`）：

```
seq 29 turn/start
seq 32 USER (agent-message) 'Maintenance for role gated: do not start or continue any work. …'
seq 34 ASSIST 'Acknowledged — idle and ready for compaction.'
seq 36 turn/end
```

唤醒回合结束之后插件又记到了一次结果（`seq 112` 的通知变成 `Role gated returned (result #1).`），而紧接着的 `role_list` 又变回 `cold`（`seq 115`）：

```
seq 112 Role gated returned (result #1). Context 8k/1 (over budget). role_dispatch will be refused until you compact it. …
seq 115 role gatekeeper — Coordinates reviews (no child yet)
        role gated — Cheap helper (child fc1371d7-f183-4173-a795-1344268a73f1, cold, 8k/1 (790500%), over budget)
```

也就是说：**孩子醒了、跑了、停了、插件也记到了 idle —— 只有 `waitForChildIdle` 没看见。**

**（d）常驻路径同样不可达**（`session-bc41431a`，`logs\r10-compact-running.out.txt`）：

```
CALL role_dispatch  → Started role "gamma" in child 456f8a28-…
CALL role_compact {"role":"gamma"}   （子代理仍在跑）
RES error  Error: role_compact: role "gamma" is still running; compact it after its current assignment,
           not in the middle of one
CALL wait_agent
CALL role_compact {"role":"gamma"}   （子代理已结束）
RES error  Error: role_compact: role "gamma" is cold: … has no live agent …
```

即：**子代理能看见时一定是 `running`（走 "still running" 报错），结束之后就 `cold`（走 "cold" 报错）**；`compactNow` 这一行代码在本宿主上没有任何一条可达路径。

- 结论：**FAIL**（详见缺陷 D1/D2）。

### 2.7 场景 G — `role_delete`（PASS）

会话 `session-92b66675`（`logs\r6-delete.out.txt` / `logs\r6.jsonl`），子代理在跑时 `stop: true`：

```
seq 18  plugin:enhanced-subagent/role    {"roleId":"worker","description":"Long running worker",…}
seq 27  plugin:enhanced-subagent/slot    {"roleId":"worker","childId":"00ce664f-e747-49f1-9502-65fde42abe07","assigned":1,…}
seq 33  plugin:enhanced-subagent/removed {"roleId":"worker","removedAt":1795684463557}
```

工具文本：

```
Removed role "worker". Interrupted its child 00ce664f-e747-49f1-9502-65fde42abe07;
this host cannot release one child alone, so it stays resident, and the child session is kept.
```

之后的 `role_list` / `role_list{role}`：

```
RES  No roles are defined in this session.
RES  Error: role_list: unknown role "worker"; no roles defined
```

断言逐条：

| 断言 | 结果 | 证据 |
|---|---|---|
| `role_list` 不再列出 | ✓ | 上面两行 |
| 日志出现墓碑 | ✓ | seq 33 `plugin:enhanced-subagent/removed` |
| 子会话文件仍在 | ✓ | `sessions\--D-dsh-verify--\00ce664f-…\session.v4.jsonl.zstd`，12 383 B |
| `stop:true` 在跑的子代理被中断 | ✓ | 子会话 `seq 16 turn/end {"reason":{"kind":"aborted","reason":{"kind":"parent"}}}` |
| `released` 字段 | **false** | 摘要文本自述 "this host cannot release one child alone" |

`drainChildren` 探测诚实：插件没有用 `drainDescendants` 顶替（那会顺带停掉同父的其它角色），而是只 `interrupt` 并在结果里说明。这与 DESIGN §3.5 的设计意图一致，但与 §3.5 的**能力判断**不一致——见缺陷 D4（0.2.2-rc.5 上同样没有 `drainChildren`）。

### 2.8 场景 H — 父会话压缩后名册仍在（PASS，路径替代）

会话 `session-2f6d830e-1c0c-4786-baf9-94cc7f64ed5c`（`logs\r9.jsonl`）。

**为什么用这条路径**：`/compact` 是 human command，headless 没有任何命令入口（`packages/bundle/headless` 只解析 task 位置参数）；Web 的 `/compact` 要走 `/api/remote.mux` 的类型化 Remote，不能手工发一个请求；而本会话的 browser 工具在当前 profile 模式下不可用：

```
dsh-browser: the workspace profile mode shares one browser per workspace, and session … is not
accounted to any workspace; switch the profile mode to "session" …
```

因此改用**引擎在步骤边界自动压缩**这条 `role_compact` 以外的真实路径（同一个 `compaction-basic`、同一个 surface 替换机制）：用 `--patch patches\tiny-window.yml` 把路由窗口缩到 20 000、`maxTokens` 8 192、引擎 headroom 2 048（阈值 9 760 token），在隔离 `DSH_HOME` 里纯属部署配置，插件未改。

结果：父会话里真实发起了 6 次压缩（4 次成功、2 次因 `summary is not smaller than the shadowed content` 失败，是 20k 窗口的副作用，与插件无关），并且压缩之后 `role_list` 仍完整列出角色与槽位：

```
seq 44  compaction/prune  {"shadowedSeqs":[42],"shadowedTokenCount":7266}
seq 46  compaction/start  {"compactionId":"967fb493-…","turn":1}
seq 47  compaction/end    {"compactionId":"967fb493-…","turn":1,
                           "error":"summary is not smaller than the shadowed content (803 estimated framed tokens >= 394)"}
seq 56  compaction/start  {"compactionId":"2c02b073-…","turn":1}
seq 57  compaction/summary{"compactionId":"2c02b073-…","summary":[{"type":"text","text":"## Primary Request and Intent …"}]}
seq 59  compaction/end    {"compactionId":"2c02b073-…","turn":1}      ← 成功
seq 60/63, 74/77, 78/81  另外三次成功压缩
```

压缩之后（同一 turn 的 step 7）：

```
seq 86  RES  'role beta — Keeps notes (child bcb2291a-947c-4fe2-b617-b20db3a75373, cold, 8k/10k (78%), watch)'
```

`plugin:enhanced-subagent/role`（seq 18）与 `.../slot`（seq 27）都还在原始日志里，没有被压缩事件删除。

- 断言：父会话被压缩（surface 被替换：`compaction/start`→`summary`→`end`）✓；压缩后 `role_list` 仍看到角色与同一 childId ✓。
- 结论：**PASS**，但要说清楚：**走的是引擎自动压缩**，不是 human `/compact` 命令。两者共用 `compaction.compactNow` 与同一套 surface 替换，证据强度足够支持"plugin record 不进 surface、压缩不吃名册"这一条，但不覆盖 `command-compact` 自己的成功/失败文案。
- 附带观察（与插件无关）：极小窗口下有一次压缩失败，`compaction/end` 带 `error: summary is not smaller than the shadowed content`；这是窗口压到 20k 的副作用。

### 2.9 场景 I — 重启/恢复（PASS）

`session-693bd273` 在 `r3` 进程里建了两个角色；进程退出后，新进程用 `--session-id session-693bd273-…` 恢复（`logs\r5-resume-compact.out.txt`）：

```
RES  role gatekeeper — Coordinates reviews (no child yet)
     role gated — Cheap helper (child fc1371d7-f183-4173-a795-1344268a73f1, cold, 8k/1 (777300%), over budget)
```

`fc1371d7-…` 与 `r3` 里 `slot` 记录的 `childId` **完全一致**。R5 里后续的 `role_compact` 也确实作用在这个 child 上（错误文本里带着同一个 id）。

- 断言：角色仍在 ✓；槽位仍指向同一个 child ✓。
- **未单独验证**：`assigned`（`result #N` 锚点）在**新进程里继续递增**——R5/R7 只调了 `role_compact`，没有在新进程里再派活。可得的间接证据是 slot 记录本身带 `assigned` 且随每次派活 upsert（`logs\r5.jsonl` 里同一会话的 seq 35 `assigned:1` → seq 55 `assigned:2`，两次都是同一 child），折叠时读的就是这条记录，所以重启后继续递增在实现上是成立的，只是没被单独跑一次。
- 结论：**PASS**（会话级 plugin record 的核心承诺成立）。

---

## 3. 缺陷清单

### D1（P0）`role_compact` 在本宿主上没有任何一条能成功的路径

**复现步骤**

1. `DSH_HOME=D:\dsh-verify\home-roletest`，profile `rolecheck`；
2. 新会话里 `role_create {id:"gamma"}` → `role_dispatch {role:"gamma", task:"…"}`；
3. 子代理还在跑时 `role_compact {role:"gamma"}`；
4. `wait_agent`（等它结束）后再 `role_compact {role:"gamma"}`；
5. 或者换一条：新进程 `--session-id` 恢复该会话，`role_compact {role:"gamma", resume:true}`。

**实际文本**

```
（跑着时）
Error: role_compact: role "gamma" is still running; compact it after its current assignment,
not in the middle of one

（结束后）
Error: role_compact: role "gamma" is cold: child 456f8a28-17ef-49e3-835e-01f0864898de has no live agent,
and compaction needs one. Either call role_dispatch to start its next assignment, or pass resume: true to
wake it just for compaction (that costs one summary request plus one acknowledgement turn)

（resume:true，阻塞 120 s 后）
Error: role_compact waited 120000 ms for child fc1371d7-f183-4173-a795-1344268a73f1 to go idle;
it is still working, so its context was not compacted
```

**根因（可定位到代码）**

`src/tools/dispatch.ts` 里两条分支的判据都依赖 `describeRoles` 给出的 `view.resident`：

```ts
let resident = view.resident
if (resident === undefined) { … if (!resume) throw …; await sendMessage(…); resident = await waitForChildIdle(…) }
else if (view.running) { throw new Error(… 'is still running' …) }
const result = await compaction.compactNow(resident, exec.signal)
```

而 `view.resident = agents?.get(SessionId(slot.childId))`（`src/view.ts`）。观测到的宿主行为是：**子代理的 Agent 只在 turn 里存在，turn 一结束就被释放**（`agents.get()` 返回 `undefined`）。于是：

- 能拿到 `resident` 时 `status === 'running'` → 第二条分支直接抛错；
- turn 结束后 `resident === undefined` → 走 cold；
- cold + `resume` 时，`src/wake.ts` 的 `waitForChildIdle` 要求 **`agent !== undefined` 且 `status !== 'running'`** 才返回；turn 中它一直 `running`，turn 结束时它直接消失，这个合取条件永远不成立 ⇒ 必然跑满 `wakeTimeoutMs`。

旁证：同一文件里 `trackResults` 订阅的 `agent/status` **能**收到 idle（见 §4.1，`result #1/#2` 就是这么记上的），也就是说"子代理空闲"这个事实是可得的，只是 `waitForChildIdle` 用错了信号。

**最小修复建议（不代改）**

1. `waitForChildIdle` 不要轮询 `agents.get()`，改为等 `agent/status` 的 `idle`（插件已经证明能在祖先作用域收到），或复用 `trackResults` 已在维护的"这个 child 刚 settle 过"标记；
2. `role_compact` 的 resident 判据改成"能拿到 Agent 且它不在 turn 里"→ 现在拿不到；等价可用的判据是"`slot` 存在且最近一次 `idle` 之后没有新的 `pending`"；
3. 拿不到常驻 Agent 时，走 `resume:true` 的冷路径前先把 `wakeTimeoutMs` 的等待改成事件驱动，避免一次工具调用白等 120 s；
4. 若宿主确实无法提供常驻 Agent（如本例），应在 `role_compact` 的结果里**明说"本宿主不支持手动压缩"**，而不是每次等到超时才失败——现在错误文本说的是"it is still working"，与事实（子代理已结束）不符，会误导模型反复重试。

### D2（P1）`role_compact(resume: true)` 的超时文案与事实不符，且阻塞整轮 120 s

单独列出，因为即使 D1 修好，这条也会独立冒头：`WakeTimeoutError` 的文本是 "it is still working"，但子会话日志里 `turn/start`（`time 1795684368559`）到 `turn/end`（`time 1795684370917`）只隔 **2 358 ms**，而工具白等了 **120 000 ms**。模型看到这句话会得出"它还在忙，等会儿再试"的错误结论——本次模型的下一步思考正是这么写的（`logs\r7-wake-timeout.out.txt`：*"the gated child's resume turn has settled … The verbatim step 1 result remains unchanged"*，即模型自己都发现文本与事实矛盾）。

建议：错误里区分"观察到 running 但没等到 idle"和"从未观察到该 child"，后者应报"宿主没有常驻 Agent，无法手动压缩"。

### D3（P3，措辞）极小预算下的百分比不可读

`budget_tokens: 1` 时：`8k/1 (777300%)`（`role_dispatch` 拒绝文本、`role_list`、通知里都是这个形状）。数学上没错、口径也统一（这点是好的），但 `777300%` 对模型没有信息量。

建议：百分比超过某个上限（如 999%）时改用 `over budget ×7773` 或直接省略百分比，只保留 `8k/1 (over budget)`。属可选优化，不影响判定。

### D4（P3，文档）`drainChildren` 的能力判断与实测不符

DESIGN §3.5 把"单 child 释放"分成"发布线（≤0.2.3-alpha.2）没有、0.2.2 开发线 / 桌面宿主有"。本次实测宿主是 **0.2.2-rc.5**（`dsh --version`），`role_delete(stop:true)` 的结果是 `released: false` + "this host cannot release one child alone"，即 **0.2.2-rc.5 上没有 `drainChildren`**。

代码行为是对的（探测 + 诚实说明 + 绝不用 `drainDescendants` 顶替），只是 §3.5 的表格把 0.2.2-rc.5 归错了档，会让后续维护者误判"桌面宿主一定有该方法"。

建议：把 §3.5 的判据从"版本线"改成"能力探测结果"，并把 0.2.2-rc.5 的实测结论补进去（这正好是插件已经在做的事）。

---

## 4. 未知项的回答

### 4.1 `agent/status` 的 `idle` 事件能否在祖先作用域收到 —— **能**

判定依据不是"看到了日志"，而是插件的行为：`results` 计数**只**由 `src/results.ts` 的 `agent/status` `idle` 监听器推进（`noteResult`），而通知文本从 `result #1` 变成 `result #2`（`logs\r1.jsonl` seq 44→60），且 `role_list` 的 `slot.results` 与之一致。如果收不到，`returned` 永远是 `false`，通知会停在 `has no result yet`（这种形态在重启后的 `seq 92` 确实出现过，正好是反证）。

⇒ **E 不会因为这个原因失败**；D1 的问题不是"收不到 idle"，而是 `waitForChildIdle` 没用这个信号。

### 4.2 `startActivation` 的双形态 spec 在真实宿主上能否起 child —— **能**

`logs\r1.jsonl` seq 31：

```
subagent/catalog {"version":3,"childId":"d1b566f5-…","mode":"continuable","label":"role:reviewer","name":"agent-1"}
```

子会话头（`logs\r1-child.jsonl`）：

```
{"type":"session","version":4,"id":"d1b566f5-…","parentSession":"session-bc5b4fc3-…","origin":"subagent","delegationDepth":1}
```

同时带 `request` 与平铺字段的 spec 在 0.2.2-rc.5 上被正确接受：`label` 是 `role:reviewer`、`mode` 是 `continuable`（`delivery:'parent'` 生效）、子会话的 `delegationDepth` 是 1。`subagent_once` 走同一个 `activationSpec`，同样成功（`label: "once"`、`agent-2`）。

### 4.3 `compactNow(Agent, signal)` 的 `Agent` 是否满足 `ManualCompactAgentContext` —— **BLOCKED（未能验证）**

`compactNow` 这一行在任何观察点都**没有被执行到**（D1）。因此无法回答：

- `runMaintenance` 在"恰好有回合在跑"时的抛错行为与文案；
- 传进去的 `Agent` 是否满足 `ManualCompactAgentContext`。

原因不是验证设计不到位，而是**宿主把 idle 的子代理释放了**，插件没有任何一条路径能把一个"非 running 的 Agent"交到 `compactNow`。这一项要等 D1 修复后再验；修复方案（用 `agent/status` 判 idle）修好后，`waitForChildIdle` 可能在 Agent 已经被释放之后才返回，届时"拿到的 Agent 是否还能压缩"必须重新确认——**这是 D1 修复方案本身的风险点，请返工时一并考虑**。

### 4.4 `wakeTimeoutMs` + `AbortSignal.any` 的超时与取消 —— **超时已验证；取消未验证**

- `wakeTimeoutMs` 默认 120 000 → 实测等满 120 s 后抛 `WakeTimeoutError`，文本带毫秒数与 child id（`logs\r5-resume-compact.out.txt`）。
- 用 `--patch patches\wake-1s.yml` 把 `wakeTimeoutMs` 调到 1 000 → 实测 **1 s** 返回同形态错误，文本是 `waited 1000 ms … still working`（`logs\r7-wake-timeout.out.txt`）。这说明 `AbortSignal.timeout(timeoutMs)` 与 `AbortSignal.any` 的组合没有把 DOMException 漏到模型面（插件在 `catch` 里把它转成了 `WakeTimeoutError`）。
- **未验证**：`exec.signal`（调用方取消）路径。因为超时总是先到（1 s / 120 s 都短于 `role_compact` 自己的 `timeoutMs = wakeTimeoutMs + 60_000`），没构造出"用户取消先于超时"的场面。`WAKE_TIMEOUT_MIN_MS = 1000` 的下界也让"超时晚于取消"难以自然发生。

---

## 5. 收尾

| 项 | 状态 |
|---|---|
| 常驻进程 | 已停。隔离 Web 服务（`127.0.0.1:12399`，PID 43304）已 `Stop-Process`；headless 运行都是一次性进程，自行退出 |
| 端口 | `127.0.0.1:12399` 已释放（复查 `Get-NetTCPConnection -LocalPort 12399` 为空）；magpie 网关 3425 未动 |
| 残留进程 | 复查 `Win32_Process` 里没有带 `D:\dsh-verify` 的 dsh 进程；列表里剩下的是用户桌面宿主自己的进程（11-22/11-25 创建），未触碰 |
| `C:\Users\rookie\.dsh` | **只读**：仅 `Copy-Item` 出 `.credentials.yaml` / `settings.yaml` / `.env`，没有写入、没有删除、没有重命名。所有会话、所有 profile、所有 patch 都在 `D:\dsh-verify\home-roletest` |
| 插件仓库 | 未改。`git status` 全程干净，无 `git commit` |
| 密钥 | 全程未打印任何凭据内容；本报告不含 token、不含 key |
| 报告路径 | `D:\dsh-verify\reports\functional-20261126-1730.md` |

### 复现材料清单

| 路径 | 内容 |
|---|---|
| `D:\dsh-verify\tools\decode-session.mjs` | 会话日志 zstd 帧解码器（`--jsonl --out`） |
| `D:\dsh-verify\tools\decode.ps1` | 按 sessionId 找到并解码成 jsonl |
| `D:\dsh-verify\lib.ps1` / `run-r*.ps1` | 每次运行的启动脚本（stdin 传任务、UTF-8 落盘） |
| `D:\dsh-verify\tasks\r*.txt` | 每个场景的模型任务脚本（可原样重放） |
| `D:\dsh-verify\patches\` | `wake-1s.yml`（`wakeTimeoutMs: 1000`）、`no-compaction.yml`（关 `compaction-basic`）、`tiny-window.yml`（H 用的小窗口） |
| `D:\dsh-verify\logs\r*.out.txt` | `--json` 事件流原件 |
| `D:\dsh-verify\logs\r*.jsonl` | 解码后的会话事件（本报告所有 `seq` 引用都在这里） |
| `D:\dsh-verify\rolecheck-dump.txt` / `roletest-dump.txt` | `--dump-config` 全文 |

### 会话索引

| 场景 | sessionId | 日志 |
|---|---|---|
| A/B/C(a)/E | `session-bc5b4fc3-b401-42f6-bfb5-dcf3893a5a4d` | `r1.jsonl`；子会话 `d1b566f5-…` → `r1-child.jsonl` |
| C(d) 无角色放行 | `session-8c272d90-c2bf-4c6b-906a-d7766c40c82b` | `r2-no-roles-subagent.out.txt` |
| D / C(b) fork / I / F | `session-693bd273-02a2-40c5-91f0-76bfeb46d9cd` | `r3.jsonl`、`r5.jsonl`；子会话 `fc1371d7-…` → `r3-child.jsonl` |
| G | `session-92b66675-6646-4e08-aca5-f16939e9b3cb` | `r6.jsonl`；子会话 `00ce664f-…` → `r6-child.jsonl` |
| F(缺后端) | `session-7fee2582-97ba-4c62-ac7b-cb57c1903990` | `r8-no-compaction.out.txt` |
| H | `session-2f6d830e-1c0c-4786-baf9-94cc7f64ed5c` | `r9.jsonl` |
| F(d) 常驻路径 | `session-bc41431a-6002-4bc6-aceb-3f87577ef17f` | `r10-compact-running.out.txt` |
