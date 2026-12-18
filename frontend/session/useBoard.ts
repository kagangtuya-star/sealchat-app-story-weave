import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { SealChatEmbed, type ChannelEmbedClient } from '@sealchat/channel-app-sdk'
import {imageType,imageUrl} from './attachment'
import type { MemberList } from '../../shared/types'
import type { BoardCommand, BoardCommandRequest, BoardSnapshot, SceneOp } from '../../shared/types'
type Request=BoardCommandRequest | {scene:true;sceneId:string;requestId:string;expectedVersion:number;command:SceneOp}

function requestId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return crypto.randomUUID()
  if (!globalThis.crypto?.getRandomValues) throw Error('当前环境无法生成请求 ID，请使用 HTTPS 或更新浏览器')
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  // UUID v4 version and variant bits.
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`
}

export function useBoard() {
  const signal=shallowRef<Signal>()
  let identity=''
  let reading:Promise<void>|undefined
  let dirty=false
  let announced=0
  const board = shallowRef<BoardSnapshot>()
  const online = ref(false)
  const uploads = ref(false)
  const uploading=ref(false)
  const photos=ref(new Map<string,string>())
  const cards = shallowRef<ChannelEmbedClient['characterCard']>()
  const error = ref('')
  const pending = shallowRef<Request>()
  const uncertain = shallowRef<Request>()
  let editing:string|undefined
  const blocked = computed(() => !online.value || !board.value || !!pending.value || !!uncertain.value)
  let client: ChannelEmbedClient | undefined
  let generation = 0
  let serial = 0
  let accepted = 0
  let stopped = false
  let timer: ReturnType<typeof setInterval>
  const unsubscribe: (() => void)[] = []

  function invalidate(identityChanged = true) {
    generation++
    reading=undefined
    dirty=false
    announced=0
    signal.value=undefined
    uploads.value=false
    uploading.value=false
    photos.value.clear()
    cards.value=undefined
    if (identityChanged) {
      editing=undefined
      identity=''
      uncertain.value = undefined
      error.value = ''
    } else if (pending.value) uncertain.value = pending.value
    pending.value = undefined
    board.value = undefined
  }

  function accept(next: BoardSnapshot, ticket: number,command=false) {
    if (ticket<accepted || next.version < Math.max(announced,board.value?.version ?? 0)) return
    accepted = ticket
    const key=JSON.stringify([next.sceneId,next.scope,next.userId,next.canManage,next.canInteract,next.canDraw,
      next.nodes.filter(n=>n.rights || (!next.canManage && n.hidden)).map(n=>[n.id,n.hidden,n.rights])])
    const lost=!next.canManage && board.value?.nodes.some(n=>!next.nodes.some(m=>m.id===n.id))
    if ((identity && identity!==key) || lost) invalidate()
    identity=key
    editing=next.canManage?next.sceneId:undefined
    if (next.canManage && client?.capabilities.includes('characterCard.read')) {
      const epoch=generation,api=client.characterCard
      void api.getStatus().then(status=>{
        if (epoch===generation && ticket===accepted) cards.value=status.available?api:undefined
      }).catch(()=>{ if (epoch===generation && ticket===accepted) cards.value=undefined })
    } else cards.value=undefined
    if (next.canManage && next.canAnnounce===undefined) next.canAnnounce=board.value?.canAnnounce
    if (command && next.canManage) next.clockTarget=board.value?.clockTarget
    const reader=client?.capabilities.includes('attachments.read')?client.attachments:undefined
    uploads.value = !!reader && !!client?.capabilities.includes('attachments.upload') && next.canManage
    const ids=new Set(next.nodes.flatMap(n=>reader && n.image?[n.image.attachmentId]:[]))
    for (const id of photos.value.keys()) if (!ids.has(id)) photos.value.delete(id)
    const epoch=generation
    if (reader) for (const id of ids) {
      if (command && photos.value.has(id)) continue
      void imageUrl(reader,id).then(url=>{
        if (generation===epoch && ticket===accepted) photos.value.set(id,url)
      }).catch(()=>{ if (generation===epoch && ticket===accepted) photos.value.delete(id) })
    }
    board.value = next
    if (next.timerError) error.value='计时结算失败 · '+next.timerError
    if (next.notificationPending) error.value = '已保存，部分席位等待同步'
  }

  function refresh():Promise<void> {
    if (reading) { dirty=true; return reading }
    const epoch=generation
    const task:Promise<void>=read().finally(()=>{
      if (generation!==epoch || task!==reading) return
      reading=undefined
      if (dirty) { dirty=false; return refresh() }
    })
    reading=task
    return reading
  }
  function notified(event:{version:number}) {
    if (!online.value || !Number.isSafeInteger(event?.version) || event.version<=announced) return
    announced=event.version
    if (event.version<=(board.value?.version??-1)) return
    // An older read may still be waiting on the transport during revocation.
    reading=undefined
    dirty=false
    void refresh()
  }
  async function read() {
    if (!client || !online.value) return
    const epoch = generation, ticket = ++serial
    try {
      const view = await client.backend.call<BoardSnapshot>('board.get', {sceneId:editing})
      if (epoch === generation) accept(view, ticket)
    } catch (e: any) {
      if (epoch !== generation || ticket < accepted) return
      invalidate(false)
      error.value = e.message || '同步失败'
    }
  }

  async function execute(request: Request, retryVote=true):Promise<boolean> {
    if (!client || !online.value || !board.value || pending.value) return false
    const epoch = generation, ticket = ++serial
    pending.value = request
    error.value = ''
    try {
      const binding={user:board.value.userId,scope:board.value.scope}
      const scene='scene' in request
      const view = await client.backend.call<BoardSnapshot>(scene?'scene.command':'board.command', {...request,binding})
      if (generation !== epoch) return false
      uncertain.value = undefined
      if (scene) {
        generation++
        uploading.value=false
        reading=undefined
        dirty=false
        accept(view,++serial)
        editing=view.sceneId
        await refresh()
      } else accept(view, ticket,true)
      return true
    } catch (e: any) {
      if (generation !== epoch) return false
      uncertain.value = /^(INVALID_PARAMS|PERMISSION_DENIED|NOT_FOUND|REVISION_CONFLICT|QUOTA_EXCEEDED|PAYLOAD_TOO_LARGE|HISTORY_CONFLICT)$/.test(e.code) ? undefined : request
      error.value = e.message || '提交结果未知'
      if (e.code === 'PERMISSION_DENIED' || e.code==='CONTEXT_CHANGED') invalidate()
      await refresh()
      // A vote replaces only this user's choice. The Worker rechecks visibility and cutoff.
      if (!('scene' in request) && retryVote && e.code==='REVISION_CONFLICT' && request.command.type==='vote' && generation===epoch && board.value) {
        pending.value=undefined
        return execute({...request,expectedVersion:board.value.version},false)
      }
      return false
    } finally {
      if (pending.value === request) pending.value = undefined
    }
  }
  function prepare<T extends BoardCommand | SceneOp>(command:T) {
    try {
      return {requestId:requestId(), command:JSON.parse(JSON.stringify(command)) as T}
    } catch (e) {
      error.value = e instanceof Error ? e.message : '无法构造请求'
      return undefined
    }
  }
  async function simulate(command:BoardCommand) {
    if (!client || blocked.value || !board.value?.canManage) return
    const epoch=generation
    const payload=prepare(command)
    if (!payload) return
    const request={sceneId:board.value.sceneId,expectedVersion:board.value.version,...payload}
    error.value=''
    try {
      const result=await client.backend.call<{version:number;changes:string[]}>('board.preview',request)
      if (epoch===generation) return {...result,request}
    } catch (e:any) {
      if (epoch===generation) { error.value=e.message || '预演失败'; await refresh() }
    }
  }
  function send(command: BoardCommand, expectedVersion = board.value?.version) {
    if (blocked.value) return Promise.resolve(false)
    const payload=prepare(command)
    if (!payload) return Promise.resolve(false)
    return execute({sceneId:board.value?.sceneId,expectedVersion,...payload})
  }
  async function browse(id:string) {
    if (blocked.value || !board.value?.canManage) return
    generation++
    uploading.value=false
    photos.value.clear()
    reading=undefined
    dirty=false
    editing=id
    board.value=undefined
    await refresh()
  }
  function change(command:SceneOp,expectedVersion:number) {
    if (blocked.value || !board.value?.canManage) return Promise.resolve(false)
    const payload=prepare(command)
    if (!payload) return Promise.resolve(false)
    return execute({scene:true,sceneId:board.value.sceneId!,expectedVersion,...payload})
  }
  async function readScene<T>(input:object) {
    if (!client || !board.value?.canManage || blocked.value) throw Error('当前无法读取')
    const epoch=generation,b=board.value
    const data=await client.backend.call<T>('scene.read',{...input,sceneId:b.sceneId,expectedVersion:b.version})
    const nodes=(data as {board?:BoardSnapshot}).board?.nodes??[]
    for (const id of new Set(nodes.flatMap(n=>n.image?[n.image.attachmentId]:[]))) {
      if (epoch!==generation || !client.capabilities.includes('attachments.read')) throw Error('无法核对图片权限')
      await imageUrl(client.attachments,id)
    }
    if (epoch!==generation || board.value?.version!==b.version) throw Error('场景已变化')
    return data
  }
  function retry() {
    if (uncertain.value) void execute(uncertain.value)
    else void refresh()
  }
  function emitSignal(frame:Partial<Signal>) {
    if (!online.value || !board.value) return
    return client?.backend.call('board.signal',{...frame,sceneId:board.value.sceneId,version:board.value.version}).catch(()=>{})
  }
  async function subscribe() {
    const epoch=generation
    try {
      for (const topic of ['board.changed','board.signal']) await client?.request('events.subscribe',{topic})
    } catch { if (epoch===generation) error.value = '实时订阅失败，正在定时同步' }
    if (epoch!==generation) return
    await refresh()
    void emitSignal({kind:'online',withName:true})
  }
  function changed() { invalidate(); void subscribe() }
  onMounted(async () => {
    try {
      client = await SealChatEmbed.connect()
      if (stopped) return client.close()
      online.value = true
      unsubscribe.push(
        client.on('event:board.signal',frame=>{ if (online.value && board.value) signal.value=frame }),
        client.on('event:board.changed', notified), client.context.onChanged(changed),
        client.permissions.onChanged(changed), client.on('capabilities.changed', changed),
        client.connection.onChanged(state => {
          online.value = state?.state === 'connected'
          invalidate(false)
          if (online.value) void subscribe()
        }),
        client.onClosed(() => { online.value = false; invalidate(); clearInterval(timer) }),
      )
      window.addEventListener('focus', refresh)
      timer = setInterval(refresh, 15000)
      await subscribe()
    } catch (e: any) { error.value = e.message || '宿主连接失败' }
  })
  onBeforeUnmount(() => {
    stopped = true
    invalidate()
    clearInterval(timer)
    window.removeEventListener('focus', refresh)
    unsubscribe.forEach(off => off())
    client?.close()
  })
  async function upload(file: File, x:number, y:number) {
    if (!client || !uploads.value || uploading.value || blocked.value) return false
    if (!imageType(file.type) || !file.size || file.size>16*1024*1024) {
      error.value='请选择不超过 16 MiB 的 PNG、JPEG 或 WebP 图片'
      return false
    }
    const epoch=generation, version=board.value?.version
    uploading.value=true
    try {
      const {attachmentId}=await client.attachments.uploadImage(file)
      if (generation!==epoch) return false
      await imageUrl(client.attachments,attachmentId)
      if (generation!==epoch || !uploads.value) return false
      return await send({type:'image',title:file.name.slice(0,60),image:{attachmentId},x:Math.round(x),y:Math.round(y)},version)
    } catch(e:any) { if (epoch===generation) error.value=e.message || '附件上传失败'; return false }
    finally { if (epoch===generation) uploading.value=false }
  }
  async function announce(nodeId:string,confirm?:string,sync=false,retry=false) {
    const b=board.value
    if (!client || blocked.value || !b || !(sync?b.clockTarget:b.canAnnounce)) throw Error('无法发送')
    return client.backend.call<{status:string;text?:string}>(sync?'board.syncClock':'board.announce',{
      ...(sync?{target:b.clockTarget,retry}:{}),
      user:b.userId,scope:b.scope,version:b.version,sceneId:b.sceneId,nodeId,confirm,
    })
  }
  async function listMembers() {
    if (!client || !board.value?.canManage) throw Error('无法读取成员')
    return client.backend.call<MemberList>('board.members',{})
  }
  return { listMembers,cards,announce,browse,change,readScene,signal, emitSignal, simulate, execute, board, online, error, blocked, pending, uncertain, send, retry, refresh, uploads, upload, uploading, photos }
}

export type Signal={user:string;gm:boolean;at:number;kind:'online'|'cursor'|'laser'|'drag'|'focus';version:number;nodeId:string;x:number;y:number;withName?:boolean;displayName?:string}
