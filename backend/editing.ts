import { references, validateRules } from './engine.ts'
import type { Appearance, BoardCommand, Point } from '../shared/types.ts'
import { boolean, choice, clone, fail, findNode, hasCycle, id, integer, MAX_EDGES, MAX_NODES, node, record, text, utf8Bytes, type BoardDocument } from './model.ts'

const coord=(n:unknown)=>integer(n,-10000,10000)
function color(raw:unknown) {
  const value=text(raw,7)
  if (!/^#[\da-f]{6}$/i.test(value)) fail('INVALID_PARAMS','颜色格式错误')
  return value
}
function list(raw:unknown,limit=MAX_NODES):unknown[] {
  if (!Array.isArray(raw) || !raw.length || raw.length>limit) fail('INVALID_PARAMS','选区或笔迹超出范围')
  return raw
}
function point(raw:unknown) {
  const p=record(raw)
  return {x:coord(p.x),y:coord(p.y)}
}
export function appearance(raw:unknown) {
  const v=record(raw), a:Appearance={}
  if ('width' in v) a.width=integer(v.width,20,4000)
  if ('height' in v) a.height=integer(v.height,20,4000)
  if ('rotation' in v) a.rotation=integer(v.rotation,-360,360)
  if ('layer' in v) a.layer=integer(v.layer,-100,100)
  if ('icon' in v) a.icon=text(v.icon,8)
  if ('locked' in v) a.locked=boolean(v.locked)
  if ('collapsed' in v) a.collapsed=boolean(v.collapsed)
  if ('color' in v) a.color=color(v.color)
  if ('crop' in v) {
    const c=record(v.crop)
    a.crop={x:integer(c.x,0,100),y:integer(c.y,0,100),zoom:integer(c.zoom,100,400)}
  }
  return a
}
export function normalizeEdit(c:Record<string,unknown>):BoardCommand {
  switch (c.type) {
    case 'positions':return {type:c.type,positions:list(c.positions).map(p=>({id:id(record(p).id),...point(p)}))}
    case 'style':return {type:c.type,nodeId:id(c.nodeId),style:appearance(c.style)}
    case 'group':case 'delete':case 'copy':
      return {type:c.type,nodeIds:list(c.nodeIds).map(id),dx:integer(c.dx,-20000,20000,32),dy:integer(c.dy,-20000,20000,32)}
    case 'unlink':return {type:c.type,edgeId:id(c.edgeId)}
    case 'relation':{
      const r=record(c.relation)
      return {type:c.type,source:id(c.source),target:id(c.target),edgeId:c.edgeId===undefined?undefined:id(c.edgeId),
        relation:{line:choice(r.line,['straight','curve','step']),direction:choice(r.direction,['none','forward','backward','both']),label:text(r.label,64,'')}}
    }
    case 'draw':return {type:c.type,tool:choice(c.tool,['pen','highlight','arrow','rect','ellipse']),points:list(c.points,512).map(point),color:color(c.color)}
    case 'image': {
      const attachmentId=id(record(c.image).attachmentId)
      if (!/^[\w-]+$/.test(attachmentId)) fail('INVALID_PARAMS','附件编号无效')
      return {type:'image',image:{attachmentId},title:text(c.title,64),...point(c)}
    }
    default:return fail('INVALID_PARAMS','不支持的画板操作')
  }
}
export function validateBoard(doc:BoardDocument) {
  const {nodes,edges}=doc.board
  if (nodes.length>MAX_NODES || edges.length>MAX_EDGES) fail('QUOTA_EXCEEDED','超过画板节点或连线数量限制')
  if (utf8Bytes(JSON.stringify(doc.board))>100*1024) fail('PAYLOAD_TOO_LARGE','画板超过同步预算')
  const ids=new Map(nodes.map(n=>[n.id,n]))
  if (new Set([...nodes,...edges].map(n=>n.id)).size!==nodes.length+edges.length ||
    edges.some(e=>!ids.has(e.source)||!ids.has(e.target)) || hasCycle(validateRules(doc))) fail('INVALID_PARAMS','引用冲突或存在循环联动')
  for (const n of nodes) {
    coord(n.x);coord(n.y)
    if (n.groupId && (n.type==='group' || ids.get(n.groupId)?.type!=='group')) fail('INVALID_PARAMS','分组引用无效')
    if ((n.type==='image')!==!!n.image || (n.image && (n.hidden || n.grants?.length || (n.groupId && ids.get(n.groupId)?.hidden))))
      fail('INVALID_PARAMS','图片只允许公开展示')
  }
}
function bounds(points:Point[]) {
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y)
  const x=Math.min(...xs),y=Math.min(...ys)
  return {x,y,width:Math.max(1,Math.max(...xs)-x),height:Math.max(1,Math.max(...ys)-y)}
}
export function editBoard(doc:BoardDocument,c:BoardCommand) {
  const b=doc.board
  const fresh=()=>`node-${doc.nextId++}`
  const locked=()=>fail('INVALID_PARAMS','选区包含锁定对象')
  switch (c.type) {
    case 'style':{
      const n=findNode(doc,c.nodeId)
      if (n.locked && !(c.style.locked===false && Object.keys(c.style).length===1)) locked()
      if (c.style.collapsed!==undefined && n.type!=='group') fail('INVALID_PARAMS','只能折叠分组')
      if (!n.points && n.type!=='group' && ((c.style.width??272)<256 || (c.style.height??202)<200)) fail('INVALID_PARAMS','节点最小尺寸为 256 × 200')
      Object.assign(n,c.style)
      break
    }
    case 'positions':{
      const positions=new Map(c.positions.map(p=>[p.id,p]))
      if (positions.size!==c.positions.length) fail('INVALID_PARAMS','位置重复')
      for (const p of c.positions) {
        const n=findNode(doc,p.id)
        if (n.type==='group') for (const child of b.nodes.filter(v=>v.groupId===n.id)) {
          positions.set(child.id,{id:child.id,x:child.x+p.x-n.x,y:child.y+p.y-n.y})
        }
      }
      for (const p of positions.values()) {
        const n=findNode(doc,p.id)
        if (n.locked) locked()
        n.x=p.x;n.y=p.y
      }
      break
    }
    case 'group':case 'copy':case 'delete': {
      const ids=new Set(c.nodeIds)
      for (const n of b.nodes) if (n.groupId && ids.has(n.groupId)) ids.add(n.id)
      const selected=[...ids].map(key=>findNode(doc,key))
      if (selected.some(n=>n.locked)) locked()
      // A member detached from a private group must retain its effective visibility.
      const privateGroups=new Set(b.nodes.filter(n=>n.type==='group' && n.hidden).map(n=>n.id))
      if (c.type==='group') {
        if (selected.some(n=>n.type==='group')) fail('INVALID_PARAMS','不支持嵌套分组')
        const box=bounds(selected.flatMap(n=>[n,{x:n.x+(n.width??272),y:n.y+(n.height??202)}]))
        const g=node(fresh(),'group','分组',box.x-24,box.y-60,0,1,'neutral','')
        b.nodes.push({...g,width:box.width+48,height:box.height+84,layer:-50})
        for (const n of selected) {
          if (n.groupId && privateGroups.has(n.groupId)) { n.hidden=true; delete n.grants }
          n.groupId=g.id
        }
      } else if (c.type==='delete') {
        b.nodes=b.nodes.filter(n=>!ids.has(n.id))
        b.edges=b.edges.filter(e=>!references(e).some(id=>ids.has(id)))
      } else {
        const remap=new Map(selected.map(n=>[n.id,fresh()]))
        for (const n of selected) {
          const copy=clone(n)
          copy.id=remap.get(n.id)!
          copy.x+=c.dx??32;copy.y+=c.dy??32
          if (copy.groupId) {
            if (!remap.has(copy.groupId) && privateGroups.has(copy.groupId)) copy.hidden=true
            copy.groupId=remap.get(copy.groupId)
          }
          delete copy.grants
          copy.assignees=[]
          if (copy.ballot) { copy.ballot.votes=[]; delete copy.ballot.result }
          b.nodes.push(copy)
        }
        for (const e of b.edges.slice()) if (references(e).every(id=>ids.has(id))) {
          const copy=clone(e)
          copy.id=`edge-${doc.nextId++}`
          copy.source=remap.get(e.source)!
          copy.target=remap.get(e.target)!
          delete copy.fired
          for (const item of [...copy.actions??[],...copy.conditions??[]]) item.target=remap.get(item.target)!
          b.edges.push(copy)
        }
      }
      break
    }
    case 'relation':case 'unlink':{
      const index=b.edges.findIndex(e=>e.id===c.edgeId && !e.event)
      if (c.edgeId && index<0) fail('NOT_FOUND','关系不存在')
      if (c.type==='unlink') b.edges.splice(index,1)
      else {
        const edge={id:c.edgeId||`edge-${doc.nextId++}`,source:c.source,target:c.target,...c.relation}
        if (index<0) b.edges.push(edge)
        else b.edges[index]=edge
      }
      break
    }
    case 'draw': {
      const box=bounds(c.points)
      const title={pen:'笔迹',highlight:'荧光笔',arrow:'箭头',rect:'矩形',ellipse:'圆形'}[c.tool]
      b.nodes.push({...node(fresh(),c.tool,title,box.x,box.y,0,1,'neutral',''),...box,color:c.color,
        points:c.points.map(p=>({x:(p.x-box.x)/box.width,y:(p.y-box.y)/box.height}))})
      break
    }
    case 'image':b.nodes.push({...node(fresh(),'image',c.title,c.x,c.y,0,1,'neutral',''),image:c.image});break
    default:fail('INVALID_PARAMS','画板操作无效')
  }
}
