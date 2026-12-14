# Story Weave：SealChat 交互式叙事画板技术与开发方案

本方案针对“行动策划、危机与叙事时钟、通用节点联动”的频道应用，优先满足 GM 临场易用、多人状态一致和可录制演示视频三个目标。源码核查日期为 2026 年 12 月 14 日，基线为 `kagangtuya-star/sealchat-cli` 的 `127a62e0057aa018592f9ca321e43b4202fef866`。本文中的框架结论来自该提交；产品行为和开发顺序属于本项目的设计建议。

## 1. 选型结论与版本基线

采用 Vue 3、TypeScript、Vue Flow 2 和 SealChat 自带的频道应用后端。Vue Flow 负责节点、连线和视口交互；应用自行定义叙事模型与联动规则；SealChat 的 Goja Worker 统一处理权限、命令、存储和状态通知。第一版不需要独立 Node 服务、WebSocket 服务、CRDT 或额外数据库。

| 层次 | 本方案选择 | 作用与边界 |
| --- | --- | --- |
| 前端 | Vue 3 + TypeScript | 节点使用 Vue SFC，时钟使用 SVG，交互样式使用 CSS。 |
| 节点画布 | `@xyflow/vue` 2.1.0 | 缩放、平移、拖动、自定义节点及连接锚点；不承担业务权限与规则执行。 |
| 构建与打包 | `@sealchat/cli` | 使用 CLI 内置 Vite、Vue 插件和 SDK alias，输出规范应用 ZIP。 |
| 权威业务逻辑 | ES2020 的纯 TypeScript 模块 + Goja Worker | 在后端执行命令和全部联动，前端只提交意图。 |
| 持久化 | 后端 `sealchat.storage` + `ifRevision` | 单文档 CAS 作为基础版本的事务边界。 |
| 同步 | `events.publishChannel` + 过滤后的 RPC 快照 | 广播版本变化，接收端按权限重新读取。 |
| 高频预览，后续加入 | `client.realtime.send` | 光标、拖动过程、指示器；允许丢帧，最终状态通过 RPC 提交。 |
| 自由绘制，后续加入 | `perfect-freehand`，接入时重新核验版本 | 与节点使用同一世界坐标系；笔迹体积和存储另行预算。 |
| 动画 | CSS / Web Animations API | 根据已确认状态播放，不把动画完成当作业务成功。 |

Vue Flow 官方当前包名为 `@xyflow/vue`，其节点是 Vue 组件。[官方首页](https://vueflow.dev/)与[自定义节点文档](https://vueflow.dev/learn/customization/custom-nodes)可用于后续实现。参考 demo 锁定 Vue 与 `@vue/reactivity` 为 3.5.27，以满足 Vue Flow 的 peer 要求，并通过 npm overrides 统一 CLI 与应用使用的版本；具体依赖以随附锁文件为准。

需要区分源码版本和 npm 发布版本。本次查询到 npm `@sealchat/cli@latest` 为 `0.1.4`，其 `gitHead` 是 `110892a93679d0fced364b08a0798f95f6f5b8e9`。所审查的 main 比它多 10 个提交，新增跨应用互操作、多应用工作区、本地源码启动器和发布清单等能力。[提交比较](https://github.com/kagangtuya-star/sealchat-cli/compare/110892a93679d0fced364b08a0798f95f6f5b8e9...127a62e0057aa018592f9ca321e43b4202fef866)说明了这个差异。参考 demo 固定使用 0.1.4 已有的 RPC、权限、存储和事件接口；本文涉及新增能力时单独注明，不假定执行 `npx @sealchat/cli@latest` 就具有 main 的全部功能。仓库 package.json 中的 0.1.0 也不能直接当作发布进度，发布任务会按标签设置版本。

## 2. 产品范围与 GM 的操作方式

产品是一块能推进局势的共享画板。行动计划、救援、研究、社交和阵营发展使用相同对象，通过预设组合产生不同玩法。时钟默认表示叙事进度，不等于真实时间倒计时，也不强制采用回合制。

正式首版建议提供时钟、信息卡、资源三个基础节点，图片作为后续节点类型；角色头像先表现为目标的参与者，避免立即重做完整角色卡。普通连线只表达关系，逻辑连线带触发条件与动作，两类连线应有独立字段。不能因为两张卡片“互相怀疑”就将其当成可执行规则。

GM 在同一画布中准备和主持。创建节点只要求名称，时钟提供 4、6、8 格快捷选项；输入完成即可放下。选中节点时显示加减进度、公开或隐藏、编辑与更多操作。拖出连接后出现一句话配置，例如“当仪式填满，使魔力泄漏增加 2 格”，确认后才建立规则。规则设置不需要暴露通用数据类型、程序变量或代码编辑器。

“主持”和“编排”是同一个画布的显示密度选项。主持时隐藏连接锚点与大部分逻辑标签，保留 GM 所需的进度和隐藏内容提示；编排时展开规则连线和属性浮层。GM 的玩家视角预览只用于检查排版，不能替代后端数据过滤。玩家自己的视口、选中状态、侧栏开合属于本地界面状态，不要每次缩放都写入共享画板。以后增加“跟随 GM 镜头”时应允许玩家退出跟随。

节点操作应同时有鼠标、触摸和可聚焦按钮入口，右键、双击和快捷键只是加速方式。拖动从标题栏开始，输入框、进度按钮和连接手柄各有明确命中区域，避免 GM 点一次加号却移动了整张卡片。移动端使用底部属性面板；较窄的工作台区域允许折叠辅助信息。动画只影响呈现，支持系统的减少动态效果偏好。

## 3. 框架已经提供的能力

| 事实 | 源码依据 | 本项目的使用方式 |
| --- | --- | --- |
| CLI 内置 Vite 与 Vue SFC 插件，build 设置 `configFile: false`。 | [build.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/app-tools/src/build.ts#L103-L120) | 直接编写 `.vue`；不要以为自建 vite.config.ts 会被默认 CLI 读取。 |
| SDK 自动 alias，资源 base 为 `./`，Vue 指向 CLI 解析到的 runtime。 | [vitePlugin.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/app-tools/src/vitePlugin.ts#L25-L55) | 使用 `@sealchat/channel-app-sdk`；Vue 本身仍进入应用产物。 |
| 当前内置共享依赖只有指定版本的 Three.js。 | [manifest.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/sdk/src/manifest.ts#L112-L123) | 不假定宿主为应用提供 Vue 或节点库。 |
| Worker 编译成 ES2020 IIFE，禁止 Node 内置模块。 | [build.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/app-tools/src/build.ts#L63-L99) | 后端不使用 Buffer、TextEncoder、浏览器 API 或 Node 服务依赖。 |
| 身份和权限由执行上下文提供。 | [backend.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/sdk/src/backend.ts#L20-L53) | 后端申请 `permissions.read`，每次写入自行检查 GM 或玩家权限。 |
| 普通存储是应用 namespace，提供逐 key revision。 | [storage.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/dev-runtime/src/storage.ts#L1-L11) | 完整画板只放后端存储，前端不申请直接读写。 |
| 事件有实例、当前频道、当前频道指定用户三种发送方式。 | [backend.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/sdk/src/backend.ts#L85-L100) | 频道实例优先 `publishChannel`，消息只包含无秘密的刷新提示。 |
| realtime SDK 按 topic/key 合帧，约 50 ms 节流。 | [frontend.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/sdk/src/frontend.ts#L276-L320) | 可用于拖动预览；不能替代最终可靠提交。 |
| state 是频道公开状态，patch 不等于持久化。 | [collaboration.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/dev-runtime/src/collaboration.ts)、[state.watch](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/sdk/src/frontend.ts#L324-L365) | 不放 GM 秘密；若用于小型公开状态，另行安排 flush。 |
| Dev Host 可运行多个隔离 iframe，测试可以直接调用应用 RPC。 | [testRunner.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/app-tools/src/testRunner.ts#L40-L55)、[ClientPane.vue](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/dev-host/src/ClientPane.vue) | 先在本地验证 GM、PL、观众的差异与同步，再到真实频道验收。 |

iframe 没有 `allow-same-origin`，不能把主站 DOM、cookie 或 localStorage 当作应用后门。资源应使用相对路径或 `client.assets.url()`。当前 Dev Host 的 `allow-modals` 与技能文档说法不一致，因此不把“浏览器弹窗一定禁止”作为确定结论；应用直接使用自己的对话框，正式服以实际 CSP 为准。

## 4. 状态、权限与同步架构

```mermaid
flowchart TD
  GM["GM 画板"] --> API["RPC 命令入口"]
  PL["玩家画板"] --> API
  API --> AUTH["身份与输入校验"]
  AUTH --> ENGINE["纯领域逻辑与联动队列"]
  ENGINE --> STORE["后端私有存储：单文档 CAS"]
  STORE --> EVENT["频道版本通知"]
  EVENT --> GM
  EVENT --> PL
  GM --> READ["按权限读取快照"]
  PL --> READ
  STORE --> READ
```

每个频道安装一个 channel scope 实例，先承载一张活动画板。这样世界内的不同团或频道天然分开。以后需要共享阵营态势时再引入 world scope，并明确哪些状态跨频道共享、哪些内容属于当前频道。不能把“世界共用 storage”与“只给当前频道广播”混合后，默认其他频道会立即同步。

### 4.1 数据模型

业务模型应独立于 Vue Flow。节点保存稳定 ID、类型、位置、标题、描述、可见性、数值与参与者；界面 adapter 再生成 Vue Flow 的 Node 对象。Vue Flow 内部的选中状态、测量尺寸和渲染缓存不进入业务快照。正式版可把布局、内容和运行状态分成子对象，以便做权限投影和后续迁移。

建议正式模型包含 `schemaVersion`、画板 `version`、节点、叙事连线、规则、最近事务、命令回执及 GM 日志。规则独立保存 `sourceNodeId/event/condition/actions/enabled`，一条规则可以在画布上投影成一条逻辑边；一对节点允许多条不同规则。参考 demo 为控制范围，将单动作规则直接保存在边数据内，接口位于 `shared/types.ts`。生产化时只改业务与 adapter，不必重写节点组件。

### 4.2 角色与隐藏信息

框架没有替应用定义“GM”业务角色。基础版本将 `ctx.executionUser.canManageWorld === true` 或 `canManageChannel === true` 视为 GM。后端未获批 `permissions.read` 时字段可能不存在，必须拒绝管理操作。玩家任务认领使用真实用户 ID，并要求 `canSendMessage === true`；观众只能读取可见内容。角色委派可后续加入，但授权本身仍只能由现有管理员维护。

前端不声明 `storage.read` 或 `storage.write`，从而无法绕过业务 API 读取完整 namespace。`board.get` 在后端裁剪隐藏节点、指向隐藏节点的边、规则参数、GM 日志和撤销记录。错误回复也不应泄露隐藏标题；隐藏节点和不存在的节点对普通玩家表现一致。所有写入入口都重新检查权限，按钮隐藏仅是界面行为。

权限变更、切换频道或会话失效时，应立即清空旧的管理员快照，再重新连接或读取。刷新请求还要带本地会话代数；旧会话的异步响应不能覆盖新权限的视图。对已经展示给人的信息，软件只能限制今后的访问，不能承诺撤销后让玩家忘记。

### 4.3 命令与幂等

前端提交意图，例如 `adjust`、`move`、`connect`、`visibility`、`advance` 和 `claim`，不提交任意整板覆盖或可信角色字段。命令包含 `requestId` 和可选 `expectedVersion`。未知结果后的重试沿用相同 requestId 和相同命令；相同 requestId 换参数会被拒绝。

后端加载文档，校验身份和参数，检查去重回执，在内存副本中执行整次联动，最后调用 `storage.set(..., {ifRevision})`。写入冲突时重新读取；如果客户端显式指定的 expectedVersion 已过时，返回冲突让它重新确认意图，避免悄悄覆盖别人操作。CAS 成功后才发通知。去重回执与业务状态写在同一个文档内，避免状态已提交而去重记录未提交。

基础 demo 保留最近 32 条请求回执，这是有界重试保护，不是永久 exactly-once 承诺。正式版可按会话与保留时长设计回执清理。广播失败不能被当作存储失败；调用方可以重试原 requestId 重新通知，其他客户端通过重新读取恢复。

### 4.4 事件、预览与断线

基础版本广播 `board.changed` 和 `{version}`，客户端通过 `board.get` 取自己的投影。不要广播完整 GM 快照再在玩家页面隐藏。连续通知可以合并成一次正在进行的刷新，响应只接受不低于当前版本的数据。首次订阅、重连、重新聚焦以及权限变化都需要重新读取，不能依赖“事件永远不丢”。

高频拖动可以后续使用 realtime：本地画布持续流畅移动，后端检查可见性和编辑权后向允许的用户发送临时位置，松手用命令保存最终坐标。GM 私有节点预览只能发管理员。realtime 允许丢帧，不应承载加减资源、完成任务或揭露秘密等不可丢失操作。

广播仅携带版本号仍会让在线成员观察到“有更新发生”的时间与次数。基础设计保护秘密内容，不承诺隐藏全部活动时序。如果战役需要连暗中准备动作的存在都保密，应增加独立 publicRevision，并且只有公开投影改变时才通知普通玩家。

## 5. 联动与撤销的执行语义

首版支持“进度增加”“首次跨过指定阈值”“从未完成变成完成”三个事件，以及增加或减少目标进度、公开目标、暂停目标三个动作。后续再补资源不足、玩家选择、GM 手动触发、节点完成和显式恢复等事件与动作。

“填满”必须是边沿事件：从 5/6 变为 6/6 才触发，6/6 再点加号不触发。回退到 5/6 后再次升到 6/6 是否重触发需要明确：参考 demo 会重新触发；正式版可以提供“仅本场景一次”的规则选项。达到阈值同样按跨越判断，不能每次读取状态都触发。

一次命令的所有后继动作使用同一个队列在后端内存中执行。同一事务内每条规则最多触发一次，同时限制总触发步数；超限时整个事务不提交。参考 demo 还禁止形成有向循环，以便行为容易解释。正式版若允许循环叙事关系，也必须仅对逻辑规则图做循环检查，而不能限制普通人物关系线。

批量推进首先确定本次选中的时钟及增量，然后一次性运行规则。正式版最好让 GM 看到“会推进哪些时钟、可能触发哪些已知后果”的轻量预览，但确认前不写入。冲突后应基于新状态重新预览。暂停的时钟停止接受推进；恢复是显式操作，不应通过一次减号暗中重启。

参考 demo 只保留最近一次可撤销 GM 事务，并要求撤销者是该事务作者；后续玩家认领或另一位 GM 操作会使旧撤销失效，以免恢复整板时抹掉别人的结果。撤销产生新版本，不能倒退 revision。已经公开的节点保持公开，数值与布局可以回退。重新布置演示场景属于明确的 reset，不应被解释成消除玩家已有知识。

正式版增加多步历史时，应保存命令及受影响字段的前后值，检查这些字段是否被后来操作修改，再决定可否补偿。不能把任意旧快照无条件覆盖当前画板。发送频道消息、音效播放和外部应用写入属于外部效果，应在提交成功后执行，并单独定义重试和补偿；不把它们承诺为同一数据库事务。基础 demo 不发送频道聊天消息。

## 6. 容量与性能设计

源码中的限制与本项目自行设置的目标必须分开。

| 项目 | 框架默认限制或语义 | 基础 demo / 开发建议 |
| --- | --- | --- |
| 单个 storage value | 64 KiB | demo 总文档上限 48 KiB，含一次撤销、回执与日志。 |
| storage namespace | 2 MiB、256 文档，key 最多 128 字符 | 第一版使用一个有界活动画板，超限给明确提示。 |
| 普通事件 payload | 16 KiB | 只发版本提示。 |
| state | 频道公开，适配层约 12,000 字节的保守预算 | 不作为整个私有画板的容器。 |
| Worker | ES2020，源码 5 MiB；默认 slice 800 ms、初始化 2 s、调用 30 s | 使用小型领域逻辑，限制节点和联动步数。 |
| 安装 ZIP | 32 MiB；解包 256 MiB；文件数 4096 | 框架没有 250–300 KB 总包硬限制，另记录自己的实际包体。 |

限制来源为 [storage.ts](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/dev-runtime/src/storage.ts)、[后端预算](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/dev-runtime/src/backend.ts#L87-L89)、[打包约束](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/app-tools/src/pack.ts#L9-L14)。部署到自定义服务器前需同步实际预算。

DevStorage 的本地预算检查使用字符串 length，不能等同于中文 UTF-8 字节数。demo 领域逻辑自行计算 UTF-8 字节，避免本地模拟通过而生产存储超限。图片、音频、长篇手记不进入画板 JSON；图片使用附件上传后保存 URL/attachmentId。所有资产 URL 都有可见性边界，猜不到 URL 不能替代授权。

画板超过单文档预算后，先增加分场景和按需加载，再考虑分片。分片时普通 storage 不提供跨 key 事务，建议采用不可变快照块加 CAS 提交指针：先完整写入新版本块，最后原子更新索引；读取者只接受索引引用的完整版本。并发失败产生的孤儿块需清理，旧快照与重试也要计入 2 MiB/256 文档预算。不能简单按每个节点拆 key 后继续声称整次联动原子化。

性能验收要分别记录前端 JS/CSS 原始体积、gzip 后体积、完整应用 ZIP、运行内存与交互表现。安装依赖的 node_modules 大小不代表客户端加载量。先用约 30 个富节点和 60 条边验证常见场景，再根据真实使用扩展；不要为了尚不存在的千节点场景加入大型布局或渲染框架。GM 的一次事务只渲染一次确认快照，拖动预览不触发持久化洪水。

## 7. 工程组织与开发顺序

参考工程的主要入口是 `frontend/App.vue`、`frontend/NarrativeNode.vue`、`shared/types.ts`、`backend/domain.ts` 和 `backend/worker.ts`。`domain.ts` 保持无宿主依赖的纯逻辑；worker 只处理可信上下文、读取、CAS 与通知；Vue 页面只做呈现和命令提交。`dev/scenario.json` 定义本地身份与频道，`dev/test-cases.json` 验证真实 SDK 调用路径。

正式版建议按以下可验收增量推进，先确保每一阶段能在真实频道独立使用。

| 阶段 | 交付内容 | 退出条件 |
| --- | --- | --- |
| 基础闭环 | Vue Flow、三类节点、RPC、GM/PL 投影、单文档 CAS | 玩家刷新后仍取得正确内容；越权与直接 storage 读取失败。 |
| 主持体验 | 快速创建、拖动、文本编辑、隐藏公开、原位进度、批量推进 | GM 不进入复杂设置页即可即兴建立一场危机。 |
| 规则可靠性 | 语义连线、边沿触发、防循环、有限撤销、可读日志 | 多人和重复请求不会多推进；整次联动可以正确补偿。 |
| 演示与生产验收 | 自适应布局、动画、真实 iframe、真服角色与重连 | 实际 GM/PL 双视角录制一次完整场景，确认权限和素材加载。 |
| 使用扩展 | 删除与恢复、普通关系线、图片/笔迹、分组、模板、导入导出 | 迁移版本明确，恢复不覆盖别人的新提交。 |
| 平台整合 | 角色卡、显式消息动作、同世界跨应用资源与任务 | 新能力与服务器版本匹配，权限和补偿规则完成验收。 |

基础 demo 并不宣称完成所有阶段。它用有界场景验证架构，暂不提供多画板、任意节点编程、多步历史、自由绘制、拖动光标直播、真实时间计时或跨应用写入。后续需求应在这些边界上扩展，避免把第一版变成通用低代码平台。

## 8. 与其他频道应用联动

当前 main 已有正式 `interop` imports/exports、`client.apps`、后端 `sealchat.apps` 与 `sealchat.interop`，所以以后可以让背包、角色和画板通过明确的方法协作。例如 GM 确认修复法阵时，调用背包应用的资源扣除方法，然后在画板记录结果。接口应优先导出 `objective.claim`、`clock.advance` 等窄命令，不直接共享包含秘密的存储前缀。

互操作必须在同一世界、双向声明并获批准；多个实例需要用户明确绑定，遇到 `APP_AMBIGUOUS` 不能自行选第一个。跨应用写入使用同一 requestId 重试，共享 storage 写入要求 CAS。后端跨应用调用需要前台真实用户上下文，委托调用不能继续转调第三个应用；后台收到互操作事件没有用户上下文。因此不能承诺任意后台节点链都可以无限跨应用执行。

这些能力依据 [互操作类型](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/sdk/src/types.ts#L145-L170)、[后端调用边界](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/sdk/src/backend.ts#L115-L147)和[运行时校验](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/packages/dev-runtime/src/interop.ts)。它们属于所审查 main 的能力，参考 demo 固定的 npm 0.1.4 不使用这些 API。

## 9. 验证、发布与录制

自动化首先验证行为边界：PL 读不到隐藏节点和规则参数，观众不能认领，伪造角色字段无效，前端无法直接读写私有 storage；接着验证完成联动、阈值揭露、同请求去重、旧版本冲突、循环拒绝和撤销。浏览器验证必须在 Dev Host 的真实隔离 iframe 中进行，包含 GM 与 PL 同时打开、按钮操作、连线、拖动、窄屏布局及重连。纯组件渲染成功不能代替这些测试。

本地 DevRuntime 使用 Node 适配器，不等于已经在生产 Goja 上运行。正式发布前用目标 SealChat 的 Goja checker 或真实测试世界验证，尤其关注权限字段、后端 ES2020 兼容、iframe CSP 和服务器限制。测试只覆盖已声明功能；实际结果与限制见本工程 README 及验证记录。

安装源码包后，在项目目录执行单行命令即可运行验证与开发台：

```bash
npm ci && npm run typecheck && npm test && npm run dev
```

在第二个终端打包使用：

```bash
npm run pack
```

本地开发不需要登录生产世界。远程部署应在测试通过、目标 world/channel 明确并获授权后执行；示例命令只表达部署步骤，不作为已执行的事实：

```bash
npx --no-install sealchat app test . --json && npx --no-install sealchat app deploy . --world WORLD_ID --channel CHANNEL_ID --scope channel --update --approve-requested --mount-workbench --json
```

当前 main 支持 `app init-release` 和 `app release-manifest`，可以生成 GitHub Releases 发布清单和更新入口。采用它之前先切到已包含这些功能的 CLI 版本或已构建的本地源码，不在固定 0.1.4 上照搬命令。源码开发的完整流程参见仓库 [README](https://github.com/kagangtuya-star/sealchat-cli/blob/127a62e0057aa018592f9ca321e43b4202fef866/README.md)。

演示场景采用“玛甘比雨庭的失控仪式”，内容是为 demo 编写的虚构场景。先展示玩家看不到封印下的节点，玩家认领撤离任务，GM 推进仪式两格使其填满，后端一次性增加泄漏并揭露实验体。随后推进修复时钟，两个危机同时暂停。最后展示 GM 拖动与创建一个节点、用一句话建立联动，并解释撤销如何保留已公开的信息。建议将主持操作和玩家结果交替剪辑，让观众能看清每个变化由谁触发。

录制前重新布置场景，使用 Dev Host 的单客户端窗口放大 GM 和 PL 视图。所有事件都来自实际按钮和后端执行，不依赖预制视频或假的状态动画。若要宣传“已在 SealChat 正式频道运行”，必须在真实服务器完成同一条流程后再使用这个表述。
