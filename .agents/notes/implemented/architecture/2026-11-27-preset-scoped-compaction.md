# Agent Note: 压缩后端在 preset 里，不在宿主 ctx 上

Status: implemented

## Problem

首次在 desktop profile 里跑压缩（当时压缩还是独立工具 `role_compact`，见 [压缩并进派活](2026-11-27-compaction-as-dispatch-parameter.md)）直接失败，宿主原样报出：

```
role_compact: no compaction backend is mounted (ctx.compaction);
install a compaction plugin for this profile before compacting a role
```

但 desktop 组成里明明有压缩：这个会话自己能自动压缩、`/compact` 也能用。排查结果：

- `@deepseek-ai/dsh-web-app` 的 bundle patch 把宿主平面的三行关掉了：`compaction-basic`、`command-compact`、`tool-result-pruner`（注释写明"token METER 留在宿主平面，只有读 meter 的压缩后端搬走"）。
- 压缩后端改为每个 agent preset 各挂一份，放在 `cordis:group` 的 `isolate: { compaction: true }` 里（`web-app/presets/standard.patch.yml` 等四份 preset 都一样）。
- 隔离区里的服务用 realm 私有 symbol 注册，宿主 ctx 与 Agent ctx 的 `get('compaction')` 都读不到（实测 `agentPresets` 存在、`agent.ctx.get('compaction')` 仍是 `undefined`）。

之前的真机验证跑在 headless profile 上：它没有 preset，后端留在宿主平面，所以 `ctx.get('compaction')` 一直可用，缺陷被组成差异藏住了。

## Decision

按 Agent 的 preset mount 读，且只在拿到 Agent 之后读：

```ts
compactionFor(ctx, agent) =
  ctx.get('agentPresets')?.serviceFor(agent, 'compaction')   // web / desktop
  ?? agent?.ctx.get('compaction')                            // 兼容其它组成
  ?? ctx.get('compaction')                                    // headless
```

`agentPresets.serviceFor(agent, name)` 是 preset 注册表的公开方法：按 Agent 的 scope 找到它绑定的 revision，再在服务 store 里找**归属该 mount fiber** 的实现（`mount.ts` 的 `serviceForMount`），因此能穿透隔离区。

`role_dispatch({ compact: true })` 在两条路径上分别解析：常驻子代理用 `view.resident`；冷子代理在 `agent/status` 的 idle 处理器里用刚 idle 的 Agent。冷路径不再有"提前探测后端"的前置检查——角色的 preset 可能和父会话不同，唯一能探测的时机就是唤醒之后。

## Alternatives considered

- **在子代理 scope 里挂一个桥接插件**：`agentPresets.mount` 把 preset 挂成 Agent ctx 的子 fiber，隔离组再深一层；桥接插件挂在 scope 根上，同样读不到隔离区。否决。
- **读 `ctx.compaction` 属性代理而不是 `ctx.get`**：属性代理按当前 ctx 的 isolate 映射解析，宿主 ctx 和 Agent ctx 都不在隔离组内，结果一样是未定义。否决。
- **遍历 `ctx.reflect.store` 自己找 name 为 compaction 的实现**：这正是 `serviceForMount` 已经做对的事（还带 fiber 归属判断）；重写一遍等于复制一份没人维护的内部读取，且无法判断实现属于哪个 Agent。否决。
- **让部署方改 preset 把后端挪回宿主平面**：那是让用户改组成来适配插件，和"插件装上去就能用"相反；隔离本来就是为了让每个 preset 有自己的压缩策略。否决。
- **把"没有后端"记成已知不支持**：父代理管理子代理压缩是这个插件的核心承诺，不能只支持 headless。否决。

## Consequences

- desktop/web 里的 `role_dispatch({ compact: true })` 真的能压缩了：实测 `Woke child cdbda5fb… and compacted role "probe". Context 17k/500k (3%)`，紧接着的 `role_list` 数字逐字一致。
- headless 组成不受影响：没有 `agentPresets` 服务时回退到宿主 ctx，行为与之前相同。
- 冷子代理仍要先付一次唤醒（一次维护回合）才能找到后端；组成里彻底没有后端时，也会先唤醒再报错。错误文案写明组成事实与修法（在启动该角色的 preset 里挂 `@deepseek-ai/dsh-compaction-basic`），不再只说"装一个压缩插件"。
- `package.json` 多一个 devDependency `@deepseek-ai/dsh-agent-preset-registry`，只为类型合并；运行时仍然只有 `@deepseek-ai/dsh-session` 一个宿主 import。
- 真机证据：`.prove/functional/2026-11-27-desktop-profile.md`。
