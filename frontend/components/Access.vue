<script setup lang="ts">
import {ref,watch} from 'vue'
import type {BoardCommand,NarrativeNode} from '../../shared/types'
import Icon from '../ui/Icon.vue'
import MemberSelect from '../ui/MemberSelect.vue'
import {useDirectory} from '../session/useMemberDirectory'
const {label,status}=useDirectory()
const props=defineProps<{node:NarrativeNode;busy:boolean;version:number}>()
const emit=defineEmits<{save:[command:BoardCommand,version:number]}>()
const selected=ref<string[]>([]), editing=ref(''), move=ref(false), advance=ref(false), hidden=ref(props.node.hidden)
const version=ref(props.version)
function edit(id='') {
  editing.value=id
  selected.value=[]
  const current=props.node.grants?.find(g=>g.user===id)
  move.value=!!current?.move
  advance.value=!!current?.advance
  hidden.value=props.node.hidden
  version.value=props.version
}
watch(()=>JSON.stringify([props.node.hidden,props.node.grants]),()=>edit())
function select(ids:string[]) {
  if (!selected.value.length && hidden.value===props.node.hidden) version.value=props.version
  selected.value=ids
}
function save(remove:boolean) {
  const grants=(props.node.grants||[]).filter(g=>g.user!==editing.value)
  if (!remove) for (const user of editing.value?[editing.value]:selected.value) {
    if (!grants.some(g=>g.user===user)) grants.push({user,move:move.value,advance:advance.value})
  }
  emit('save',{type:'access',nodeId:props.node.id,hidden:remove?props.node.hidden:hidden.value,grants},version.value)
}
</script>
<template>
  <section v-if="!node.image" class="group-box">
    <h4><Icon name="key" :size="15"/>成员授权 · {{ node.grants?.length||0 }}</h4>
    <div v-if="node.grants?.length" class="grants">
      <button v-for="g in node.grants" :key="g.user" type="button" class="chip" :disabled="busy" :aria-pressed="editing===g.user" @click="edit(editing===g.user?'':g.user)">
        <span class="grow" :title="label(g.user)">{{ label(g.user) }}</span><small v-if="status(g.user)==='离线'">离线</small>
        <small>{{ [g.move?'移动':'',g.advance?'推进':''].filter(Boolean).join('·') || '仅查看' }}</small>
      </button>
    </div>
    <div v-if="editing" class="inline"><span class="grow">编辑 · {{ label(editing) }}</span><button class="btn small" type="button" @click="edit()">取消</button></div>
    <MemberSelect v-else multiple :selected="selected" :limit="32-(node.grants?.length||0)" :granted="node.grants?.map(g=>g.user)" @change="select"/>
    <label class="check"><input v-model="hidden" type="checkbox"/>仅 GM 和名单可见</label>
    <label v-if="node.type!=='group'" class="check"><input v-model="move" type="checkbox"/>移动</label>
    <label v-if="['clock','resource'].includes(node.type)" class="check"><input v-model="advance" type="checkbox"/>推进</label>
    <div class="inline end">
      <button v-if="editing" type="button" class="btn" :disabled="busy" @click="save(true)">撤权</button>
      <button type="button" class="btn primary" :disabled="busy || (!editing && !selected.length && hidden===node.hidden)" @click="save(false)">{{ editing?'保存授权':selected.length?`授权 ${selected.length} 人`:'保存可见性' }}</button>
    </div>
  </section>
</template>
<style scoped>
.group-box { grid-template-columns:minmax(0,1fr) }
.grants { max-height:160px; overflow:auto }
.chip { width:100%; text-align:left; margin-bottom:3px }
</style>
