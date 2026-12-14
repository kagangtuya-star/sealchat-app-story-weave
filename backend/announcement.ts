import type { SealChatBackendApi } from '@sealchat/channel-app-sdk'
import { project } from '../shared/projection.ts'
import { fail, type Actor } from './model.ts'
import { readDocument } from './storage.ts'

const key='story-weave.announcements.v1'
type Entry={version:number;nodeId:string;at:number;status:'pending'|'sent'|'failed'|'unknown'}
type Input={sceneId:string;version:number;nodeId:string;user:string;scope:string;confirm?:string}

// One delivery per committed revision and node, shared by all GMs.
export async function announce(api:SealChatBackendApi,actor:Actor,input:Input) {
  if (!actor.canManage || !input || input.user!==actor.id || input.scope!==actor.scope)
    fail('PERMISSION_DENIED','会话已变化')
  const ledger=await api.storage.get<Entry[]>(key)
  const entries=ledger?.value??[]
  const prior=entries.find(e=>e.version===input.version && e.nodeId===input.nodeId)
  if (prior) return {status:prior.status==='pending' && Date.now()-prior.at>30000?'unknown':prior.status}
  const current=async()=>{
    const {document,sceneId}=await readDocument(api.storage)
    if (input.sceneId!==(sceneId??'main') || document.version!==input.version)
      fail('REVISION_CONFLICT','公开场景已变化，请重新预览')
    const node=project(document.board,'',false,false).nodes.find(n=>n.id===input.nodeId)
    if (!node || !['clock','resource'].includes(node.type)) fail('NOT_FOUND','公开结果不可用')
    return node.title+' · '+node.value+'/'+node.segments+(node.paused?' · 已暂停':'')
  }
  const text=await current()
  if (input.confirm===undefined) return {status:'preview',text}
  if (input.confirm!==text) fail('INVALID_PARAMS','确认内容不一致')
  // Never evict an in-flight delivery or a receipt for the current revision.
  const kept=entries.filter((e,i)=>i>=entries.length-31 || e.version===input.version || (e.status==='pending' && Date.now()-e.at<=30000))
  if (kept.length>=128) fail('QUOTA_EXCEEDED','频道发送记录已满，请核对频道')
  const entry:Entry={version:input.version,nodeId:input.nodeId,at:Date.now(),status:'pending'}
  await api.storage.set(key,[...kept,entry],{ifRevision:ledger?.revision??0})
  try {
    await current()
    try {
      await api.messages.send({text})
      entry.status='sent'
    } catch (e:any) {
      entry.status=['PERMISSION_DENIED','CAPABILITY_DENIED','INVALID_PARAMS'].includes(e?.code)?'failed':'unknown'
    }
  } catch { entry.status='failed' }
  try {
    const latest=await api.storage.get<Entry[]>(key)
    if (!latest) return {status:'unknown'}
    await api.storage.set(key,latest.value.map(e=>e.version===entry.version && e.nodeId===entry.nodeId?entry:e),
      {ifRevision:latest.revision})
    return {status:entry.status}
  } catch { return {status:'unknown'} }
}
