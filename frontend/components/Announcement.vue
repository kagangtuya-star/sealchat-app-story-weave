<script setup lang="ts">
import {ref} from 'vue'
const props=defineProps<{busy:boolean;sync?:boolean;send:(confirm?:string,retry?:boolean)=>Promise<{status:string;text?:string}>}>()
const waiting=ref(false),text=ref(''),status=ref('')
const labels:Record<string,string>=props.sync?
  {sent:'已同步',pending:'同步中',failed:'同步失败',unknown:'结果未知，请核对目标实例'}:
  {sent:'已发送',pending:'发送中，请核对频道',failed:'发送失败',unknown:'结果未知，请核对频道'}
async function request(confirm?:string) {
  const retry=!!confirm && status.value===labels.unknown
  waiting.value=true
  text.value=''
  status.value=''
  try {
    const result=await props.send(confirm,retry)
    text.value=result.text||''
    status.value=labels[result.status]||''
  } catch { status.value=confirm?labels.unknown:'无法预览，请刷新' }
  finally { waiting.value=false }
}
</script>
<template>
  <div v-if="text" class="stack">
    <p>{{ text }}</p>
    <button type="button" class="btn" :disabled="busy || waiting" @click="request(text)">{{ sync?(status===labels.unknown?'原请求重试':'确认同步时钟'):'确认发送到频道' }}</button>
    <button type="button" class="btn" @click="text=''">取消</button>
  </div>
  <button type="button" class="btn" v-else :disabled="busy || waiting" @click="request()">{{ sync?(status?'核对同步状态':'预览时钟同步'):(status?'核对发送状态':'预览频道消息') }}</button>
  <p v-if="status" role="status">{{ status }}</p>
</template>
