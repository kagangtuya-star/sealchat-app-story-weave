import type { ChannelAppBackendContext, SealChatBackendApi } from '@sealchat/channel-app-sdk'
import type { Actor } from './domain'
import { applyCommand, fail, preview, settleTimers, snapshot } from './domain'
import { commit, readDocument } from './storage'
import manifest from '../manifest.json'
import { announce } from './announcement'
import {clockTarget,syncClock} from './clockSync'
import { changeScene, checkScene, sceneRead, viewScene, type SceneRequest } from './scenes'

declare const sealchat: SealChatBackendApi
const images=['attachments.upload','attachments.read'].every(c=>manifest.frontend.capabilities.includes(c))
const interop=(manifest as {interop?:{imports?:Record<string,{rpc?:string[]}>}}).interop
const clocks=Object.values(interop?.imports??{}).some(spec=>spec.rpc?.includes('clock.sync'))

function actor(ctx: ChannelAppBackendContext): Actor {
  if (ctx.kind !== 'foreground' || !ctx.executionUser?.id || !ctx.channelId) fail('USER_CONTEXT_REQUIRED', '需要频道内的真实用户会话。')
  const user = ctx.executionUser!
  const canManage=user.canManageWorld===true || user.canManageChannel===true
  const scope=JSON.stringify([ctx.instance.worldId,ctx.channelId,ctx.instance.id,ctx.instance.generation])
  return { id:user.id, scope, canManage, canInteract:canManage || user.canSendMessage===true }
}

// Channel events have no recipient filter. A private target and a missing
// target are both silent, even when the caller is the GM.
sealchat.rpc.handle('board.signal',async(ctx,input:{kind:string;withName?:boolean;sceneId?:string;nodeId?:string;version?:number;x?:number;y?:number})=>{
  const viewer=actor(ctx)
  const base={user:viewer.id,gm:viewer.canManage,at:Date.now()}
  if (input?.kind==='online') {
    // Only the authenticated sender's host-provided name may accompany a pulse.
    let displayName=''
    if (input.withName===true) {
      try {
        const {items}=await sealchat.members.listOnline()
        displayName=items.find(m=>m.userId===viewer.id)?.displayName??''
      } catch { /* Presence still works without members.read. */ }
    }
    await sealchat.events.publishChannel('board.signal',{...base,kind:'online',...(displayName?{displayName}:{})})
    return null
  }
  if (!viewer.canInteract || !['cursor','laser','drag','focus'].includes(input?.kind)) return null
  const {document,sceneId}=await readDocument(sealchat.storage)
  if (sceneId && sceneId!==input.sceneId) return null
  if (document.version!==input.version) return null
  const n=document.board.nodes.find(n=>n.id===input.nodeId)
  if (!n || n.hidden || (n.groupId && !document.board.nodes.some(g=>g.id===n.groupId && !g.hidden))) return null
  const {kind,x,y}=input
  if (kind==='focus' && !viewer.canManage) return null
  if (kind==='drag' && (n.locked || (!viewer.canManage && !n.grants?.some(g=>g.user===viewer.id && g.move)))) return null
  if (typeof x!=='number'||typeof y!=='number'||!Number.isFinite(x+y)||Math.max(Math.abs(x),Math.abs(y))>12000) return null
  await sealchat.events.publishChannel('board.signal',{...base,kind,nodeId:n.id,version:document.version,x:Math.round(x),y:Math.round(y)})
  return null
})

async function wake(ctx:ChannelAppBackendContext,sceneId?:string) {
  for (let attempt=0;attempt<4;attempt++) {
    const state=await readDocument(sealchat.storage,sceneId)
    let next
    try { next=settleTimers(state.document,Date.now()) }
    catch (error:any) {
      // A failed effect must not lock the GM out of correcting the rule.
      return {...state,timerError:String(error.message)}
    }
    if (!next) return state
    try { await commit(sealchat.storage,state,next,ctx.executionId+'-timer') }
    catch (error:any) {
      if (error.code==='REVISION_CONFLICT') continue
      throw error
    }
    try { await sealchat.events.publishChannel('board.changed',{version:next.version}) } catch { /* polling repairs missed notifications */ }
    return readDocument(sealchat.storage,sceneId)
  }
  return fail('REVISION_CONFLICT','计时器正在结算，请重试')
}

sealchat.rpc.handle('board.members',async ctx=>{
  if (!actor(ctx).canManage) fail('PERMISSION_DENIED','仅 GM 可读取频道名单')
  if (!(await sealchat.capabilities.list()).includes('members.read')) return { unavailable:true }
  return sealchat.members.listOnline()
})

sealchat.rpc.handle('board.preview',async (ctx,input:unknown)=>{
  const viewer=actor(ctx)
  if (!viewer.canManage) fail('PERMISSION_DENIED','仅 GM 可预演')
  const req=input as SceneRequest
  const state=await readDocument(sealchat.storage,req?.sceneId)
  checkScene(state,req?.sceneId,req?.expectedVersion)
  return preview(state.document,viewer,input,Date.now())
})

sealchat.rpc.handle('scene.read',async(ctx,input:SceneRequest & {type:string})=>{
  const viewer=actor(ctx)
  if (!viewer.canManage) fail('PERMISSION_DENIED','仅 GM 可读取场景资料')
  const state=await readDocument(sealchat.storage,input.sceneId)
  checkScene(state,input.sceneId,input.expectedVersion)
  if (input.expectedVersion!==state.document.version) fail('REVISION_CONFLICT','场景已变化')
  return sceneRead(sealchat.storage,state,input,images)
})
sealchat.rpc.handle('scene.command',async(ctx,input:SceneRequest & {binding:{user:string;scope:string}})=>{
  const viewer=actor(ctx)
  if (input?.binding?.user!==viewer.id || input.binding.scope!==viewer.scope) fail('PERMISSION_DENIED','会话已变化')
  const target=await changeScene(sealchat.storage,viewer,input,ctx.executionId,images)
  const state=await readDocument(sealchat.storage,target)
  const response=await viewScene(sealchat.storage,state,viewer)
  try { await sealchat.events.publishChannel('board.changed',{version:response.version}) }
  catch { response.notificationPending=true }
  return response
})

async function canAnnounce(ctx:ChannelAppBackendContext) {
  return manifest.backend.capabilities.includes('messages.send') && ctx.executionUser?.canSendMessage===true &&
    (await sealchat.capabilities.list()).includes('messages.send')
}
sealchat.rpc.handle('board.announce',async(ctx,input:Parameters<typeof announce>[2])=>{
  const viewer=actor(ctx)
  if (!viewer.canManage || !await canAnnounce(ctx)) fail('PERMISSION_DENIED','未获频道发送权限')
  return announce(sealchat,viewer,input)
})

sealchat.rpc.handle('board.syncClock',async(ctx,input:Parameters<typeof syncClock>[2])=>{
  const viewer=actor(ctx)
  if (!clocks || !viewer.canManage) fail('PERMISSION_DENIED','未获时钟联动权限')
  return syncClock(sealchat,viewer,input,ctx.executionId)
})

sealchat.rpc.handle('board.get', async (ctx,input:{sceneId?:string}) => {
  const viewer = actor(ctx)
  const state = await wake(ctx,viewer.canManage?input?.sceneId:undefined)
  const view=await viewScene(sealchat.storage,state,viewer)
  if (viewer.canManage) view.canAnnounce=await canAnnounce(ctx).catch(()=>false)
  if (clocks && viewer.canManage) view.clockTarget=await clockTarget(sealchat).catch(()=>undefined)
  if (viewer.canManage && 'timerError' in state) view.timerError=state.timerError
  return view
})

// Optional lazy detail API; hidden and nonexistent nodes both return null.
sealchat.rpc.handle('board.node', async (ctx, input: { nodeId?: string }) => {
  const viewer = actor(ctx)
  const state = await wake(ctx)
  return snapshot(state.document, viewer).nodes.find(n => n.id === input?.nodeId) || null
})

sealchat.rpc.handle('board.command', async (ctx, input: unknown) => {
  const viewer = actor(ctx)
  const binding=(input as {binding?:{scope?:string;user?:string}})?.binding
  if (binding && (binding.scope!==viewer.scope || binding.user!==viewer.id)) fail('PERMISSION_DENIED','会话已变化')
  if ((input as {command?:{type?:string}})?.command?.type==='image' && (!images || !viewer.canManage || !binding)) {
    fail('PERMISSION_DENIED','当前应用未获图片上传权限')
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const req=input as SceneRequest
    const state = await wake(ctx,viewer.canManage?req?.sceneId:undefined)
    checkScene(state,req?.sceneId,req?.expectedVersion)
    let result
    try { result = applyCommand(state.document, viewer, input, Date.now()) }
    catch (error:any) {
      if (!viewer.canManage && !['PERMISSION_DENIED','NOT_FOUND','REVISION_CONFLICT'].includes(error.code)) {
        fail(error.code==='QUOTA_EXCEEDED'?'QUOTA_EXCEEDED':'INVALID_PARAMS','当前操作无法完成')
      }
      // Custom error codes are collapsed into APP_ERROR by the host.
      if (error.code==='HISTORY_CONFLICT') fail('REVISION_CONFLICT',error.message)
      throw error
    }
    if (!result.duplicate) {
      try { await commit(sealchat.storage,state,result.document,ctx.executionId) }
      catch (error) {
        if ((error as { code?: string }).code === 'REVISION_CONFLICT' && attempt < 3) continue
        throw error
      }
    }
    const response = await viewScene(sealchat.storage,{...state,document:result.document},viewer)
    // Sending the current revision again also repairs a lost notification on retry.
    try { await sealchat.events.publishChannel('board.changed', { version: result.document.version }) }
    catch { response.notificationPending = true }
    return response
  }
  return fail('REVISION_CONFLICT', '画板更新频繁，请刷新后重试。')
})
