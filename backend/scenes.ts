import type { SealChatBackendApi } from '@sealchat/channel-app-sdk'
import { themes, type SceneOp, type BoardSnapshot } from '../shared/types.ts'
import { clone, choice, fail, id, text, type Actor, type BoardDocument } from './model.ts'
import { snapshot } from './domain.ts'
import { checksum, commitCatalog, loadEntry, readDocument, type Catalog, type Entry, type State } from './storage.ts'
import { instantiate, parseFile, portable, preset, presets } from './portable.ts'

type Storage=SealChatBackendApi['storage']
const original=(s:State):Entry=>({id:'main',name:s.document.board.title,theme:'obsidian',kind:'scene',
  resources:s.document.board.nodes.filter(n=>n.type==='resource').map(({id,title})=>({id,title})),links:[],blocks:s.index?.blocks??[]})
function catalogOf(s:State):Catalog {
  return s.catalog??{schemaVersion:5,version:s.document.version,live:'main',entries:[original(s)],retired:[],receipts:[]}
}
export function checkScene(s:State,sceneId?:string,version?:number) {
  if ((s.catalog && (!sceneId || version===undefined)) || (sceneId && sceneId!==(s.sceneId??'main')))
    fail('REVISION_CONFLICT','场景已切换，请刷新')
}
export async function viewScene(storage:Storage,s:State,actor:Actor):Promise<BoardSnapshot> {
  const view=snapshot(s.document,actor)
  const catalog=catalogOf(s)
  const entry=catalog.entries.find(e=>e.id===(s.sceneId??'main'))!
  view.sceneId=entry.id
  view.theme=entry.theme
  if (s.catalog) view.title=entry.name
  if (actor.canManage) {
    view.live=catalog.live
    view.library=catalog.entries.map(({blocks,links,...info})=>info)
    view.library.find(e=>e.id===entry.id)!.resources=view.nodes.filter(n=>n.type==='resource').map(({id,title})=>({id,title}))
  }
  if (entry.links.length) {
    view.resources=[]
    for (const link of entry.links) {
      if (!view.nodes.some(n=>n.id===link.gate)) continue
      const source=catalog.entries.find(e=>e.id===link.source&&e.kind==='scene')
      if (!source) continue
      const resource=snapshot(await loadEntry(storage,source),actor).nodes.find(n=>n.id===link.node && n.type==='resource')
      if (resource) {
        const {title,value,segments}=resource
        view.resources.push({title,value,segments})
      }
    }
  }
  return view
}

function knownImages(s:State,enabled:boolean) {
  return new Set(s.document.board.nodes.flatMap(n=>enabled && n.image && !n.hidden ? [n.image.attachmentId] : []))
}
export async function sceneRead(storage:Storage,s:State,input:{source?:string;file?:unknown;type:string},images=false) {
  const catalog=catalogOf(s)
  const current=catalog.entries.find(e=>e.id===(s.sceneId??'main'))!
  if (input.type==='public'||input.type==='full') {
    if (current.links.length && input.type==='full') fail('INVALID_PARAMS','完整备份前请解除跨幕引用')
    return portable({...s.document.board,title:current.name},current.theme,input.type==='full',s.document.drawers,knownImages(s,images))
  }
  if (input.file!==undefined) return parseFile(input.file,knownImages(s,images))
  const item=catalog.entries.find(e=>e.id===input.source && ['snapshot','template'].includes(e.kind))
  if (item) return {board:(await loadEntry(storage,item)).board,theme:item.theme}
  return {board:preset(id(input.source)),theme:presets.find(p=>p.id===input.source)!.theme}
}

export type SceneRequest={sceneId:string;expectedVersion:number;requestId:string;command:SceneOp}
export async function changeScene(storage:Storage,actor:Actor,req:SceneRequest,execution:string,images=false) {
  if (!actor.canManage) fail('PERMISSION_DENIED','仅 GM 可管理场景')
  const s=await readDocument(storage,id(req.sceneId))
  const catalog=clone(catalogOf(s))
  const request=id(req.requestId),op=req.command
  if (!op || typeof op!=='object') fail('INVALID_PARAMS','需要场景操作')
  const hash=checksum(JSON.stringify([req.sceneId,req.expectedVersion,op]))
  const receipt=catalog.receipts.find(r=>r.actor===actor.id&&r.request===request)
  if (receipt) {
    if (receipt.hash!==hash) fail('INVALID_PARAMS','请求编号重复')
    return receipt.target
  }
  checkScene(s,req.sceneId,req.expectedVersion)
  if (req.expectedVersion!==catalog.version) fail('REVISION_CONFLICT','场景已更新，请重新确认')
  const current=catalog.entries.find(e=>e.id===req.sceneId)!
  const source=catalog.entries.find(e=>e.id===op.source)
  const changes=new Map<string,BoardDocument>()
  if (!s.catalog) changes.set(current.id,s.document)
  const now=Date.now()
  let target=current.id
  catalog.version++
  function name(fallback:string) {
    return text(op.name,64,'').trim()||fallback.slice(0,64)
  }
  function add(kind:Entry['kind'],title:string,theme:string,doc:BoardDocument,links:Entry['links']=[]) {
    const key='s'+catalog.version+'-'+catalog.entries.length
    catalog.entries.push({id:key,name:title,kind,theme,resources:[],blocks:[],links})
    changes.set(key,doc)
    return key
  }
  function save(title:string,kind:'snapshot'|'template') {
    const clean=kind==='template'
    const {doc,ids}=instantiate(s.document.board,'v'+catalog.version,now,clean)
    if (!clean) doc.drawers=s.document.drawers
    add(kind,title,current.theme,doc,current.links.map(l=>({...l,gate:ids.get(l.gate)!})))
  }
  switch(op.type) {
    case 'rename':
      current.name=name(current.name)
      current.theme=choice(op.theme,Object.keys(themes),current.theme)
      break
    case 'publish': catalog.live=current.id; break
    case 'archive':
      if (catalog.live===current.id) {
        const replacement=catalog.entries.find(e=>e.id===op.replacement && e.kind==='scene' && e!==current)
        if (!replacement) fail('INVALID_PARAMS','请先指定替代场景')
        catalog.live=replacement.id
      }
      current.kind='archive'
      target=catalog.live
      break
    case 'restore':
      if (!source || source.kind!=='archive') fail('INVALID_PARAMS','归档不存在')
      await loadEntry(storage,source)
      source.kind='scene'
      target=source.id
      break
    case 'link':
      if (!source || source===current || source.kind!=='scene' || current.links.length>=8) fail('INVALID_PARAMS','请选择其他场景，最多引用八项')
      current.links.push({source:source.id,node:id(op.node),gate:id(op.gate)})
      break
    case 'unlink': current.links=[];break
    case 'snapshot':case 'template':save(name(current.name),op.type);break
    case 'create':case 'copy':case 'import':case 'replace': {
      const replacing=op.type==='replace'
      if (replacing && (op.confirmed!==true || source?.kind!=='snapshot')) fail('INVALID_PARAMS','请确认替换影响')
      const copy=op.type==='copy'
      const base=copy?current:op.type==='import'?undefined:source
      if (base && !copy && !['snapshot','template'].includes(base.kind)) fail('INVALID_PARAMS','请选择快照或模板')
      const saved=base?(copy?s.document:await loadEntry(storage,base)):undefined
      const data=saved?{board:saved.board,theme:base!.theme}:op.type==='import'?parseFile(op.file,knownImages(s,images)):
        {board:preset(id(op.source)),theme:presets.find(p=>p.id===op.source)!.theme}
      const {doc,ids}=instantiate(data.board,'i'+catalog.version,now,copy||op.type==='create'&&base?.kind!=='snapshot')
      if (base?.kind==='snapshot') doc.drawers=saved?.drawers
      if ('drawers' in data) doc.drawers=data.drawers
      const links=(base?.links??[]).map(l=>({...l,gate:ids.get(l.gate)!}))
      if (replacing) {
        save(('替换前 · '+current.name).slice(0,64),'snapshot')
        current.links=links
        current.theme=data.theme
        changes.set(current.id,doc)
      } else {
        target=add('scene',name((base?.name??data.board.title)+(copy?' · 副本':'')),data.theme,doc,links)
      }
      break
    }
    default:fail('INVALID_PARAMS','场景操作无效')
  }
  catalog.receipts=[...catalog.receipts,{actor:actor.id,request,hash,target}].slice(-32)
  await commitCatalog(storage,s,catalog,changes,execution)
  return target
}
