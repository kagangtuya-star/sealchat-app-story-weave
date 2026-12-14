# Story Weave · 叙事织网执行总表

本目录把[原始技术方案](../sealchat-story-weave-technical-plan.md)与现代化重构方案整合为一条执行路线。[正式工程](../README.md)已在应用根目录运行。下表是执行状态的唯一记录，阶段文档里的复选框是工作清单。

| 顺序 | 阶段 | 开始条件 | 可验收结果 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | [P1 工作台与五套主题](P1-workspace.md) | 阅读基线 | 三种原有节点可在五套主题下真实主持 | 通过 |
| 2 | [P2 画板编辑与历史](P2-board.md) | P1 通过 | 能编辑、整理、恢复一块调查板 | 阻塞（公开图片本地通过，目标服授权及直链待验） |
| 3 | [P3 叙事与联动引擎](P3-engine.md) | P2 通过 | 能预演并一次结算多个叙事后果 | 通过（本地） |
| 4 | [P4 权限与实时协作](P4-collaboration.md) | P3 通过 | 多席位安全共享、协作与重连 | 通过（本地） |
| 5 | [P5 场景、模板与存档](P5-scenes.md) | P4 通过 | 完成备团、切幕、归档和迁移 | 通过（本地） |
| 6 | [P6 平台整合与交付](P6-delivery.md) | P5 通过 | 联动、性能、安装包及目标环境验收 | 阻塞（本地已打包，平台授权、对端与目标服待验） |

## 每次执行

1. 重新读取[工作区指引](../../../AGENTS.md)、总表、当前阶段文档和上一阶段交接记录。检查实际源码、已有改动与可用工具，不把文档中的目标当作已实现能力。
2. 从首个未通过阶段继续；若用户限定单阶段，只执行该阶段。状态依次为「未开始 / 待执行」「进行中」「通过」，存在未解决的必验项时标为「阻塞」并记录原因。不能跳过失败项进入下一阶段。
3. 先复现基线行为，按清单实现，逐项验证。发现后续能力依赖宿主权限或新依赖时先核对，记录阻塞与可独立完成部分。不得自行安装依赖、改动依赖清单或锁文件、远程写入或发布。
4. 完成后更新本表、对应清单和下方交接记录。已通过阶段的场景成为后续回归项。未实际执行的验证写「未验证」，不得用已有 Demo 的历史结果代替。

## 工程与数据约定

- 以[源码工程](../sealchat-story-weave-demo-source/story-weave-demo/README.md)为参考基线，保留原始源码和 `sealchat.story-weave.demo-0.1.0/`，不手改打包文件。正式工程目标根目录为 `apps/sealchat-story-weave/`。P1 记录实际入口、应用 ID 和构建方式；不同应用实例不假定共享存储。
- 前端负责画布、视图和提交意图；纯领域模块负责校验、规则及投影；Worker 从可信上下文取得身份，负责存储、版本检查与通知。保持频道作用域。前端不申请直接读写私有存储。
- 从 P1 起保证 GM、玩家、观众隔离。写操作使用 `requestId`、版本检查与 CAS，未知结果用原请求重试。先提交后通知，广播不含秘密。P4 扩展授权，不能把基础安全推迟到 P4。
- P2 引入可迁移文档和容量控制，P3 扩展规则，P4 扩展权限，P5 增加场景索引。每次结构变化均保留旧格式样例、升级测试与失败恢复路径。业务数据不存画布库内部状态、镜头或临时选区。
- 界面不放说明性小字、操作教程、开发提示或空白填充文案。真实剧情、简短字段名、数值、权限标志、风险确认和错误恢复入口必须可读。所有主题共用行为与权限。

## 共用验证

- 按工作区指引先检查 CLI 版本和实际源码路径。命令从 `sealchat-workspace/` 执行，正式工程就位后使用 `npm run sealchat -- app test apps/sealchat-story-weave --json`；交互验收使用 `npm run sealchat -- app dev apps/sealchat-story-weave --port 5180`。实际端口、测试脚本和版本记入交接。
- 先跑受影响的领域或组件测试，再跑类型检查、应用测试和有关并发测试。参考工程并发测试依赖已构建产物。缺依赖时记录缺项与手动命令，不通过隐式下载补齐。
- 在真实 Dev Host iframe 中使用 GM、玩家、观众三个身份。至少覆盖 1440×900、768×800、390×844 和 320px 宽工作台，按 iframe 内容区测量。核对长中文标题、触摸、键盘、焦点返回、减少动态和静音；涉及共享变化必须查看接收端。
- 固定回归样例：玩家认领「组织学生撤离」；GM 将「仪式失控」从 4/6 推到 6/6，「魔力泄漏」从 3/6 到 5/6，「实验体苏醒」首次公开；「稳定法阵」从 2/4 到 4/4 后两个危机暂停。另从揭露后立即撤销，数值回退但已公开信息仍可见。

## 阶段交接记录

每阶段完成或受阻时追加一条，保留既有记录。下一阶段从这里定位实际交付物。

```text
阶段 / 日期 / 状态：
实际入口、变更范围、数据版本：
验证命令、环境、结果及证据路径：
未验证项、阻塞原因、恢复条件：
下一步及必须保留的回归场景：
```

### P1 · 2026-12-13 · 通过

正式入口为 [App.vue](../frontend/App.vue) 和 [worker.ts](../backend/worker.ts)，频道实例 ID 见 [scenario.json](../dev/scenario.json)，应用 ID 为 `sealchat.story-weave.demo`。沿用 Demo 的创建、改名、移动、加减、联动、批量推进、显隐、认领、撤销和重置命令。新实例空板启动，学院示例需 GM 确认载入。五套主题从右上角切换。未安装 @xyflow/vue，沿用 Vue 原生画布适配层。

重建 [dev/workspace.mjs](../dev/workspace.mjs)，端口 24567。三席位完成认领、仪式填满、泄漏联动、秘密揭露、撤销保留公开事实、重做、修复暂停、断开禁写及重连恢复。五套主题在 1440×900、768×800、390×844、320×844 的 iframe 验证，含 60 字标题、触摸、键盘与属性焦点恢复。[10 张原有截图](evidence/P1/)未覆盖。

### P2 · 2026-12-13 · 阻塞

- 已核对 [model.ts](../backend/model.ts)、[example.ts](../backend/example.ts) 和 [useCanvas.ts](../frontend/canvas/useCanvas.ts) 拆分。修复从隐藏组复制或重新分组时成员意外公开、重做隐藏无效、非进度目标建联选错对象和信号主题关系线混淆。批量推进排除锁定项。
- schemaVersion 2 沿用旧键。迁移样例来自原始 Demo 领域模块，比较 GM、玩家投影并恢复上次事务。带事件的边映射成单动作规则，其余映射成关系。画板 100 KiB、文档 384 KiB、单块约 48 KiB、最多 10 块，命名空间按 2 MiB / 256 项预检。历史最多 40 笔，超过 160 KiB 裁剪较早记录，至少保留最后一笔。分块缺失时拒绝继续写入，测试另行读回保留的上一代。未实现自动灾备恢复。
- [README 验证命令](../README.md#本地验证)已运行。领域 18/18，类型检查及构建通过，SealChat app test 37/37，并发 5/5。真实 SDK 验证领域 `HISTORY_CONFLICT` 转成 `REVISION_CONFLICT`，消息为「相关字段已被修改，无法整次恢复」，第二位 GM 的 X=500 不被覆盖。
- [dev/investigation.mjs](../dev/investigation.mjs) 在 24641 通过。覆盖三人有向环、便签、分组、移动、复制、删除恢复、两档缩放对齐和画擦、五主题 320px 编辑、小地图与重载。领域样例 30 人物、60 关系含历史与回执为 49,400 UTF-8 字节，90 条命令单次约 55 ms。浏览器另以 30 个对象和 60 条关系测得 16 步拖动至 SDK 读回坐标约 324 ms，包含模拟指针与通信时间。
- 本轮 Linux Node 24.21.0，注册表最新和已有 npx 缓存均为 CLI 0.1.4。工作区默认源码路径失效，相邻 `sealchat/tools/sealchat-cli` 缺 esbuild，未复验 127a62e。使用缓存 CLI 的 `sealchat app test . --json`、Vue 3.5.47、相邻 UI 的 vue-tsc 2.1.8 / TypeScript 5.2.2（临时路径映射）、playwright-core 与系统 Chrome 154。未按锁文件安装依赖，未验证目标服 Goja。
- 下一步仅在明确授权后核对 `attachments.upload` 和素材访问控制，再做上传、裁剪、复制、恢复及三席位重读。未授权期间保留 Worker 拒绝与前端隐藏入口。P3 未开始。

### P3 · 2026-12-13 · 通过（本地）

- 按用户指定单独执行 P3。保留 P2 的附件授权阻塞，不改变权限、不进入 P4。正式工程继续使用原应用 ID 和存储键。新增 [联动引擎](../backend/engine.ts)、[规则编辑器](../frontend/components/RuleEditor.vue)、[节点操作](../frontend/components/NarrativeControls.vue) 和 GM 预演。schemaVersion 3 兼容 v1/v2。事件、动作、计时限制见 [P3](P3-engine.md)。
- 运行 [README](../README.md#本地验证) 对应命令。领域 26/26，含 [P3 事务测试](../dev/engine.test.mjs)。vue-tsc 和源码 CLI 构建通过，app test 37/37。[SDK 并发测试](../dev/concurrency.test.mjs) 7/7，覆盖双 GM 预演冲突、同时投票、并发唤醒同一轮只扣一次资源。无可靠离线调度，下一次后端交互补结算。
- [workspace.mjs](../dev/workspace.mjs) 在 24567 通过三席位学院样例、五主题和四档尺寸回归，另验证多动作扣费与公开、预演前接收端不可见、确认和撤销、320px 玩家投票、认领任务与倒数显示。[investigation.mjs](../dev/investigation.mjs) 在 24641 通过，30 节点 60 关系的 16 步拖动读回约 321 ms。浏览器测试前需显式 app build。
- Node 24.21.0，注册表最新 0.1.4。工作区默认路径失效，临时设置 `SEALCHAT_CLI_PATH=/home/xingchen/code/sealchat/tools/sealchat-cli`，启动器报 `local 0.1.0 no-git`。源码 CLI 和应用临时链接已有 npm 缓存依赖，Vue 3.5.47，相邻 UI 的 vue-tsc，静态 DevRuntime 使用缓存 CLI 0.1.4、playwright-core 和系统 Chrome。未安装依赖、未更改锁文件，未验证目标服 Goja 或发布。
- P4 需保留 GM 预演隔离、投票身份和截止、暂停剩余量、版本冲突后二次确认、整笔回滚与撤销保留公开事实。P2 附件仍需单独核验授权。

### P4 · 2026-12-13 · 通过（本地）

- 继续正式工程，应用 ID 和存储键不变。schemaVersion 4 兼容 v1–v3。新增[共用投影](../shared/projection.ts)、[成员授权](../frontend/components/Access.vue)、[协作事件](../frontend/session/useSignals.ts)。Worker 以真实执行身份校验名单、组、移动、推进和全板公开绘制。锁定不妨碍撤权。命令附用户及实例范围，重连复核身份和授权，预览只读。
- [本地验证](../README.md#本地验证)领域 29/29，vue-tsc、源码 CLI 构建、app test 37/37、SDK 并发 8/8、[Worker 故障测试](../dev/worker.test.mjs) 1/1。存储失败不通知，通知失败保留提交，原请求可复核。覆盖并发认领、版本竞争、重复请求、缺权限、错用户和错频道绑定。旧观众测试调整为只看参与人数。
- [workspace.mjs](../dev/workspace.mjs) 在 24567 通过四席位测试。alice 给 bob 展示私密卡并授予移动，dave 和 carol 的 RPC、事件、画布与小地图隔离。验证 GM 指定成员预览、私密拖动静默、属性打开时撤权并释放延迟快照、丢弃公开拖动帧后坐标一致、跟随退出恢复镜头、键盘与触摸、断线重连、五主题四档尺寸和 P3 回归。[investigation.mjs](../dev/investigation.mjs) 在 24641 通过，30 节点 60 关系的 16 步拖动读回约 521 ms。
- Node 24.21.0。注册表最新版 0.1.4，`SEALCHAT_CLI_PATH=/home/xingchen/code/sealchat/tools/sealchat-cli` 报 `local 0.1.0 no-git`，无法核对提交。沿用 P3 的临时缓存依赖链接、相邻 UI 的 vue-tsc、缓存 CLI 0.1.4 静态 DevRuntime、playwright-core 与系统 Chrome。没有安装、远程写入或发布。
- manifest 未新增权限。SDK 有 publishTo，但用户 ID 不保证接收时仍有阅读权。公开临时信号走校验后的频道事件，私密对象不发预览。频道可见在线 ID 和版本时序。未验证目标服 Goja、跨真实账号切换和附件直链。P2 附件授权仍阻塞，上传禁用。P5 未开始，切幕及导入导出需复用投影、撤权和会话隔离。

### P5 · 2026-12-14 · 通过（本地）

- 从 P4 正式工程继续。入口为[场景面板](../frontend/components/Scenes.vue)、[场景事务](../backend/scenes.ts)、[存档与模板](../backend/portable.ts)和[存储](../backend/storage.ts)。原应用 ID、频道作用域和权限不变。使用方法、六套模板、导出范围与恢复步骤见[应用说明](../README.md#场景与存档)。
- 旧 v1–v4 单板沿用旧读路径。首次场景写入保留原板为 main，校验新块后 CAS 切换 v5 目录，场景块沿用 v4。目录版本全频道共享，另一幕写入也可能要求重新确认。场景写入回执保留 32 条。完整 JSON 为 story-weave v1 单幕备份，不含历史、日志、回执或外部资源。命名快照默认恢复为副本，替换时在同次 CAS 中保留替换前快照。
- [迁移与故障样例](../dev/scenes.test.mjs)用[学院原板](../backend/example.ts)编码 v4。原板、一个快照、一个自存模板、六个内置实例和一份导入副本共 11 个存储项，19,998 UTF-8 字节。验证损坏、未知版本、引用、循环、附件、超限和分块写中断。存档容量不足保留原数据。P6 仍需真实实例升级样例。
- Node 24.21.0，注册表最新 0.1.4，相邻源码 `SEALCHAT_CLI_PATH=/home/xingchen/code/sealchat/tools/sealchat-cli` 为 local 0.1.0 no-git，无法核对提交。临时链接现有缓存依赖，相邻 UI 的 vue-tsc 通过，源码 CLI app build、app test 37/37 通过。领域 32/32，[SDK 并发](../dev/concurrency.test.mjs) 9/9，Worker 故障 1/1。未安装依赖或改动 manifest、锁文件。
- 缓存 CLI 0.1.4 静态 DevRuntime、playwright-core 和系统 Chrome。[场景浏览器测试](../dev/scenes.mjs) 24658 通过，覆盖六套模板、备团隔离、取消草稿、三席位切幕、延迟旧响应、320px JSON 与 PNG、下载 PNG 和完整备份导入。[workspace](../dev/workspace.mjs) 24567 四席位、五主题及四档尺寸通过。[investigation](../dev/investigation.mjs) 24641 通过，30 节点、60 关系的 16 步拖动至 RPC 读回约 669 ms。
- P2 仍缺附件授权，图片迁移明确拒绝。未验证目标服 Goja、真实账户、目标 iframe 下载权限和实际安装升级。P6 未开始，本轮无远程写入、打包发布或部署。

### P6 · 2026-12-14 · 阻塞

- 继续 P5 正式工程，沿用频道实例、应用 ID、版本与 v4/v5 读写格式。新增[本席角色](../frontend/components/Character.vue)、[频道预览](../frontend/components/Announcement.vue)、[发送记录](../backend/announcement.ts)和静音回归。权限未扩大，当前包隐藏角色、附件、发送及跨应用入口。无远程写入或发布。
- [验证报告、兼容性与恢复](P6-delivery.md#本地验收记录)。源码 CLI 构建、类型检查、应用 37/37、Node 46/46、Goja MemoryHost 三项预期、四套浏览器脚本通过。仪式揭露证据见 [GM](evidence/P6/gm.png) 和 [玩家](evidence/P6/player.png)。
- [本地 ZIP](../dist/pack/sealchat.story-weave.demo-0.1.0.zip) 共 92,660 字节，SHA-256 为 `46aff2166b0b824c783a858b113faf475b7cdd04886d4eb27016dee119bfee3f`。保留此包前先另存，重建可能清空 dist。与原 Demo 同 ID 同版本，未验证覆盖升级。
- 六阶段中 P1、P3、P4、P5 已通过各自本地验收。P2 剩附件授权与回归。P6 八项中本地回归性能、打包核验两项完成，余六项有部分实现或待目标环境验收。下一步核对目标世界与频道、批准范围、双向接口和真实旧实例样例，再验证拒绝、超时、撤权和升级恢复。

### P2 与 P6 · 2026-12-14 · 本机复验

- [复验与限制](P6-delivery.md#本机复验)。本机旧 dist 不含 P6 发送处理器，已从正式源码重建。类型检查、Node 51/51、CLI 37/37、Goja、五套浏览器脚本、ZIP 检查和隔离安装及旧 Demo 升级通过。
- [当前 ZIP](../dist/pack/sealchat.story-weave.demo-0.1.0.zip) 94,933 字节，SHA-256 `61dbbb90787c3823e8679b39bdfd12b3a52088fc1cad0a8de5b58b328d76f3a7`。上方旧摘要只对应历史构建。未变更权限、ID、版本或锁文件。
- 仍阻塞：正式授权、真实角色和频道、真实对端与幂等协议、目标服容量及 CSP、真实多账号同步、升级及恢复。没有部署或发布。
