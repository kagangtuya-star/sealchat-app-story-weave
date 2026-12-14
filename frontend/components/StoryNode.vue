<script setup lang="ts">
import { computed, nextTick, ref, watch, onBeforeUnmount } from 'vue'
import type { NarrativeNode, BoardCommand } from '../../shared/types'
import Mark from './Mark.vue'
import Icon from '../ui/Icon.vue'
import { vTip } from '../ui/tip'
import { kindIcon, kindLabel, toneLabel } from './labels'
import {w,h} from '../canvas/geometry'
const props = defineProps<{
  node: NarrativeNode; manage: boolean; interact: boolean; arrange: boolean
  user: string; busy: boolean; selected: boolean; photo?:string; renaming?:boolean; hot?:boolean
}>()
const emit = defineEmits<{
  send: [command: BoardCommand]; drag: [e: PointerEvent]; link: [e: PointerEvent]; select: [e: MouseEvent]
  open: []; rename: [title?: string]; editTitle: []
}>()
const n = computed(() => props.node)
const failed=ref(false)
watch(()=>props.photo,()=>{failed.value=false})
const progress = computed(()=>['clock','resource'].includes(n.value.type))
const full = computed(() => n.value.value >= n.value.segments)
const movable = computed(() => props.arrange || !!n.value.rights?.move)
const now=ref(Date.now())
const tick=props.node.timer||props.node.ballot?setInterval(()=>now.value=Date.now(),1000):undefined
onBeforeUnmount(()=>clearInterval(tick))
const countdown=computed(()=>{
  const t=n.value.timer
  if (!t) return ''
  const seconds=Math.max(0,Math.ceil((n.value.paused?t.remaining:t.deadline-now.value)/1000))
  return t.ended?'已结束':seconds?Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'待结算'
})
const status = computed(() => {
  const v = n.value
  if (v.paused) return '已暂停'
  if (v.type === 'clock') return full.value ? '已完成' : toneLabel[v.tone]
  if (v.task) return {open:'进行中',done:'已完成',failed:'失败'}[v.task.status]
  if (v.ballot) return v.ballot.result!==undefined ? '已结算' : v.ballot.deadline<=now.value ? '已截止' : '投票中'
  return kindLabel[v.type] ?? ''
})
const steps = computed(() => n.value.task?.steps ?? [])
const done = computed(() => steps.value.filter(s=>s.done).length)
const totalVotes = computed(() => (n.value.ballot?.totals ?? []).reduce((a,b)=>a+b,0))
const flash = ref(false)
let timer: ReturnType<typeof setTimeout>
watch(() => [n.value.value, n.value.hidden, n.value.paused], (next, prev) => {
  if (next.every((v,i) => v === prev[i])) return
  flash.value = true
  clearTimeout(timer)
  timer = setTimeout(() => flash.value = false, 600)
})
onBeforeUnmount(() => clearTimeout(timer))
const input = ref<HTMLInputElement>()
const title = ref('')
watch(() => props.renaming, async on => {
  if (!on) return
  title.value = n.value.title
  await nextTick()
  input.value?.focus()
  input.value?.select()
}, { immediate: true })
let settled = false
function finish(save: boolean) {
  if (settled) return
  settled = true
  const value = title.value.trim()
  emit('rename', save && value && value !== n.value.title ? value : undefined)
  setTimeout(() => settled = false)
}
// Interactive children never start a drag; everything else on a movable card does.
function down(e: PointerEvent) {
  if ((e.target as HTMLElement).closest('button,input,textarea,select,a,.port')) return
  if (movable.value || e.button === 1) emit('drag', e)
}
function key(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    emit('select', e as unknown as MouseEvent)
  } else if (e.key === 'F2' && props.manage) {
    e.preventDefault()
    emit('editTitle')
  }
}
// Drag capture retargets dblclick to the card, so the hit area is decided by position.
const head = ref<HTMLElement>()
function dbl(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('button,input,textarea,select,a')) return
  const r = head.value?.getBoundingClientRect()
  if (r && e.clientY <= r.bottom + 2) { if (props.manage && !n.value.locked && !n.value.points) emit('editTitle') }
  else if (!n.value.points) emit('open')
}
const vote = (option:number) => emit('send',{type:'vote',nodeId:n.value.id,option})
const canVote = computed(() => !props.manage && props.interact && n.value.ballot && n.value.ballot.result===undefined && n.value.ballot.deadline>now.value)
</script>

<template>
  <article class="node" :class="[node.tone,node.type, { selected, hot, secret: node.hidden, flash, drawing:node.points,collapsed:node.collapsed, locked:node.locked, paused:node.paused, full:progress && full, movable }]"
    :data-id="node.id"
    :style="{width:w(node)+'px',height:h(node)+'px',transform:node.rotation?`rotate(${node.rotation}deg)`:undefined,zIndex:(node.layer??0)+101,'--tint':node.color||undefined}"
    @pointerdown="down" @click.stop="$emit('select', $event)" @dblclick.stop="dbl">
    <Mark v-if="node.points" :points="node.points.map(p=>({x:p.x*w(node),y:p.y*h(node)}))" :tool="node.type" :color="node.color||'currentColor'" @pointerdown="movable && $emit('drag',$event)"/>
    <template v-else>
    <header ref="head" class="heading" tabindex="0" v-tip="node.title.length>12 && !renaming ? [node.title,undefined,kindLabel[node.type]] : undefined" @keydown.self="key">
      <span class="kind" aria-hidden="true"><template v-if="node.icon">{{ node.icon }}</template><Icon v-else :name="kindIcon[node.type] ?? 'note'" :size="16"/></span>
      <input v-if="renaming" ref="input" v-model="title" class="rename" maxlength="60" aria-label="名称"
        @keydown.enter.prevent="finish(true)" @keydown.esc.prevent.stop="finish(false)" @blur="finish(true)" @click.stop @dblclick.stop/>
      <span v-else class="title">{{ node.title }}</span>
      <span class="flags">
        <small v-if="node.hidden" class="flag secret-flag" v-tip="manage && !node.grants?.length ? ['仅 GM',undefined,'玩家看不到这张卡片'] : ['指定成员',undefined,'只有授权名单中的成员可见']"><Icon name="eyeOff" :size="13"/>{{ manage && !node.grants?.length?'仅 GM':'指定成员' }}</small>
        <small v-if="node.rights?.move" class="flag" v-tip="['可移动',undefined,'GM 已允许你拖动这张卡片']">可移动</small>
        <small v-if="node.locked" class="flag" aria-label="已锁" v-tip="['已锁定',undefined,'解锁后才能拖动和修改']"><Icon name="lock" :size="13"/></small>
      </span>
    </header>
    <div v-if="!node.collapsed && node.type!=='group'" class="body">
      <div v-if="node.image" class="photo">
        <img v-if="photo && !failed" :src="photo" :alt="node.title" referrerpolicy="no-referrer" draggable="false" @error="failed=true"
          :style="{transform:`scale(${(node.crop?.zoom??100)/100})`,transformOrigin:`${node.crop?.x??50}% ${node.crop?.y??50}%`,objectPosition:`${node.crop?.x??50}% ${node.crop?.y??50}%`}"/>
        <span v-else>图片不可用</span>
      </div>
      <template v-else-if="node.type === 'clock'">
        <svg class="clock-face" viewBox="0 0 100 100" role="img" :aria-label="`${node.value}/${node.segments}`">
          <circle class="track" cx="50" cy="50" r="41"/>
          <circle v-for="i in node.segments" :key="i" cx="50" cy="50" r="41" pathLength="100"
            :class="{ filled: i <= node.value }" :stroke-dasharray="`${100/node.segments-(node.segments>16?.8:1.8)} 100`"
            :transform="`rotate(${(i-1)*360/node.segments-89} 50 50)`"/>
          <text x="50" y="57">{{ node.value }}/{{ node.segments }}</text>
        </svg>
        <p class="desc">{{ node.description }}</p>
      </template>
      <template v-else-if="node.type === 'resource'">
        <div class="meter">
          <strong class="value">{{ node.value }}/{{ node.segments }}</strong>
          <span class="pips" :class="{dense:node.segments>12}">
            <i v-for="i in Math.min(node.segments,48)" :key="i" :class="{on:i<=node.value}"/>
          </span>
        </div>
        <p class="desc">{{ node.description }}</p>
      </template>
      <template v-else-if="node.timer">
        <strong class="value countdown">{{ countdown }}</strong>
        <p class="desc">第 {{ node.timer.round }} 轮 · {{ node.description }}</p>
      </template>
      <template v-else-if="node.ballot">
        <ul class="options">
          <li v-for="(option,i) in node.ballot.options.slice(0,4)" :key="i" :class="{won:node.ballot.result===i, mine:node.ballot.votes.some(v=>v.user===user && v.option===i)}">
            <button v-if="canVote" type="button" class="option" :aria-label="'投票 '+option" :disabled="busy" @click.stop="vote(i)">
              <span>{{ option }}</span><b>{{ node.ballot.totals?.[i] ?? 0 }}</b>
            </button>
            <span v-else class="option"><span>{{ option }}</span><b>{{ node.ballot.totals?.[i] ?? 0 }}</b></span>
            <i :style="{width:(totalVotes?((node.ballot.totals?.[i]??0)/totalVotes*100):0)+'%'}"/>
          </li>
        </ul>
      </template>
      <template v-else-if="node.task">
        <div v-if="steps.length" class="bar" role="img" :aria-label="`${done}/${steps.length}`"><i :style="{width:done/steps.length*100+'%'}"/></div>
        <p class="desc">{{ steps.length ? done+'/'+steps.length+' · ' : '' }}{{ node.description }}</p>
      </template>
      <p v-else class="desc">{{ node.description }}</p>
    </div>
    <footer v-if="!node.collapsed && node.type!=='group' && !['text','sticky','image'].includes(node.type)">
      <span class="status">{{ status }}</span>
      <span v-if="node.active" class="meta">已激活</span>
      <span v-if="node.participantCount || node.assignees.length" class="meta">{{ node.participantCount ?? node.assignees.length }} 人参与</span>
      <span class="actions">
        <template v-if="(manage || node.rights?.advance) && progress">
          <button v-for="delta in [-1,1]" :key="delta" type="button" class="step" :aria-label="node.title+(delta>0?'增加':'减少')" v-tip="delta>0?'增加':'减少'"
            :disabled="busy || node.locked || node.paused || (delta>0 ? full : node.value===0)"
            @click.stop="$emit('send',{type:'adjust',nodeId:node.id,delta})"><Icon :name="delta>0?'plus':'minus'" :size="16"/></button>
        </template>
        <button v-if="interact && !manage && node.tone==='goal' && node.type==='clock' && !node.paused && !full" type="button" class="claim"
          :class="{on:node.assignees.includes(user)}"
          :disabled="busy" @click.stop="$emit('send',{type:'claim',nodeId:node.id})">{{ node.assignees.includes(user)?'退出参与':'我来处理' }}</button>
      </span>
    </footer>
    <span v-if="progress" class="far-value" aria-hidden="true" :data-v="`${node.value}/${node.segments}`"/>
    <template v-if="arrange">
      <i class="port target" aria-hidden="true"/>
      <button type="button" class="port source" aria-label="拖动连线" v-tip="'拖动连线'" @pointerdown.stop="$emit('link',$event)" @click.stop/>
    </template>
    </template>
  </article>
</template>
