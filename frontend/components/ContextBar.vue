<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { BoardCommand, NarrativeNode } from '../../shared/types'
import IconButton from '../ui/IconButton.vue'
import { vTip } from '../ui/tip'
import { menu, toggleMenu } from '../ui/menu'

// Floating actions for the current selection: sits above the selection, flips below, never leaves the visible frame.
const props = defineProps<{
  nodes: NarrativeNode[]; arrange: boolean; busy: boolean
  rect: { left: number; top: number; right: number; bottom: number }; inset: { top: number; right: number; bottom: number; left: number }
}>()
const emit = defineEmits<{
  send: [command: BoardCommand]; inspect: []; remove: []; duplicate: []; rule: []; relation: []
  align: [axis: 'x' | 'y', spread: boolean]; group: []
}>()
const root = ref<HTMLElement>()
const size = ref({ w: 0, h: 0 })
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(() => { if (root.value) size.value = { w: root.value.offsetWidth, h: root.value.offsetHeight } })
  if (root.value) observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())
const style = computed(() => {
  const r = props.rect, m = props.inset, { w, h } = size.value
  const minX = m.left + 8, maxX = innerWidth - m.right - 8 - w
  const x = Math.max(minX, Math.min((r.left + r.right) / 2 - w / 2, maxX))
  let y = r.top - h - 12
  if (y < m.top + 8) y = r.bottom + 12
  if (y + h > innerHeight - m.bottom - 8) y = Math.max(m.top + 8, Math.min(r.top - h - 12, innerHeight - m.bottom - 8 - h))
  return { transform: `translate(${Math.round(x)}px,${Math.round(y)}px)`, visibility: w ? 'visible' : 'hidden' } as const
})
const one = computed(() => props.nodes.length === 1 ? props.nodes[0] : undefined)
const progress = computed(() => !!one.value && ['clock', 'resource'].includes(one.value.type))
const lockedAny = computed(() => props.nodes.some(n => n.locked))
const adjust = (delta: number) => one.value && emit('send', { type: 'adjust', nodeId: one.value.id, delta })
</script>
<template>
  <div ref="root" class="context-bar chrome" role="toolbar" :aria-label="one ? one.title : `已选 ${nodes.length} 项`" :style="style" @pointerdown.stop @dblclick.stop>
    <template v-if="one">
      <template v-if="progress && !one.points">
        <IconButton icon="minus" :label="'减少'" :disabled="busy || one.locked || one.paused || one.value===0" @click="adjust(-1)"/>
        <span class="cb-value" :class="one.tone">{{ one.value }}/{{ one.segments }}</span>
        <IconButton icon="plus" :label="'增加'" :disabled="busy || one.locked || one.paused || one.value>=one.segments" @click="adjust(1)"/>
        <IconButton :icon="one.paused?'play':'pause'" :label="one.paused?'恢复':'暂停'" :disabled="busy"
          @click="emit('send',{type:one.paused?'resume':'pause',nodeId:one.id})"/>
        <span class="sep"/>
      </template>
      <template v-else-if="one.timer && !one.timer.ended">
        <IconButton :icon="one.paused?'play':'pause'" :label="one.paused?'恢复':'暂停'" :disabled="busy"
          @click="emit('send',{type:one.paused?'resume':'pause',nodeId:one.id})"/>
        <span class="sep"/>
      </template>
      <IconButton v-if="!one.image && !one.points" :icon="one.hidden?'eyeOff':'eye'" :label="one.hidden?'公开':'隐藏'" :pressed="one.hidden" :disabled="busy"
        @click="emit('send',{type:'visibility',nodeId:one.id,hidden:!one.hidden})"/>
      <template v-if="arrange && !one.points">
        <IconButton icon="rule" label="建立联动" :disabled="busy" @click="emit('rule')"/>
        <IconButton icon="relation" label="关系" :disabled="busy" @click="emit('relation')"/>
      </template>
      <IconButton :icon="one.locked?'lock':'unlock'" :label="one.locked?'解锁':'锁定'" :pressed="!!one.locked" :disabled="busy"
        @click="emit('send',{type:'style',nodeId:one.id,style:{locked:!one.locked}})"/>
      <IconButton icon="copy" label="创建副本" shortcut="Ctrl+D" :disabled="busy || one.locked" @click="emit('duplicate')"/>
      <IconButton icon="trash" label="删除" shortcut="Del" class="danger" :disabled="busy || one.locked" @click="emit('remove')"/>
      <IconButton icon="more" label="更多" :pressed="menu.id==='node-more'" @click="toggleMenu('node-more',$event)"/>
      <template v-if="!one.points">
        <span class="sep"/>
        <IconButton icon="panel" label="属性" shortcut="Enter" @click="emit('inspect')"/>
      </template>
    </template>
    <template v-else>
      <span class="cb-count" v-tip="'已选'">{{ nodes.length }}</span>
      <span class="sep"/>
      <IconButton icon="alignLeft" label="左对齐" @click="emit('align','x',false)" :disabled="busy || lockedAny"/>
      <IconButton icon="alignTop" label="顶对齐" @click="emit('align','y',false)" :disabled="busy || lockedAny"/>
      <IconButton icon="spreadX" label="水平等距" @click="emit('align','x',true)" :disabled="busy || lockedAny || nodes.length<3"/>
      <IconButton icon="spreadY" label="垂直等距" @click="emit('align','y',true)" :disabled="busy || lockedAny || nodes.length<3"/>
      <span class="sep"/>
      <IconButton icon="frame" label="分组" :disabled="busy" @click="emit('group')"/>
      <IconButton icon="copy" label="复制选区" shortcut="Ctrl+D" :disabled="busy" @click="emit('duplicate')"/>
      <IconButton icon="trash" label="删除" shortcut="Del" class="danger" :disabled="busy" @click="emit('remove')"/>
    </template>
  </div>
</template>
