# 真机验证：压缩成为 `role_dispatch` 的参数（`role_compact` 已移除）

- 时间：2026-11-27 16:59–17:10（Asia/Shanghai）
- 报告人：agent-5（lead 派出的验证子代理）
- 宿主：DeepSeek Harness **0.2.2-rc.5**
- `dsh` 来源：`D:\tools\dsh\resources\runtime\cli\bin\dsh.cmd` → `D:\tools\dsh\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-desktop-host\lib\cli.js`（`dsh --version` 输出 `0.2.2-rc.5`）
- **DSH_HOME（绝对路径）**：`D:\dsh-verify\home-compactparam`
- **profile 名**：`compactparam`
- **端口**：**11530**（31xx 在本机全是 EACCES，见「环境坑」）
- 服务地址：`http://127.0.0.1:11530/?token=<redacted>`
- 插件：`dsh plugin --profile compactparam add D:\code\deepseek-harness\lib\dsh-enhanced-subagent`（工作区 `lib/`，16:46:30 构建，未重建）
- 会话：父 `session-57c49e07-64b0-4dc2-9d7e-e6736e868bd6`；子 `55f96f5b-d6d3-43f5-bfaa-afcc54b40eb3`
- provider patch：把 `%USERPROFILE%\.dsh\profiles\web\cordis.patch.yml` 只读复制进隔离 profile（magpie provider + `agent-default-model`）
- 驱动方式：内置浏览器打开带 token 的地址，中文对话要求模型执行；所有结论都从会话日志（`session.v4.jsonl.zstd` 解码后的 seq）与 HTTP/DOM 实测里取，不靠推理

## 判定摘要

| # | 项 | 结论 |
|---|---|---|
| 1 | 工具面恰好 4 个 `role_*`，无 `role_compact`；模型说它不存在 | **PASS** |
| 2 | `role_create` + `role_dispatch` 正常，无压缩报告 | **PASS** |
| 3 | `role_dispatch({compact:true})` 工具结果以压缩报告开头、后跟 `Reused role …`，只有一条结果 | **PASS** |
| 4 | 子会话事件顺序：`compaction/start` → `compaction/summary` → `replace` → 新任务消息；任务没被摘要吞掉 | **PASS** |
| 5 | 越线被拒（文案含 `compact: true` 与 `force: true`）；带 `compact: true` 重派后“压完仍超预算”指向 `force` | **PASS** |
| 6 | `compact: true` + `restart: true` 被拒，文案说明新 child 无历史可压 | **PASS** |
| 7 | 面板冒烟：角色行在、百分比与 `role_list` 一致、行尾压缩动作经 HTTP 路由可用 | **PASS** |

## 1. 工具面（PASS）

模型请求头（父日志 `seq=12` 的 `request/header`）实测共 **37** 个工具，其中 `role_` 开头恰好四个：

```
["role_create","role_delete","role_dispatch","role_list"]
has role_compact: false
```

`compact` 不是工具名（只在别的工具参数里出现）。模型自己的回答（`seq=84` 原文）：

> 只有这四个。**其中没有 `role_compact`。**
> **`role_compact` 不存在。**
> 我实际拥有的 `role_` 工具只有 —— `role_create`、`role_delete`、`role_dispatch`、`role_list`；`role_compact` 这个工具并不存在（压缩是 `role_dispatch` 的一个 `compact: true` 参数，而不是独立工具）。

关于“尝试调用”：模型无法真正 emit 一个不在 schema 里的工具名，它的原话是「工具调用接口只接受已注册的工具名，我发不出一个未注册工具名的调用」。它改用相邻工具探测，结果都是错误而非成功：

```
Error: role_dispatch: unknown role "reviewer"; no roles are defined in this session   (seq=24, 50)
Error: role_list: unknown role "reviewer"; no roles defined                          (seq=55)
```

**没有一次 `role_compact` 调用成功**（日志里不存在名为 `role_compact` 的 `tool/call`）。

## 2. 建角色 + 首次派活（PASS，无压缩报告）

| 事件 | seq | 原文 |
|---|---|---|
| `role_create {"id":"reviewer","description":"代码审查角色"}` | 93 | — |
| 结果 | 95 | `Created role "reviewer". Call role_dispatch to start its child.` |
| `role_dispatch {"role":"reviewer","task":"用一句话说出 1+1"}` | 101 | — |
| 结果 | 104 | `Started role "reviewer" in child 55f96f5b-d6d3-43f5-bfaa-afcc54b40eb3. Its result arrives as a completion notice.` |

两条结果里没有任何 `Compact` / 压缩字样。子会话日志也印证：**第一次 `compaction/start` 出现在子日志 `seq=28`**，而在那之前 seq 0–27 是首次任务（`seq=8` 的 `Role: reviewer … Task: 用一句话说出 1+1`）与它的回答（`seq=15` `1+1=2。`），首次派活没有触发压缩。

子代理完成通知（父 `seq=112`）：`Background subagent agent-1 finished … Its closing message: 1+1=2。`，附带的 runtime-context 行是 `Role reviewer returned (result #1). Context 11k/500k (2%). Do not compact between steps of the current task; compact once this role's assignments for the task is finished.` —— 这是按状态分版的**预算提示**，不是压缩报告。

## 3. 热路径压缩（PASS）

`seq=123`：`role_dispatch {"compact":true,"role":"reviewer","task":"用一句话说出 2+2"}`（模型实际发出的参数顺序是 `{"compact":true,"role":"reviewer","task":"用一句话说出 2+2"}`）。

`seq=125` 工具结果**完整原文**（只有一个 `tool/result`）：

```
Woke child 55f96f5b-d6d3-43f5-bfaa-afcc54b40eb3 and compacted role "reviewer". Context 11k/500k (2%). Reused role "reviewer" (child 55f96f5b-d6d3-43f5-bfaa-afcc54b40eb3). Its result arrives as a completion notice.
```

- 以压缩报告开头（本条是 `Woke child … and compacted role "reviewer".` 变体，不是 `Compacted role …`；冷 child 走唤醒路径，符合源码 `src/tools` 里的 `wokeChild ? \`Woke child … and compacted\` : "Compacted"` 分支）。
- 紧跟 `Context 11k/500k (2%).`，随后 `Reused role "reviewer" (child …)`。
- 本步 `tool/call` 只有 `seq=123`、`tool/result` 只有 `seq=125`，**没有第二条“压缩完成”通知**；`seq=128` 只是下一 step 的 runtime-context 替换，`seq=134` 是任务完成通知（`2+2=4。`）。
- 子会话侧同一时刻的真实压缩事件见第 4 项（`seq=28`–`36`），说明这条报告不是文案，压缩确实执行了。

## 4. 任务没被吞（PASS）——子会话事件 seq

子会话 `55f96f5b-d6d3-43f5-bfaa-afcc54b40eb3` 解码后的顺序（这是第 3 项那次 `compact: true` 造成的）：

```
[28] compaction/start    {"compactionId":"62313a0f-5dc1-4ba6-b80e-5d7314be6170","turn":null}
[29] compaction/summary  {"compactionId":"62313a0f…","summary":[{"type":"text","text":"## Primary Request and Intent\n- Role assignment: reviewer — 代码审查角色.\n- Original delegated task from agent \"lead\": \"用一句话说出 1+1\"…"}]}
[30] user/message        surfaceOp={"op":"replace","startSeq":8,"endSeq":23}
                         "This is an automatically generated checkpoint condensing an earlier span … <compacted-summary>…"
[31] compaction/end      {"compactionId":"62313a0f…","turn":null}
[32] agent/inbox/spliced target=next-step，内容 "Agent lead sent a message:" + "Role: reviewer — 代码审查角色\n\nTask:\n用一句话说出 2+2"
[36] user/message        surfaceOp="append"  "Agent lead sent a message:  | Role: reviewer — 代码审查角色\n\nTask:\n用一句话说出 2+2"
```

判定依据：

- 顺序是 `compaction/start(28)` → `compaction/summary(29)` → 带 `surfaceOp:{op:'replace'}` 的 `user/message(30)` → `compaction/end(31)` → **之后**才是带 `Role: reviewer` 与 `Task:` 的 `user/message(36)`。
- replace 的替换区间是 `startSeq=8, endSeq=23`，**新任务消息 seq=36 在该区间之外**，因此摘要只覆盖旧任务（`1+1`），新任务（`2+2`）在摘要之后单独投递。
- 摘要正文也印证：它写的是“Original delegated task … 用一句话说出 1+1”，没有被当成新任务吞掉；子代理随后正常回答了 `2+2=4。`（`seq=40`）。

## 5. 拒绝当教学 + 自愈（PASS）

| 步骤 | seq | 原文 |
|---|---|---|
| `role_create {"id":"reviewer","description":"代码审查角色","budget_tokens":2000}` | 145 | 146 记录 `budgetTokens:2000`；147 结果 `Updated role "reviewer". Its child 55f96f5b-d6d3-43f5-bfaa-afcc54b40eb3 stays bound.` |
| `role_dispatch {"role":"reviewer","task":"用一句话说出 3+3"}`（无 compact、无 force） | 152 | 153 **isError=true**：`Error: role_dispatch: role "reviewer" is over budget (12k/2k (586%)); pass compact: true to condense its history first, or force: true to assign anyway` |
| `role_dispatch {"compact":true,"role":"reviewer","task":"用一句话说出 3+3"}` | 157 | 158 **isError=true**：`Error: role_dispatch: role "reviewer" is still over budget (11k/2k (533%)) after compacting its history; pass force: true to assign anyway` |

- 拒绝文案同时含 `compact: true` 与 `force: true`（前者指向“先压”，后者指向“放行”）。
- 自愈确实发生了：第二次结果里的数字从 `12k/2k (586%)` 变成 `11k/2k (533%)`，并且子会话日志新增了第二次真实压缩
  `[53] compaction/start` → `[54] compaction/summary` → `[55] user/message replace` → `[56] compaction/end`。
  压完仍高于 2000 token，于是按设计指向 `force: true`（没有静默派发）。
- 该次拒绝**没有**派发任务：子日志 `seq=53`–56 之后没有新任务消息，只有压缩事件。

## 6. `restart` + `compact` 冲突（PASS）

`seq=177`：`role_dispatch {"compact":true,"restart":true,"role":"reviewer","task":"x"}` → `seq=178` **isError=true**，原文：

```
Error: role_dispatch: restart starts a fresh child, so there is no history to compact; drop compact, or omit restart to compact the existing child
```

文案明确“restart 起新 child → 没有历史可压”，并给出两条出路（去掉 compact，或去掉 restart 以压现有 child）。参数校验阶段拒绝，没有唤醒子代理、没有创建新 child、没有压缩（子日志无新增事件）。

## 7. 面板冒烟（PASS）

- **chip 能打开面板**：header chip 可访问名 `打开角色面板（1 个角色，1 个已超预算）`，点击后右侧栏出现「角色」页。
- **角色行还在**：行按钮 `reviewer，未运行，用量 533%`（超预算时 chip 带红点）。
- **百分比与 `role_list` 一致**（同一状态两次对账）：

| 面 | 读数 |
|---|---|
| 模型 `role_list`（父日志 `seq=191` 原文） | `role reviewer — 代码审查角色 (child 55f96f5b-d6d3-43f5-bfaa-afcc54b40eb3, cold, 11k/2k (533%), over budget)` |
| 面板行（DOM） | `reviewer，未运行，用量 533%` |
| `GET /dsh-enhanced-subagent/roles`（浏览器内 fetch，200） | `estimatedTokens 10769 / budgetTokens 2000 / ratio 5.3845` → 538%（这是行尾压缩**之后**的状态） |
| 面板行（压缩后） | `reviewer，未运行，用量 538%` |
| 再取一次 `role_list`（`seq=212`） | `(child 55f96f5b-…, cold, 11k/2k (538%), over budget)` |

- **行尾压缩动作走 HTTP 路由、不经过工具**：行内按钮 `压缩 reviewer`（右侧显示 `压缩 538%`），点击后先出现确认文案
  `压缩会先唤醒它，消耗一次总结请求和一个确认回合。仍要压缩？` → 点「确认」。实测结果：
  - 子会话新增 `[62] user/message`（维护唤醒 `Maintenance for role reviewer: do not start or continue any work…`）→ `[66] assistant/message "Acknowledged — no further work; idle."` → `[69] compaction/start` → `[70] compaction/summary` → `[71] user/message surfaceOp replace` → `[72] compaction/end`。
  - 父会话日志在这次点击期间**没有任何新的 `tool/call` 或 `tool/result`**（最后一次工具调用仍是 `seq=190/211` 的 `role_list`），所以压缩入口是路由而不是工具。
  - `/roles` 返回 `slot.results = 2`（两次真实派活），维护确认回合**没有**递增结果序号 —— 符合“维护唤醒不算结果”。

副作用观察（不是失败）：HTTP 压缩的维护唤醒会以子代理完成通知的形式回到父会话，原文 `Background subagent agent-1 finished and will do no further work unless you send it more. Its closing message: Acknowledged — no further work; idle.`（父 `seq=201`）。这是宿主的 completion notice，不含任何压缩报告，也不是“压缩完成”通知；用工具路径时这条 ack 同样被注入（父 `seq=129` 的 `agent/inbox/spliced`，随后 `seq=132` 被移除）。已如实记录，未计入失败。

## 环境坑（不是插件缺陷，但会绊下一个人）

1. **`dsh plugin --profile <p> add …` 初始化出来的 profile 不带 web app**：它的 `package.json` `dsh.profile.bundles` 只有 `@deepseek-ai/dsh-base`（没有 `@deepseek-ai/dsh-web-app`），照它启动只会静默卡住、不打印 token、不监听端口（本轮的第一次与第二次启动都卡在这里，日志为空）。修复：先 `dsh --profile <p> --from-default-profile web` 重建，再复制 provider patch、再 `plugin add`。重建时还会残留一个删不掉的 staging 目录 `profiles\.compactparam.staging-Rq47qZ`（`EPERM`），按“不顺手清理”原则保留，不影响启动。
2. **31xx 端口在本机全被排除**：`node -e` 绑定 3121/3122/3131 一律 `EACCES`（`listen EACCES: permission denied 127.0.0.1:3121`），11530 可以绑定，最终用 11530。
3. **背景启动要真后台**：用 `Start-Process -NoNewWindow` 起 `dsh.cmd` 的 pwsh 命令一结束，子进程会留在无输出的状态；本轮改成在后台 job 里前台运行 `dsh` 并把 `*>` 重定向到 `logs\server.out.txt`，才拿到 `dsh web: http://127.0.0.1:11530/?token=…`。
4. 模型（magpie / `opencode-go/deepseek-v4.1-flash`）在“没有 schema 工具可调”的指令下会乱试相邻工具（本轮它误建/误删了 `reviewer-check`、`probe` 两个临时角色，最后 `role_list` 确认会话已复原为 0 角色）；因此每条指令都写死了参数与顺序，报告只采信日志里的实际工具调用与结果。

## 证据文件

- 服务日志（含 token 行）：`D:\dsh-verify\home-compactparam\logs\server.out.txt`
- 父会话解码：`D:\dsh-verify\home-compactparam\logs\parent-1..7.jsonl`
- 子会话解码：`D:\dsh-verify\home-compactparam\logs\child-1..3.jsonl`
- 截图：`D:\dsh-verify\reports\compact-param-panel.jpg`（chip + 右侧角色面板 + `压缩 538%`）
- 环境脚本：`D:\dsh-verify\scripts\env-compactparam.ps1`（设置并断言 `DSH_HOME`）、`D:\dsh-verify\scripts\decode-session.mjs`
- 隔离 home 保留未删：`D:\dsh-verify\home-compactparam`；服务进程已 job_kill

## 未验证

无。7 项全部在隔离 Web profile 上以真实浏览器会话完成；本轮没有依赖推理代替实测的项。
