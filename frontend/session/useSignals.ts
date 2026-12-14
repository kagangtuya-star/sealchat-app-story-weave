import {computed,onBeforeUnmount,ref,watch,type Ref} from 'vue'
import type {BoardSnapshot,NarrativeNode,Point} from '../../shared/types'
import type {Signal} from './useBoard'

export function useSignals(board:Ref<BoardSnapshot|undefined>,signal:Ref<Signal|undefined>,
  emit:(frame:Partial<Signal>)=>Promise<unknown>|undefined,view:Point & {zoom:number},
  center:(x:number,y:number,zoom?:number)=>void) {
  const peers=ref(new Map<string,number>()), marks=ref(new Map<string,Signal & {expires:number}>())
  const members=computed(()=>[...peers.value.keys()])
  const personal=ref<typeof view>(), laser=ref(false)
  let queued:Partial<Signal>|undefined, busy=false, pulse=0, namedPulse=Date.now()
  function follow() {
    if (personal.value) { Object.assign(view,personal.value); personal.value=undefined }
    else personal.value={...view}
  }
  function broadcast(kind:Signal['kind'],n:NarrativeNode,p:Point) {
    const b=board.value
    if (!b?.canInteract || n.hidden || (n.groupId && b.nodes.find(g=>g.id===n.groupId)?.hidden)) return
    queued={kind,nodeId:n.id,x:p.x,y:p.y}
  }
  watch(board,(b,old)=>{
    if (b?.version!==old?.version || b?.canManage!==old?.canManage) { queued=undefined; marks.value.clear() }
    if (!b) {
      peers.value.clear()
      personal.value=undefined
      laser.value=false
    }
  },{flush:'sync'})
  watch(signal,s=>{
    const b=board.value
    if (!s || !b || s.user===b.userId) return
    peers.value.set(s.user,Date.now())
    if (s.kind==='online' || s.version!==b.version || !b.nodes.some(n=>n.id===s.nodeId && !n.hidden)) return
    const old=marks.value.get(s.user)
    if (old && old.at>s.at) return
    if (s.gm && personal.value && (s.kind==='focus'||s.kind==='laser'||s.kind==='drag')) center(s.x,s.y,view.zoom)
    marks.value.set(s.user,{...s,expires:Date.now()+1200})
  },{flush:'sync'})
  const timer=setInterval(()=>{
    const now=Date.now()
    for (const [id,time] of peers.value) if (now-time>24000) peers.value.delete(id)
    for (const [id,s] of marks.value) if (now>s.expires) marks.value.delete(id)
    if (!board.value || busy) return
    if (now-pulse>8000) {
      pulse=now
      const withName=now-namedPulse>=24000
      if (withName) namedPulse=now
      void emit({kind:'online',withName})
    }
    if (queued) {
      busy=true
      void Promise.resolve(emit(queued)).finally(()=>{busy=false})
      queued=undefined
    }
  },125)
  onBeforeUnmount(()=>clearInterval(timer))
  return {members,marks,follow,following:computed(()=>!!personal.value),laser,broadcast}
}
