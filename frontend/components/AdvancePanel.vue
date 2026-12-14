<script setup lang="ts">
import { computed, ref } from 'vue'
import type { BoardSnapshot } from '../../shared/types'
import PlanView from './PlanView.vue'
import Icon from '../ui/Icon.vue'
import { usePlan, type Simulate, type Confirm } from '../session/usePlan'

const props = defineProps<{ board: BoardSnapshot; busy: boolean; simulate: Simulate; execute: Confirm; preset?: string[] }>()
const emit = defineEmits<{ close: [] }>()
const boardRef = computed(() => props.board)
const { plan, calculating, preview, confirm, cancel } = usePlan(boardRef, props.simulate, props.execute)
const clocks = computed(() => props.board.nodes.filter(n => n.type === 'clock'))
const usable = (n: { locked?: boolean; paused: boolean; value: number; segments: number }) => !n.locked && !n.paused && n.value < n.segments
const batch = ref(props.preset?.length
  ? clocks.value.filter(n => props.preset!.includes(n.id) && usable(n)).map(n => n.id)
  : clocks.value.filter(n => n.tone === 'crisis' && usable(n)).map(n => n.id))
const delta = ref(1)
async function done() {
  if (await confirm()) emit('close')
}
</script>
<template>
  <PlanView v-if="plan" :plan="plan" :current="board.version" :busy="busy || calculating" @confirm="done" @back="cancel"/>
  <form v-else class="advance" @submit.prevent="preview({type:'advance',nodeIds:batch,delta})">
    <div class="form-head"><Icon name="advance" :size="16"/><b>批量推进</b><small>{{ batch.length }}/{{ clocks.length }}</small></div>
    <div class="clock-list">
      <label v-for="n in clocks" :key="n.id" class="clock-row" :class="[n.tone,{off:!usable(n)}]">
        <input v-model="batch" type="checkbox" :value="n.id" :disabled="!usable(n)"/>
        <span class="clock-title">{{ n.title }}</span>
        <small v-if="n.hidden" class="flag">{{ n.grants?.length?'指定成员':'仅 GM' }}</small>
        <small v-if="n.locked" class="flag">已锁</small>
        <small v-if="n.paused" class="flag">已暂停</small>
        <b>{{ n.value }}/{{ n.segments }}</b>
      </label>
    </div>
    <div class="inline">
      <div class="field compact stepper-field"><span aria-hidden="true">增量</span>
        <span class="stepper">
          <button type="button" class="ib" aria-label="增量减一" @click="delta=Math.max(-12,delta-1)"><Icon name="minus" :size="16"/></button>
          <input v-model.number="delta" type="number" min="-12" max="12" required aria-label="增量"/>
          <button type="button" class="ib" aria-label="增量加一" @click="delta=Math.min(12,delta+1)"><Icon name="plus" :size="16"/></button>
        </span>
      </div>
      <button class="btn primary" :disabled="busy || calculating || !batch.length">预演推进</button>
    </div>
  </form>
</template>
