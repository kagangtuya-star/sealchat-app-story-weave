import type { SealChatBackendApi } from '@sealchat/channel-app-sdk'
import type { BoardContent, NarrativeNode, SceneInfo } from '../shared/types.ts'
import { clone, fail, initialDocument, STORAGE_KEY, utf8Bytes, type BoardDocument } from './model.ts'
import { validateBoard } from './editing.ts'
import { recordHistory } from './history.ts'

type Storage = SealChatBackendApi['storage']
type Legacy = Omit<BoardDocument,'schemaVersion'|'history'> & {
  schemaVersion:1; previous:{actor:string;board:BoardContent}|null
}
export function encode({board,...doc}:BoardDocument) {
  const nodes=board.nodes.map(n=>{
    const {id,type,title,description,points,image,tone,task,timer,ballot,active,value,segments,hidden,paused,assignees,grants,...layout}=n
    return {id,content:{type,title,description,points,image,tone},layout,state:{task,timer,ballot,active,value,segments,hidden,paused,assignees,grants}}
  })
  const relations=board.edges.filter(e=>!e.event)
  const rules=board.edges.filter(e=>e.event).map(({action,amount,target,actions,title,...rule})=>({...rule,actions:actions??[{action:action!,amount,target,title}]}))
  return {...doc,title:board.title,nodes,relations,rules}
}
type Data = Omit<ReturnType<typeof encode>,'schemaVersion'> & {schemaVersion:2|3|4}
export function decode(raw:Data|Legacy):BoardDocument {
  if (raw.schemaVersion===1) {
    const {previous,...v1}=clone(raw)
    const doc:BoardDocument={...v1,schemaVersion:4,history:[]}
    validateBoard(doc)
    if (previous) recordHistory(doc,previous.board,previous.actor,true)
    return doc
  }
  if (![2,3,4].includes(raw.schemaVersion)) fail('CONFIG_REQUIRED','不支持的画板版本')
  const {title,nodes,relations,rules,...meta}=raw
  const board:BoardContent={
    title,nodes:nodes.map(({id,content,layout,state})=>{
      const {type,title,tone,description,...extra}=content
      const {x,y,...appearance}=layout
      const {value,segments,hidden,assignees,paused,...story}=state
      return {id,type,title,x,y,value,segments,tone,hidden,description,assignees,paused,...appearance,...extra,...story} as NarrativeNode
    }),
    edges:[...relations,...rules.map(({actions,...rule})=>({...rule,...actions[0],...(rule.enabled===undefined && actions.length===1?{}:{actions})}))],
  }
  const doc:BoardDocument={...meta,board,schemaVersion:4}
  validateBoard(doc)
  return doc
}

export const INLINE=48*1024
type Block={key:string;hash:number}
type Index={blocks:Block[];retired:Block[]}
export type Entry=SceneInfo & {blocks:Block[];links:{source:string;node:string;gate:string}[]}
export type Catalog={schemaVersion:5;live:string;version:number;entries:Entry[];retired:Block[];
  receipts:{actor:string;request:string;hash:number;target:string}[]}
type Root=Data|Legacy|Index|Catalog
export function checksum(text:string) {
  let h=2166136261
  for (let i=0;i<text.length;i++) h=Math.imul(h^text.charCodeAt(i),16777619)
  return h>>>0
}
function chunks(text:string) {
  const result:string[]=[]
  let part='',size=0
  for (const char of text) {
    const bytes=char==='"'||char==='\\'?2:utf8Bytes(char)
    if (size+bytes>INLINE) {result.push(part);part='';size=0}
    part+=char;size+=bytes
  }
  return [...result,part]
}
export async function readBlocks(storage:Storage,blocks:Block[]) {
  let text=''
  for (const block of blocks) {
    const part=await storage.get<string>(block.key)
    if (!part || typeof part.value!=='string' || checksum(part.value)!==block.hash) fail('DATA_INTEGRITY','画板分块缺失或损坏，已停止写入')
    text+=part.value
  }
  return text
}
export type State={document:BoardDocument;revision:number;index?:Index;catalog?:Catalog;sceneId?:string}
export async function loadEntry(storage:Storage,entry:Entry) {
  return decode(JSON.parse(await readBlocks(storage,entry.blocks)))
}
export async function readDocument(storage:Storage,requested?:string,retry=true):Promise<State> {
  const root=await storage.get<Root>(STORAGE_KEY)
  if (!root) return {document:initialDocument(),revision:0}
  try {
    if ('entries' in root.value) {
      const catalog=root.value
      if (catalog.schemaVersion!==5) fail('CONFIG_REQUIRED','不支持的场景目录版本')
      const entry=catalog.entries.find(e=>e.id===requested && e.kind==='scene') ??
        catalog.entries.find(e=>e.id===catalog.live && e.kind==='scene')
      if (!entry) fail('DATA_INTEGRITY','公开场景缺失')
      const document=await loadEntry(storage,entry)
      document.version=catalog.version
      return {document,revision:root.revision,catalog,sceneId:entry.id}
    }
    const index='blocks' in root.value?root.value:undefined
    const data=index?JSON.parse(await readBlocks(storage,index.blocks)):root.value
    return {document:decode(data),revision:root.revision,index}
  } catch(error) {
    // A slow reader may have outlived the two retained generations.
    const current=await storage.get<Root>(STORAGE_KEY)
    if (!retry || !current || current.revision===root.revision) throw error
    return readDocument(storage,requested,false)
  }
}
async function reserveBudget(storage:Storage, parts:string[]) {
  // Count serialized UTF-8 including retained and in-flight blocks. The host
  // remains the final atomic quota check if another writer races this scan.
  let bytes=8192+parts.reduce((sum,p)=>sum+utf8Bytes(JSON.stringify(p)),0)
  let count=parts.length
  let cursor:string|undefined
  do {
    const page=await storage.list({cursor,limit:1})
    for (const item of page.items) {
      bytes+=utf8Bytes(JSON.stringify(item.value))
      count++
    }
    if (bytes>2*1024*1024 || count>256) fail('QUOTA_EXCEEDED','存储空间不足，原画板未更改')
    cursor=page.cursor
  } while(cursor)
}
export async function commit(storage:Storage, state:Awaited<ReturnType<typeof readDocument>>, doc:BoardDocument, executionId:string) {
  if (state.catalog) {
    const catalog=clone(state.catalog)
    catalog.version=doc.version
    return commitCatalog(storage,state,catalog,new Map([[state.sceneId!,doc]]),executionId)
  }
  const data=encode(doc), text=JSON.stringify(data)
  const options={ifRevision:state.revision}
  if (utf8Bytes(text)<=INLINE && !state.index) {
    await storage.set(STORAGE_KEY,data,options)
    return
  }
  const parts=chunks(text)
  if (parts.length>10) fail('QUOTA_EXCEEDED','画板分块超出容量')
  await reserveBudget(storage,parts)
  const blocks:Block[]=[]
  let switching=false
  try {
    for (const [i,part] of parts.entries()) {
      const key=`sw.${executionId}.${state.revision}.${i}`
      await storage.set(key,part,{ifRevision:0})
      blocks.push({key,hash:checksum(part)})
    }
    if (await readBlocks(storage,blocks)!==text) fail('DATA_INTEGRITY','分块校验失败')
    switching=true
    await storage.set(STORAGE_KEY,{blocks,retired:state.index?.blocks??[]},options)
  } catch (err:any) {
    // A timeout during the index CAS is ambiguous: its blocks may now be live.
    if (!switching || err.code==='REVISION_CONFLICT') await discard(storage,blocks)
    throw err
  }
  await discard(storage,state.index?.retired??[])
}
async function discard(storage:Storage,blocks:Block[]) {
  for (const {key} of blocks) {
    try {
      const block=await storage.get(key)
      if (block) await storage.delete(key,{ifRevision:block.revision})
    } catch { /* Cleanup cannot change the outcome of a committed CAS. */ }
  }
}

// Stage all changed documents before switching the only authoritative pointer.
export async function commitCatalog(storage:Storage,state:State,catalog:Catalog,changes:Map<string,BoardDocument>,executionId:string) {
  const staged:Block[]=[], parts:string[]=[]
  const retired:Block[]=[]
  for (const [key,doc] of changes) {
    const entry=catalog.entries.find(e=>e.id===key)!
    retired.push(...entry.blocks)
    entry.resources=doc.board.nodes.filter(n=>n.type==='resource').map(({id,title})=>({id,title}))
    const pieces=chunks(JSON.stringify(encode(doc)))
    if (pieces.length>10) fail('QUOTA_EXCEEDED','场景超过分块容量')
    entry.blocks=pieces.map(part=>{
      const block={key:`sw.${executionId}.${state.revision}.${parts.length}`,hash:checksum(part)}
      parts.push(part)
      return block
    })
  }
  for (const entry of catalog.entries) for (const link of entry.links) {
    // Historical copies retain IDs only. Revalidate them when reactivating.
    if (entry.kind!=='scene') continue
    const source=catalog.entries.find(e=>e.id===link.source && e.kind==='scene')
    if (!source?.resources.some(n=>n.id===link.node) || !entry.resources.some(n=>n.id===link.gate))
      fail('INVALID_PARAMS','资源仍有跨幕引用，请先解除引用')
  }
  catalog.retired=retired
  const root=JSON.stringify(catalog)
  if (utf8Bytes(root)>INLINE) fail('QUOTA_EXCEEDED','场景目录已满')
  await reserveBudget(storage,[...parts,root])
  let switching=false
  try {
    for (const key of changes.keys()) {
      const entry=catalog.entries.find(e=>e.id===key)!
      for (const block of entry.blocks) {
        await storage.set(block.key,parts[staged.length],{ifRevision:0})
        staged.push(block)
      }
      await loadEntry(storage,entry)
    }
    switching=true
    await storage.set(STORAGE_KEY,catalog,{ifRevision:state.revision})
  } catch (e:any) {
    if (!switching || e.code==='REVISION_CONFLICT') await discard(storage,staged)
    throw e
  }
  await discard(storage,state.catalog?.retired??state.index?.retired??[])
}
