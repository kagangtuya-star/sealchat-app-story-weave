<script setup lang="ts">
import Icon from './Icon.vue'
import type { IconName } from './icons'
import { vTip } from './tip'
// `pressed` defaults to undefined (not false) so plain buttons don't announce as toggles.
withDefaults(defineProps<{ icon: IconName; label: string; shortcut?: string; pressed?: boolean; size?: number; noTip?: boolean; desc?: string }>(), { pressed: undefined })
</script>
<template>
  <button type="button" class="ib" :aria-label="label" :aria-pressed="pressed===undefined?undefined:pressed"
    :aria-keyshortcuts="shortcut" v-tip="noTip?undefined:[label,shortcut,desc]">
    <Icon :name="icon" :size="size"/>
    <slot/>
  </button>
</template>
