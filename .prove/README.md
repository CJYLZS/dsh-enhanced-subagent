# .prove/ — 真机证据

这里放**衡量与对拍产物**，不是权威：权威是产生它的脚本、真机日志与 `.agents/notes/` 里的决定记录。改代码后要重跑并更新对应条目。

## functional/

- `2026-11-26-functional.md` —— 第一次独立功能验证报告（由 `role-test` 子代理产出）。覆盖 A–I 九个场景，其中 F（`role_compact`）FAIL，直接引出
  [压缩在 idle 边缘](../.agents/notes/implemented/architecture/2026-11-26-compaction-on-idle-edge.md) 与
  [下一次请求的估算](../.agents/notes/implemented/architecture/2026-11-26-next-request-measurement.md) 两次返工。
- `2026-11-26-acceptance.md` —— 主控在最终 HEAD 上做的复核：检查命令、从原始会话日志解码出的关键证据、以及接受/拒绝的判定依据。
- `2026-11-27-panel.md` —— Web profile 真机验证：右栏「角色」面板与会话头部 chip（加载、设置页冒烟、面板数字三方对拍、写操作、chip 有无，全 PASS）。发现两个缺陷：面板字段按 Enter 会写两次、`approachRatio` 的 DOM `value` 带 float32 残值。面板截图留在 `D:\dsh-verify\reports\`，不进仓库。

## 环境

验证在隔离 `DSH_HOME`（`D:\dsh-verify\home-roletest`）里进行，宿主 `0.2.2-rc.5`，模型经本机 magpie 网关。会话日志是 append-only 的 zstd 帧，解码脚本在 `D:\dsh-verify\tools\decode-session.mjs`（扫 `0xFD2FB528` 魔数逐帧解压）。

隔离的原因见 `AGENTS.md` 的「真机验证」一节：2026-10-31 一次未隔离的验证误删过 `~/.dsh` 的 sessions/storages。
