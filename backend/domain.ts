import { project } from '../shared/projection.ts'
import { creation, engine, initialize, normalizeEngine } from './engine.ts'
import type { BoardCommand, BoardCommandRequest, BoardSnapshot, NarrativeEdge, NodeKind, Tone } from '../shared/types.ts'
import { available, compensate, recordHistory } from './history.ts'
import { editBoard, normalizeEdit, validateBoard } from './editing.ts'
import { clone, fail, findNode, hasCycle, node, record, id, choice, text, boolean, integer, utf8Bytes, MAX_NODES, MAX_DOCUMENT_BYTES, MAX_RECEIPTS, type Actor, type BoardDocument } from './model.ts'
import { exampleDocument } from './example.ts'
export { exampleDocument }
export { initialDocument, clone, fail, utf8Bytes, STORAGE_KEY, MAX_DOCUMENT_BYTES, type BoardDocument, type Actor } from './model.ts'

export function snapshot(doc: BoardDocument, actor: Actor): BoardSnapshot {
  const undo=actor.canManage ? available(doc,actor.id) : []
  const redo=actor.canManage ? available(doc,actor.id,true) : []
  return {
    ...project(doc.board,actor.id,actor.canManage,actor.canInteract),
    version: doc.version, userId: actor.id, scope:actor.scope,
    ...(actor.canManage?{drawers:clone(doc.drawers||[])}:{}),
    canDraw:actor.canManage || (actor.canInteract && !!doc.drawers?.includes(actor.id)),
    canManage: actor.canManage, canInteract: actor.canInteract,
    canUndo: !!undo.length, canRedo: !!redo.length, undoCount:undo.length, redoCount:redo.length,
    log: actor.canManage ? clone(doc.log) : [],
  }
}

/** Normalize whitelisted fields before comparing request fingerprints. */
export function normalizeRequest(raw: unknown): BoardCommandRequest {
  const input = record(raw)
  const requestId = id(input.requestId)
  const expectedVersion = input.expectedVersion === undefined ? undefined : integer(input.expectedVersion, 0, Number.MAX_SAFE_INTEGER)
  const cmd = record(input.command)
  let command: BoardCommand
  switch (cmd.type) {
    case 'drawing': command={type:'drawing',user:id(cmd.user),allow:boolean(cmd.allow)}; break
    case 'access': {
      if (!Array.isArray(cmd.grants)||cmd.grants.length>32) fail('INVALID_PARAMS','最多授权 32 人')
      const grants=cmd.grants.map(raw=>{
        const g=record(raw)
        return {user:id(g.user),move:boolean(g.move),advance:boolean(g.advance)}
      })
      if (new Set(grants.map(g=>g.user)).size!==grants.length) fail('INVALID_PARAMS','名单重复')
      command={type:'access',nodeId:id(cmd.nodeId),hidden:boolean(cmd.hidden),grants}; break
    }
    case 'adjust': command = { type: 'adjust', nodeId: id(cmd.nodeId), delta: integer(cmd.delta, -12, 12) }; break
    case 'move': {
      if (typeof cmd.x !== 'number' || typeof cmd.y !== 'number' || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) fail('INVALID_PARAMS', '坐标必须是有限数值。')
      command = { type: 'move', nodeId: id(cmd.nodeId), x: integer(Math.round(cmd.x as number), -10000, 10000), y: integer(Math.round(cmd.y as number), -10000, 10000) }; break
    }
    case 'create': command = { type: 'create', ...creation(cmd), nodeType: choice<NodeKind>(cmd.nodeType, ['task','timer','choice','clock', 'note', 'resource','sticky','person','group','text']), title: text(cmd.title, 64), segments: integer(cmd.segments, 1, 48, 6), tone: choice<Tone>(cmd.tone, ['crisis', 'goal', 'neutral'], 'neutral'), hidden: boolean(cmd.hidden, false), x: integer(cmd.x, -10000, 10000, 0), y: integer(cmd.y, -10000, 10000, 0), description: text(cmd.description, 240, '') }; break
    case 'update': command = { type: 'update', ...(cmd.segments===undefined?{}:{segments:integer(cmd.segments,1,48)}), nodeId: id(cmd.nodeId), ...(cmd.title === undefined ? {} : { title: text(cmd.title, 64) }), ...(cmd.description === undefined ? {} : { description: text(cmd.description, 240) }) }; break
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
    case 'redo': command = { type: 'redo' }; break
    case 'reset': command = { type: 'reset' }; break
    default: command = normalizeEngine(cmd) ?? normalizeEdit(cmd)
  }
  return { requestId, expectedVersion, command }
}

export function settleTimers(current:BoardDocument,now:number) {
  const due=current.board.nodes.filter(n=>n.timer && !n.paused && !n.timer.ended && n.timer.deadline<=now)
  if (!due.length) return
  const next=clone(current), log:string[]=[]
  const tx=engine(next,now,log)
  for (const n of due) {
    const timer=findNode(next,n.id).timer!
    timer.ended=true
    log.push(`${n.title} · 第 ${timer.round} 轮到期`)
    tx.queue.push({nodeId:n.id,event:'timeout'})
  }
  tx.flush()
  finish(next,current,'',false,log)
  return next
}
function finish(next:BoardDocument,current:BoardDocument,actor:string,save:boolean|undefined,log:string[]) {
  next.version=current.version+1
  validateBoard(next)
  if (save!==undefined) recordHistory(next,current.board,actor,save)
  next.log=[...current.log,{version:next.version,text:log.join('；')}].slice(-8)
  if (utf8Bytes(JSON.stringify(next))>MAX_DOCUMENT_BYTES) fail('PAYLOAD_TOO_LARGE','画板及历史超过存储预算')
}
export function preview(current:BoardDocument,actor:Actor,raw:unknown,now:number) {
  if (!actor.canManage) fail('PERMISSION_DENIED','仅 GM 可预演')
  const result=applyCommand(current,actor,raw,now)
  if (result.duplicate) fail('INVALID_PARAMS','请求已提交')
  return {version:current.version,changes:result.changes}
}

function authorize(doc:BoardDocument,actor:Actor,c:BoardCommand) {
  if (actor.canManage) return
  const deny=()=>fail('PERMISSION_DENIED','当前席位无权操作')
  if (!actor.canInteract) return deny()
  const view=snapshot(doc,actor)
  const node=(key:string)=>view.nodes.find(n=>n.id===key)
  switch(c.type) {
    case 'claim': case 'vote':
      if (!node(c.nodeId)) fail('NOT_FOUND','节点不存在或当前不可见。')
      return
    case 'draw': if (view.canDraw) return; break
    case 'positions': if (c.positions.every(p=>node(p.id)?.rights?.move)) return; break
    case 'move': if (node(c.nodeId)?.rights?.move) return; break
    case 'adjust': if (node(c.nodeId)?.rights?.advance) return; break
    case 'advance': if (c.nodeIds.every(key=>node(key)?.rights?.advance)) return; break
  }
  deny()
}

export function applyCommand(current: BoardDocument, actor: Actor, raw: unknown, now=Date.now()): { document: BoardDocument; duplicate: boolean; changes:string[] } {
  const request = normalizeRequest(raw)
  const command = request.command
  if (!actor.id) fail('USER_CONTEXT_REQUIRED', '需要真实用户会话。')
  const participant=command.type==='claim'||command.type==='vote'
  authorize(current,actor,command)
  if (((!actor.canManage && !participant) || command.type==='access' || command.type==='drawing') && request.expectedVersion===undefined) fail('INVALID_PARAMS','需要画板版本')
  const fingerprint = JSON.stringify(command)
  const receipt = current.receipts.find(r => r.actor === actor.id && r.id === request.requestId)
  if (receipt) {
    if (receipt.fingerprint !== fingerprint) fail('INVALID_PARAMS', '同一个 requestId 不能用于不同的操作。')
    return { document: clone(current), duplicate: true, changes:[] }
  }
  if (request.expectedVersion !== undefined && current.version !== request.expectedVersion) fail('REVISION_CONFLICT', '画板已更新，请刷新后重新操作。')
  const next = clone(current)
  if ('nodeId' in command && !['style','claim','vote','access'].includes(command.type) && findNode(next,command.nodeId).locked) fail('INVALID_PARAMS','节点已锁定')
  const descriptions: string[] = []
  const tx=engine(next,now,descriptions)
  switch (command.type) {
    case 'drawing': {
      next.drawers=(next.drawers||[]).filter(user=>user!==command.user)
      if (command.allow) next.drawers.push(command.user)
      if (next.drawers.length>32) fail('INVALID_PARAMS','最多授权 32 人')
      descriptions.push('调整公开绘制权限'); break
    }
    case 'access': {
      const n=findNode(next,command.nodeId)
      if (n.image || command.grants.some(g=>(g.move && n.type==='group') || (g.advance && !['clock','resource'].includes(n.type)))) fail('INVALID_PARAMS','节点不支持该授权')
      n.hidden=command.hidden
      if (command.grants.length) n.grants=command.grants
      else delete n.grants
      descriptions.push('调整节点授权'); break
    }
    case 'rule': case 'removeRule': case 'check': case 'restart': case 'vote': case 'settle':
    case 'manual': case 'pause': case 'resume': case 'finish': case 'fail': case 'reopen':
      tx.run(command,actor.id); break
    case 'adjust': tx.adjust(command.nodeId,command.delta); break
    case 'advance':
      for (const nodeId of command.nodeIds.slice().sort()) if (!findNode(next,nodeId).locked) tx.adjust(nodeId,command.delta)
      descriptions.push('批量推进局势'); break
    case 'move': editBoard(next,{type:'positions',positions:[{id:command.nodeId,x:command.x,y:command.y}]}); descriptions.push('移动节点'); break
    case 'create': {
      if (!command.title.trim()) fail('INVALID_PARAMS', '请输入节点名称。')
      const nodeId = `node-${next.nextId++}`
      next.board.nodes.push(node(nodeId, command.nodeType, command.title, command.x || 0, command.y || 0, 0, command.segments || 6, command.tone || 'neutral', command.description || '', !!command.hidden))
      initialize(findNode(next,nodeId),command,now)
      descriptions.push(`创建「${command.title}」`); break
    }
    case 'update': {
      const target = findNode(next, command.nodeId)
      if (command.segments!==undefined) {
        if (!['clock','resource'].includes(target.type)||command.segments<target.value) fail('INVALID_PARAMS','上限不能低于当前数值')
        target.segments=command.segments
      }
      if (command.title !== undefined) { if (!command.title.trim()) fail('INVALID_PARAMS', '名称不能为空。'); target.title = command.title }
      if (command.description !== undefined) target.description = command.description
      descriptions.push('修改节点'); break
    }
    case 'visibility': {
      const n=findNode(next,command.nodeId)
      n.hidden=command.hidden
      delete n.grants
      descriptions.push(command.hidden ? '隐藏节点' : '公开节点'); break
    }
    case 'connect': {
      const source = findNode(next, command.source)
      const target = findNode(next, command.target)
      if (source.id === target.id || !['clock','resource'].includes(source.type)) fail('INVALID_PARAMS', '请从有进度的节点连接至另一个节点。')
      if (command.action === 'advance' && !['clock','resource'].includes(target.type)) fail('INVALID_PARAMS', '目标没有进度。')
      if (command.action === 'pause' && target.type!=='clock') fail('INVALID_PARAMS','只能暂停时钟')
      if (command.action === 'advance' && command.amount === 0) fail('INVALID_PARAMS', '联动增量不能为零。')
      if (command.event === 'threshold' && (!command.threshold || command.threshold > source.segments)) fail('INVALID_PARAMS', '阈值必须在源节点进度范围内。')
      const edge: NarrativeEdge = { id: `edge-${next.nextId++}`, source: source.id, target: target.id, event: command.event, action: command.action, amount: command.amount, threshold: command.threshold, label: command.label || `${command.event === 'complete' ? '填满时' : command.event === 'threshold' ? `达到 ${command.threshold}` : '推进时'} · ${command.action === 'reveal' ? '公开' : command.action === 'pause' ? '暂停' : `进度 ${command.amount! > 0 ? '+' : ''}${command.amount}`}` }
      if (next.board.edges.some(e => e.source === edge.source && e.target === edge.target && e.event === edge.event && e.action === edge.action && e.threshold === edge.threshold)) fail('INVALID_PARAMS', '该联动已存在。')
      if (hasCycle([...next.board.edges, edge])) fail('INVALID_PARAMS', '不接受循环联动。')
      next.board.edges.push(edge)
      descriptions.push('建立节点联动'); break
    }
    case 'claim': {
      const target = findNode(next, command.nodeId)
      if (target.task ? target.task.status!=='open' : target.tone!=='goal'||target.type!=='clock'||target.paused||target.value>=target.segments) fail('INVALID_PARAMS','只能认领进行中的任务或目标时钟。')
      if (!target.assignees.includes(actor.id)) tx.queue.push({nodeId:target.id,event:'claim'})
      target.assignees = target.assignees.includes(actor.id) ? target.assignees.filter(id => id !== actor.id) : [...target.assignees, actor.id]
      if (target.assignees.length > 12) fail('QUOTA_EXCEEDED', '单个任务最多支持 12 名参与者。')
      descriptions.push('参与者调整任务认领'); break
    }
    case 'undo': case 'redo':
      compensate(next,actor.id,command.type==='redo')
      descriptions.push(command.type==='redo'?'重做':'撤销'); break
    case 'reset': next.board = exampleDocument().board; next.nextId = Math.max(current.nextId, 7); descriptions.push('重新布置演示场景'); break
    default: editBoard(next,command); descriptions.push('编辑画板')
  }
  tx.flush()
  next.receipts=[...current.receipts,{actor:actor.id,id:request.requestId,fingerprint,version:current.version+1}].slice(-MAX_RECEIPTS)
  if (!descriptions.length) descriptions.push('无变化')
  if (command.type==='reset') delete next.drawers
  finish(next,current,actor.id,command.type==='undo'||command.type==='redo'?undefined:actor.canManage && !participant && command.type!=='access' && command.type!=='drawing',descriptions)
  return { document: next, duplicate: false, changes:descriptions }
}
