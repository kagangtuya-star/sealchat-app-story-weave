<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { Background, Controls, MarkerType, setupVueFlow, VueFlow, type Connection, type Edge, type Node, type NodeDragEvent, type NodeMouseEvent } from '@xyflow/vue'
import { SealChatEmbed, type ChannelEmbedClient } from '@sealchat/channel-app-sdk'
import NarrativeNode from './NarrativeNode.vue'
import type { BoardCommand, BoardSnapshot } from './view-types'
import type { NodeKind, Tone, RuleAction, RuleEvent } from '../shared/types'

type FlowNode = Node<{ node: BoardSnapshot['nodes'][number]; manage: boolean; interact: boolean; busy: boolean; userId: string; links: boolean }, 'narrative'>
const snapshot = shallowRef<BoardSnapshot | null>(null)
const nodes = shallowRef<FlowNode[]>([])
const edges = shallowRef<Edge[]>([])
const busy = ref(false)
const status = ref('连接主持台…')
const connected = ref(false)
const errorText = ref('')
const selectedId = ref('')
const preview = ref(false)
const showLinks = ref(true)
const help = ref(false)
const resetConfirm = ref(false)
const dialog = ref<'create' | 'connect' | 'advance' | ''>('')
const batch = ref<string[]>([])
const edit = reactive({title: '', description: ''})
const draft = reactive({ nodeType: 'clock' as NodeKind, title: '', description: '', segments: 6, tone: 'crisis' as Tone, hidden: false, x: 0, y: 0 })
const link = reactive({ source: '', target: '', event: 'complete' as RuleEvent, action: 'advance' as RuleAction, amount: 1, threshold: 3, label: '' })
let client: ChannelEmbedClient | null = null
let closed = false
let generation = 0
let refreshRunning = false
let refreshAgain = false
let dragging = false
let periodic: ReturnType<typeof setInterval> | undefined
let uncertain: { requestId: string; expectedVersion: number; command: BoardCommand } | null = null
const retryVisible = ref(false)
const offHandlers: (() => void)[] = []
const { fitView, screenToFlowPosition } = setupVueFlow<FlowNode>()
const canManage = computed(() => !!snapshot.value?.canManage && !preview.value && connected.value)
const selected = computed(() => snapshot.value?.nodes.find(n => n.id === selectedId.value))
const clocks = computed(() => snapshot.value?.nodes.filter(n => n.type === 'clock') ?? [])
const publicCount = computed(() => snapshot.value?.nodes.filter(n => !n.hidden).length ?? 0)
const completedCount = computed(() => clocks.value.filter(n => n.value >= n.segments && !n.hidden).length)
const selectedEdges = computed(() => snapshot.value?.edges.filter(e => e.source === selectedId.value || e.target === selectedId.value) ?? [])
const sourceCandidates = computed(() => snapshot.value?.nodes.filter(n => n.type !== 'note') ?? [])
const targetCandidates = computed(() => snapshot.value?.nodes.filter(n => n.id !== link.source && (link.action === 'reveal' || (link.action === 'pause' ? n.type === 'clock' : n.type !== 'note'))) ?? [])
watch([() => link.source, () => link.action], () => { if (!targetCandidates.value.some(n => n.id === link.target)) link.target = targetCandidates.value[0]?.id || '' })

function nameOf(id: string) { return snapshot.value?.nodes.find(n => n.id === id)?.title || '节点' }
function describeLink(edge: BoardSnapshot['edges'][number]) {
  if (!edge.event) return edge.label || '叙事关联'
  const event = edge.event === 'complete' ? '填满' : edge.event === 'advance' ? '推进' : `达到 ${edge.threshold}`
  const action = edge.action === 'reveal' ? '公开' : edge.action === 'pause' ? '暂停' : `推进 ${edge.amount ?? 1} 格`
  return `${nameOf(edge.source)}${event}时，${action}「${nameOf(edge.target)}」`
}
function shortLink(edge: BoardSnapshot['edges'][number]) {
  if (edge.label) return edge.label
  if (!edge.event) return '叙事关联'
  const when = edge.event === 'complete' ? '填满' : edge.event === 'advance' ? '推进' : `达到 ${edge.threshold}`
  const what = edge.action === 'reveal' ? '公开' : edge.action === 'pause' ? '暂停' : `+${edge.amount ?? 1}`
  return `${when} · ${what}`
}
function paint() {
  if (!snapshot.value) { nodes.value = []; edges.value = []; return }
  // Refresh can receive a newer authoritative snapshot during a gesture. Keep
  // the current local drag geometry until its single persisted command settles.
  if (dragging && canManage.value) return
  const b = snapshot.value
  const shown = b.nodes.filter(n => !preview.value || !n.hidden)
  const visibleIds = new Set(shown.map(n => n.id))
  nodes.value = shown.map(n => ({
    id: n.id, type: 'narrative', position: { x: n.x, y: n.y },
    dragHandle: '.node-drag-handle', draggable: canManage.value && !busy.value,
    selectable: true, selected: n.id === selectedId.value, deletable: false,
    data: { node: n, manage: canManage.value, interact: !!b.canInteract && !preview.value && connected.value, busy: busy.value || retryVisible.value, userId: b.userId, links: showLinks.value },
  }))
  edges.value = b.edges.filter(e => visibleIds.has(e.source) && visibleIds.has(e.target) && (!e.event || showLinks.value)).map(e => ({
    id: e.id, source: e.source, target: e.target, type: 'smoothstep',
    label: canManage.value ? shortLink(e) : undefined,
    animated: canManage.value && !!e.event,
    markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15, color: '#bb9d72' },
    style: { stroke: '#bb9d72', strokeWidth: 1.6, opacity: .7 },
    labelStyle: { fill: '#d9c7a4', fontSize: 11 },
    labelBgStyle: { fill: '#20262a', fillOpacity: .95 }, labelBgPadding: [9, 5], labelBgBorderRadius: 6,
    deletable: false,
  }))
}
watch([snapshot, busy, preview, showLinks, connected, selectedId, retryVisible], paint)
watch(selectedId, () => { edit.title = selected.value?.title || ''; edit.description = selected.value?.description || '' })
watch(preview, () => { selectedId.value = ''; nextTick(() => fitView({padding: .14, duration: 0})) })

function accept(next: BoardSnapshot, requestGeneration = generation) {
  if (closed || requestGeneration !== generation || (snapshot.value && next.version < snapshot.value.version)) return
  const first = !snapshot.value
  snapshot.value = next
  if (next.notificationPending) errorText.value = '局势已经保存，部分客户端尚未收到通知；画板会自动重新读取。'
  if (first) nextTick(() => fitView({ padding: .14, duration: 0 }))
}
async function refresh() {
  if (!client || !connected.value) return
  if (refreshRunning) { refreshAgain = true; return }
  refreshRunning = true
  const requestGeneration = generation
  try { accept(await client.backend.call<BoardSnapshot>('board.get', {}), requestGeneration) }
  catch (error: any) { if (requestGeneration === generation) errorText.value = error?.message || '同步失败，请重试。' }
  finally {
    refreshRunning = false
    if (refreshAgain) { refreshAgain = false; void refresh() }
  }
}
function showError(error: any) {
  const code = String(error?.code || '')
  errorText.value = /CONFLICT|REVISION/.test(code)
    ? '有人刚刚改变了局势，画板已刷新。请查看后重新操作。'
    : (error?.message || '操作未完成，请重试。')
}
async function execute(request: {requestId: string; expectedVersion: number; command: BoardCommand}) {
  if (!client || busy.value || !connected.value) return false
  busy.value = true
  errorText.value = ''
  const requestGeneration = generation
  try {
    accept(await client.backend.call<BoardSnapshot>('board.command', request), requestGeneration)
    uncertain = null
    retryVisible.value = false
    return true
  } catch (error: any) {
    if (requestGeneration !== generation || closed) return false
    showError(error)
    if (['TIMEOUT', 'SESSION_EXPIRED', 'WS_OFFLINE', 'CONNECTION_CLOSED', 'NETWORK_ERROR', 'INTERNAL_ERROR'].includes(error?.code)) {
      uncertain = request
      retryVisible.value = true
      errorText.value = '未收到确定回执，操作可能已生效。连接恢复后点击“核对并重试”，以相同操作编号确认结果。'
    } else { uncertain = null; retryVisible.value = false }
    await refresh()
    return false
  } finally { busy.value = false }
}
async function command(value: BoardCommand) {
  if (!snapshot.value || busy.value || retryVisible.value) return false
  return execute({requestId: crypto.randomUUID(), expectedVersion: snapshot.value.version, command: value})
}
function retry() { if (uncertain) void execute(uncertain) }
async function adjust(nodeId: string, delta: number) { await command({type: 'adjust', nodeId, delta}) }
async function claim(nodeId: string) { await command({type: 'claim', nodeId}) }
function selectNode({node}: NodeMouseEvent<FlowNode>) { selectedId.value = node.id }
function dragStart() { dragging = true }
function paneClick(event: MouseEvent) {
  selectedId.value = ''
  if (event.detail === 2) openCreate(event)
}
async function dragStop({node}: NodeDragEvent<FlowNode>) {
  try {
    if (canManage.value) await command({type: 'move', nodeId: node.id, x: Math.round(node.position.x), y: Math.round(node.position.y)})
  } finally { dragging = false; paint() }
}
function openCreate(event?: MouseEvent) {
  if (!canManage.value) return
  const point = event ? screenToFlowPosition({x: event.clientX, y: event.clientY}) : {x: 80 + (snapshot.value?.nodes.length ?? 0) * 30, y: 380}
  Object.assign(draft, {nodeType: 'clock', title: '', description: '', segments: 6, tone: 'crisis', hidden: false, x: Math.round(point.x), y: Math.round(point.y)})
  dialog.value = 'create'
}
async function createNode() {
  if (await command({type: 'create', ...draft})) dialog.value = ''
}
function openConnect(connection?: Connection) {
  if (!canManage.value) return
  if (connection && !sourceCandidates.value.some(n => n.id === connection.source)) { errorText.value = '请从时钟或资源节点的右侧圆点发起联动。'; return }
  link.source = connection?.source || (sourceCandidates.value.some(n => n.id === selectedId.value) ? selectedId.value : sourceCandidates.value[0]?.id) || ''
  link.target = connection?.target || snapshot.value?.nodes.find(n => n.id !== link.source)?.id || ''
  const target = snapshot.value?.nodes.find(n => n.id === link.target)
  link.event = 'complete'; link.action = target?.type === 'note' || target?.hidden ? 'reveal' : 'advance'; link.amount = 1; link.threshold = 3; link.label = ''
  dialog.value = 'connect'
}
async function connectNodes() { if (await command({type: 'connect', ...link})) dialog.value = '' }
function openAdvance() {
  batch.value = clocks.value.filter(n => n.tone === 'crisis' && !n.paused && n.value < n.segments).map(n => n.id)
  dialog.value = 'advance'
}
async function advance() { if (await command({type: 'advance', nodeIds: batch.value, delta: 1})) dialog.value = '' }
async function updateNode() {
  if (selected.value) await command({type: 'update', nodeId: selected.value.id, title: edit.title, description: edit.description})
}
function keydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName) || target?.isContentEditable) return
  if (event.key === 'Escape') { dialog.value = ''; selectedId.value = ''; help.value = false; resetConfirm.value = false }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && canManage.value && snapshot.value?.canUndo) {
    event.preventDefault(); void command({type: 'undo'})
  }
}
onMounted(async () => {
  window.addEventListener('keydown', keydown)
  try {
    client = await SealChatEmbed.connect()
    connected.value = true
    status.value = '实时连接'
    offHandlers.push(client.on('event:board.changed', () => { void refresh() }))
    await client.request('events.subscribe', {topic: 'board.changed'})
    offHandlers.push(client.context.onChanged(() => {
      generation++; snapshot.value = null; selectedId.value = ''; uncertain = null; retryVisible.value = false
      dragging = false; dialog.value = ''; resetConfirm.value = false; preview.value = false
      void refresh()
    }))
    offHandlers.push(client.connection.onChanged((value: any) => {
      connected.value = value?.state === 'connected'
      status.value = connected.value ? '实时连接' : '连接中断'
      if (connected.value) void refresh()
    }))
    offHandlers.push(client.onClosed(() => {
      generation++; connected.value = false; status.value = '会话已关闭'
      snapshot.value = null; selectedId.value = ''; dragging = false
      uncertain = null; retryVisible.value = false
      dialog.value = ''; resetConfirm.value = false; preview.value = false
      clearInterval(periodic)
    }))
    await refresh()
    periodic = setInterval(() => { void refresh() }, 15_000)
  } catch (error: any) {
    status.value = '需要 SealChat 宿主'
    errorText.value = `${error?.message || '连接失败'}。请用 npm run dev 打开三客户端开发环境。`
  }
})
onBeforeUnmount(() => {
  closed = true
  clearInterval(periodic)
  window.removeEventListener('keydown', keydown)
  offHandlers.forEach(off => off())
  client?.close()
})
</script>

<template>
  <main class="workspace" :class="{ 'preview-mode': preview }">
    <header class="topbar">
      <div class="brand"><span class="brand-mark" aria-hidden="true">W</span><div><p class="eyebrow">STORY WEAVE / 叙事织网</p><h1>{{ snapshot?.title || '学院危机 · 叙事主持台' }}</h1></div></div>
      <div class="header-tools">
        <span class="connection" :class="{ offline: !connected }"><i></i>{{ busy ? '正在同步' : status }}</span>
        <span v-if="snapshot" class="role-tag">{{ preview ? '公开视角预览' : snapshot.canManage ? 'GM 主持' : snapshot.canInteract ? '玩家' : '旁观' }}</span>
        <button class="icon-button" aria-label="使用说明" @click="help = !help">?</button>
      </div>
    </header>

    <section class="canvas-shell">
      <div class="scene-caption"><span class="tiny-line"></span><div><span>当前局势</span><strong>{{ publicCount }} 个公开节点 · {{ completedCount }} 项时钟填满</strong></div></div>
      <VueFlow v-model:nodes="nodes" v-model:edges="edges" :min-zoom=".25" :max-zoom="1.8" :fit-view-options="{padding: .14}" fit-view :delete-key-code="null" :multi-selection-key-code="null" :selection-key-code="null" :nodes-connectable="canManage && showLinks" :nodes-draggable="canManage && !busy && !retryVisible" :nodes-focusable="false" :zoom-on-double-click="false" @node-click="selectNode" @node-drag-start="dragStart" @node-drag-stop="dragStop" @connect="openConnect" @pane-click="paneClick">
        <Background color="#31444a" :gap="24" :size="1" />
        <Controls position="bottom-left" :show-interactive="false" />
        <template #node-narrative="props"><NarrativeNode v-bind="props" @adjust="adjust" @claim="claim" /></template>
      </VueFlow>
      <div v-if="!snapshot" class="connection-card"><span class="eyebrow">叙事主持台</span><h2>正在连接共享场景</h2><p>请从 SealChat 频道应用或 CLI 开发环境打开。</p><button @click="refresh">重新读取</button></div>

      <aside v-if="selected && !preview" class="inspector">
        <div class="inspector-title"><span>{{ canManage ? '编辑节点' : '节点详情' }}</span><button class="icon-button" aria-label="关闭节点详情" @click="selectedId = ''">×</button></div>
        <template v-if="canManage">
          <label>名称<input v-model="edit.title" maxlength="60" /></label>
          <label>场景描述<textarea v-model="edit.description" rows="3" maxlength="240"></textarea></label>
          <div class="inspector-actions"><button :disabled="busy || retryVisible" @click="updateNode">保存文字</button><button class="subtle" :disabled="busy || retryVisible" @click="command({type:'visibility', nodeId:selected.id, hidden:!selected.hidden})">{{ selected.hidden ? '公开给玩家' : '设为隐藏' }}</button></div>
          <div class="rule-list"><p class="eyebrow">关联联动</p><p v-for="edge in selectedEdges" :key="edge.id">{{ describeLink(edge) }}</p><p v-if="!selectedEdges.length" class="quiet">尚未关联其他节点。</p><button class="text-button" @click="openConnect()">添加联动</button></div>
        </template>
        <template v-else><h3>{{ selected.title }}</h3><p>{{ selected.description }}</p><p class="quiet">{{ selected.assignees.length }} 人正在参与</p></template>
      </aside>

      <nav v-if="snapshot" class="floating-toolbar" aria-label="画板工具">
        <template v-if="canManage">
          <button class="primary" :disabled="busy || retryVisible" @click="openCreate()"><span>＋</span> 添加节点</button>
          <button :disabled="busy || retryVisible" @click="openConnect()">建立联动</button>
          <button :disabled="busy || retryVisible" @click="openAdvance">推进局势</button>
          <span class="tool-divider"></span>
          <button :disabled="!snapshot.canUndo || busy || retryVisible" title="Ctrl / Cmd + Z" @click="command({type:'undo'})">撤销</button>
          <button :class="{active:showLinks}" @click="showLinks = !showLinks">连线</button>
        </template>
        <button v-if="snapshot.canManage" :class="{active:preview}" @click="preview = !preview">{{ preview ? '返回主持' : '预览玩家' }}</button>
        <button title="适应画布" @click="fitView({padding:.14, duration:0})">全景</button>
        <button v-if="canManage" class="reset-tool" :disabled="busy || retryVisible" @click="resetConfirm = true">复位示例</button>
      </nav>
      <div v-if="preview" class="preview-notice">只显示公开内容；真实玩家权限由后端核验。</div>
    </section>

    <footer class="statusbar"><span>{{ snapshot?.canManage && !preview ? snapshot.log[snapshot.log.length - 1]?.text || '点击卡片编辑；拖动卡片顶部调整布局；连线配置联动。' : '点击“我来处理”参与目标，局势由 GM 推进。' }}</span><span v-if="snapshot">v{{ snapshot.version }} · {{ snapshot.userId }}</span></footer>
    <div v-if="errorText" class="toast" role="alert"><span>{{ errorText }}</span><button v-if="retryVisible" :disabled="busy || !connected" @click="retry">核对并重试</button><button v-else class="icon-button" aria-label="关闭提示" @click="errorText = ''">×</button></div>

    <div v-if="dialog" class="dialog-scrim" @click.self="dialog = ''">
      <section class="dialog" role="dialog" aria-modal="true" :aria-label="dialog === 'create' ? '创建节点' : dialog === 'connect' ? '建立联动' : '批量推进'">
        <div class="dialog-head"><div><p class="eyebrow">{{ dialog === 'create' ? '引入新的局势' : dialog === 'connect' ? '让变化彼此关联' : '时间经过，局势变化' }}</p><h2>{{ dialog === 'create' ? '添加叙事节点' : dialog === 'connect' ? '建立一个联动' : '推进局势' }}</h2></div><button class="icon-button" aria-label="关闭窗口" @click="dialog = ''">×</button></div>
        <form v-if="dialog === 'create'" @submit.prevent="createNode">
          <label>节点类型<select v-model="draft.nodeType"><option value="clock">叙事时钟</option><option value="note">信息卡片</option><option value="resource">共享资源</option></select></label>
          <label>名称<input v-model="draft.title" maxlength="60" required autofocus placeholder="例如：增援抵达" /></label>
          <label>说明<textarea v-model="draft.description" rows="2" maxlength="240" placeholder="玩家能怎样影响这件事？"></textarea></label>
          <div class="form-row"><label>色彩语义<select v-model="draft.tone"><option value="crisis">危机 · 珊瑚红</option><option value="goal">目标 · 青绿色</option><option value="neutral">信息 · 暖金色</option></select></label><label v-if="draft.nodeType !== 'note'">{{ draft.nodeType === 'clock' ? '格数' : '资源上限' }}<select v-model.number="draft.segments"><option :value="4">4</option><option :value="6">6</option><option :value="8">8</option><option :value="12">12</option></select></label></div>
          <label class="check-label"><input v-model="draft.hidden" type="checkbox" /> 暂时仅 GM 可见</label>
          <button type="submit" class="primary full-width" :disabled="busy || retryVisible || !draft.title.trim()">创建节点</button>
        </form>
        <form v-else-if="dialog === 'connect'" @submit.prevent="connectNodes">
          <label>当这个节点<select v-model="link.source"><option v-for="node in sourceCandidates" :key="node.id" :value="node.id">{{ node.title }}</option></select></label>
          <div class="form-row"><label>发生<select v-model="link.event"><option value="complete">时钟填满</option><option value="advance">进度增加</option><option value="threshold">达到阈值</option></select></label><label v-if="link.event === 'threshold'">阈值<input v-model.number="link.threshold" type="number" min="1" max="12" /></label></div>
          <label>作用于<select v-model="link.target"><option v-for="node in targetCandidates" :key="node.id" :value="node.id">{{ node.title }}</option></select></label>
          <div class="form-row"><label>执行<select v-model="link.action"><option value="advance">推进进度</option><option value="reveal">公开节点</option><option value="pause">暂停时钟</option></select></label><label v-if="link.action === 'advance'">格数<input v-model.number="link.amount" type="number" min="1" max="4" /></label></div>
          <label>连线短标签<input v-model="link.label" maxlength="40" placeholder="可选，例如：封印破裂" /></label>
          <p class="hint">触发由后端统一执行。此 demo 阻止形成循环的逻辑连线。</p>
          <button type="submit" class="primary full-width" :disabled="busy || retryVisible || !link.source || !link.target || link.source === link.target">保存联动</button>
        </form>
        <form v-else @submit.prevent="advance">
          <p class="hint">选中的时钟各增加一格，相关联动一并结算，并可整次撤销。</p>
          <label v-for="clock in clocks" :key="clock.id" class="batch-item"><input v-model="batch" type="checkbox" :value="clock.id" :disabled="clock.paused || clock.value >= clock.segments" /><span>{{ clock.title }}<small>{{ clock.hidden ? '仅 GM' : '公开' }}{{ clock.paused ? ' · 已暂停' : '' }}</small></span><strong>{{ clock.value }} / {{ clock.segments }}</strong></label>
          <button type="submit" class="primary full-width" :disabled="busy || retryVisible || !batch.length">推进所选时钟</button>
        </form>
      </section>
    </div>

    <div v-if="help || resetConfirm" class="dialog-scrim" @click.self="help = false; resetConfirm = false">
      <section class="dialog help-dialog" role="dialog" aria-modal="true" :aria-label="resetConfirm ? '复位示例确认' : '使用说明'">
        <template v-if="resetConfirm"><h2>恢复学院危机示例？</h2><p>当前场景会替换为预设节点。复位也作为一次可撤销操作。</p><div class="dialog-actions"><button @click="resetConfirm = false">保留当前场景</button><button class="primary" :disabled="busy" @click="command({type:'reset'}).then(ok => {if(ok) resetConfirm = false})">恢复预设</button></div></template>
        <template v-else><p class="eyebrow">一分钟上手</p><h2>把精力留给故事</h2><p>拖动卡片顶部整理布局，点击卡片修改描述。时钟的加减按钮直接推进局势；从右侧圆点拖到另一节点左侧圆点即可设置联动。</p><p>“推进局势”同时推进多个时钟，“撤销”回退自己的上一项操作及其联动结果。公开过的内容不会因撤销重新变成秘密；其他玩家操作后，需要基于最新局势继续主持。</p><p>隐藏节点只在 GM 视角出现。玩家点击“我来处理”认领目标，旁观者只读。此参考示例暂未实现画笔、媒体上传、多场景和自动掷骰。</p><button class="primary full-width" @click="help = false">开始主持</button></template>
      </section>
    </div>
  </main>
</template>
