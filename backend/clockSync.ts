import type {SealChatBackendApi} from '@sealchat/channel-app-sdk'
import {project} from '../shared/projection.ts'
import {fail,type Actor} from './model.ts'
import {readDocument} from './storage.ts'

const key='story-weave.clock-sync.v1'
const method='clock.sync'
type Target={appId:string;instanceId:string}
type Input={user:string;scope:string;sceneId:string;version:number;nodeId:string;target:Target;confirm?:string;retry?:boolean}
type Receipt={version:number;nodeId:string;user:string;target:Target;requestId:string;at:number;status:'pending'|'sent'|'unknown'|'failed'}
const same=(a:Target,b:Target)=>a?.appId===b.appId && a?.instanceId===b.instanceId

export async function clockTarget(api:SealChatBackendApi) {
  const target=await api.apps.bound('storyClock')
  const info=await target.describe()
  if (info.apiVersion!=='1.0.0' || !info.exports.rpc.some(r=>r.name===method && r.access==='write' && r.approved && r.allowed))
    fail('PERMISSION_DENIED','时钟接口未获批准或版本不兼容')
  return {appId:target.appId,instanceId:target.instanceId}
}

// v1 contract: set absolute progress, deduplicate requestId, acknowledge {applied:true}.
export async function syncClock(api:SealChatBackendApi,actor:Actor,input:Input,execution:string) {
  if (!actor.canManage || !input || input.user!==actor.id || input.scope!==actor.scope)
    fail('PERMISSION_DENIED','会话已变化')
  const current=async()=>{
    const {document,sceneId}=await readDocument(api.storage)
    if (input.sceneId!==(sceneId??'main') || document.version!==input.version)
      fail('REVISION_CONFLICT','公开场景已变化')
    const clock=project(document.board,'',false,false).nodes.find(n=>n.id===input.nodeId && n.type==='clock')
    if (!clock) fail('NOT_FOUND','公开时钟不可用')
    return {sceneId:input.sceneId,nodeId:clock.id,version:document.version,value:clock.value,segments:clock.segments,paused:clock.paused}
  }
  const data=await current()
  const target=await clockTarget(api)
  if (!same(input.target,target)) fail('REVISION_CONFLICT','绑定已变化')
  const ledger=await api.storage.get<Receipt[]>(key)
  const entries=ledger?.value??[]
  const prior=entries.find(e=>e.version===data.version && e.nodeId===data.nodeId)
  const text=`${target.appId} / ${target.instanceId} · ${data.nodeId} · ${data.value}/${data.segments}${data.paused?' · 已暂停':''}`
  if (prior) {
    if (!same(prior.target,target)) fail('REVISION_CONFLICT','请核对原目标实例')
    const status=prior.status==='pending' && Date.now()-prior.at>30000?'unknown':prior.status
    if (status!=='unknown' || prior.user!==actor.id) return {status}
    if (!input.retry) return {status,text}
  } else if (input.confirm===undefined) return {status:'preview',text}
  if (input.confirm!==text || !!input.retry!==!!prior) fail('INVALID_PARAMS','请重新确认同步')
  const entry:Receipt={target,user:actor.id,version:data.version,nodeId:data.nodeId,
    requestId:prior?.requestId??execution,at:Date.now(),status:'pending'}
  const kept=entries.filter((e,i)=>e!==prior && (e.version===data.version || i>=entries.length-31 ||
    (e.status==='pending' && Date.now()-e.at<=30000)))
  if (kept.length>=120) fail('QUOTA_EXCEEDED','请核对同步记录')
  await api.storage.set(key,[...kept,entry],{ifRevision:ledger?.revision??0})
  try {
    await current()
    if (!same(await clockTarget(api),target)) fail('REVISION_CONFLICT','绑定已变化')
    try {
      const reply=await api.apps.call<{applied:boolean}>(target,method,data,{requestId:entry.requestId})
      entry.status=reply?.applied===true?'sent':'unknown'
    } catch(e:any) {
      entry.status=['CAPABILITY_DENIED','PERMISSION_DENIED','INVALID_PARAMS'].includes(e.code)?'failed':'unknown'
    }
  } catch { entry.status='failed' }
  if (prior && entry.status==='failed') entry.status='unknown'
  try {
    const latest=await api.storage.get<Receipt[]>(key)
    if (!latest || !latest.value.some(e=>e.requestId===entry.requestId && e.at===entry.at)) return {status:'unknown'}
    await api.storage.set(key,latest.value.map(e=>e.requestId===entry.requestId?entry:e),{ifRevision:latest.revision})
    return {status:entry.status}
  } catch { return {status:'unknown'} }
}
