<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position } from '@xyflow/vue'
import type { NarrativeNode } from './view-types'

const props = defineProps<{
  id: string
  selected?: boolean
  data: { node: NarrativeNode; manage: boolean; interact: boolean; busy: boolean; userId: string; links: boolean }
}>()
const emit = defineEmits<{
  adjust: [id: string, delta: number]
  claim: [id: string]
}>()
const n = computed(() => props.data.node)
const full = computed(() => n.value.type === 'clock' && n.value.value >= n.value.segments)
const stateText = computed(() => n.value.paused ? '已暂停' : full.value ? (n.value.tone === 'crisis' ? '危机触发' : '目标达成') : n.value.type === 'note' ? '场景信息' : '进行中')
const pieces = computed(() => Array.from({ length: Math.max(1, n.value.segments) }, (_, index) => {
  const start = -90 + index * 360 / n.value.segments + 4
  const end = -90 + (index + 1) * 360 / n.value.segments - 4
  const xy = (degree: number) => [70 + 52 * Math.cos(degree * Math.PI / 180), 70 + 52 * Math.sin(degree * Math.PI / 180)]
  const a = xy(start), b = xy(end)
  return `M ${a[0]} ${a[1]} A 52 52 0 ${end - start > 180 ? 1 : 0} 1 ${b[0]} ${b[1]}`
}))
const claimed = computed(() => n.value.assignees.includes(props.data.userId))
const claimable = computed(() => n.value.type === 'clock' && n.value.tone === 'goal' && !n.value.hidden && !n.value.paused && !full.value)
</script>

<template>
  <article class="story-node" :class="[n.tone, { selected, hidden: n.hidden, completed: full, paused: n.paused }]">
    <Handle type="target" :position="Position.Left" :is-connectable="data.manage && data.links" :style="{opacity: data.manage && data.links ? 1 : 0}" />
    <div class="node-drag-handle node-heading">
      <span class="node-kind">{{ n.type === 'clock' ? '叙事时钟' : n.type === 'resource' ? '共享资源' : '场景卡片' }}</span>
      <span class="node-visibility">{{ n.hidden ? '仅 GM' : '公开' }}</span>
    </div>
    <h2>{{ n.title }}</h2>
    <div v-if="n.type === 'clock'" class="clock-area">
      <svg class="clock" viewBox="0 0 140 140" aria-hidden="true">
        <path v-for="(piece, i) in pieces" :key="i" :d="piece" class="clock-piece" :class="{ filled: i < n.value }" />
        <text x="70" y="74" class="clock-number">{{ n.value }}<tspan class="clock-total"> / {{ n.segments }}</tspan></text>
        <text x="70" y="94" class="clock-state">{{ stateText }}</text>
      </svg>
      <div class="clock-explanation">
        <p>{{ n.description || '让故事决定何时推进。' }}</p>
        <div v-if="data.manage" class="stepper nodrag nowheel">
          <button :aria-label="n.title + '减少一格'" :disabled="data.busy || n.value <= 0 || n.paused" @click.stop="emit('adjust', id, -1)">−</button>
          <span>推进局势</span>
          <button :aria-label="n.title + '增加一格'" :disabled="data.busy || n.value >= n.segments || n.paused" @click.stop="emit('adjust', id, 1)">+</button>
        </div>
      </div>
    </div>
    <div v-else-if="n.type === 'resource'" class="resource-area">
      <button v-if="data.manage" class="nodrag" :aria-label="n.title + '减少一份'" :disabled="data.busy || n.value <= 0 || n.paused" @click.stop="emit('adjust', id, -1)">−</button>
      <strong>{{ n.value }}<small> / {{ n.segments }}</small></strong>
      <button v-if="data.manage" class="nodrag" :aria-label="n.title + '增加一份'" :disabled="data.busy || n.value >= n.segments || n.paused" @click.stop="emit('adjust', id, 1)">+</button>
    </div>
    <p v-else class="note-body">{{ n.description || '点击卡片编辑当前局势。' }}</p>
    <footer class="node-footer nodrag">
      <div class="assignees">
        <span v-for="who in n.assignees.slice(0, 4)" :key="who" class="avatar" :title="who">{{ who.slice(0, 1).toUpperCase() }}</span>
        <span class="assignment-count">{{ n.assignees.length ? n.assignees.length + ' 人参与' : '尚未认领' }}</span>
      </div>
      <button v-if="data.interact && claimable" class="claim-button" :class="{ claimed }" :disabled="data.busy" @click.stop="emit('claim', id)">{{ claimed ? '退出参与' : '我来处理' }}</button>
      <span v-else-if="n.hidden" class="quiet">待揭露</span>
    </footer>
    <Handle type="source" :position="Position.Right" :is-connectable="data.manage && data.links && n.type !== 'note'" :style="{opacity: data.manage && data.links && n.type !== 'note' ? 1 : 0}" />
  </article>
</template>
