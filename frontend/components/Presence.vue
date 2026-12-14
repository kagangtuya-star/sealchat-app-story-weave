<script setup lang="ts">
import type { BoardSnapshot } from '../../shared/types'
import Icon from '../ui/Icon.vue'
import MemberSelect from '../ui/MemberSelect.vue'
import {useDirectory} from '../session/useMemberDirectory'
const {label}=useDirectory()
const props = defineProps<{ board: BoardSnapshot; members: string[]; manage: boolean; preview: boolean; busy: boolean }>()
const member = defineModel<string>('member', { required: true })
defineEmits<{ preview: []; drawing: [user: string, allow: boolean] }>()
</script>
<template>
  <div class="menu presence-menu">
    <h4>织网在线 {{ members.length+1 }}</h4>
    <p class="person-row"><span class="avatar small">{{ label(board.userId).slice(0,1) }}</span><span class="grow">{{ board.userId?label(board.userId):'公开视角' }}</span><small>本席</small></p>
    <div class="peers">
    <p v-for="id in members" :key="id" class="person-row">
      <span class="avatar small">{{ label(id).slice(0,1) }}</span><span class="grow" :title="label(id)">{{ label(id) }}</span>
      <button v-if="manage" type="button" class="btn small" :aria-label="'预览 '+label(id)" @click="member=id;$emit('preview')">预览</button>
      <button v-if="manage" type="button" class="btn small" :disabled="busy" @click="$emit('drawing',id,!board.drawers?.includes(id))">{{ board.drawers?.includes(id)?'撤销绘制':'授权绘制' }}</button>
    </p>
    </div>
    <template v-if="manage">
      <h4>成员预览与公开绘制</h4>
      <MemberSelect :selected="member?[member]:[]" :limit="1" @change="member=$event[0]||''"/>
      <div class="inline">
        <button type="button" class="btn" @click="$emit('preview')"><Icon name="eye" :size="16"/>只读预览</button>
        <button type="button" class="btn" :disabled="!member || busy" @click="$emit('drawing',member,!board.drawers?.includes(member))">
          <Icon name="pen" :size="16"/>{{ board.drawers?.includes(member)?'撤销绘制':'授权公开绘制' }}</button>
      </div>
      <h4>绘制名单 · {{ board.drawers?.length||0 }}</h4>
      <div class="chips">
        <button v-for="id in board.drawers" :key="id" type="button" class="chip" :disabled="busy" :aria-label="'撤销绘制 '+label(id)" @click="$emit('drawing',id,false)"><span class="grow">{{ label(id) }}</span> ×</button>
      </div>
    </template>
  </div>
</template>
<style scoped>
.presence-menu { grid-template-columns:minmax(0,1fr); gap:5px; max-width:calc(100vw - 36px) }
.peers { max-height:150px; overflow:auto }
.picker,.chips { margin:0 10px }
.chip { max-width:100% }
.person-row { gap:5px }
</style>
