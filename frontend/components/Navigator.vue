<script setup lang="ts">
import { computed, ref } from 'vue'
import type { BoardSnapshot, NarrativeNode } from '../../shared/types'
import Icon from '../ui/Icon.vue'
import { kindIcon } from './labels'
const props = defineProps<{ board: BoardSnapshot; nodes: NarrativeNode[]; manage: boolean; busy: boolean }>()
defineEmits<{ locate: [n: NarrativeNode]; scenes: []; browse: [id: string] }>()
const query = ref('')
const list = computed(() => props.nodes.filter(n => !n.points && n.title.includes(query.value.trim())))
const scenes = computed(() => (props.board.library ?? []).filter(s => s.kind === 'scene'))
</script>
<template>
  <div class="menu navigator">
    <div v-if="manage && scenes.length>1" class="scene-list">
      <h4>场景</h4>
      <button v-for="s in scenes" :key="s.id" type="button" class="menu-row" :aria-pressed="s.id===board.sceneId" :disabled="busy"
        @click="s.id!==board.sceneId && $emit('browse',s.id)">
        <Icon :name="s.id===board.live?'host':'scenes'" :size="16"/>{{ s.name }}<small v-if="s.id===board.live" class="end">公开</small>
      </button>
    </div>
    <label class="search"><Icon name="search" :size="16"/><input v-model="query" type="search" aria-label="搜索" placeholder="搜索节点" autofocus/></label>
    <div class="node-list">
      <button v-for="n in list" :key="n.id" type="button" class="menu-row" @click="$emit('locate',n)">
        <Icon :name="kindIcon[n.type] ?? 'note'" :size="16" :class="n.tone"/>
        <span class="grow">{{ n.title }}</span>
        <small v-if="n.hidden" class="flag">{{ manage && !n.grants?.length?'仅 GM':'指定成员' }}</small>
        <small v-if="['clock','resource'].includes(n.type)" class="num">{{ n.value }}/{{ n.segments }}</small>
      </button>
      <p v-if="!list.length" class="muted pad">—</p>
    </div>
    <button v-if="manage" type="button" class="menu-row footer-row" :disabled="busy" @click="$emit('scenes')"><Icon name="scenes" :size="16"/>场景与存档<Icon name="chevronRight" :size="14" class="end"/></button>
  </div>
</template>
