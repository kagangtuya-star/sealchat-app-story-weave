<script setup lang="ts">
import { reactive,watch } from 'vue'
import type { BoardCommand, NarrativeEdge, NarrativeNode, Relation } from '../../shared/types'
import Icon from '../ui/Icon.vue'
import IconButton from '../ui/IconButton.vue'
import { vTip } from '../ui/tip'
const props=defineProps<{edge?:NarrativeEdge;nodes:NarrativeNode[];source:string;target?:string;busy:boolean}>()
const emit=defineEmits<{commit:[command:BoardCommand];edit:[command:BoardCommand]}>()
const from=props.edge?.source || props.source || props.nodes[0]?.id
const draft=reactive({source:from,target:props.edge?.target || props.target || props.nodes.find(n=>n.id!==from)?.id || ''})
const relation=reactive<Relation>({label:props.edge?.label??'',direction:props.edge?.direction??'forward',line:props.edge?.line??'curve'})
const lines=[['curve','曲线'],['straight','直线'],['step','折线']] as const
const directions=[['none','无向'],['forward','正向'],['backward','反向'],['both','双向']] as const
function swap() { [draft.source,draft.target]=[draft.target,draft.source] }
watch([draft,relation],()=>{
  if (props.edge && draft.target && draft.source!==draft.target)
    emit('edit',{type:'relation',edgeId:props.edge.id,...draft,relation:{...relation}})
})
</script>
<template>
  <form class="editor" @submit.prevent="!edge && $emit('commit',{type:'relation',...draft,relation})">
    <div class="er">
      <select v-model="draft.source" aria-label="起点" required><option v-for="n in nodes" :key="n.id" :value="n.id">{{ n.title }}</option></select>
      <IconButton icon="swap" label="反转方向" :size="16" class="x" @click="swap"/>
      <select v-model="draft.target" aria-label="终点" required><option v-for="n in nodes" :key="n.id" :value="n.id">{{ n.title }}</option></select>
    </div>
    <div class="er"><input v-model="relation.label" aria-label="关系名称" placeholder="关系名称" maxlength="64"/></div>
    <div class="er">
      <div class="seg" role="group" aria-label="线型">
        <button v-for="[k,l] in lines" :key="k" type="button" :aria-pressed="relation.line===k" :aria-label="l" v-tip="l" @click="relation.line=k"><Icon :name="k" :size="16"/></button>
      </div>
      <div class="seg grow" role="group" aria-label="方向">
        <button v-for="[k,l] in directions" :key="k" type="button" :aria-pressed="relation.direction===k" @click="relation.direction=k">{{ l }}</button>
      </div>
    </div>
    <div class="foot">
      <button v-if="edge" type="button" class="btn danger" :disabled="busy" @click="$emit('commit',{type:'unlink',edgeId:edge.id})"><Icon name="trash" :size="15"/>删除关系</button>
      <button v-if="!edge" class="btn primary" :disabled="busy || !draft.target || draft.source===draft.target">保存关系</button>
      <span v-else-if="draft.source===draft.target" role="alert">起点和终点不能相同</span>
    </div>
  </form>
</template>
