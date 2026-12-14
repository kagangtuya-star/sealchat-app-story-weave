<script setup lang="ts">
import Icon from '../ui/Icon.vue'
defineProps<{ plan:{version:number;changes:string[]}; current:number; busy:boolean }>()
defineEmits<{ confirm:[]; back:[] }>()
</script>
<template>
  <form class="plan" @submit.prevent="$emit('confirm')">
    <div class="plan-head"><Icon name="advance" :size="16"/><b>预演 · #{{ plan.version }}</b></div>
    <ol class="changes">
      <li v-for="(line,i) in plan.changes" :key="i">{{ line }}</li>
    </ol>
    <div class="actions">
      <button type="button" class="btn" @click="$emit('back')">返回</button>
      <button class="btn primary" :disabled="busy">{{ current===plan.version?'确认结算':'重新预演' }}</button>
    </div>
  </form>
</template>
