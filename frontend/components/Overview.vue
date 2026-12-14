<script setup lang="ts">
import {computed} from 'vue'
import type {NarrativeNode} from '../../shared/types'
import {w,h} from '../canvas/geometry'
const props=defineProps<{nodes:NarrativeNode[];view:{x:number;y:number;zoom:number};area:{left:number;top:number;width:number;height:number}}>()
const emit=defineEmits<{locate:[n:NarrativeNode];center:[x:number,y:number]}>()
const cards=computed(()=>props.nodes.filter(n=>!n.points))
const port=computed(()=>({x:(props.area.left-props.view.x)/props.view.zoom,y:(props.area.top-props.view.y)/props.view.zoom,
  width:props.area.width/props.view.zoom,height:props.area.height/props.view.zoom}))
const box=computed(()=>{
  const all=[...cards.value.map(n=>({x:n.x,y:n.y,r:n.x+w(n),b:n.y+h(n)})),{x:port.value.x,y:port.value.y,r:port.value.x+port.value.width,b:port.value.y+port.value.height}]
  const x=Math.min(...all.map(v=>v.x))-40,y=Math.min(...all.map(v=>v.y))-40
  return {x,y,width:Math.max(...all.map(v=>v.r))-x+40,height:Math.max(...all.map(v=>v.b))-y+40}
})
function jump(e:MouseEvent) {
  const svg=e.currentTarget as SVGSVGElement, r=svg.getBoundingClientRect(), b=box.value
  const scale=Math.max(b.width/r.width,b.height/r.height)
  const ox=(r.width*scale-b.width)/2, oy=(r.height*scale-b.height)/2
  emit('center',b.x-ox+(e.clientX-r.left)*scale,b.y-oy+(e.clientY-r.top)*scale)
}
</script>
<template>
  <svg v-if="cards.length" class="overview chrome" :viewBox="`${box.x} ${box.y} ${box.width} ${box.height}`" aria-label="小地图" @click="jump">
    <rect v-for="n in cards" :key="n.id" class="mini" :class="[n.tone,n.type,{secret:n.hidden}]" :x="n.x" :y="n.y" :width="w(n)" :height="h(n)" rx="6"
      @click.stop="$emit('locate',n)">
      <title>{{ n.title }}</title>
    </rect>
    <rect class="port" :x="port.x" :y="port.y" :width="port.width" :height="port.height" rx="4"/>
  </svg>
</template>
