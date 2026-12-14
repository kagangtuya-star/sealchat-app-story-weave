import type { BoardCommand, BoardCommandRequest, BoardContent, BoardSnapshot, NarrativeEdge, NarrativeNode, NodeKind, Tone } from '../shared/types.ts'

/** Pure ES2020 domain code; no browser, Node or Goja host APIs. */
export interface Actor { id: string; canManage: boolean; canInteract: boolean }
interface Receipt { actor: string; id: string; fingerprint: string; version: number }
interface History { actor: string; board: BoardContent; nextId: number; log: BoardDocument['log'] }
export interface BoardDocument {
  schemaVersion: 1
  version: number
  nextId: number
  board: BoardContent
  previous: History | null
  receipts: Receipt[]
  log: Array<{ text: string; version: number }>
}

export const STORAGE_KEY = 'story-weave.board.v1'
export const MAX_DOCUMENT_BYTES = 48 * 1024
export const MAX_NODES = 24
export const MAX_EDGES = 48
export const MAX_RECEIPTS = 32
const MAX_EFFECTS = 32

export function fail(code: string, message: string): never {
  const error = new Error(message) as Error & { code: string }
  error.code = code
  throw error
}

export function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T }

export function utf8Bytes(value: string): number {
  let bytes = 0
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x80) bytes++
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length && value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) { bytes += 4; i++ }
    else bytes += 3
  }
  return bytes
}

function node(id: string, type: NodeKind, title: string, x: number, y: number, value: number, segments: number, tone: Tone, description: string, hidden = false): NarrativeNode {
  return { id, type, title, x, y, value, segments, tone, hidden, description, assignees: [], paused: false }
}

export function initialDocument(): BoardDocument {
  return {
    schemaVersion: 1, version: 0, nextId: 7, previous: null, receipts: [], log: [],
    board: {
      title: '玛甘比 · 雨庭的失控仪式',
      nodes: [
        node('ritual', 'clock', '仪式失控', 0, 0, 4, 6, 'crisis', '每次局势推进增加一格；填满后魔力泄漏增加两格。'),
        node('leak', 'clock', '魔力泄漏', 400, 0, 3, 6, 'crisis', '达到五格时，封印下的秘密将向所有人揭露。'),
        node('sealed', 'note', '封印破裂 · 实验体苏醒', 800, 0, 0, 4, 'crisis', '一团披着雨幕的魔法生命脱离封印，正在寻找自己的名字。', true),
        node('evacuation', 'clock', '组织学生撤离', 0, 330, 1, 4, 'goal', '玩家可以认领协助。所有人安全之后，GM 将时钟推进至完成。'),
        node('repair', 'clock', '稳定法阵', 400, 330, 2, 4, 'goal', '修复完成后，同时暂停仪式失控与魔力泄漏。'),
        node('supplies', 'resource', '应急物资', 800, 330, 3, 6, 'neutral', '由 GM 按叙事裁定消耗；目前剩余三份。'),
      ],
      edges: [
        { id: 'rule-1', source: 'ritual', target: 'leak', label: '填满时 · 泄漏 +2', event: 'complete', action: 'advance', amount: 2 },
        { id: 'rule-2', source: 'leak', target: 'sealed', label: '达到 5 格 · 公开秘密', event: 'threshold', threshold: 5, action: 'reveal' },
        { id: 'rule-3', source: 'repair', target: 'ritual', label: '修复完成 · 暂停危机', event: 'complete', action: 'pause' },
        { id: 'rule-4', source: 'repair', target: 'leak', label: '修复完成 · 暂停泄漏', event: 'complete', action: 'pause' },
      ],
    },
  }
}

export function snapshot(doc: BoardDocument, actor: Actor): BoardSnapshot {
  const nodes = doc.board.nodes.filter(n => actor.canManage || !n.hidden).map(n => clone(n))
  const visible = new Set(nodes.map(n => n.id))
  const edges = doc.board.edges.filter(e => visible.has(e.source) && visible.has(e.target)).map(e => actor.canManage
    ? clone(e)
    : { id: e.id, source: e.source, target: e.target, label: '关联' })
  return {
    version: doc.version, title: doc.board.title, nodes, edges, userId: actor.id,
    canManage: actor.canManage, canInteract: actor.canInteract,
    canUndo: actor.canManage && doc.previous !== null && doc.previous.actor === actor.id,
    log: actor.canManage ? clone(doc.log) : [],
  }
}

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('INVALID_PARAMS', '需要对象参数。')
  return input as Record<string, unknown>
}
function text(input: unknown, max: number, fallback?: string): string {
  if (input === undefined && fallback !== undefined) return fallback
  if (typeof input !== 'string' || input.length > max) fail('INVALID_PARAMS', `文本不得超过 ${max} 个字符。`)
  return input as string
}
function integer(input: unknown, min: number, max: number, fallback?: number): number {
  if (input === undefined && fallback !== undefined) return fallback
  if (!Number.isSafeInteger(input) || (input as number) < min || (input as number) > max) fail('INVALID_PARAMS', `数值应为 ${min} 至 ${max} 的整数。`)
  return input as number
}
function boolean(input: unknown, fallback?: boolean): boolean {
  if (input === undefined && fallback !== undefined) return fallback
  if (typeof input !== 'boolean') fail('INVALID_PARAMS', '需要布尔值。')
  return input as boolean
}
function id(input: unknown): string {
  const value = text(input, 80)
  if (!/^[A-Za-z0-9._:-]+$/.test(value)) fail('INVALID_PARAMS', 'ID 格式无效。')
  return value
}
function choice<T extends string>(input: unknown, choices: readonly T[], fallback?: T): T {
  if (input === undefined && fallback !== undefined) return fallback
  if (!choices.includes(input as T)) fail('INVALID_PARAMS', '选项不受支持。')
  return input as T
}

/** Normalize whitelisted fields before comparing request fingerprints. */
export function normalizeRequest(raw: unknown): BoardCommandRequest {
  const input = record(raw)
  const requestId = id(input.requestId)
  const expectedVersion = input.expectedVersion === undefined ? undefined : integer(input.expectedVersion, 0, Number.MAX_SAFE_INTEGER)
  const cmd = record(input.command)
  let command: BoardCommand
  switch (cmd.type) {
    case 'adjust': command = { type: 'adjust', nodeId: id(cmd.nodeId), delta: integer(cmd.delta, -12, 12) }; break
    case 'move': {
      if (typeof cmd.x !== 'number' || typeof cmd.y !== 'number' || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) fail('INVALID_PARAMS', '坐标必须是有限数值。')
      command = { type: 'move', nodeId: id(cmd.nodeId), x: integer(Math.round(cmd.x as number), -10000, 10000), y: integer(Math.round(cmd.y as number), -10000, 10000) }; break
    }
    case 'create': command = { type: 'create', nodeType: choice<NodeKind>(cmd.nodeType, ['clock', 'note', 'resource']), title: text(cmd.title, 64), segments: integer(cmd.segments, 1, 12, 6), tone: choice<Tone>(cmd.tone, ['crisis', 'goal', 'neutral'], 'neutral'), hidden: boolean(cmd.hidden, false), x: integer(cmd.x, -10000, 10000, 0), y: integer(cmd.y, -10000, 10000, 0), description: text(cmd.description, 240, '') }; break
    case 'update': command = { type: 'update', nodeId: id(cmd.nodeId), ...(cmd.title === undefined ? {} : { title: text(cmd.title, 64) }), ...(cmd.description === undefined ? {} : { description: text(cmd.description, 240) }) }; break
    case 'visibility': command = { type: 'visibility', nodeId: id(cmd.nodeId), hidden: boolean(cmd.hidden) }; break
    case 'connect': command = { type: 'connect', source: id(cmd.source), target: id(cmd.target), event: choice(cmd.event, ['complete', 'advance', 'threshold']), action: choice(cmd.action, ['advance', 'reveal', 'pause']), ...(cmd.threshold === undefined ? {} : { threshold: integer(cmd.threshold, 1, 12) }), amount: integer(cmd.amount, -12, 12, 1), label: text(cmd.label, 64, '') }; break
    case 'advance': {
      if (!Array.isArray(cmd.nodeIds) || cmd.nodeIds.length === 0 || cmd.nodeIds.length > MAX_NODES) fail('INVALID_PARAMS', '请选择要推进的时钟。')
      const nodeIds = (cmd.nodeIds as unknown[]).map(id)
      if (new Set(nodeIds).size !== nodeIds.length) fail('INVALID_PARAMS', '批量操作不能重复包含同一节点。')
      command = { type: 'advance', nodeIds, delta: integer(cmd.delta, -12, 12, 1) }; break
    }
    case 'claim': command = { type: 'claim', nodeId: id(cmd.nodeId) }; break
    case 'undo': command = { type: 'undo' }; break
    case 'reset': command = { type: 'reset' }; break
    default: return fail('INVALID_PARAMS', '操作不受支持。')
  }
  return { requestId, expectedVersion, command }
}

function findNode(doc: BoardDocument, nodeId: string): NarrativeNode {
  const found = doc.board.nodes.find(n => n.id === nodeId)
  if (!found) fail('NOT_FOUND', '节点不存在或当前不可见。')
  return found as NarrativeNode
}

interface Transition { nodeId: string; from: number; to: number }
function adjust(doc: BoardDocument, nodeId: string, delta: number, queue: Transition[]): boolean {
  const target = findNode(doc, nodeId)
  if (target.type === 'note') fail('INVALID_PARAMS', '信息卡没有进度。')
  if (target.paused) return false
  const from = target.value
  const to = Math.max(0, Math.min(target.segments, from + delta))
  target.value = to
  if (from !== to) queue.push({ nodeId, from, to })
  return from !== to
}

function hasCycle(edges: NarrativeEdge[]): boolean {
  const visited = new Set<string>()
  const visiting = new Set<string>()
  function visit(id: string): boolean {
    if (visiting.has(id)) return true
    if (visited.has(id)) return false
    visiting.add(id)
    for (const edge of edges.filter(e => e.source === id)) if (visit(edge.target)) return true
    visiting.delete(id)
    visited.add(id)
    return false
  }
  return edges.some(e => visit(e.source))
}

function executeRules(doc: BoardDocument, queue: Transition[], descriptions: string[]): void {
  const fired = new Set<string>()
  let count = 0
  while (queue.length) {
    const change = queue.shift() as Transition
    const source = findNode(doc, change.nodeId)
    for (const edge of doc.board.edges) {
      if (edge.source !== source.id || fired.has(edge.id)) continue
      const threshold = edge.event === 'complete' ? source.segments : edge.threshold
      const matches = edge.event === 'advance' ? change.to > change.from
        : threshold !== undefined && change.from < threshold && change.to >= threshold
      if (!matches) continue
      fired.add(edge.id)
      if (++count > MAX_EFFECTS) fail('QUOTA_EXCEEDED', '本次联动超过 32 次，整次操作已取消。')
      const target = findNode(doc, edge.target)
      if (edge.action === 'advance') adjust(doc, target.id, edge.amount || 0, queue)
      if (edge.action === 'reveal') target.hidden = false
      if (edge.action === 'pause') target.paused = true
      descriptions.push(`${source.title}：${edge.label || '触发联动'}`)
    }
  }
}

export function applyCommand(current: BoardDocument, actor: Actor, raw: unknown): { document: BoardDocument; duplicate: boolean } {
  const request = normalizeRequest(raw)
  const command = request.command
  if (!actor.id) fail('USER_CONTEXT_REQUIRED', '需要真实用户会话。')
  if (command.type !== 'claim' && !actor.canManage) fail('PERMISSION_DENIED', '此操作仅限 GM。')
  if (command.type === 'claim' && !actor.canInteract) fail('PERMISSION_DENIED', '观众无法认领任务。')
  const fingerprint = JSON.stringify(command)
  const receipt = current.receipts.find(r => r.actor === actor.id && r.id === request.requestId)
  if (receipt) {
    if (receipt.fingerprint !== fingerprint) fail('INVALID_PARAMS', '同一个 requestId 不能用于不同的操作。')
    return { document: clone(current), duplicate: true }
  }
  if (request.expectedVersion !== undefined && current.version !== request.expectedVersion) fail('REVISION_CONFLICT', '画板已更新，请刷新后重新操作。')
  const next = clone(current)
  const before: History = { actor: actor.id, board: clone(current.board), nextId: current.nextId, log: clone(current.log) }
  const queue: Transition[] = []
  const descriptions: string[] = []
  switch (command.type) {
    case 'adjust': adjust(next, command.nodeId, command.delta, queue); descriptions.push('调整进度'); break
    case 'advance':
      for (const nodeId of command.nodeIds) adjust(next, nodeId, command.delta, queue)
      descriptions.push('批量推进局势'); break
    case 'move': { const target = findNode(next, command.nodeId); target.x = command.x; target.y = command.y; descriptions.push('移动节点'); break }
    case 'create': {
      if (next.board.nodes.length >= MAX_NODES) fail('QUOTA_EXCEEDED', '基础 demo 最多支持 24 个节点。')
      if (!command.title.trim()) fail('INVALID_PARAMS', '请输入节点名称。')
      const nodeId = `node-${next.nextId++}`
      next.board.nodes.push(node(nodeId, command.nodeType, command.title, command.x || 0, command.y || 0, 0, command.segments || 6, command.tone || 'neutral', command.description || '', !!command.hidden))
      descriptions.push(`创建「${command.title}」`); break
    }
    case 'update': {
      const target = findNode(next, command.nodeId)
      if (command.title !== undefined) { if (!command.title.trim()) fail('INVALID_PARAMS', '名称不能为空。'); target.title = command.title }
      if (command.description !== undefined) target.description = command.description
      descriptions.push('修改节点'); break
    }
    case 'visibility': findNode(next, command.nodeId).hidden = command.hidden; descriptions.push(command.hidden ? '隐藏节点' : '公开节点'); break
    case 'connect': {
      const source = findNode(next, command.source)
      const target = findNode(next, command.target)
      if (source.id === target.id || source.type === 'note') fail('INVALID_PARAMS', '请从有进度的节点连接至另一个节点。')
      if (command.action === 'advance' && target.type === 'note') fail('INVALID_PARAMS', '信息卡不支持增加进度，请选择公开。')
      if (command.action === 'advance' && command.amount === 0) fail('INVALID_PARAMS', '联动增量不能为零。')
      if (command.event === 'threshold' && (!command.threshold || command.threshold > source.segments)) fail('INVALID_PARAMS', '阈值必须在源节点进度范围内。')
      if (next.board.edges.length >= MAX_EDGES) fail('QUOTA_EXCEEDED', '基础 demo 最多支持 48 条规则。')
      const edge: NarrativeEdge = { id: `edge-${next.nextId++}`, source: source.id, target: target.id, event: command.event, action: command.action, amount: command.amount, threshold: command.threshold, label: command.label || `${command.event === 'complete' ? '填满时' : command.event === 'threshold' ? `达到 ${command.threshold}` : '推进时'} · ${command.action === 'reveal' ? '公开' : command.action === 'pause' ? '暂停' : `进度 ${command.amount! > 0 ? '+' : ''}${command.amount}`}` }
      if (next.board.edges.some(e => e.source === edge.source && e.target === edge.target && e.event === edge.event && e.action === edge.action && e.threshold === edge.threshold)) fail('INVALID_PARAMS', '该联动已存在。')
      if (hasCycle([...next.board.edges, edge])) fail('INVALID_PARAMS', '基础 demo 不接受循环联动。')
      next.board.edges.push(edge)
      descriptions.push('建立节点联动'); break
    }
    case 'claim': {
      const target = findNode(next, command.nodeId)
      if (target.hidden && !actor.canManage) fail('NOT_FOUND', '节点不存在或当前不可见。')
      if (target.tone !== 'goal' || target.type !== 'clock' || target.paused || target.value >= target.segments) fail('INVALID_PARAMS', '只能认领尚未完成的目标时钟。')
      target.assignees = target.assignees.includes(actor.id) ? target.assignees.filter(id => id !== actor.id) : [...target.assignees, actor.id]
      if (target.assignees.length > 12) fail('QUOTA_EXCEEDED', '单个任务最多支持 12 名参与者。')
      descriptions.push('参与者调整任务认领'); break
    }
    case 'undo': {
      if (!current.previous || current.previous.actor !== actor.id) fail('PERMISSION_DENIED', '只能撤销自己最近一次、尚未被其他操作覆盖的 GM 操作。')
      const publicIds = new Set(current.board.nodes.filter(n => !n.hidden).map(n => n.id))
      next.board = clone(current.previous.board)
      for (const restored of next.board.nodes) if (publicIds.has(restored.id)) restored.hidden = false
      next.nextId = Math.max(current.nextId, current.previous.nextId)
      descriptions.push('撤销最近事务；已经公开的信息保持公开')
      break
    }
    case 'reset': next.board = initialDocument().board; next.nextId = Math.max(current.nextId, 7); descriptions.push('重新布置演示场景'); break
  }
  executeRules(next, queue, descriptions)
  next.version = current.version + 1
  next.previous = command.type === 'undo' || command.type === 'claim' ? null : before
  next.log = [...current.log, { version: next.version, text: descriptions.join('；') }].slice(-8)
  next.receipts = [...current.receipts, { actor: actor.id, id: request.requestId, fingerprint, version: next.version }].slice(-MAX_RECEIPTS)
  if (utf8Bytes(JSON.stringify(next)) > MAX_DOCUMENT_BYTES) fail('PAYLOAD_TOO_LARGE', '画板及撤销记录超过 demo 的 48 KiB 预算，请减少内容。')
  return { document: next, duplicate: false }
}
