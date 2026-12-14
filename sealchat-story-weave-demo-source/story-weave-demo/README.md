# 叙事织网：SealChat 频道应用参考 demo

这是一个 Vue 3 + Vue Flow 2 + SealChat 后端的可构建参考工程，用来演示 TRPG 节点画板、叙事时钟与事件联动。场景为“玛甘比 · 雨庭的失控仪式”，情节是为本 demo 编写的示例。完整架构和后续开发步骤见 [TECHNICAL-PLAN.md](./TECHNICAL-PLAN.md)。

## 快速运行

推荐使用仓库建议的 Node 24.15.0 或兼容的 Node 24。本次实际验证使用 Node 24.24.0。解压源码包后执行：

```bash
cd story-weave-demo && npm ci && npm run dev
```

打开终端显示的开发台地址，默认是 `http://127.0.0.1:5180/`。这是 CLI 自带的多人宿主，本地体验不需要 SealChat 登录凭据。Alice 是 GM，Bob 是玩家，Carol 是观众；他们在同一测试频道中共享后端数据。录制时可使用开发台提供的单客户端弹出入口，避免三个窄窗把节点缩得太小。

应用必须由 SealChat 或 CLI 开发台嵌入，不能双击 `index.html` 代替宿主握手。开发台内存状态会在进程重启后复位；真实安装后的持久化由 SealChat 存储提供。本 demo 没有保存到浏览器 localStorage。

## 可以体验什么

GM 可以拖动节点标题栏整理画布，点击节点编辑名称和描述，直接调整时钟及资源。工具栏支持创建时钟、信息卡和资源节点，建立语义联动，批量推进，公开或隐藏节点，以及撤销最近一次自己的事务。玩家可以认领尚未完成的目标时钟，观众保持只读。GM 的“预览玩家”是排版预览，实际权限仍在后端控制。

仪式失控最初为 4/6，魔力泄漏为 3/6。把仪式增加两格，会在同一次后端事务中将泄漏增加至 5/6，并公开隐藏的“实验体苏醒”卡片。稳定法阵从 2/4 增加到 4/4，会同时暂停两个危机。用户看到的每个变化来自实际 RPC 和后端逻辑，没有前端假数据模式。

连线可以监听填满、进度增加或跨过阈值，再推进目标、公开目标或暂停目标。从时钟右侧锚点拖至另一个节点左侧锚点，会打开配置窗口；工具栏也提供同样的入口。基础版本拒绝有向逻辑循环，同一事务内每条规则最多执行一次。

## 一段约一分钟的录制流程

| 时间 | 操作 | 画面重点 |
| --- | --- | --- |
| 0–10 秒 | 打开 GM 与玩家视角，玩家认领“组织学生撤离”。 | 同一场景的权限差异与参与者同步。 |
| 10–25 秒 | GM 将“仪式失控”由 4/6 推到 6/6。 | 泄漏自动增加，隐藏卡片在玩家侧出现。 |
| 25–40 秒 | GM 将“稳定法阵”推进至 4/4。 | 两个危机同时暂停，玩家看到确认后的局势。 |
| 40–55 秒 | GM 创建一个新时钟，使用工具栏或锚点建立联动。 | 操作过程保持简单，条件用一句话配置。 |
| 55–65 秒 | 展示全景与撤销说明。 | 一次撤销可以回退整次联动，已公开信息仍保持公开。 |

需要重新录制时使用“复位示例”，确认后恢复预设。这个按钮替换当前 demo 场景，因此应在演示环境中使用。当前仅支持一层事务撤销；一位参与者的新操作会使旧的 GM 撤销失效，防止整板回滚覆盖他人的提交。

## 构建与测试

完整本地验证与打包可以用一行执行；并发测试依赖前面打包步骤生成的 `dist/frontend`：

```bash
npm run typecheck && npm run test:domain && npm test && npm run pack && npm run test:concurrency
```

只构建使用 `npm run build`；只打包使用 `npm run pack`。标准安装包输出为 `dist/pack/sealchat.story-weave.demo-0.1.0.zip`，包含 manifest、前端资源和后端 worker。源码 ZIP 与这个安装 ZIP 用途不同：前者用于开发，后者用于 SealChat 的频道应用导入。

| 检查 | 本次实际结果 |
| --- | --- |
| TypeScript，含 frontend/backend/shared | 通过。 |
| 已发布 CLI 0.1.4 的 `app test` | 36/36：31 条应用用例及 5 项框架检查。 |
| 所审查 main 提交构建的 CLI 的 `app test` | 36/36。 |
| 纯领域逻辑测试 | 11/11，覆盖权限投影、联动、去重、撤销和字节/规则预算。 |
| 真实 SDK/DevRuntime 并发测试 | 3/3，覆盖两人认领、同请求重试以及同版本编辑冲突。 |
| 静态 Dev Host 启动 | 已成功启动本地三客户端开发台。 |
| 浏览器视觉和点击验收 | 尚未完成：本地浏览器运行文件缺失、下载被环境限制，云端浏览器无法访问本地开发端口。 |
| 生产 SealChat 与真实 Goja | 未运行，也未远程部署。 |

这些结果验证了应用构建和 Node DevRuntime 的业务行为，不表示已经完成生产服务器验收。最终数值和测试摘要保存在 [VERIFICATION.json](./VERIFICATION.json)。

## 实测体积

本次最终前端 JavaScript 为 311,478 字节，gzip 后为 105,283 字节；CSS 为 27,428 字节，gzip 后为 6,254 字节。完整安装 ZIP 为 125,386 字节，已包含后端脚本和第三方许可文件。gzip 数字表示本地压缩结果，实际传输是否压缩取决于服务器配置，不能把它当作所有部署的固定网络开销。

安装包 SHA-256 为：

```text
a68afe85f27d4e4c9cdb2e45a925ce37dd661318ae0fbc451a4c25e084fd3162
```

## 工程入口

| 文件 | 职责 |
| --- | --- |
| `frontend/App.vue` | SDK 连接、快照刷新、命令提交、画布和属性窗口。 |
| `frontend/NarrativeNode.vue` | 时钟、资源和信息卡的 Vue 节点。 |
| `frontend/style.css` | 自适应画板、浮动控件、颜色和减少动态效果规则。 |
| `shared/types.ts` | 前后端共享的节点与命令协议。 |
| `backend/domain.ts` | 纯 ES2020 领域逻辑、权限投影、联动、去重及撤销。 |
| `backend/worker.ts` | 宿主身份校验、读取、CAS 提交和频道版本通知。 |
| `dev/scenario.json` | 本地身份、角色、频道与应用实例。 |
| `dev/test-cases.json` | CLI 声明式应用用例。 |
| `dev/domain.test.mjs` | 领域边界测试。 |
| `dev/concurrency.test.mjs` | 通过公开 CLI 入口创建真实 SDK 会话的并发验证。 |

前端只申请 `context.read`、`backend.call` 与 `events.subscribe`。后端申请 `permissions.read`、`storage.read`、`storage.write` 和 `events.publish`。不要给前端补上直接 storage 读写来“方便调试”，否则会破坏隐藏信息的访问边界。

RPC 包括 `board.get`、`board.node` 和 `board.command`。调用命令时由前端创建 requestId，后端根据真实用户去重；不要把前端提交的 userId 或 role 当作可信身份。下面的请求仅说明协议，正常使用通过界面完成：

```json
{
  "requestId": "one-user-action-001",
  "expectedVersion": 0,
  "command": { "type": "adjust", "nodeId": "ritual", "delta": 1 }
}
```

## 范围与版本注意事项

这是一个单画板、有界数据的参考实现，最多 24 个节点、48 条逻辑边，整个持久化文档含撤销和回执不得超过 48 KiB。请求去重保留最近 32 条记录，不能无限期保证旧请求不重放。当前没有节点或规则删除、暂停恢复、多级撤销与重做、图片上传、自由绘制、多场景、自动掷骰或跨应用调用；这些项目在技术方案中有明确的扩展顺序。

源码审查基线为 SealChat CLI 提交 `127a62e0057aa018592f9ca321e43b4202fef866`，但本 demo 的可复现运行依赖固定为 npm `@sealchat/cli@0.1.4`。main 新增的 interop、源码启动器和 release manifest 不能直接视为该 npm 版本已经提供的功能。本工程没有修改上游仓库、发布 GitHub 内容、发送频道消息或安装到任何实际世界。

demo 自身源码采用 MIT；打包中依赖的许可见 `public/THIRD_PARTY_NOTICES.txt`。技术方案所引用的框架源码和许可证仍以各项目为准。
