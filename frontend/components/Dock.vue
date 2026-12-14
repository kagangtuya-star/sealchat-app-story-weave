<script setup lang="ts">
import { computed } from 'vue'
import type { BoardSnapshot } from '../../shared/types'
import IconButton from '../ui/IconButton.vue'
import Icon from '../ui/Icon.vue'
import { vTip } from '../ui/tip'
import { menu, toggleMenu } from '../ui/menu'
import { drawTools, toolIcons, toolKeys, tools, type Tool } from '../canvas/geometry'

const props = defineProps<{
  board: BoardSnapshot; manage: boolean; arrange: boolean; preview: boolean; busy: boolean; tool: Tool; ink: string
  laser: boolean; following: boolean; compact?: boolean
}>()
const emit = defineEmits<{ tool: [t: Tool]; quick: [kind: 'resource' | 'note']; undo: []; redo: []; rule: []; laser: []; follow: []; ink: [c: string] }>()
const drawing = computed(() => (drawTools as readonly string[]).includes(props.tool))
// GMs always have the pen; players see it too and can use it once the GM opens drawing to them.
const showDraw = computed(() => !props.preview && (props.manage || props.board.canInteract))
const canDraw = computed(() => showDraw.value && !!props.board.canDraw)
const drawIcon = computed(() => drawing.value ? toolIcons[props.tool] : 'draw')
const inks = ['#e67954', '#f2c14e', '#5bc8a6', '#5aa9f0', '#b38cf5', '#f07aa8', '#f4f4f5', '#1f2328']
const pick = (t: Tool) => emit('tool', props.tool === t && t !== 'select' ? 'select' : t)
</script>
<template>
  <div class="dock-wrap">
    <div v-if="drawing && tool!=='erase'" class="tool-options chrome" role="toolbar" aria-label="笔刷">
      <button v-for="c in inks" :key="c" type="button" class="ink" :style="{'--c':c}" :aria-label="'笔色 '+c" :aria-pressed="ink===c" @click="emit('ink',c)"/>
      <label class="ink custom" :style="{'--c':ink}" v-tip="'自定义颜色'"><input type="color" :value="ink" aria-label="笔色" @input="emit('ink',($event.target as HTMLInputElement).value)"/></label>
      <span class="sep"/>
      <IconButton icon="close" label="退出绘制" :size="18" @click="emit('tool','select')"/>
    </div>
    <nav class="dock chrome" role="toolbar" aria-label="画板工具栏">
      <div class="dock-group">
        <IconButton v-for="t in (arrange ? ['select','hand','box'] as const : ['select','hand'] as const)" :key="t" :class="{'hide-touch':t==='hand'}"
          :icon="toolIcons[t]" :label="tools[t]" :shortcut="toolKeys[t]" :pressed="tool===t" @click="pick(t)"/>
      </div>

      <template v-if="manage">
        <span class="sep"/>
        <div class="dock-group">
          <template v-if="!compact">
          <IconButton icon="clock" label="时钟" class="create" :disabled="busy" :pressed="menu.id==='clock'" @click="toggleMenu('clock',$event)"><Icon name="chevronDown" :size="12" class="caret"/></IconButton>
          <IconButton icon="resource" label="资源" class="create" :disabled="busy" @click="emit('quick','resource')"/>
          <IconButton icon="note" label="信息卡" class="create" :disabled="busy" @click="emit('quick','note')"/>
          </template>
          <IconButton icon="plus" label="画板工具" :disabled="busy" :pressed="menu.id==='create'" @click="toggleMenu('create',$event,compact?{full:true}:undefined)"/>
        </div>
        <span class="sep"/>
        <div class="dock-group">
          <IconButton v-if="showDraw" :icon="drawIcon" label="绘制" :pressed="drawing || menu.id==='draw'" @click="toggleMenu('draw',$event)"><Icon name="chevronDown" :size="12" class="caret"/></IconButton>
          <IconButton v-if="arrange" icon="rule" label="联动" :disabled="busy" @click="emit('rule')"/>
        </div>
        <span class="sep"/>
        <div class="dock-group">
          <button type="button" class="ib labelled" aria-label="推进" v-tip="'批量推进'" :aria-pressed="menu.id==='advance'" :disabled="busy" @click="toggleMenu('advance',$event)">
            <Icon name="advance" :size="18"/><span>推进</span>
          </button>
        </div>
        <span class="sep"/>
        <div class="dock-group">
          <IconButton icon="undo" label="撤销" shortcut="Ctrl+Z" :class="{unavailable:!board.canUndo}" :disabled="busy || !board.canUndo" @click="emit('undo')"/>
          <IconButton icon="redo" label="重做" shortcut="Ctrl+Shift+Z" :class="{unavailable:!board.canRedo}" :disabled="busy || !board.canRedo" @click="emit('redo')"/>
        </div>
      </template>

      <template v-else>
        <template v-if="board.canInteract || showDraw">
          <span class="sep"/>
          <div class="dock-group">
            <IconButton v-if="board.canInteract" icon="laser" :label="laser?'关闭激光':'激光指示'" :pressed="laser" @click="emit('laser')"/>
            <IconButton v-if="showDraw" :icon="drawIcon" label="公开绘制" :class="{locked:!canDraw}" :aria-disabled="!canDraw"
              :desc="canDraw?undefined:'GM 尚未开放绘制'" :pressed="drawing || menu.id==='draw'" @click="canDraw && toggleMenu('draw',$event)"/>
          </div>
        </template>
        <template v-if="!preview">
          <span class="sep"/>
          <button type="button" class="ib labelled" :aria-pressed="following" :aria-label="following?'退出跟随':'跟随 GM'" v-tip="following?'退出跟随':'跟随 GM'" @click="emit('follow')">
            <Icon name="follow" :size="18"/><span>{{ following?'跟随中':'跟随' }}</span>
          </button>
        </template>
      </template>
    </nav>
  </div>
</template>
