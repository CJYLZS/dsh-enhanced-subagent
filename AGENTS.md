# AGENTS.md — dsh-enhanced-subagent

本目录是 harness 仓库之外的外部 dsh 插件：harness 的 `.gitignore` 忽略 `lib/`，所以本目录**自己是一个 git 仓库**，构建产物 `lib/` 随仓库提交（安装时无需构建）。本文件只约束在 `lib/dsh-enhanced-subagent/` 里的工作；harness 仓库自身的规则不在此生效。

## 用户数据边界（硬约束）

- **默认禁写**：没有用户的直接授权，任何 agent 都不得删除、移动或修改用户级 `.dsh`（`%USERPROFILE%\.dsh`，即 `DSH_HOME` 未设置时宿主解析到的 home）。sessions、storages、设置文件、以及 desktop profile 全在禁区内，`Remove-Item` / `rm -rf` / `Move-Item` / 改名成"备份"这类**间接**清空同样禁止。只读诊断不用授权，删除、移动、覆盖必须由用户在本轮明确说同意。
- **唯一的读写例外是 `profiles/web`**：验证、临时配置、模板刷新都算它的正常用途。`profiles/desktop` 相反，**只读**——只有用户明确要求安装、更新或卸载插件时才可写，其余一律不碰（它由 Electron 独占，误写会直接影响用户正在用的应用）。
- **`--help` / `--version` 也会解析 home**：2026-11-27 一次验证就是漏设 `DSH_HOME` 跑了 `dsh --version`，宿主解析到真实 home 并重写了 `profiles/web` 的四个模板文件——没有删除，但确实是未授权的修改。所以任何 `dsh` 调用，包括只看帮助，都必须先确认 `DSH_HOME`。
- **授权不外溢**：用户要的是装插件、改设置、读会话这类具体动作，做完就停。不要顺手"清理残留""重建 home""修复配置"——宿主自己写 `~/.dsh` 是它的正常工作，agent 主动写不是。
- **这条是两次真实损失换来的**：2026-10-31 误删过 `~/.dsh` 的 sessions/storages；2026-11-27 整个 `~/.dsh` 被清空，对话历史全部不可恢复（回收站、卷影副本都没有，残骸只剩 `storages/session_projcache` 里的标题与截断提问）。凡会写文件的验证脚本，第一步先断言 `DSH_HOME` 落在 `D:\dsh-verify\` 之下，断言不过立即退出。

## 改动之后的最小集合

`pnpm run typecheck && pnpm test && pnpm run build`。最后一步在 `src/` 落地之后不能省：`lib/` 是提交进仓库的产物，不重新构建就会让仓库里的产物与源码不一致。

## 文档地图（一个事实只有一个家）

- **本文件**：常驻规则。每条 1–3 行，理由与实测链接到它自己的家，不在这里复述。
- **[`.agents/notes/`](.agents/notes/README.md)**：决策记录。为什么这么定、放弃了什么、代价与验证。
- **[`docs/DESIGN.zh.md`](docs/DESIGN.zh.md)**：当前设计——概念、数据模型、工具面、协议。决定随代码变，设计随事实变。
- **[`README.md`](README.md) / [`README.zh.md`](README.zh.md)**：给用户看的用法（安装、工具表、能力边界）。
- **`.prove/`**：真机探针与对拍产物，不是权威；权威是产生它的脚本与笔记。
- **不要再建单一大文件**：逐轮进度写进 git 历史，已落地的决定写成一篇笔记。

## 目标版本与依赖纪律

- 按 harness checkout **0.2.2** 线开发与实测；`package.json` 的 peer 只写地板（`>=0.2.2-rc.1`），不封顶；dev 依赖精确钉版本。
- **运行时只允许 import 两个 `@deepseek-ai/*` 包：`@deepseek-ai/dsh-session` 与 `@deepseek-ai/schemastery`**（前者为 `appendPluginRecord` / `pluginRecordOf`，后者为 `Config` schema）。要避免的是**带进程级模块状态**的第二份副本：`dsh-session` 的 plugin-record committer、`dsh-tools` 的调度 Symbol 都是首次调用才炸的静默故障。schemastery 没有这类状态——schema 是自包含的调用对象，跨副本靠 `Symbol.for('schemastery')` 与 `Symbol.for('cosmokit.volatile.write')` 互通，loader 只读它的 `dict`/`meta`/`~standard`。其余 `@deepseek-ai/*` 仍只做 **type-only import**，构建产物里不留宿主模块引用。
- **`Config` schema 只承担表单与逐字段范围**。设置外壳会用 `new Schema(JSON.parse(JSON.stringify(Config)))` 重建 schema，所以 schema 里**不放 `transform`、`.check()` 或任何引用模块级名字的可执行校验**——重建时它们只剩源码字符串。未知键、跨字段约束（`approachRatio > watchRatio`、`budgetRatio` 低于引擎阈值）仍在 `resolveConfig` 里 fail loud。
- **配置字段每次访问都读 loader 的 volatile 引用**：`resolveConfig` 返回 getter 包装而不是快照，所以设置页改一个值，下一次 `role_dispatch` 就用新值，调用点照旧写 `config.budgetRatio`。包装的每次读取都走同一份校验，让 `approachRatio <= watchRatio` 的实时编辑在下一次读取时 fail loud，而不是悄悄把档位顺序反过来。
- 插件加载时先确认 `appendPluginRecord` 可用；宿主版本不支持就带着版本号报错退出，**不静默降级**到"看起来能用但角色记不住"的状态。

## 界面纪律（客户端半边）

- **两个 id 不是同一个**：设置命名空间是 profile **entry id**（`enhanced-subagent`，`cordis.patch.yml` 的 `id`），客户端 bundle 的注册 id 与 `settings.section` 的 id 是**包名**（`dsh-enhanced-subagent`，`package.json` 的 `name`）。写错的表现是"页面不出现"，没有任何报错可读；常量只有一处（`src/client/ids.ts`），`test/client-ids.test.ts` 对着这两个来源收账。
- **客户端半边是第二个构建块，产物随仓库提交**：`lib/client.js` 是 loader 的 CJS factory（`window.__ModuleLoader__.load`），bundle id 由 `tsdown.config.ts` 从 `package.json` 读，绝不手抄。客户端代码只对 `@deepseek-ai/*` 做 type-only import；运行时只从平台模块表取模块（当前只有 `react` 与 `react/jsx-runtime`），其余一律内联。
- **样式只用 `--dsw-*` 语义 token 的内联样式**，`var()` 里不写兜底，不写字面色值；文案全部走 `ctx.locale.register`，两种语言同键。`test/client-style.test.ts` 双向盯住 token 名单。
- **设置页的字段表就是 schema 的 volatile 集合**：新增配置字段必须同时进 `FIELD_PLACEMENTS` 与 `FIELD_COPY`，`test/settings-layout.test.ts` 会对账变红；控件那侧由 `unreachableField(field: never)` 兜底。页面不渲染的字段（`provider`）也要登记在 `deployment` 组里，表才是全集。

## 生命周期纪律

- 每条 `ctx.tools.register(...)`、`ctx.tools.guard(...)`、`ctx.systemPrompt.section/context(...)` 返回的 disposer 都必须进 `ctx.effect`。注册表比插件 fiber 活得久，丢 disposer 的缺陷只在**第二次 `apply()`**（HMR、重载、`replace`）时现形。
- 守卫只能拒绝、不能放行，且作用于**模型发起的工具调用**；插件内部直接调 `ctx.subagents.*` 不经过守卫。改守卫前先确认它不会误伤 workflow / agent-teams 这类直接调服务的消费方。
- 角色与槽位是**父会话的状态**：绑定键是 `parentSessionId`，消息权威仍是 DSH 的精确邻接规则（只有直接父可以给直接可续子智能体发消息）。跨会话共享不在 v1 范围内。

## 模型可见表面的纪律

- 工具描述、工具结果、runtime-context 贡献都是模型可见内容：**prefix 稳定**，只有语义变化才追加新快照；不要把它们做成"每轮都变一个数字"。
- **每次派活都重复角色卡**（`Role: <id> — <description>` + persona）。子智能体自己的历史会被压缩，只写在第一条消息里的角色会丢。
- 预算通知**按状态分版**，不做无条件祈使：任务边界写进句子里（"task 结束再压"），越线才说后果（"下一次 role_dispatch 会被拒绝"）。
- 数字口径必须同源同词：自动通知、`role_list`、`role_dispatch` 的压缩报告里，token、窗口、budget、band 用同一套词，别在一处叫 `approaching`、另一处叫 `near limit`。
- 报的是**下一次请求的估算**，且**来源单一**：`sessionQuery.observeSession` 的 `contextPressure.projectedTokens`（live/prepared 通用），投影读不到才退回 `tokenMeter.measure().totalTokens`。
- 不要用 provider 上一次样本：压缩只改 surface，样本不会变小，按样本判 band 会把压完的角色永久锁在 `over`；两处来源不同则会出现“同一个动作两个数字”。

## 预算与压缩纪律

- **角色预算必须严格低于 compaction engine 的 `thresholdRatio`**（`compaction-basic` 默认 0.8，且在**每个步骤边界**自动触发；插件拦不住）。默认 `budgetRatio: 0.5`。调高预算等于把决定权还给引擎。
- 冷子智能体没有常驻 Agent：派活时会先唤醒它（`compact: true` 的那次派活），唤醒式压缩只在 child 的 `agent/status` **idle 事件处理器里同步**占住维护槽（宿主在同一边缘结算，抢输就立刻报 `not-resident`，不许退化成长等）；成本是"一次总结请求 + 一个确认回合"。压缩失败时**任务不发出**，不把参数当建议。
- **压缩后端按组成分层**：web/desktop 把 `compaction-basic` 关在宿主平面之外，每个 agent preset 用 `isolate: { compaction: true }` 各挂一份，所以 `ctx.get('compaction')` 在这两种组成里恒为 `undefined`（只有 headless 把后端留在宿主平面）。唯一通用入口是 preset 注册表的 `agentPresets.serviceFor(agent, 'compaction')`（按 mount 读隔离区服务），冷子智能体必须先唤醒拿到 Agent 才读得到。
- 维护唤醒的确认回合**不算结果**：压缩期间给角色打维护标记，settlement 只更新测量，不要递增结果序号，否则父代理会以为有新任务返回。
- 压缩会废掉子智能体自己的 prompt 前缀缓存，且是一次真实的模型请求：只允许发生在**任务批次之间**，不允许在任务中途。
- 父代理的需求是"每个结果之后都知道用量"：结果驱动的通知要带稳定锚点（结果序号），让快照去重能把"没变化"压掉、把"又返回了一次"留下来。

## 工具面纪律

- 工具少而必要；新能力优先做成**参数**，不轻易加工具名。当前只有五个：`role_create` / `role_list` / `role_dispatch` / `role_delete` / `subagent_once`。
- **压缩是派活的一个参数，不是独立工具**（`role_dispatch({ compact: true })`）。工具结果进模型历史是强制的（`ToolResult.content` 必填，`finalizeContent` 只能改写不能删除），所以"压缩完成通知"没法拦截；唯一能去掉它的办法是不开那次调用。面板走 HTTP 路由，不经过工具，所以动作层（`compactRole`）保留、工具入口去掉。
- 每个工具都要有上限并观察 `exec.signal`。`role_dispatch({ compact: true })` 的唤醒等待是唯一可能长时间阻塞的路径，必须自带超时与取消。
- **决策在动作里执行**：超预算由 `role_dispatch` 拒绝，不要只写在提示词里。提示词是建议，工具拒绝才是约束。
- 不接管官方 `subagent` 工具名，不做 schema 隐藏。官方工具由守卫按会话引导；`subagent_fork` 不动（它继承父上下文，角色给不了这个语义）。

## 存储纪律

- 角色与槽位只写进父会话的 **plugin record**（`plugin:` 前缀、`ignorable`、log-only）。不建工作区文件，不做跨进程协调。
- plugin record 是 append-only：删除是**墓碑记录**，读取路径折叠掉；永远不要去改或删历史事件。
- 删除角色**不删子会话**（那是 workspace/session 归档的事），默认也**不杀**在跑的子智能体；`stop: true` 才是显式杀。
- 父会话被压缩不影响名册：压缩只替换 surface 节点，plugin record 留在原始日志里。这条要在测试里钉住。

## 测试纪律

- `pnpm test` 就是 `node --test "test/**/*.test.ts"`：Node 24 原生剥离类型，**不要引入 tsx**；插件代码里不要用 `enum`、参数属性这类不可擦除语法。
- 在 DSH 沙箱里 `pnpm test` 会因为测试运行器给每个文件起子进程（管道 stdio）而 EPERM；先 `node --test --test-isolation=none "test/**/*.test.ts"` 跑同一批用例，**最终仍要跑一次真正的 `pnpm test`**（隔离不同，跨文件泄漏只有它能发现）。
- 纯决策（预算 band、墓碑折叠、角色卡拼装、路由拆分）必须能在 `node --test` 里覆盖；只有"宿主真的这样装配"（notice 真的进快照、守卫真的拒绝、压缩真的执行）才留给真机验证。

## 真机验证（Web profile，隔离在 `D:\dsh-verify\`）

- **迭代环**：改代码 → `typecheck && test && build` → 装进隔离 Web profile → 内置浏览器实测 → **通过之后才 commit 并 push**。没实测过的改动不推 `origin/main`：远端 HEAD 就是已验证版本，用户据此在 desktop 安装，所以远端不能脏。
- **启动形式**：第一个位置参数就是 profile 名（`dsh web` 启动的是名为 `web` 的 profile）。隔离验证写成 `dsh --profile <p> --no-open --port <port>`；`dsh web --profile <p>` 会报 `select a profile only once`。
- **新 profile 默认只有 `dsh-base`**：`dsh plugin --profile <p> add …` 初始化出来的 profile 没有 `@deepseek-ai/dsh-web-app`，照它启动会**静默卡住**（不打印 token、不监听端口、日志为空），看起来像插件装坏了。先用 `dsh --profile <p> --from-default-profile web` 重建，再复制 provider patch，最后 `plugin add`。
- **隔离 profile 必须自带 provider patch**：只复制凭据不够，模型目录会是空的、一条消息都发不出去。把 `~/.dsh/profiles/web/cordis.patch.yml` 只读复制进隔离 profile。
- **端口**：默认 3080 常被占（EACCES），本机 **31xx 整段**也被排除；用 11530 这类高位端口，起服务后先在日志里确认 token 行出现。
- **为什么必须隔离**：两次真实损失都出在这儿（见「用户数据边界」）。每次真机验证都用独立 `DSH_HOME`，物理上碰不到 `~/.dsh`；起服务前先断言 `$env:DSH_HOME` 落在 `D:\dsh-verify\` 之下。
- **desktop profile 只在交付前冒烟**：它由 Electron 独占，`dsh --profile desktop` 命令行起不了；装进去之后可以在应用内的会话里用插件管理器 `set_bundle(enabled: false → true)` 触发**在线重载**，改 `lib/` 不必重启应用（2026-11-27 实测）。功能验证仍优先隔离 Web profile。
- 服务是常驻进程：`run_in_background` 启动 + 把 stdout 重定向到文件再读；不要对启动它的 job 用 `wait: true`。
- token 只在父进程 stdout 里（内存值，不落盘）：**自己启动、自己读日志**，不要让用户转述。同一浏览器上下文里刷新不需要 token。
- 验证清单至少包含：角色在会话 A 建好后 `role_list` 可见、父代理收到结果后通知里的数字与 `role_list` 一致、越线后 `role_dispatch` 被拒且拒绝文案指向 `compact: true`、`role_dispatch({ compact: true })` 在冷子智能体上先压缩再交付（任务不能被摘要吞掉）、`role_delete` 后 `role_list` 不再列出、父会话压缩后名册仍在。

## 搜索

- 搜索一律用 `rg -n`，从**尽可能窄**的路径起步（先包、再子目录、再具体文件），不要从仓库根开始扫，也不要用 `find | xargs grep`。
- 不要为宽泛搜索委派子智能体：一条窄 `rg` 比一整个 Explore 子智能体便宜且更准。

## 决策记录

- 写之前先读 [`.agents/notes/README.md`](.agents/notes/README.md)；每篇新笔记都要做一次取代检查。
- 纯机械改动、局部文案调整不必开笔记；**决定仓库形状的取舍**必须留一篇。
