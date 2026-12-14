<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { BoardCommand, BoardSnapshot, NarrativeNode, Appearance } from '../../shared/types'
import type { ChannelEmbedClient } from '@sealchat/channel-app-sdk'
import NarrativeControls from './NarrativeControls.vue'
import PlanView from './PlanView.vue'
import Access from './Access.vue'
import Character from './Character.vue'
import Announcement from './Announcement.vue'
import Icon from '../ui/Icon.vue'
import IconButton from '../ui/IconButton.vue'
import { usePlan, type Simulate, type Confirm } from '../session/usePlan'
import { kindIcon, kindLabel, toneLabel } from './labels'

export type Tab = 'content' | 'style' | 'access' | 'links'
const props = defineProps<{
  node: NarrativeNode; board: BoardSnapshot; manage: boolean; busy: boolean
  send: (command: BoardCommand, version?: number) => Promise<boolean>; simulate: Simulate; execute: Confirm
  cards?: ChannelEmbedClient['characterCard']; bound?: string
  announce?: boolean; sync?: boolean; announceSend: (confirm?: string, sync?: boolean, retry?: boolean) => Promise<{ status: string; text?: string }>
}>()
const tab = defineModel<Tab>('tab', { default: 'content' })
const emit = defineEmits<{ close: []; rule: [id?: string]; relation: [id?: string]; remove: []; bind: [id: string] }>()
const boardRef = computed(() => props.board)
const { plan, calculating, preview, confirm, cancel } = usePlan(boardRef, props.simulate, props.execute)
const n = computed(() => props.node)
const progress = computed(() => ['clock', 'resource'].includes(n.value.type))
const draft = reactive({ title: n.value.title, description: n.value.description, segments: n.value.segments })
// Fields autosave against the version seen when editing began, so a concurrent change is rejected rather than overwritten.
let started = props.board.version
watch(() => [n.value.title, n.value.description, n.value.segments], () => {
  if (document.activeElement?.closest('.inspector .content-fields')) return
  Object.assign(draft, { title: n.value.title, description: n.value.description, segments: n.value.segments })
})
function begin() { started = props.board.version }
async function save(field: 'title' | 'description' | 'segments') {
  const value = draft[field]
  if (field === 'title' && !String(value).trim()) { draft.title = n.value.title; return }
  if (value === n.value[field]) return
  if (!await props.send({ type: 'update', nodeId: n.value.id, [field]: value } as BoardCommand, started)) draft[field] = n.value[field] as never
  started = props.board.version
}
function revert(e: KeyboardEvent, field: 'title' | 'description') {
  draft[field] = n.value[field]
  ;(e.target as HTMLElement).blur()
}
async function commit(command: BoardCommand) {
  const current = command.type === 'claim' || command.type === 'vote'
  await props.send(command, current ? props.board.version : undefined)
}
function style(patch: Appearance) {
  void props.send({ type: 'style', nodeId: n.value.id, style: patch })
}
const crop = reactive({ ...(n.value.crop ?? { x: 50, y: 50, zoom: 100 }) })
const pos = reactive({ x: n.value.x, y: n.value.y })
watch(() => [n.value.x, n.value.y], () => Object.assign(pos, { x: n.value.x, y: n.value.y }))
const links = computed(() => props.board.edges.filter(e => e.source === n.value.id || e.target === n.value.id || e.actions?.some(a => a.target === n.value.id)))
const title = (id: string) => props.board.nodes.find(v => v.id === id)?.title ?? '—'
const tabs = computed(() => [
  ['content', '内容'], ['style', '外观'], ...(n.value.image ? [] : [['access', '权限']]), ['links', '关系'],
] as [Tab, string][])
const sizes = [4, 6, 8, 12]
const swatches = ['#e5484d', '#f5a524', '#46a758', '#12a594', '#3e63dd', '#8e4ec6', '#d6409f', '#8b8d98']
async function confirmPlan() { await confirm() }
</script>

<template>
  <div class="inspector" :class="{reader:!manage}">
    <header class="panel-head">
      <span class="kind-badge" :class="node.tone"><Icon :name="kindIcon[node.type] ?? 'note'" :size="16"/></span>
      <div class="panel-title">
        <small>{{ node.type==='clock' ? toneLabel[node.tone]+'时钟' : kindLabel[node.type] }}{{ node.hidden ? ' · '+(manage && !node.grants?.length?'仅 GM':'指定成员') : '' }}</small>
        <b>{{ node.title }}</b>
      </div>
      <template v-if="manage">
        <IconButton :icon="node.locked?'lock':'unlock'" :label="node.locked?'解锁':'锁定'" :pressed="!!node.locked" :disabled="busy" @click="style({locked:!node.locked})"/>
        <IconButton icon="copy" label="创建副本" :disabled="busy || node.locked" @click="commit({type:'copy',nodeIds:[node.id],dx:(node.width??272)+32,dy:0})"/>
        <IconButton icon="trash" label="删除" class="danger" :disabled="busy || node.locked" @click="$emit('remove')"/>
      </template>
      <IconButton icon="close" label="关闭属性" @click="$emit('close')"/>
    </header>

    <nav v-if="manage && !plan" class="tabs" role="tablist" aria-label="属性分类">
      <button v-for="[id,label] in tabs" :key="id" type="button" role="tab" :aria-selected="tab===id" @click="tab=id">{{ label }}</button>
    </nav>

    <div class="panel-body">
      <PlanView v-if="plan" :plan="plan" :current="board.version" :busy="busy || calculating" @confirm="confirmPlan" @back="cancel"/>

      <template v-else-if="!manage">
        <p class="reader-text">{{ node.description }}</p>
        <div v-if="progress" class="reader-value"><strong>{{ node.value }}/{{ node.segments }}</strong><span>{{ node.paused?'已暂停':'' }}</span></div>
        <NarrativeControls :node="node" :board="board" :manage="false" :busy="busy" @commit="commit" @preview="preview"/>
        <button v-if="board.canInteract && !board.canManage && node.type==='clock' && node.tone==='goal' && !node.paused && node.value<node.segments"
          type="button" class="btn primary wide" :disabled="busy" @click="commit({type:'claim',nodeId:node.id})">{{ node.assignees.includes(board.userId)?'退出参与':'我来处理' }}</button>
      </template>

      <template v-else-if="tab==='content'">
        <div class="content-fields">
          <label class="field">名称<input v-model="draft.title" maxlength="60" required :disabled="node.locked" @focus="begin"
            @keydown.enter.prevent="($event.target as HTMLInputElement).blur()" @keydown.esc.prevent.stop="revert($event,'title')" @blur="save('title')"/></label>
          <label class="field">正文<textarea v-model="draft.description" rows="4" maxlength="240" :disabled="node.locked" @focus="begin"
            @keydown.esc.prevent.stop="revert($event,'description')" @blur="save('description')"/></label>
          <div v-if="progress" class="field">
            <span>上限</span>
            <div class="inline">
              <input v-model.number="draft.segments" type="number" min="1" max="48" aria-label="上限" :disabled="node.locked" @focus="begin" @change="save('segments')"/>
              <div class="seg">
                <button v-for="size in sizes" :key="size" type="button" class="btn" :aria-pressed="node.segments===size"
                  :disabled="busy || node.locked || size<node.value" @click="begin();draft.segments=size;save('segments')">{{ size }}</button>
              </div>
            </div>
          </div>
        </div>
        <NarrativeControls :node="node" :board="board" :manage="manage" :busy="busy || calculating" @commit="commit" @preview="preview"/>
        <section v-if="(cards && node.type==='person') || announce || sync" class="group-box">
          <h4>频道</h4>
          <Character v-if="cards && node.type==='person'" :cards="cards" :bound="bound" @bind="(id:string)=>$emit('bind',id)"/>
          <Announcement v-if="announce" :key="board.version" :busy="busy" :send="c=>announceSend(c)"/>
          <Announcement v-if="sync" :key="'s'+board.version" sync :busy="busy" :send="(c,r)=>announceSend(c,true,r)"/>
        </section>
      </template>

      <template v-else-if="tab==='style'">
        <section class="group-box">
          <h4>颜色</h4>
          <div class="swatches">
            <button v-for="c in swatches" :key="c" type="button" class="swatch-dot" :style="{background:c}" :aria-label="'颜色 '+c" :aria-pressed="node.color===c" :disabled="busy" @click="style({color:c})"/>
            <label class="swatch-dot custom" aria-label="颜色"><input type="color" :value="node.color||'#48ab91'" @change="style({color:($event.target as HTMLInputElement).value})"/></label>
          </div>
        </section>
        <section class="group-box grid2">
          <label v-for="key in (['width','height','layer','rotation'] as const)" :key="key" class="field compact">{{ {width:'宽度',height:'高度',layer:'图层',rotation:'旋转'}[key] }}
            <input type="number" :value="node[key]??({width:272,height:202,layer:0,rotation:0})[key]"
              @change="style({[key]:($event.target as HTMLInputElement).valueAsNumber})"/>
          </label>
          <label class="field compact">图标<input :value="node.icon" maxlength="8" @change="style({icon:($event.target as HTMLInputElement).value})"/></label>
          <label class="field compact">X<input v-model.number="pos.x" type="number" @change="commit({type:'move',nodeId:node.id,x:pos.x,y:pos.y})"/></label>
          <label class="field compact">Y<input v-model.number="pos.y" type="number" @change="commit({type:'move',nodeId:node.id,x:pos.x,y:pos.y})"/></label>
        </section>
        <section v-if="node.image" class="group-box">
          <h4>裁剪</h4>
          <label v-for="key in (['x','y','zoom'] as const)" :key="key" class="field compact">裁剪 {{ key }}
            <input v-model.number="crop[key]" type="range" :min="key==='zoom'?100:0" :max="key==='zoom'?400:100" @change="style({crop:{...crop}})"/>
          </label>
        </section>
        <button v-if="node.type==='group'" type="button" class="btn wide" @click="style({collapsed:!node.collapsed})">
          <Icon :name="node.collapsed?'expand':'collapse'" :size="16"/>{{ node.collapsed?'展开':'折叠' }}</button>
      </template>

      <template v-else-if="tab==='access'">
        <section class="group-box">
          <button type="button" class="toggle-row" role="switch" :aria-checked="!node.hidden" :disabled="busy" @click="commit({type:'visibility',nodeId:node.id,hidden:!node.hidden})">
            <Icon :name="node.hidden?'eyeOff':'eye'" :size="18"/><span>{{ node.hidden?'隐藏':'公开' }}</span><i class="switch"/>
          </button>
        </section>
        <Access :node="node" :busy="busy" :version="board.version" @save="send"/>
      </template>

      <template v-else-if="tab==='links'">
        <div class="inline">
          <button type="button" class="btn" @click="$emit('relation')"><Icon name="relation" :size="16"/>关系</button>
          <button type="button" class="btn" @click="$emit('rule')"><Icon name="rule" :size="16"/>建立联动</button>
        </div>
        <ul class="link-list">
          <li v-for="edge in links" :key="edge.id">
            <button type="button" class="link-row" :class="{rule:edge.event}" @click="edge.event?$emit('rule',edge.id):$emit('relation',edge.id)">
              <Icon :name="edge.event?'rule':'relation'" :size="16"/>
              <span><b>{{ title(edge.source) }} → {{ title(edge.target) }}</b><small>{{ edge.label || (edge.event?'联动':'关系') }}{{ edge.enabled===false?' · 停用':'' }}</small></span>
              <Icon name="chevronRight" :size="16"/>
            </button>
          </li>
        </ul>
      </template>
    </div>
  </div>
</template>
