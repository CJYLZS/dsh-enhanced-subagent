# 真机验证：desktop profile（2026-11-27）

宿主：DeepSeek Harness 0.2.2-rc.5（`D:\tools\dsh`，Electron 桌面版），node 24.21.0，模型 `magpie / opencode-go/deepseek-v4.1-flash`（1,000,000 窗口）。

安装方式：`dsh plugin --profile desktop add link:D:\code\deepseek-harness\lib\dsh-enhanced-subagent`，并在 profile 的 `dsh.profile.bundles` 里加一行；插件以 bundle patch 的 `insert` 行参与组成。改 `lib/` 后用 `plugin_manager` 的 `set_bundle(enabled: false → true)` 在线重载，不重启应用。

## 覆盖到的

| 动作 | 实测输出 |
|---|---|
| `role_list`（空名册） | `No roles are defined in this session.` |
| `role_create` | `Created role "probe". Call role_dispatch to start its child.` |
| `role_dispatch`（首次） | `Started role "probe" in child cdbda5fb-7069-48f3-89ba-decbe167fc06.` |
| `role_list`（运行中） | `role probe — … (child cdbda5fb…, running, 25k/500k (5%), quiet)` |
| 结果通知 | `Role probe returned (result #1). Context 27k/500k (5%). Do not compact between steps of the current task; compact once this role's assignments for the task are finished.` |
| 官方 `subagent` 守卫 | 被拒：`This session has roles ("probe"); assign recurring work with role_dispatch({ role, task }) and one-off work with subagent_once(…)` |
| `role_compact`（冷、无 `resume`） | 被拒并给两条出路（先派活 / `resume: true`） |
| `role_compact`（`resume: true`） | `Woke child cdbda5fb… and compacted role "probe". Context 18k/500k (4%)` |
| `role_list`（压缩后） | `cold, 18k/500k (4%), quiet`（与压缩回报逐字一致） |
| `role_dispatch`（复用） | `Reused role "probe" (child cdbda5fb…).` |
| 预算是绝对上限时 | 通知：`Context 24k/1k (over budget). role_dispatch will be refused until you compact it.`；派活：`role "probe" is over budget (24k/1k (>999%))` |
| `role_create` 改预算（保留槽位） | `Updated role "probe". Its child cdbda5fb… stays bound.`；通知随即回到 `24k/500k (5%)` |
| `role_delete` | `Removed role "probe". Its child session cdbda5fb… was not stopped and its history is kept.` |
| 删后重建同名角色并派活 | 新 child `ec220975-6b11-4a60-baf6-a8a7164efcef`，`Started role "probe"` |
| `subagent_once` | `Started one-shot subagent fbe75a9e-…`，结果以完成通知返回 |
| 未知角色 | `role_list: unknown role "ghost"; no roles defined` |
| 在线重载后名册 | 重载两次后 `role_list` 仍从会话记录折叠出 `probe` 与同一 child |

## 这一轮抓到的两个缺陷（已修）

1. **压缩后端在 preset 隔离区里**。desktop/web 的 bundle 关掉宿主平面的 `compaction-basic`，改为每个 agent preset 在 `isolate: { compaction: true }` 里各挂一份，`ctx.get('compaction')` 与 `agent.ctx.get('compaction')` 都为 `undefined`；headless 组成没有 preset，所以之前的真机验证一直没暴露。改为 `agentPresets.serviceFor(agent, 'compaction')`，冷路径在 idle 边缘拿到 Agent 之后再解析。详见 `.agents/notes/implemented/architecture/2026-11-27-preset-scoped-compaction.md`。
2. **维护唤醒被当成结果**。`resume` 唤醒的确认回合也走 idle 边缘，结果序号会 +1，父代理看到 "result #2" 却只派过一次活。改为运行时维护标记：标记期间只更新测量、不递增结果。详见 `.agents/notes/implemented/architecture/2026-11-27-maintenance-wakes-are-not-results.md`。

## 没覆盖到的

- **常驻路径的压缩**：desktop 上子代理按 turn 存在，实测每次调用 `role_compact` 时 child 都已冷；resident 分支只有单测。
- **"还在跑"分支**：一次 `role_compact` 想撞上运行中的 child，但 child 在调用前就结束了，实际走的是冷分支。
- **守护进程级重启**：本轮用 `set_bundle` 在线重载验证了"重载后名册仍在"，没有再做一次完整退出重启。
- **人类 `/compact`**：没有在子会话里手敲 `/compact`，压缩只由插件触发。
- **维护回合的官方完成通知**：`Background subagent … finished … "acknowledged"` 仍会出现，属 manager 的 activation 生命周期，插件侧抑制不了。

## 旁注

- 安装时 pnpm 把 `dsh-remote-development` 从 0.3.0 降到了 0.2.1（同一份 `github:` spec 按锁文件重解析），与插件无关，但下次装插件要留意这类顺带降级。
- 会话内看不到自己的 system prompt，所以"角色段真的进了提示"是靠工具行为与通知文本间接确认的（通知就是 runtime-context 贡献）。
