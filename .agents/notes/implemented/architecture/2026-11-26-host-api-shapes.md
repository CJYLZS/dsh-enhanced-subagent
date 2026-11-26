# Agent Note: 一套构建同时跑在两种宿主 API 形态上

Status: implemented

## Problem

插件要在两个宿主上跑：0.2.2 开发线（本地 checkout、桌面宿主内置的 bundle）与发布线（`0.2.2-rc.5`、`0.2.3-alpha.2`，也就是 peer 地板与 dev 依赖钉住的那些版本）。两者在 `ctx.subagents` 上有两处不一致：

- **`startActivation` 的任务字段**：发布线平铺在 spec 上（`prompt` / `parent` / `maxDepth` / `agentOptions` / `preset` …），开发线收进 `spec.request`。两者都要求"exact live parent"，形态不兼容。
- **单 child 释放**：`drainChildren(parent, childIds)` 在 0.2.1-rc.2 从发布线移除了，只有 `drainDescendants(parents)`；开发线又把 `drainChildren` 加了回来（`listChildren`、`provider.list` 同样只存在于开发线）。

dev 依赖必须钉在一个**已发布**版本上才有可复现的 typecheck，而那个版本的 `.d.ts` 只有平铺形态、没有 `drainChildren`。

## Decision

- **一次构造两种形态的 spec**：`activationSpec()` 先按发布线类型构造，再把同一组任务字段复制进 `request`。发布线读根字段、开发线读 `request`，各自忽略对方不认识的部分。因此只有一份运行时路径，没有 `if (hostVersion)`，也不需要把服务强转成另一套类型。
- **`drainChildren` 探测调用**：`role_delete(stop: true)` 先 `interrupt`，再在服务对象上探测 `drainChildren`；探测不到就只 interrupt，并在工具结果里明确说"这个 child 仍驻留"。**绝不**用 `drainDescendants([parent])` 顶替——那会连带停掉同一父会话下的其它角色。
- 这条兼容面写在 `docs/DESIGN.zh.md` §3.5，代码里由 `src/activation.ts` 与 `src/host.ts` 承担。

## Alternatives considered

- **只钉开发线（`file:` 链接 checkout 的包）**：typecheck 完全对齐运行时，但 `package.json` 变成指向本机路径，仓库不再可移植，`pnpm install` 在别人的机器上直接失败。否决。
- **只钉发布线，跟着写平铺 spec**：typecheck 干净，但在开发线宿主上 `startActivation` 读不到 `spec.request.parent` 会直接拒绝，真机验证根本跑不起来。否决。
- **运行时分两种形态，用版本号分支**：需要读宿主版本再分支，两条路径都要各自测；同一份代码里长出两套调用逻辑，后续改动必须同步两处。双形态 spec 让两种宿主读同一份对象，成本更低。否决。
- **把服务强转成开发线的类型再调用**：`as` 到结构不兼容的接口需要 `as unknown as`，等于关掉这一处的类型检查，且会让 `drainChildren` 在发布宿主上变成必然的运行时 `TypeError`。否决。

## Consequences

- 发布线宿主上，spec 里多一个没人读的 `request` 字段；开发线宿主上，spec 里多几个没人读的根字段。两者都是纯冗余数据，不影响语义。
- `drainChildren` 探测不到时，`role_delete(stop: true)` 只能停掉当前工作、不能释放驻留名额；这是宿主能力边界，已在结果文本与 DESIGN §10 里说明，不静默降级成"看起来删掉了"。
- 开发线把这两种形态正式收口（或发布线跟进）之后，`src/activation.ts` 与 `src/host.ts` 的兼容注释与冗余字段要一并删掉，`docs/DESIGN.zh.md` §3.5 同步删除。
