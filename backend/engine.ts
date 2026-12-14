import type { BoardCommand, Condition, Effect, EngineCommand, NarrativeEdge, NarrativeNode, Rule, RuleEvent } from '../shared/types.ts'
import { boolean, choice, fail, findNode, id, integer, node, record, text, type BoardDocument } from './model.ts'

function requireValid(ok:unknown, message:string): asserts ok {
  if (!ok) fail('INVALID_PARAMS',message)
}
function list(raw:unknown,min:number,max:number) {
  requireValid(Array.isArray(raw) && raw.length>=min && raw.length<=max,`需要 ${min} 至 ${max} 项`)
  return raw as unknown[]
}
function name(value:unknown) {
  const title=text(value,64).trim()
  requireValid(title,'名称不能为空')
  return title
}
export function creation(cmd:Record<string,unknown>) {
  const kind=cmd.nodeType
  const items=kind==='task'||kind==='choice' ? list(cmd.items??[],kind==='choice'?2:0,12).map(name) : undefined
  if (items) requireValid(new Set(items).size===items.length,'项目不能重复')
  const seconds=kind==='choice'||kind==='timer'?integer(cmd.seconds,1,2592000,300):undefined
  return {items,seconds}
}
export function initialize(n:NarrativeNode,c:Extract<BoardCommand,{type:'create'}>,now:number) {
  const deadline=now+(c.seconds??300)*1000
  if (n.type==='task') n.task={status:'open',steps:(c.items??[]).map(title=>({title,done:false}))}
  if (n.type==='choice') n.ballot={options:c.items!,deadline,votes:[]}
  if (n.type==='timer') n.timer={round:1,deadline,remaining:0,ended:false}
}
export function normalizeRule(raw:unknown):Rule {
  const r=record(raw)
  const event=choice<RuleEvent>(r.event,['advance','decrease','complete','threshold','empty','claim','fail','choice','manual','timeout'])
  return {
    source:id(r.source),event,label:text(r.label,64,''),
    showHostLabel:boolean(r.showHostLabel,false),showPlayerLabel:boolean(r.showPlayerLabel,false),
    threshold:event==='threshold'?integer(r.threshold,1,48):undefined,
    option:event==='choice' && r.option!==undefined?integer(r.option,0,11):undefined,
    enabled:boolean(r.enabled,true),once:boolean(r.once,false),match:choice(r.match,['all','any'],'all'),
    conditions:list(r.conditions??[],0,12).map(raw=>{
      const c=record(raw)
      const op=choice<Condition['op']>(c.op,['gte','lte','visible','paused','done','active'])
      return {target:id(c.target),op,value:op==='gte'||op==='lte'?integer(c.value,0,48):undefined}
    }),
    actions:list(r.actions,1,12).map(raw=>{
      const a=record(raw)
      const action=choice<Effect['action']>(a.action,['advance','pause','resume','reveal','hide','activate','task','finish','fail','reopen'])
      return {target:id(a.target),action,amount:action==='advance'?integer(a.amount,-48,48):undefined,title:action==='task'?name(a.title):undefined}
    }),
  }
}
export function normalizeEngine(c:Record<string,unknown>):EngineCommand|undefined {
  switch(c.type) {
    case 'rule': return {type:c.type,ruleId:c.ruleId===undefined?undefined:id(c.ruleId),rule:normalizeRule(c.rule)}
    case 'removeRule': return {type:c.type,ruleId:id(c.ruleId)}
    case 'vote': case 'settle': return {type:c.type,nodeId:id(c.nodeId),option:integer(c.option,0,11)}
    case 'check': return {type:c.type,nodeId:id(c.nodeId),index:integer(c.index,0,11)}
    case 'restart': return {type:c.type,nodeId:id(c.nodeId),seconds:integer(c.seconds,1,2592000)}
    case 'pause': case 'resume': case 'manual': case 'finish': case 'fail': case 'reopen':
      return {type:c.type,nodeId:id(c.nodeId)}
  }
}
export function effects(e:NarrativeEdge):Effect[] {
  return e.actions??[{target:e.target,action:e.action!,amount:e.amount}]
}
export function references(e:NarrativeEdge) {
  return [e.source,...effects(e).map(a=>a.target),...(e.conditions??[]).map(c=>c.target)]
}
const progress=(n:NarrativeNode)=>n.type==='clock'||n.type==='resource'
export function validateRules(d:BoardDocument) {
  const graph:NarrativeEdge[]=[]
  for (const e of d.board.edges) {
    if (!e.event) continue
    const s=findNode(d,e.source)
    const valid=e.event==='manual' || (e.event==='claim' ? s.task || (s.type==='clock'&&s.tone==='goal')
      : e.event==='timeout'?s.timer : e.event==='choice'?s.ballot && (e.option===undefined||s.ballot.options[e.option])
      : e.event==='fail'?s.task : (e.event==='complete' && s.task) || progress(s))
    requireValid(valid,'事件与来源不匹配')
    if (e.event==='threshold') requireValid(e.threshold && e.threshold<=s.segments,'阈值超出上限')
    for (const c of e.conditions??[]) {
      const n=findNode(d,c.target)
      if (c.op==='gte'||c.op==='lte') requireValid(progress(n),'数值条件需要时钟或资源')
      if (c.op==='done') requireValid(n.task,'完成条件需要任务')
    }
    for (const a of effects(e)) {
      const n=findNode(d,a.target)
      if (a.action==='advance') requireValid(progress(n)&&a.amount,'需要进度目标和非零增量')
      if (a.action==='pause'||a.action==='resume') requireValid(n.timer||progress(n),'目标不能暂停')
      if (['finish','fail','reopen'].includes(a.action)) requireValid(n.task,'请选择任务')
      if (e.enabled!==false && a.action!=='task') graph.push({source:e.source,target:a.target,event:e.event,id:e.id,label:''})
    }
  }
  return graph
}

type Signal={nodeId:string;event:RuleEvent;from?:number;to?:number;option?:number}
export function engine(d:BoardDocument,now:number,log:string[]) {
  const queue:Signal[]=[]
  const get=(key:string)=>findNode(d,key)
  function adjust(key:string,delta:number) {
    const n=get(key)
    requireValid(progress(n),'节点没有进度')
    if (n.paused) {
      requireValid(n.type!=='resource'||delta>=0,'资源已暂停')
      return
    }
    const from=n.value
    requireValid(n.type!=='resource'||from+delta>=0,`${n.title}不足，操作已取消`)
    const to=Math.min(n.segments,Math.max(0,from+delta))
    if (from===to) return
    n.value=to
    queue.push({nodeId:key,event:to>from?'advance':'decrease',from,to})
    log.push(`${n.title} ${from} → ${to}`)
  }
  function effect(a:Effect) {
    const n=get(a.target), t=n.timer
    switch(a.action) {
      case 'advance': return adjust(n.id,a.amount!)
      case 'reveal': case 'hide': n.hidden=a.action==='hide'; delete n.grants; break
      case 'activate': n.active=true; n.hidden=false; delete n.grants; break
      case 'pause': case 'resume': {
        requireValid(progress(n)||(t&&!t.ended),'当前节点不能暂停或恢复')
        const pause=a.action==='pause'
        if (n.paused===pause) return
        if (t) {
          if (pause) { t.remaining=Math.max(0,t.deadline-now); t.deadline=0 }
          else { t.deadline=now+t.remaining; t.remaining=0 }
        }
        n.paused=pause
        break
      }
      case 'task': {
        const task=node(`node-${d.nextId++}`,'task',a.title!,n.x,n.y+240,0,1,'goal','',n.hidden)
        if (n.groupId) task.groupId=n.groupId
        task.groupId=n.groupId
        task.task={status:'open',steps:[]}
        d.board.nodes.push(task)
        log.push(`创建任务「${task.title}」`)
        return
      }
      case 'finish': case 'fail': case 'reopen': {
        requireValid(n.task,'请选择任务')
        const status=a.action==='finish'?'done':a.action==='fail'?'failed':'open'
        if (n.task.status===status) return
        n.task.status=status
        if (status!=='open') queue.push({nodeId:n.id,event:status==='done'?'complete':'fail'})
        break
      }
    }
    log.push(`${n.title} · ${({reveal:'公开',hide:'隐藏',activate:'激活',pause:'暂停',resume:'恢复',finish:'完成',fail:'失败',reopen:'重开'})[a.action]}`)
  }
  function condition(c:Condition) {
    const n=get(c.target)
    switch(c.op) {
      case 'gte': return n.value>=c.value!
      case 'lte': return n.value<=c.value!
      case 'visible': return !n.hidden && (!n.groupId || !get(n.groupId).hidden)
      case 'paused': return n.paused
      case 'active': return !!n.active
      case 'done': return n.task?.status==='done'
    }
  }
  function flush() {
    const fired=new Set<string>()
    let count=0
    for (let i=0;i<queue.length;i++) {
      const change=queue[i], source=get(change.nodeId)
      for (const e of d.board.edges) {
        if (!e.event || e.enabled===false || e.source!==source.id || fired.has(e.id) || (e.once&&e.fired)) continue
        const threshold=e.event==='complete'?source.segments:e.threshold
        const matches=e.event===change.event || (change.event==='advance' && (e.event==='complete'||e.event==='threshold') && change.from!<threshold! && change.to!>=threshold!)
          || (change.event==='decrease' && e.event==='empty' && change.to===0)
        if (!matches || (e.event==='choice'&&e.option!==undefined&&change.option!==e.option)) continue
        if (e.conditions?.length && !(e.match==='any'?e.conditions.some(condition):e.conditions.every(condition))) continue
        fired.add(e.id)
        if (e.once) e.fired=true
        log.push(`${source.title} → ${e.label || '联动'} [${e.id}]`)
        for (const a of effects(e)) {
          if (++count>32) fail('QUOTA_EXCEEDED','本次联动超过 32 步，整次操作已取消')
          effect(a)
        }
      }
    }
  }
  function run(c:EngineCommand,user:string) {
    if (c.type==='rule'||c.type==='removeRule') {
      const edges=d.board.edges
      const index=edges.findIndex(e=>e.id===c.ruleId && e.event)
      if (c.ruleId && index<0) fail('NOT_FOUND','联动不存在')
      if (c.type==='removeRule') edges.splice(index,1)
      else {
        const rule={...c.rule,...c.rule.actions[0],id:c.ruleId??`rule-${d.nextId++}`,fired:!!edges[index]?.fired}
        if (index<0) edges.push(rule)
        else edges[index]=rule
      }
      log.push(c.type==='rule'?'保存联动':'删除联动')
      return
    }
    const n=get(c.nodeId), b=n.ballot
    switch(c.type) {
      case 'vote': case 'settle':
        requireValid(b && b.options[c.option] && b.result===undefined,'选项无效或已结算')
        if (c.type==='vote') {
          requireValid(now<b.deadline,'投票已截止')
          b.votes=b.votes.filter(v=>v.user!==user)
          b.votes.push({user,option:c.option})
          log.push(`${n.title} · 投票`)
        } else {
          b.result=c.option
          queue.push({nodeId:n.id,event:'choice',option:c.option})
          log.push(`${n.title} · 选定${b.options[c.option]}`)
        }
        break
      case 'check': {
        const step=n.task?.steps[c.index]
        requireValid(step && n.task?.status==='open','子任务不可修改')
        step.done=!step.done
        log.push(`${n.title} · ${step.title} ${step.done?'完成':'待办'}`)
        break
      }
      case 'restart':
        requireValid(n.timer,'请选择计时器')
        n.timer={round:n.timer.round+1,deadline:now+c.seconds*1000,remaining:0,ended:false}
        n.paused=false
        log.push(`${n.title} · 第 ${n.timer.round} 轮`)
        break
      case 'manual': queue.push({nodeId:n.id,event:'manual'}); log.push(`${n.title} · 手动触发`); break
      default: effect({action:c.type,target:n.id})
    }
  }
  return {queue,adjust,flush,run}
}
