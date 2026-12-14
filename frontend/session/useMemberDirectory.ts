import { computed, inject, provide, ref, watch, type InjectionKey, type Ref } from 'vue'
import type { BoardSnapshot, MemberList } from '../../shared/types'
import { memberLabels } from './memberLabels'
import type { Signal } from './useBoard'

const key:InjectionKey<ReturnType<typeof provideDirectory>> = Symbol('members')
export const useDirectory = () => inject(key)!

export function provideDirectory(board:Ref<BoardSnapshot|undefined>, peers:Ref<string[]>, signal:Ref<Signal|undefined>, load:()=>Promise<MemberList>) {
  const names=ref(new Map<string,string>()), online=ref<string[]>([])
  const busy=ref(false), notice=ref(''), complete=ref(false)
  let epoch=0
  watch(signal,frame=>{
    if (board.value && !board.value.canManage && frame?.kind==='online' && frame.displayName) {
      names.value.set(frame.user,frame.displayName.trim())
    }
  },{flush:'sync'})
  async function refresh() {
    if (!board.value?.canManage || busy.value) return
    const ticket=epoch
    busy.value=true
    try {
      const result=await load()
      if (ticket!==epoch) return
      if ('unavailable' in result) {
        names.value.clear()
        online.value=[]
        complete.value=false
        notice.value='未获成员读取权限，请管理员批准 members.read'
        return
      }
      for (const m of result.items) names.value.set(m.userId,m.displayName.trim())
      online.value=result.items.map(m=>m.userId)
      complete.value=!result.truncated
      notice.value=result.truncated?'频道名单仅显示前 100 人':''
    } catch {
      if (ticket===epoch) {
        complete.value=false
        online.value=[]
        notice.value='频道名单加载失败'
      }
    } finally {
      if (ticket===epoch) busy.value=false
    }
  }
  watch(()=>board.value && JSON.stringify([board.value.scope,board.value.userId,board.value.canManage]),(_,__,cleanup)=>{
    void refresh()
    const timer=board.value?.canManage ? setInterval(refresh,30000) : undefined
    cleanup(()=>{
      clearInterval(timer)
      epoch++
      names.value.clear()
      online.value=[]
      busy.value=complete.value=false
      notice.value=''
    })
  },{immediate:true,flush:'sync'})
  const ids=computed(()=>{
    const b=board.value
    return [...new Set([...peers.value,...online.value,...(b?.drawers??[]),
      ...(b?.nodes.flatMap(n=>n.grants?.map(g=>g.user)??[])??[]),...names.value.keys()])]
      .filter(id=>id!==b?.userId)
  })
  const labels=computed(()=>memberLabels([...ids.value,board.value?.userId??''],names.value))
  function label(id:string) {
    return labels.value.get(id) ?? `未知成员 · ${id.slice(-4)}`
  }
  function status(id:string) {
    return peers.value.includes(id)?'织网在线':online.value.includes(id)?'频道在线':complete.value?'离线':'状态未知'
  }
  const directory={ids,label,status,refresh,notice,busy}
  provide(key,directory)
  return directory
}
