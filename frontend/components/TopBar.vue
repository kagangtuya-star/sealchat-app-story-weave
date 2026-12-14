<script setup lang="ts">
import { computed } from 'vue'
import type { BoardSnapshot } from '../../shared/types'
import Icon from '../ui/Icon.vue'
import IconButton from '../ui/IconButton.vue'
import { vTip } from '../ui/tip'
import { menu, toggleMenu } from '../ui/menu'
import { useDirectory } from '../session/useMemberDirectory'
const {label}=useDirectory()

const props = defineProps<{ board: BoardSnapshot; manage: boolean; preview: boolean; arrange: boolean; members: string[]; member: string }>()
const emit = defineEmits<{ mode: [arrange: boolean]; preview: [] }>()
const people = computed(() => [props.board.userId, ...props.members])
const shown = computed(() => people.value.slice(0, 3))
function hue(id: string) {
  let v = 0
  for (const c of id) v = (v * 31 + c.charCodeAt(0)) % 360
  return v
}
</script>
<template>
  <header class="topbar">
    <button type="button" class="scene chrome" aria-label="节点列表" :aria-expanded="menu.id==='navigator'" @click="toggleMenu('navigator',$event)">
      <span class="scene-mark" aria-hidden="true"><Icon name="scenes" :size="16"/></span>
      <span class="scene-name">{{ board.title }}</span>
      <span v-if="board.live && board.live!==board.sceneId" class="badge warn">备团</span>
      <Icon name="chevronDown" :size="14" class="caret"/>
    </button>

    <div v-if="preview" class="preview-pill chrome" role="status">
      <Icon name="eye" :size="16"/><span class="grow">{{ member ? label(member)+' 的视角' : '公开视角' }}</span>
      <button type="button" class="btn small" @click="emit('preview')">退出预览</button>
    </div>
    <nav v-else-if="manage" class="modes chrome" aria-label="工作模式">
      <button type="button" aria-label="主持" :aria-pressed="!arrange" v-tip="['主持','Tab']" @click="emit('mode',false)"><Icon name="host" :size="16"/><span>主持</span></button>
      <button type="button" aria-label="编排" :aria-pressed="arrange" v-tip="['编排','Tab']" @click="emit('mode',true)"><Icon name="arrange" :size="16"/><span>编排</span></button>
    </nav>

    <div class="top-actions">
      <button type="button" class="presence chrome" :aria-label="`在线 ${people.length}`" v-tip="`在线 ${people.length}`" :aria-expanded="menu.id==='presence'" @click="toggleMenu('presence',$event)">
        <span v-for="id in shown" :key="id" class="avatar" :title="label(id)" :style="{'--h':hue(id)}">{{ Array.from(label(id))[0]?.toUpperCase() }}</span>
        <span v-if="people.length>3" class="avatar more">+{{ people.length-3 }}</span>
      </button>
      <div class="chrome action-group">
        <span v-if="!manage && !preview && !board.canInteract" class="badge">只读</span>
        <IconButton v-if="board.canManage && !preview" icon="eye" label="玩家预览" @click="emit('preview')"/>
        <IconButton icon="palette" label="主题" :pressed="menu.id==='themes'" @click="toggleMenu('themes',$event)"/>
        <IconButton icon="sliders" label="设置" :pressed="menu.id==='settings'" @click="toggleMenu('settings',$event)"/>
      </div>
    </div>
  </header>
</template>
