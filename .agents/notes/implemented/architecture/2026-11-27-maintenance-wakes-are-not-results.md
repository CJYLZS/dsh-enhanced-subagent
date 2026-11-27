# Agent Note: 维护唤醒的确认回合不算结果

Status: implemented

## Problem

`role_dispatch({ compact: true })` 为了拿到一个活着的 Agent，会给冷子代理发一条维护消息。子代理回一句"acknowledged"就 idle，这个 idle 边缘和"任务跑完"是同一个事件，结果监听器把它当成一次结果：

```
Role probe returned (result #2). Context 17k/500k (3%).
```

但这次对话派过 1 次活。"result #2"会让父代理以为又有任务返回了，进而去读一个不存在的结论；压缩之后紧接着出现的这条通知尤其容易误判成"压缩把结果丢了、又跑了一遍"。

## Decision

运行时给角色加维护标记（计数，可嵌套）：

- `role_dispatch({ compact: true })` 冷路径在发维护消息之前 `beginMaintenance(roleId)`，整段（订阅 → 唤醒 → 压缩）用 `finally` 收尾 `endMaintenance`。
- `agent/status` 的 idle 监听器在标记存在时**只更新测量**，不调用 `noteResult`。
- 标记是进程内的（和 `pending` / `results` 一样），不进日志：重载后计数归零本来就是既有语义。

## Alternatives considered

- **不区分，压缩前后都报结果**：就是问题的现状，会让父代理追一个并不存在的结果。否决。
- **只在 `pending === 0` 时跳过结果**：看起来能覆盖维护回合，但 `pending` 是进程内计数，重载后归零；那时一个真实结果也会被当成维护回合丢掉。否决。
- **让子代理用固定标记词回复，父侧按文本识别**：模型可见文本不受控，改一个字就失效。否决。
- **干脆不发通知**：等价于本决定，但少了显式的标记，后续再加"压缩后报告"之类形态时会重新踩坑。否决。

## Consequences

- 结果序号只统计派活：实测同一角色只在派活后出现 `result #1`，随后两次 `resume` 压缩都没有再递增。
- 维护回合仍然更新用量：压缩后的 `role_dispatch({ compact: true })` 与 `role_list` 报同一组数字（`17k/500k (3%)`）。
- 官方 `subagent` manager 自己仍会给维护回合发一条完成通知（`Background subagent … finished … "acknowledged"`）。那属于 manager 的 activation 生命周期，插件侧无法抑制，是已知噪音，不影响结果计数。
- 嵌套标记已平衡（两个 wake 并存不会少减一次）；`forget(roleId)` 连同标记一起丢弃。
