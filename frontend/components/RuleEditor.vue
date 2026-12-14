<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Icon from '../ui/Icon.vue'
import { vTip } from '../ui/tip'
import type { BoardCommand, Effect, NarrativeNode, NarrativeEdge, Rule, RuleEvent } from '../../shared/types'
const props=defineProps<{nodes:NarrativeNode[]; edges:NarrativeEdge[]; source:string; target:string; busy:boolean; rule?:string; label?:string}>()
const emit=defineEmits<{commit:[command:BoardCommand];edit:[command:BoardCommand]}>()
const form=ref<HTMLFormElement>()
const events={complete:'填满或完成',advance:'增加',decrease:'减少',threshold:'达到阈值',empty:'耗尽',claim:'认领',fail:'失败',choice:'选择结算',timeout:'计时结束',manual:'手动触发'}
const verbs={advance:'调整进度',reveal:'公开',hide:'隐藏',pause:'暂停',resume:'恢复',task:'创建任务',activate:'激活分支',finish:'完成任务',fail:'任务失败',reopen:'重开任务'}
const filters={gte:'数值 ≥',lte:'数值 ≤',visible:'已公开',paused:'已暂停',done:'已完成',active:'已激活'}
const find=(id:string)=>props.nodes.find(n=>n.id===id)
const progress=(n:NarrativeNode)=>['clock','resource'].includes(n.type)
const editing=ref('')
function defaultEvent(n?:NarrativeNode):RuleEvent {
  return n?.timer?'timeout':n?.ballot?'choice':n&&(n.task||progress(n))?'complete':'manual'
}
function fresh(source:string,target=''):Rule {
  const n=find(target)??props.nodes.find(n=>n.id!==source && progress(n))??props.nodes.find(n=>n.id!==source)
  return {source,event:defaultEvent(find(source)),label:'',match:'all',enabled:true,once:false,conditions:[],
    actions:[{target:n?.id??'',action:n&&!n.hidden&&progress(n)?'advance':'reveal',amount:1}]}
}
const rule=ref({...fresh(props.source||props.nodes[0]?.id||'',props.target),label:props.label??''})
const source=computed(()=>find(rule.value.source))
const saved=computed(()=>props.edges.filter(e=>e.source===rule.value.source && e.event))
function load(id:string) {
  editing.value=id
  const e=saved.value.find(e=>e.id===id)
  if (!e) { rule.value=fresh(rule.value.source); return }
  rule.value=JSON.parse(JSON.stringify({source:e.source,label:e.label,event:e.event,threshold:e.threshold,option:e.option,
    showHostLabel:!!e.showHostLabel,showPlayerLabel:!!e.showPlayerLabel,
    enabled:e.enabled!==false,once:!!e.once,match:e.match??'all',conditions:e.conditions??[],
    actions:e.actions??[{action:e.action,target:e.target,amount:e.amount??1}]}))
}
if (props.rule) load(props.rule)
function targets(action:Effect['action']) {
  return props.nodes.filter(n=>{
    if (action==='task') return true
    if (n.id===rule.value.source) return false
    if (action==='advance') return progress(n)
    if (action==='pause'||action==='resume') return progress(n)||n.timer
    return !['finish','fail','reopen'].includes(action)||n.task
  })
}
function resetTarget(a:Effect) {
  const options=targets(a.action)
  if (!options.some(n=>n.id===a.target)) a.target=options[0]?.id??''
  a.amount??=1
}
function changeSource() {
  rule.value.event=defaultEvent(source.value)
  rule.value.option=undefined
  rule.value.actions.forEach(resetTarget)
}
function save(auto=false) {
  const r=rule.value
  const label=r.label.trim() || [events[r.event],...r.actions.map(a=>verbs[a.action])].join(' · ').slice(0,64)
  const command:BoardCommand={type:'rule',ruleId:editing.value||undefined,rule:{...r,label}}
  if (auto) emit('edit',command)
  else emit('commit',command)
}
watch(rule,(next,old)=>{
  if (next===old && editing.value && form.value?.checkValidity()) save(true)
},{deep:true,flush:'post'})
</script>
<template>
  <form ref="form" class="editor" @submit.prevent="!editing && save()">
    <div v-if="saved.length" class="er">
      <select :value="editing" aria-label="规则" @change="load(($event.target as HTMLSelectElement).value)">
        <option value="">新增联动</option>
        <option v-for="e in saved" :key="e.id" :value="e.id">{{ e.enabled===false?'停用 · ':'' }}{{ e.label || events[e.event!] }}</option>
      </select>
    </div>
    <section class="es">
      <h5>当</h5>
      <div class="er">
        <select v-model="rule.source" aria-label="来源" required @change="changeSource"><option v-for="n in nodes" :key="n.id" :value="n.id">{{ n.title }}</option></select>
        <select v-model="rule.event" aria-label="触发" class="w-event"><option v-for="(label,key) in events" :key="key" :value="key">{{ label }}</option></select>
      </div>
      <div v-if="rule.event==='threshold' || rule.event==='choice'" class="er">
        <input v-if="rule.event==='threshold'" v-model.number="rule.threshold" aria-label="阈值" placeholder="阈值" type="number" min="1" :max="source?.segments" required/>
        <select v-else v-model="rule.option" aria-label="选中"><option :value="undefined">任意选项</option><option v-for="(v,i) in source?.ballot?.options" :key="i" :value="i">{{ v }}</option></select>
      </div>
    </section>
    <section class="es">
      <h5>且
        <select v-if="rule.conditions.length>1" v-model="rule.match" aria-label="匹配方式" class="mini"><option value="all">全部满足</option><option value="any">任一满足</option></select>
        <button type="button" class="add" :disabled="rule.conditions.length>=12" @click="rule.conditions.push({target:rule.source,op:'visible',value:1})">＋ 条件</button>
      </h5>
      <div v-for="(c,i) in rule.conditions" :key="i" class="er">
        <select v-model="c.target" aria-label="对象"><option v-for="n in nodes" :key="n.id" :value="n.id">{{ n.title }}</option></select>
        <select v-model="c.op" aria-label="判断" class="w-op"><option v-for="(v,k) in filters" :key="k" :value="k">{{ v }}</option></select>
        <input v-if="c.op==='gte'||c.op==='lte'" v-model.number="c.value" aria-label="条件值" class="num" type="number" min="0" max="48" required/>
        <button type="button" class="x" aria-label="移除条件" v-tip="'移除条件'" @click="rule.conditions.splice(i,1)"><Icon name="close" :size="14"/></button>
      </div>
    </section>
    <section class="es">
      <h5>则
        <button type="button" class="add" :disabled="rule.actions.length>=12" @click="rule.actions.push({action:'reveal',target:targets('reveal')[0]?.id||''})">＋ 动作</button>
      </h5>
      <div v-for="(a,i) in rule.actions" :key="i" class="er">
        <select v-model="a.action" aria-label="动作" class="w-verb" @change="resetTarget(a)"><option v-for="(v,k) in verbs" :key="k" :value="k">{{ v }}</option></select>
        <select v-model="a.target" aria-label="目标" required><option v-for="n in targets(a.action)" :key="n.id" :value="n.id">{{ n.title }}</option></select>
        <input v-if="a.action==='advance'" v-model.number="a.amount" aria-label="增减" class="num" type="number" min="-48" max="48" required/>
        <button v-if="rule.actions.length>1" type="button" class="x" aria-label="移除动作" v-tip="'移除动作'" @click="rule.actions.splice(i,1)"><Icon name="close" :size="14"/></button>
        <input v-if="a.action==='task'" v-model="a.title" aria-label="任务名" placeholder="任务名" class="full" maxlength="64" required/>
      </div>
    </section>
    <div class="er">
      <input v-model="rule.label" aria-label="标签" placeholder="标签" maxlength="64"/>
      <label class="check" v-tip="['启用',undefined,'停用后保留规则但不触发']"><input v-model="rule.enabled" type="checkbox"/>启用</label>
      <label class="check" v-tip="['仅一次',undefined,'本场景内只触发一次']"><input v-model="rule.once" type="checkbox"/>仅一次</label>
    </div>
    <div class="er" role="group" aria-label="联动说明可见性">
      <span>显示说明</span>
      <label class="check"><input v-model="rule.showHostLabel" type="checkbox"/>主持模式</label>
      <label class="check"><input v-model="rule.showPlayerLabel" type="checkbox"/>玩家模式</label>
    </div>
    <p class="summary">当「{{ source?.title }}」{{ events[rule.event] }}，<span v-for="(a,i) in rule.actions" :key="i">{{ i?'，':'' }}{{ verbs[a.action] }}「{{ find(a.target)?.title }}」{{ a.action==='advance'?a.amount:a.action==='task'?a.title:'' }}</span></p>
    <div class="foot">
      <button v-if="editing" type="button" class="btn danger" :disabled="busy" @click="emit('commit',{type:'removeRule',ruleId:editing})"><Icon name="trash" :size="15"/>删除联动</button>
      <button v-if="!editing" class="btn primary" :disabled="busy || !source">保存联动</button>
    </div>
  </form>
</template>
