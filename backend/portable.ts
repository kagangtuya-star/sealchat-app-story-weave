import { kinds, themes, type BoardContent, type NarrativeNode, type NarrativeEdge } from '../shared/types.ts'
import { appearance, validateBoard } from './editing.ts'
import { creation, normalizeRule } from './engine.ts'
import { boolean, choice, clone, fail, id, initialDocument, integer, node, record, text, utf8Bytes } from './model.ts'
import { exampleDocument } from './example.ts'
import { project } from '../shared/projection.ts'

import { presets } from '../shared/types.ts'
export { presets }

export function preset(key:string) {
  const spec=presets.find(p=>p.id===key)
  if (!spec) fail('INVALID_PARAMS','模板不存在')
  const board:BoardContent={title:spec.name,nodes:[],edges:[]}
  const add=(type:NarrativeNode['type'],title:string,description:string)=>{
    const i=board.nodes.length
    const n=node('n'+i,type,title,i*360,0,0,6,type==='clock'?'crisis':'neutral',description)
    board.nodes.push(n)
    return n
  }
  const link=(label:string)=>board.edges.push({id:'r',source:'n0',target:'n1',line:'curve',direction:'forward',label})
  switch(key) {
    case 'ritual':return exampleDocument().board
    case 'crisis':
      add('clock','洪峰将至','每次行动后推进一格。')
      add('note','堤坝决口','河岸道路已中断。').hidden=true
      board.edges.push({id:'r',source:'n0',target:'n1',label:'决口',event:'complete',action:'reveal'})
      break
    case 'action':
      add('task','护送车队','赶在天黑前离开山谷。').task={status:'open',steps:['探路','集结','出发'].map(title=>({title,done:false}))}
      add('resource','旅途补给','每过一夜消耗一份。').value=4
      link('需要');break
    case 'case':
      add('person','失踪的馆员','最后一次露面在钟楼。')
      add('sticky','借阅记录','末页的签名已被涂掉。')
      link('经手');break
    case 'faction':
      add('person','港口商会','控制货船与码头。')
      add('person','灯塔守卫','掌握进港航线。')
      link('资助');break
  }
  return board
}

function check(ok:unknown):asserts ok {
  if (!ok) fail('INVALID_PARAMS','存档结构或引用无效')
}
function list<T>(a:T[],max:number) { check(Array.isArray(a)&&a.length<=max); return a }
const time=(v:number)=>integer(v,0,Number.MAX_SAFE_INTEGER)
function parseNode(n:NarrativeNode,known:Set<string>) {
  record(n)
  check((n.type==='image')===(n.image!==undefined))
  const v=node(id(n.id),choice(n.type,kinds),text(n.title,64),integer(n.x,-10000,10000),integer(n.y,-10000,10000),
    integer(n.value,0,integer(n.segments,1,48)),n.segments,choice(n.tone,['neutral','goal','crisis']),text(n.description,240),boolean(n.hidden))
  check(v.title.trim())
  if (n.image!==undefined) {
    const image=record(n.image),attachmentId=id(image.attachmentId)
    if (Object.keys(image).length!==1 || !known.has(attachmentId))
      fail('INVALID_PARAMS','只能复用当前画板已有的公开图片')
    v.image={attachmentId}
  }
  v.paused=boolean(n.paused)
  v.assignees=list(n.assignees,12).map(id)
  if (n.groupId!==undefined) v.groupId=id(n.groupId)
  if (n.active!==undefined) v.active=boolean(n.active)
  if (n.grants!==undefined) v.grants=list(n.grants,32).map(g=>({user:id(g.user),move:boolean(g.move),advance:boolean(g.advance)}))
  check(new Set(v.grants?.map(g=>g.user)).size===(v.grants?.length??0))
  check(new Set(v.assignees).size===v.assignees.length)
  check(!v.grants?.some(g=>(g.move&&v.type==='group')||(g.advance&&!['clock','resource'].includes(v.type))))
  const mark=['pen','highlight','rect','ellipse','arrow'].includes(n.type)
  check(mark===(n.points!==undefined))
  if (mark) {
    const {width,height,...style}=n
    Object.assign(v,appearance(style),{width:integer(width,1,20000),height:integer(height,1,20000)})
    v.points=list(n.points!,512).map(p=>{
      check(Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.min(p.x,p.y)>=0&&Math.max(p.x,p.y)<=1)
      return {x:p.x,y:p.y}
    })
    check(v.points.length)
  } else Object.assign(v,appearance(n))
  check((n.type==='timer')===!!n.timer && (n.type==='choice')===!!n.ballot && (n.type==='task')===!!n.task)
  if (n.timer) v.timer={round:integer(n.timer.round,1,Number.MAX_SAFE_INTEGER),ended:boolean(n.timer.ended),deadline:time(n.timer.deadline),remaining:time(n.timer.remaining)}
  if (n.task) {
    const steps=list(n.task.steps,12).map(s=>({title:text(s.title,64),done:boolean(s.done)}))
    v.task={status:choice(n.task.status,['open','done','failed']),steps}
  }
  if (n.ballot) {
    const options=creation({nodeType:'choice',items:n.ballot.options}).items!
    v.ballot={options,deadline:time(n.ballot.deadline),votes:list(n.ballot.votes,1024).map(b=>({user:id(b.user),option:integer(b.option,0,options.length-1)}))}
    check(new Set(v.ballot.votes.map(b=>b.user)).size===v.ballot.votes.length)
    if (n.ballot.result!==undefined) v.ballot.result=integer(n.ballot.result,0,options.length-1)
  }
  return v
}
function parseEdge(e:NarrativeEdge):NarrativeEdge {
  record(e)
  const base={id:id(e.id),source:id(e.source),target:id(e.target),label:text(e.label,64)}
  if (e.event===undefined) {
    check(!e.actions&&!e.action&&!e.conditions)
    return {...base,line:choice(e.line,['curve','step','straight'] as const,'curve'),direction:choice(e.direction,['none','forward','both','backward'] as const,'forward')}
  }
  const rule=normalizeRule({...e,actions:e.actions??[e]})
  check(rule.actions[0].target===base.target && (e.action===undefined||rule.actions[0].action===e.action))
  return {...base,...rule,...rule.actions[0],fired:boolean(e.fired,false)}
}
export function parseFile(raw:unknown,known=new Set<string>()) {
  try {
    const file=record(raw)
    if (file.format!=='story-weave'||file.version!==1) fail('INVALID_PARAMS','不支持的存档格式或版本')
    if (utf8Bytes(JSON.stringify(file))>110*1024) fail('PAYLOAD_TOO_LARGE','存档超过 110 KiB')
    const input=record(file.board) as unknown as BoardContent
    const board={title:text(input.title,64),nodes:list(input.nodes,120).map(n=>parseNode(n,known)),edges:list(input.edges,240).map(parseEdge)}
    validateBoard({...initialDocument(),board})
    const drawers=file.drawers===undefined?[]:list(file.drawers as string[],32).map(id)
    return {board,theme:choice(file.theme,Object.keys(themes)),drawers}
  } catch(e:any) {
    if (e.code) throw e
    return fail('INVALID_PARAMS','存档损坏')
  }
}
export function portable(board:BoardContent,theme:string,full:boolean,drawers:string[]=[],known=new Set<string>()) {
  const data=full?clone(board):project(board,'',false,false)
  for (const n of data.nodes) {
    if (n.image) n.image={attachmentId:n.image.attachmentId}
    delete n.participantCount
    if (n.ballot) delete n.ballot.totals
  }
  const file={format:'story-weave',version:1,theme,board:data,...full?{drawers}:{}}
  const checked=parseFile(file,known)
  return {...file,board:checked.board}
}

export function instantiate(source:BoardContent,key:string,now:number,clean:boolean) {
  const board=clone(source)
  const ids=new Map(board.nodes.map((n,i)=>[n.id,key+'-n'+i]))
  for (const n of board.nodes) {
    n.id=ids.get(n.id)!
    if (n.groupId) n.groupId=ids.get(n.groupId)!
    if (!clean) continue
    n.assignees=[]
    delete n.grants
    if (n.ballot) n.ballot={options:n.ballot.options,votes:[],deadline:now+300000}
    if (n.timer) {
      n.paused=true
      n.timer={round:1,deadline:0,remaining:n.timer.remaining||Math.max(1000,n.timer.deadline-now),ended:false}
    }
  }
  board.edges.forEach((e,i)=>{
    e.id=key+'-e'+i
    e.source=ids.get(e.source)!
    e.target=ids.get(e.target)!
    for (const a of [...e.actions??[],...e.conditions??[]]) a.target=ids.get(a.target)!
    if (clean) delete e.fired
  })
  const doc={...initialDocument(),board}
  validateBoard(doc)
  return {doc,ids}
}
