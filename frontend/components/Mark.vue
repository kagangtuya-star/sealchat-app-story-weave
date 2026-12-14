<script setup lang="ts">
import { computed } from 'vue'
import type { Point } from '../../shared/types'
const props=defineProps<{tool:string;points:Point[];color:string}>()
const a=computed(()=>props.points[0]),b=computed(()=>props.points[props.points.length-1])
</script>
<template>
  <svg class="mark" :style="{color,opacity:tool==='highlight'?.5:1}" fill="none" stroke="currentColor"
    :stroke-width="tool==='highlight'?16:3" stroke-linecap="round" stroke-linejoin="round">
    <rect v-if="tool==='rect'" :x="Math.min(a.x,b.x)" :y="Math.min(a.y,b.y)" :width="Math.abs(b.x-a.x)" :height="Math.abs(b.y-a.y)"/>
    <ellipse v-else-if="tool==='ellipse'" :cx="(a.x+b.x)/2" :cy="(a.y+b.y)/2" :rx="Math.abs(a.x-b.x)/2" :ry="Math.abs(a.y-b.y)/2"/>
    <g v-else-if="tool==='arrow'">
      <line :x1="a.x" :y1="a.y" :x2="b.x" :y2="b.y"/>
      <path d="M-14 -7 L0 0 L-14 7" :transform="`translate(${b.x} ${b.y}) rotate(${Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI})`"/>
    </g>
    <polyline v-else :points="points.map(p=>`${p.x},${p.y}`).join(' ')"/>
  </svg>
</template>
