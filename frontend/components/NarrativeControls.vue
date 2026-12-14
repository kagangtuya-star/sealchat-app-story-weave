<script setup lang="ts">
import { computed, ref } from 'vue'
import type { BoardCommand, BoardSnapshot, NarrativeNode } from '../../shared/types'
import Icon from '../ui/Icon.vue'
const props=defineProps<{node:NarrativeNode; board:BoardSnapshot; manage:boolean; busy:boolean}>()
defineEmits<{commit:[command:BoardCommand];preview:[command:BoardCommand]}>()
const delta=ref(1),seconds=ref(300)
const progress=computed(()=>['clock','resource'].includes(props.node.type))
const manual=computed(()=>props.board.edges.some(e=>e.source===props.node.id && e.event==='manual' && e.enabled!==false))
const presets=[60,300,600,1800]
</script>
<template>
  <section v-if="node.task" class="group-box">
    <h4>子任务</h4>
    <button v-for="(step,i) in node.task.steps" :key="i" type="button" class="check-row" :class="{done:step.done}"
      :disabled="!manage || busy || node.task.status!=='open'" @click="$emit('commit',{type:'check',nodeId:node.id,index:i})">
      <span class="box"><Icon v-if="step.done" name="check" :size="14"/></span>{{ step.title }}
    </button>
    <button v-if="!board.canManage && board.canInteract && node.task.status==='open'" type="button" class="btn primary wide" :disabled="busy"
      @click="$emit('commit',{type:'claim',nodeId:node.id})">{{ node.assignees.includes(board.userId)?'退出参与':'认领任务' }}</button>
    <div v-if="manage" class="seg">
      <button v-for="(label,action) in {finish:'完成',fail:'失败',reopen:'重开'}" :key="action" type="button" class="btn" :disabled="busy" @click="$emit('preview',{type:action,nodeId:node.id})">{{ label }}</button>
    </div>
  </section>
  <section v-if="node.ballot" class="group-box">
    <h4>选项 <small>截止 {{ new Date(node.ballot.deadline).toLocaleString() }}</small></h4>
    <button v-for="(option,i) in node.ballot.options" :key="i" type="button" class="vote-row"
      :class="{won:node.ballot.result===i, mine:node.ballot.votes.some(v=>v.user===board.userId && v.option===i)}"
      :disabled="busy || node.ballot.result!==undefined || (!manage && (!board.canInteract || board.canManage))"
      @click="manage?$emit('preview',{type:'settle',nodeId:node.id,option:i}):$emit('commit',{type:'vote',nodeId:node.id,option:i})">
      {{ node.ballot.result===i?'已选定':manage?'结算':node.ballot.votes.some(v=>v.user===board.userId && v.option===i)?'已投':'' }} {{ option }} · {{ node.ballot.totals?.[i] }} 票
    </button>
  </section>
  <section v-if="manage && (progress || node.timer || manual)" class="group-box">
    <h4>推进</h4>
    <div v-if="progress" class="inline">
      <label class="field compact">增减<input v-model.number="delta" type="number" min="-12" max="12"/></label>
      <button type="button" class="btn" :disabled="busy || node.paused" @click="$emit('preview',{type:'adjust',nodeId:node.id,delta})">预演</button>
    </div>
    <template v-if="node.timer">
      <div class="inline">
        <label class="field compact">时长（秒）<input v-model.number="seconds" type="number" min="1" max="2592000"/></label>
        <button type="button" class="btn" :disabled="busy" @click="$emit('commit',{type:'restart',nodeId:node.id,seconds})">新一轮</button>
      </div>
      <div class="chips">
        <button v-for="s in presets" :key="s" type="button" class="chip" :aria-pressed="seconds===s" @click="seconds=s">{{ s/60 }} 分</button>
      </div>
    </template>
    <div class="inline">
      <button v-if="(progress || node.timer) && !node.timer?.ended" type="button" class="btn" :disabled="busy"
        @click="$emit('commit',{type:node.paused?'resume':'pause',nodeId:node.id})"><Icon :name="node.paused?'play':'pause'" :size="16"/>{{ node.paused?'恢复':'暂停' }}</button>
      <button v-if="manual" type="button" class="btn" :disabled="busy" @click="$emit('preview',{type:'manual',nodeId:node.id})"><Icon name="rule" :size="16"/>手动触发</button>
    </div>
  </section>
</template>
