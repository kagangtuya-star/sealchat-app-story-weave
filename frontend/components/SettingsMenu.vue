<script setup lang="ts">
import type { BoardSnapshot } from '../../shared/types'
import Icon from '../ui/Icon.vue'
defineProps<{ board: BoardSnapshot; manage: boolean; busy: boolean }>()
const links = defineModel<boolean>('links', { required: true })
const overview = defineModel<boolean>('overview', { required: true })
const snap = defineModel<boolean>('snap', { required: true })
const muted = defineModel<boolean>('muted', { required: true })
defineEmits<{ scenes: []; reset: []; sound: [] }>()
</script>
<template>
  <div class="menu settings">
    <h4>视图</h4>
    <label class="toggle-row"><Icon name="relation" :size="16"/><span>显示连线</span><input v-model="links" type="checkbox" role="switch" class="switch-input" aria-label="显示连线"/><i class="switch"/></label>
    <label class="toggle-row"><Icon name="map" :size="16"/><span>小地图</span><input v-model="overview" type="checkbox" role="switch" class="switch-input" aria-label="小地图"/><i class="switch"/></label>
    <label v-if="manage" class="toggle-row"><Icon name="grid" :size="16"/><span>网格吸附</span><input v-model="snap" type="checkbox" role="switch" class="switch-input" aria-label="网格吸附"/><i class="switch"/></label>
    <label class="toggle-row"><Icon :name="muted?'mute':'sound'" :size="16"/><span>静音</span><input v-model="muted" type="checkbox" role="switch" class="switch-input" aria-label="静音" @change="$emit('sound')"/><i class="switch"/></label>
    <template v-if="board.resources?.length">
      <h4>共享资源</h4>
      <p v-for="(r,i) in board.resources" :key="i" class="kv"><span>{{ r.title }}</span><b>{{ r.value }}/{{ r.segments }}</b></p>
    </template>
    <template v-if="manage">
      <h4>场景</h4>
      <button type="button" class="menu-row" :disabled="busy" @click="$emit('scenes')"><Icon name="scenes" :size="16"/>场景与存档<Icon name="chevronRight" :size="14" class="end"/></button>
      <details class="log">
        <summary class="menu-row"><Icon name="history" :size="16"/>结算记录</summary>
        <p v-for="entry in board.log.slice().reverse()" :key="entry.version" class="log-line"><b>#{{ entry.version }}</b>{{ entry.text }}</p>
        <p v-if="!board.log.length" class="log-line muted">—</p>
      </details>
      <button type="button" class="menu-row" :disabled="busy" @click="$emit('reset')"><Icon name="reset" :size="16"/>载入学院示例</button>
    </template>
  </div>
</template>
