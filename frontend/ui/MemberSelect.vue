<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useDirectory } from '../session/useMemberDirectory'
import Icon from './Icon.vue'

const props=defineProps<{ selected:string[]; granted?:string[]; limit:number; multiple?:boolean }>()
const emit=defineEmits<{ change:[ids:string[]] }>()
const {ids,label,status,notice,busy,refresh}=useDirectory()
const open=ref(false), query=ref(''), manual=ref(''), search=ref<HTMLInputElement>()
const options=computed(()=>ids.value.filter(id=>!props.selected.includes(id) &&
  `${label(id)} ${id}`.toLowerCase().includes(query.value.trim().toLowerCase())))
function toggle() {
  open.value=!open.value
  query.value=''
  if (open.value) {
    void refresh()
    nextTick(()=>search.value?.focus())
  }
}
function choose(id:string) {
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(id) || props.granted?.includes(id) ||
    props.selected.includes(id) || (props.multiple && props.selected.length>=props.limit)) return
  emit('change',props.multiple?[...props.selected,id]:[id])
  query.value=manual.value=''
  if (!props.multiple || props.selected.length+1>=props.limit) open.value=false
  else search.value?.focus()
}
function navigate(e:KeyboardEvent) {
  const controls=Array.from((e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('input,button:enabled'))
  const index=controls.indexOf(e.target as HTMLElement)
  controls[(index+(e.key==='ArrowDown'?1:-1)+controls.length)%controls.length]?.focus()
}
</script>
<template>
  <div class="picker" @keydown.esc.stop="open=false" @focusout="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node|null) && (open=false)">
    <div v-if="selected.length" class="chips">
      <button v-for="id in selected" :key="id" type="button" class="chip" :aria-label="'移除 '+label(id)"
        @click="emit('change',selected.filter(v=>v!==id))"><span class="grow">{{ label(id) }}</span> ×</button>
    </div>
    <button type="button" class="btn trigger" :aria-expanded="open" :disabled="multiple && selected.length>=limit" @click="toggle">
      {{ multiple && selected.length>=limit?'已达 32 人上限':selected.length && !multiple?'更换成员':'选择成员' }}<Icon name="chevronDown" :size="14"/>
    </button>
    <div v-if="open" class="choices" @keydown.down.prevent="navigate" @keydown.up.prevent="navigate">
      <label class="field"><input ref="search" v-model="query" placeholder="搜索昵称或 ID" aria-label="搜索成员"
        @keydown.enter.prevent="!$event.isComposing && options.length===1 && choose(options[0])"/></label>
      <div class="results">
        <button v-for="id in options" :key="id" type="button" class="option" :disabled="granted?.includes(id)"
          @mousedown.prevent @click="choose(id)">
          <span class="grow" :title="label(id)">{{ label(id) }}</span><small>{{ granted?.includes(id)?'已授权':status(id) }}</small>
        </button>
        <p v-if="!options.length" class="muted">{{ busy?'正在加载…':'没有匹配的成员' }}</p>
      </div>
    </div>
    <div v-if="notice" class="muted" role="status">{{ notice }} <button type="button" class="btn small" :disabled="busy" @click="refresh">重试</button></div>
    <details v-if="!multiple || selected.length<limit">
      <summary>通过 ID 添加</summary>
      <div class="inline">
        <label class="field grow"><input v-model.trim="manual" maxlength="80" aria-label="成员 ID" placeholder="成员 ID" @keydown.enter.prevent="choose(manual)"/></label>
        <button type="button" class="btn small" :disabled="!/^[A-Za-z0-9._:-]{1,80}$/.test(manual) || granted?.includes(manual) || selected.includes(manual)" @click="choose(manual)">选择</button>
      </div>
    </details>
  </div>
</template>
<style scoped>
.picker,.choices { display:grid; gap:6px; min-width:0; grid-template-columns:minmax(0,1fr) }
.trigger,.option { display:flex; justify-content:space-between; align-items:center; width:100% }
.choices { padding:6px; border:1px solid var(--line-soft); border-radius:var(--r-sm); background:var(--well) }
.results { max-height:165px; overflow:auto }
.option { gap:8px; padding:7px; text-align:left; font-size:13px; border-radius:var(--r-sm) }
.option:hover:not(:disabled),.option:focus-visible { background:var(--accent-soft); color:var(--accent) }
.chip { max-width:100% }
summary,.muted,small { font-size:12px; color:var(--sub) }
summary { cursor:pointer }
</style>
