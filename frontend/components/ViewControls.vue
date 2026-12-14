<script setup lang="ts">
import IconButton from '../ui/IconButton.vue'
import { vTip } from '../ui/tip'
defineProps<{ zoom: number; overview: boolean }>()
defineEmits<{ zoomBy: [f: number]; fit: []; reset: []; overview: [] }>()
</script>
<template>
  <nav class="view chrome" aria-label="视图">
    <IconButton icon="map" label="小地图" class="hide-narrow" :pressed="overview" @click="$emit('overview')"/>
    <span class="sep hide-narrow"/>
    <IconButton icon="minus" label="缩小" shortcut="-" class="hide-touch" @click="$emit('zoomBy',.8)"/>
    <button type="button" class="zoom-value" aria-label="100%" v-tip="['100%','Shift+0']" @click="$emit('reset')">{{ Math.round(zoom*100) }}%</button>
    <IconButton icon="plus" label="放大" shortcut="+" class="hide-touch" @click="$emit('zoomBy',1.25)"/>
    <IconButton icon="fit" label="全景" shortcut="Shift+1" @click="$emit('fit')"/>
  </nav>
</template>
