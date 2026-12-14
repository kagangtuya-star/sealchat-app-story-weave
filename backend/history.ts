import type { BoardContent, NarrativeEdge, NarrativeNode } from '../shared/types.ts'
import { clone, fail, utf8Bytes } from './model.ts'

type Change = { id:string; field:string; before:unknown; after:unknown }
export interface Transaction {
  actor:string
  version:number
  changes:Change[]
  undone?:number
  conflict?:boolean
}
type State = { version:number; board:BoardContent; history:Transaction[] }
function same(a:unknown,b:unknown):boolean {
  if (a===b) return true
  if (!a || !b || typeof a!=='object' || typeof b!=='object') return false
  const keys=new Set([...Object.keys(a),...Object.keys(b)])
  return [...keys].every(k=>same(Reflect.get(a,k),Reflect.get(b,k)))
}

function diff(before:BoardContent,after:BoardContent) {
  const changes:Change[]=[]
  function add(id:string,field:string,a:unknown,b:unknown) {
    if (!same(a,b)) changes.push({id,field,before:a??null,after:b??null})
  }
  add('','title',before.title,after.title)
  for (const collection of ['nodes','edges'] as const) {
    const a=new Map<string,NarrativeNode|NarrativeEdge>(before[collection].map(n=>[n.id,n]))
    const b=new Map<string,NarrativeNode|NarrativeEdge>(after[collection].map(n=>[n.id,n]))
    for (const id of new Set([...a.keys(),...b.keys()])) {
      const old=a.get(id), next=b.get(id)
      if (!old || !next || collection==='edges') { add(id,collection,old,next); continue }
      for (const field of new Set([...Object.keys(old),...Object.keys(next)])) {
        add(id,field,Reflect.get(old,field),Reflect.get(next,field))
      }
    }
  }
  return changes
}

function overlaps(a:Change,b:Change) {
  return a.id===b.id && (a.field===b.field || a.field==='nodes' || b.field==='nodes' ||
    (['x','y'].includes(a.field) && ['x','y'].includes(b.field)))
}
export function available(doc:State, actor:string, redo=false) {
  const entries=doc.history.filter(t=>t.actor===actor && !!t.undone===redo)
  return redo ? entries.sort((a,b)=>b.undone!-a.undone!) : entries.reverse()
}
export function recordHistory(doc:State, before:BoardContent, actor:string, save:boolean) {
  const changes=diff(before,doc.board)
  if (!changes.length) return
  for (const tx of doc.history) {
    if ((tx.actor!==actor || !save) && tx.changes.some(a=>changes.some(b=>overlaps(a,b)))) tx.conflict=true
  }
  if (save) {
    doc.history=doc.history.filter(t=>!t.undone || t.actor!==actor)
    doc.history.push({actor,version:doc.version,changes:clone(changes)})
  }
  while (doc.history.length>40 || (doc.history.length>1 && utf8Bytes(JSON.stringify(doc.history))>160*1024)) doc.history.shift()
}
export function compensate(doc:State, actor:string, redo:boolean) {
  const tx=available(doc,actor,redo)[0]
  if (!tx) fail('PERMISSION_DENIED','没有可恢复的事务')
  const conflict=()=>fail('HISTORY_CONFLICT','相关字段已被修改，无法整次恢复')
  if (tx.conflict) conflict()
  const before=clone(doc.board)
  for (const c of tx.changes) {
    const from=redo?c.before:c.after, to=redo?c.after:c.before
    if (!c.id) {
      if (doc.board.title!==from) conflict()
      doc.board.title=String(to)
    } else if (c.field==='nodes' || c.field==='edges') {
      const list=doc.board[c.field] as (NarrativeNode|NarrativeEdge)[]
      const index=list.findIndex(n=>n.id===c.id)
      if (!same(list[index]??null,from)) conflict()
      if (!to) list.splice(index,1)
      else list.splice(index<0?list.length:index,index<0?0:1,clone(to) as NarrativeNode|NarrativeEdge)
    } else {
      const n=doc.board.nodes.find(n=>n.id===c.id)
      if (!n) return conflict()
      // Reversing a reveal must never re-enable a previous delegation.
      if (c.field==='grants' && to!==null) continue
      if (c.field==='grants' && !n.grants) continue
      if (!redo && c.field==='hidden' && !n.hidden && to===true) continue
      if (!same(Reflect.get(n,c.field)??null,from)) {
        if (c.field==='hidden' && !n.hidden && to===false) continue
        conflict()
      }
      if (to===null) Reflect.deleteProperty(n,c.field)
      else Reflect.set(n,c.field,clone(to))
    }
  }
  const ids=new Set(doc.board.nodes.map(n=>n.id))
  if (doc.board.edges.some(e=>!ids.has(e.source)||!ids.has(e.target)) ||
      doc.board.nodes.some(n=>n.groupId && !ids.has(n.groupId))) conflict()
  const changes=diff(before,doc.board)
  for (const other of doc.history) {
    if (other.actor!==actor && other.changes.some(a=>changes.some(b=>overlaps(a,b)))) other.conflict=true
  }
  if (redo) delete tx.undone
  else tx.undone=doc.version+1
}
