import { ref, shallowRef, type Ref } from 'vue'
import type { BoardCommand, BoardCommandRequest, BoardSnapshot } from '../../shared/types'

export type Simulate = (command:BoardCommand)=>Promise<{version:number;changes:string[];request:BoardCommandRequest}|undefined>
export type Confirm = (request:BoardCommandRequest)=>Promise<boolean>

// Dry-run then confirm: the server previews against one version; a stale preview is re-run instead of committed.
export function usePlan(board:Ref<BoardSnapshot|undefined>|{value:BoardSnapshot|undefined},simulate:Simulate,execute:Confirm) {
  const plan=shallowRef<Awaited<ReturnType<Simulate>>>()
  const calculating=ref(false)
  async function preview(command:BoardCommand) {
    if (calculating.value) return
    calculating.value=true
    try { plan.value=await simulate(command) }
    finally { calculating.value=false }
  }
  async function confirm() {
    if (!plan.value) return false
    if (plan.value.version!==board.value?.version) { await preview(plan.value.request.command); return false }
    const ok=await execute(plan.value.request)
    plan.value=undefined
    return ok
  }
  return {plan,calculating,preview,confirm,cancel:()=>{plan.value=undefined}}
}
