<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import { useBoard } from './session/useBoard'
import { useSignals } from './session/useSignals'
import { provideDirectory } from './session/useMemberDirectory'
import { project } from '../shared/projection'
import Scenes from './components/Scenes.vue'
import { themes } from '../shared/types'
import { useCanvas } from './canvas/useCanvas'
import { frame } from './canvas/useViewport'
import StoryNode from './components/StoryNode.vue'
import TopBar from './components/TopBar.vue'
import Dock from './components/Dock.vue'
import ViewControls from './components/ViewControls.vue'
import ContextBar from './components/ContextBar.vue'
import Inspector, { type Tab } from './components/Inspector.vue'
import CreateMenu, { type Creation } from './components/CreateMenu.vue'
import AdvancePanel from './components/AdvancePanel.vue'
import SettingsMenu from './components/SettingsMenu.vue'
import Navigator from './components/Navigator.vue'
import Presence from './components/Presence.vue'
import type { BoardCommand, NarrativeNode, Point } from '../shared/types'
import RelationEditor from './components/RelationEditor.vue'
import RuleEditor from './components/RuleEditor.vue'
import Overview from './components/Overview.vue'
import Mark from './components/Mark.vue'
import Popover from './ui/Popover.vue'
import Icon from './ui/Icon.vue'
import IconButton from './ui/IconButton.vue'
import { menu, openMenu, closeMenu } from './ui/menu'
import { hideTip, vTip } from './ui/tip'
import { clockTitle, defaultTitle } from './components/labels'
import { arrangeNodes, bounds, drawTools, freeSpot, toolIcons, tools, w, h, type Tool } from './canvas/geometry'

const { listMembers,cards,announce,browse,change,readScene,signal,emitSignal,simulate, execute, board:raw, online, blocked, pending, uncertain, send, retry, error, uploads, upload, uploading, photos } = useBoard()
const bindings=ref(new Map<string,string>())
watch(cards,api=>{ if (!api) bindings.value.clear() },{flush:'sync'})
watch(raw,(next,old)=>{
  if (!next || next.sceneId!==old?.sceneId || !cards.value) bindings.value.clear()
  else for (const id of bindings.value.keys()) {
    if (!next.nodes.some(n=>n.id===id && n.type==='person')) bindings.value.delete(id)
  }
},{flush:'sync'})
const member=ref('')
const board=computed(()=>{
  const b=raw.value
  if (!b?.canManage || !preview.value) return b
  const content=project(b,member.value,false,true)
  for (const n of content.nodes) delete n.rights
  return {...content,sceneId:b.sceneId,theme:b.theme,version:b.version,userId:member.value,canManage:false,canInteract:false,canDraw:false,
    canUndo:false,canRedo:false,undoCount:0,redoCount:0,log:[],drawers:[],timerError:undefined}
})
const titles = { scenes:'场景与存档', reset:'替换当前画板？', remove:'确认删除' }
type Panel = keyof typeof titles
// `edge` marks a panel opened from a line; `replaces` is the plain relation a new rule takes over.
type Side = {kind:'inspect'} | {kind:'rule';source:string;target:string;rule?:string;edge?:string;replaces?:string;label?:string} | {kind:'relation';id?:string;source:string;target?:string;edge?:string}
const theme = ref('obsidian'), arrange = ref(false), preview = ref(false), links = ref(true), muted = ref(true), overview = ref(false)
const personal=ref('')
watch(()=>[personal.value,raw.value?.theme],()=>{ theme.value=personal.value||raw.value?.theme||'obsidian' })
const panel = ref<Panel>(), side = ref<Side>(), tab = ref<Tab>('content')
const renaming = ref(''), createHidden = ref(false), space = ref(false), sideVersion = ref(0), version = ref(0)
const manage = computed(() => !!board.value?.canManage && !preview.value)
const editable = computed(() => manage.value && arrange.value)
// A sync snapshot can deliver the saved stroke before the command reply.
const savingStroke=computed(()=>{
  const request=pending.value,b=board.value
  if (!b || preview.value || request?.command.type!=='draw' ||
      request.sceneId!==b.sceneId || request.expectedVersion!==b.version) return
  return request.command
})
const nodes = computed(() => {
  const all=board.value?.nodes || []
  const excluded=new Set(all.filter(n=>n.type==='group' && n.collapsed).map(n=>n.id))
  return all.filter(n=>!excluded.has(n.groupId||''))
})
type EdgeEdit=Extract<BoardCommand,{type:'relation'|'rule'}>
const edgeDraft=ref<EdgeEdit>()
const canvasBoard=computed(()=>{
  const b=board.value,c=edgeDraft.value
  if (!b?.canManage || !c) return b
  const patch=c.type==='relation'?{source:c.source,target:c.target,...c.relation}:{...c.rule,...c.rule.actions[0]}
  const id=c.type==='relation'?c.edgeId:c.ruleId
  return {...b,edges:b.edges.map(e=>e.id===id?{...e,...patch}:e)}
})
const {selected,target,selection,stroke,tool,ink,snap,view,center,fit,world,zoomBy,zoomTo,visible,gesture,drawing,marquee,linkLine,start,track,move,end,cancel,clear,position,edges,ignoreClick}=
  useCanvas(canvasBoard,nodes,editable,blocked,theme,links,send,(source,dest)=>connectNodes(source.id,dest),space)
const clipboard=ref<string[]>([]),pasteOffset=ref(0)
const {members,marks,follow,following,laser,broadcast}=useSignals(board,signal,emitSignal,view,center)
const {label:memberName}=provideDirectory(raw,members,signal,listMembers)
const inspected=computed(()=>nodes.value.find(n=>n.id===selected.value))
const chosen=computed(()=>nodes.value.filter(n=>selection.value.includes(n.id)))
const wide=ref(innerWidth>760)
const narrow=ref(innerWidth<=560)
function resized() { wide.value=innerWidth>760; narrow.value=innerWidth<=560 }
watchEffect(()=>{
  frame.top=narrow.value?56:64
  frame.right=side.value && wide.value?Math.min(372,innerWidth*.5):0
  frame.bottom=side.value && !wide.value?Math.round(innerHeight*.58):(narrow.value?68:76)
})

function pointer(e:PointerEvent) {
  move(e)
  const g=gesture.value
  if (g?.mode==='move' && g.node) {
    if (g.version===board.value?.version) broadcast('drag',g.node,position(g.node))
  } else if (!g) {
    const id=(e.target as HTMLElement).closest('[data-id]')?.getAttribute('data-id')
    const n=nodes.value.find(v=>v.id===id)
    if (n) broadcast(laser.value?'laser':'cursor',n,world(e.clientX,e.clientY))
  }
}
function focusCard(n:NarrativeNode) {
  if (manage.value) broadcast('focus',n,{x:n.x+w(n)/2,y:n.y+h(n)/2})
}
const impact=computed(()=>{
  const ids=new Set(selection.value)
  for(const n of board.value?.nodes||[]) if(n.groupId && ids.has(n.groupId)) ids.add(n.id)
  const edges=board.value?.edges.filter(e=>ids.has(e.source)||ids.has(e.target)||e.actions?.some(a=>ids.has(a.target))||e.conditions?.some(c=>ids.has(c.target)))||[]
  return {count:ids.size,rules:edges.filter(e=>e.event).length,relations:edges.filter(e=>!e.event).length}
})
const layers=computed(()=>{
  const values=nodes.value.filter(n=>!selection.value.includes(n.id)).map(n=>n.layer??0)
  return {max:Math.max(0,...values),min:Math.min(0,...values)}
})
// Screen-space box around the selection; the context bar anchors to it.
const selectionRect=computed(()=>{
  const b=bounds(chosen.value.map(n=>({...n,...position(n)})))
  if (!b) return
  return {left:view.x+b.x*view.zoom,top:view.y+b.y*view.zoom,right:view.x+(b.x+b.width)*view.zoom,bottom:view.y+(b.y+b.height)*view.zoom}
})
const showContext=computed(()=>manage.value && !drawing.value && !!chosen.value.length && !gesture.value && !renaming.value && side.value?.kind!=='inspect' && !panel.value &&
  !!selectionRect.value && selectionRect.value.right>0 && selectionRect.value.left<innerWidth && selectionRect.value.bottom>0 && selectionRect.value.top<innerHeight)

function copy() {
  clipboard.value=selection.value.slice()
  pasteOffset.value=0
}
function paste() {
  closeMenu()
  if(!clipboard.value.length) return
  pasteOffset.value+=36
  void send({type:'copy',nodeIds:clipboard.value,dx:pasteOffset.value,dy:pasteOffset.value})
}
function duplicate() {
  const ids=selection.value
  if (!ids.length) return
  const one=ids.length===1?chosen.value[0]:undefined
  void send(one?{type:'copy',nodeIds:ids,dx:w(one)+32,dy:0}:{type:'copy',nodeIds:ids,dx:36,dy:36})
}
async function commit(command:BoardCommand, expected=board.value?.version) {
  const ok=await send(command,expected)
  if (ok && panel.value) close()
  return ok
}
function removeSelection() {
  if (!selection.value.length || chosen.value.some(n=>n.locked)) return
  const i=impact.value
  if (i.count===1 && !i.rules && !i.relations) void send({type:'delete',nodeIds:selection.value})
  else open('remove')
}
function batch(axis:'x'|'y',spread:boolean) {
  void send({type:'positions',positions:arrangeNodes(chosen.value,axis,spread)})
}
const picker=ref<HTMLInputElement>()
async function addImage(e:Event) {
  const input=e.target as HTMLInputElement
  const file=input.files?.[0]
  const v=visible(), p=world(v.left+v.width/2,v.top+v.height/2)
  input.value=''
  if(file) await upload(file,p.x-136,p.y-101)
}
const modal = ref<HTMLDialogElement>()
const surface = ref<HTMLElement>()
function reload() { location.reload() }
let origin: HTMLElement | null
let audio: AudioContext | undefined
function open(name: Panel) {
  closeMenu()
  version.value=board.value?.version??0
  if (!panel.value) origin = document.activeElement as HTMLElement
  panel.value = name
  nextTick(() => {
    if (!modal.value?.open) modal.value?.showModal()
    modal.value?.querySelector<HTMLElement>('[autofocus]')?.focus()
  })
}
function close() {
  if (!panel.value) return
  modal.value?.close()
  panel.value = undefined
  if (origin?.isConnected) origin.focus()
  else surface.value?.focus()
}
function closeSide() {
  const had=side.value
  side.value=undefined
  if (!had) return
  const heading = surface.value?.querySelector<HTMLElement>(`[data-id="${selected.value}"] .heading`)
  ;(heading ?? surface.value)?.focus({preventScroll:true})
}
function inspect(focus=false) {
  if (!inspected.value || inspected.value.points) return
  side.value={kind:'inspect'}
  if (focus) nextTick(()=>document.querySelector<HTMLElement>('.side .tabs [aria-selected=true],.side .panel-body button,.side .panel-body input')?.focus({preventScroll:true}))
}
function openRule(rule?:string, source=selected.value, dest='') {
  const edge=rule?board.value?.edges.find(e=>e.id===rule):undefined
  sideVersion.value=board.value?.version??0
  side.value={kind:'rule',source:edge?.source??source??nodes.value[0]?.id??'',target:dest,rule}
}
function openRelation(id?:string, source=selected.value, dest?:string) {
  sideVersion.value=board.value?.version??0
  side.value={kind:'relation',id,source,target:dest}
}
// Coalesce rapid edits while a revision is in flight. Never rebase over another user's change.
let savingEdge=false
async function editEdge(command:BoardCommand) {
  if (command.type!=='relation' && command.type!=='rule') return
  edgeDraft.value=JSON.parse(JSON.stringify(command))
  if (savingEdge) return
  savingEdge=true
  const scene=board.value?.sceneId
  let expected=sideVersion.value
  try {
    while (edgeDraft.value && board.value?.sceneId===scene) {
      const draft=edgeDraft.value
      if (!await send(draft,expected)) break
      expected++
      if (sideVersion.value===expected-1) sideVersion.value=expected
      if (draft===edgeDraft.value) break
    }
  } finally {
    edgeDraft.value=undefined
    savingEdge=false
  }
}
async function sideCommit(command:BoardCommand) {
  const current=side.value
  if (!await send(command,sideVersion.value)) return
  // A rule saved from a plain line takes that line's place, mind-map style.
  if (current?.kind==='rule' && current.replaces && command.type==='rule' && board.value?.edges.some(e=>e.id===current.replaces))
    await send({type:'unlink',edgeId:current.replaces})
  side.value=inspected.value && selection.value.length===1 ? {kind:'inspect'} : undefined
}
// Dragging between cards always draws a plain line first; clicking the line configures it.
function connectNodes(source:string,target:string) {
  const existing=board.value?.edges.find(e=>!e.event && ((e.source===source && e.target===target)||(e.source===target && e.target===source)))
  if (existing) { openEdge(existing.id); return }
  void send({type:'relation',source,target,relation:{label:'',direction:'forward',line:'curve'}})
}
function openEdge(id:string,as?:'relation'|'rule') {
  const e=board.value?.edges.find(v=>v.id===id)
  if (!e) return
  closeMenu()
  sideVersion.value=board.value?.version??0
  if (e.event) side.value={kind:'rule',source:e.source,target:'',rule:e.id,edge:e.id}
  else if (as==='rule') side.value={kind:'rule',source:e.source,target:e.target,edge:e.id,replaces:e.id,label:e.label}
  else side.value={kind:'relation',id:e.id,source:e.source,target:e.target,edge:e.id}
}
const panelSide=computed(()=>side.value?.kind==='inspect'?undefined:side.value)
const activeEdge=computed(()=>side.value && side.value.kind!=='inspect' ? side.value.edge : undefined)
const edgeTitle=computed(()=>{
  const e=activeEdge.value && board.value?.edges.find(v=>v.id===activeEdge.value)
  if (!e) return ''
  const t=(id:string)=>nodes.value.find(n=>n.id===id)?.title??''
  return `${t(e.source)} → ${t(e.target)}`
})
// One-click creation: drop the node in the nearest free slot in view, select it and edit its title in place.
async function create(c:Creation, at?:Point) {
  if (!manage.value || !board.value) return
  closeMenu()
  const v=visible()
  const base=at ?? world(v.left+v.width/2,v.top+v.height/2)
  const tl=world(v.left,v.top)
  const spot=freeSpot(board.value.nodes,base.x-136,base.y-101,{x:tl.x,y:tl.y,width:v.width/view.zoom,height:v.height/view.zoom})
  const before=new Set(board.value.nodes.map(n=>n.id))
  const title=c.title ?? (c.nodeType==='clock'?clockTitle[c.tone??'neutral']:defaultTitle[c.nodeType] ?? '新节点')
  const ok=await send({type:'create',nodeType:c.nodeType,title,tone:c.tone??'neutral',segments:c.segments??6,hidden:createHidden.value,
    x:spot.x,y:spot.y,description:'',items:c.items,seconds:c.seconds})
  if (!ok) return
  const added=board.value?.nodes.find(n=>!before.has(n.id))
  if (!added) return
  selection.value=[added.id]
  selected.value=added.id
  reveal(added)
  if (!c.title) renaming.value=added.id
}
function reveal(n:NarrativeNode) {
  const v=visible(), x=view.x+n.x*view.zoom, y=view.y+n.y*view.zoom
  if (x<v.left || y<v.top || x+w(n)*view.zoom>v.left+v.width || y+h(n)*view.zoom>v.top+v.height) center(n.x+w(n)/2,n.y+h(n)/2,Math.max(view.zoom,.6))
}
function rename(n:NarrativeNode,title?:string) {
  renaming.value=''
  if (title) void send({type:'update',nodeId:n.id,title})
  nextTick(()=>surface.value?.querySelector<HTMLElement>(`[data-id="${n.id}"] .heading`)?.focus({preventScroll:true}))
}
function locate(n: NarrativeNode) {
  focusCard(n)
  closeMenu()
  center(n.x+w(n)/2,n.y+h(n)/2,Math.max(view.zoom,.8))
  selection.value=[n.id]
  selected.value = n.id
  surface.value?.querySelector<HTMLElement>(`[data-id="${n.id}"] .heading`)?.focus({preventScroll:true})
}
function togglePreview() {
  close()
  closeMenu()
  cancel()
  clipboard.value=[]
  selected.value=target.value=''
  preview.value = !preview.value
  if (!preview.value) member.value=''
  tool.value='select'
  selection.value=[]
  side.value=undefined
  renaming.value=''
  fit(nodes.value)
}
function setTool(t:Tool) {
  tool.value=t
  closeMenu()
  if (t!=='select' && t!=='hand') renaming.value=''
}
function setMode(value:boolean) {
  arrange.value=value
  tool.value='select'
  closeMenu()
  if (side.value && side.value.kind!=='inspect') side.value=undefined
}
function select(n: NarrativeNode,e:MouseEvent) {
  if (ignoreClick()) return
  focusCard(n)
  if (manage.value && tool.value==='erase') {
    if(n.points && !n.locked) void send({type:'delete',nodeIds:[n.id]})
    return
  }
  if (editable.value && (e.shiftKey || e.metaKey || e.ctrlKey)) {
    selection.value=selection.value.includes(n.id)?selection.value.filter(id=>id!==n.id):[...selection.value,n.id]
    selected.value=selection.value.length===1?selection.value[0]:''
    if (selection.value.length!==1 && side.value?.kind==='inspect') side.value=undefined
    return
  }
  selection.value=[n.id]
  selected.value = n.id
  if (!manage.value) inspect()
  else if (side.value && side.value.kind!=='inspect') side.value={kind:'inspect'}
  if (side.value?.kind==='inspect' && n.points) side.value=undefined
}
function canvasDouble(e:MouseEvent) {
  if (!manage.value || drawing.value) return
  const at=world(e.clientX,e.clientY)
  openMenu('create',{x:e.clientX,y:e.clientY},{at})
}
function wheel(e:WheelEvent) {
  if (gesture.value) return
  // Trackpads scroll in two axes with fine deltas; mouse wheels and pinch zoom.
  if (!e.ctrlKey && e.deltaMode===0 && (e.deltaX!==0 || !Number.isInteger(e.deltaY))) {
    view.x-=e.deltaX
    view.y-=e.deltaY
  } else zoomBy(Math.exp(-e.deltaY*(e.ctrlKey?.01:.0015)),e.clientX,e.clientY)
}
function play() {
  if (muted.value || !audio) return
  const tone = audio.createOscillator(), volume = audio.createGain()
  tone.connect(volume).connect(audio.destination)
  volume.gain.setValueAtTime(.04,audio.currentTime)
  volume.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+.16)
  tone.start()
  tone.stop(audio.currentTime+.17)
}
function sound() {
  if (!muted.value) {
    audio ??= new AudioContext()
    void audio.resume()
    play()
  }
}
watch(board, (next, old) => {
  if (!next) {
    close()
    closeMenu()
    preview.value = arrange.value = false
    side.value = undefined
    selected.value = target.value = renaming.value = ''
    selection.value=[];clipboard.value=[];tool.value='select';stroke.value=[]
    gesture.value = undefined
    member.value=''
    origin=null
    Object.assign(view,{x:0,y:0,zoom:1})
  }
  if (!next) return
  if (old && pending.value?.command.type==='copy' && next.version===pending.value.expectedVersion!+1) {
    const added=nodes.value.filter(n=>!old.nodes.some(o=>o.id===n.id))
    if (added.length) {
      selection.value=added.filter(n=>!added.some(g=>g.id===n.groupId)).map(n=>n.id)
      selected.value=selection.value.length===1?selection.value[0]:''
      const first=added.find(n=>n.type==='group') || added[0]
      nextTick(()=>reveal(first))
    }
  }
  selection.value=selection.value.filter(id=>nodes.value.some(n=>n.id===id))
  if (!old || (!old.nodes.length && next.nodes.some(n=>!n.points)) || old.title!==next.title) fit(nodes.value)
  else if (!next.canManage && (!old || !old.nodes.length) && view.zoom<.78) {
    const first = nodes.value.find(n=>n.type==='clock' && n.tone==='goal') || nodes.value.find(n=>!n.points)
    if (first) center(first.x+w(first)/2,first.y+h(first)/2)
  }
  if (!muted.value && old && !preview.value && next.sceneId===old.sceneId && next.version>old.version) {
    const before=new Map(old.nodes.map(n=>[n.id,n]))
    if (next.nodes.some(n=>{
      const o=before.get(n.id)
      return o && (o.value!==n.value || o.paused!==n.paused || o.hidden!==n.hidden)
    })) play()
  }
  if (!nodes.value.some(n=>n.id===selected.value)) {
    selected.value=''
    if (side.value?.kind==='inspect') side.value=undefined
  }
  if (renaming.value && !nodes.value.some(n=>n.id===renaming.value && !n.locked)) renaming.value=''
},{flush:'sync'})
watch(()=>selection.value.length===1 && !!inspected.value,one=>{ if (!one && side.value?.kind==='inspect') side.value=undefined })
watch(manage,m=>{ if (!m) { renaming.value=''; if (side.value && side.value.kind!=='inspect') side.value=undefined } })
function typing(t:EventTarget|null) {
  return t instanceof HTMLElement && (t.matches('input,textarea,select') || t.isContentEditable)
}
function key(e: KeyboardEvent) {
  if (panel.value) return
  if (e.key==='Escape') {
    if (gesture.value) { cancel(); return }
    if (typing(e.target)) { (e.target as HTMLElement).blur(); return }
    if (tool.value!=='select') { tool.value='select'; return }
    if (side.value) { closeSide(); return }
    clear()
    return
  }
  if (typing(e.target)) return
  if (e.key===' ' && !e.repeat) { space.value=true; if ((e.target as HTMLElement).tagName!=='BUTTON') e.preventDefault(); return }
  const mod=e.ctrlKey || e.metaKey
  const k=e.key.toLowerCase()
  if (!mod && !e.altKey) {
    if (k==='v') return setTool('select')
    if (k==='h') return setTool('hand')
    if (k==='m' && editable.value) return setTool('box')
    if (k==='p' && (editable.value || (board.value?.canDraw && !manage.value && !preview.value))) return setTool('pen')
    if (k==='e' && editable.value) return setTool('erase')
    if (e.key==='+' || e.key==='=') return zoomBy(1.25)
    if (e.key==='-' || e.key==='_') return zoomBy(.8)
    if (e.key==='!' || (e.shiftKey && e.code==='Digit1')) return fit(nodes.value)
    if (e.key===')' || (e.shiftKey && e.code==='Digit0')) return zoomTo(1)
    if (e.key==='Enter' && inspected.value && (e.target as HTMLElement).tagName!=='BUTTON') { e.preventDefault(); return inspect(true) }
    if (e.key==='F2' && manage.value && inspected.value && !inspected.value.locked && !inspected.value.points) { e.preventDefault(); renaming.value=inspected.value.id; return }
  }
  if(!manage.value) return
  if((e.key==='Delete' || e.key==='Backspace') && chosen.value.length) { e.preventDefault(); return removeSelection() }
  if(!mod) return
  if(k==='c' && chosen.value.length) {e.preventDefault();copy()}
  if(k==='v' && clipboard.value.length) {e.preventDefault();paste()}
  if(k==='d' && chosen.value.length) {e.preventDefault();duplicate()}
  if(k==='a' && editable.value) {e.preventDefault();selection.value=nodes.value.map(n=>n.id);selected.value=''}
  if ((k==='z' && !e.shiftKey && board.value?.canUndo) || ((k==='y' || (k==='z' && e.shiftKey)) && board.value?.canRedo)) {
    e.preventDefault()
    void send({type:k==='z' && !e.shiftKey?'undo':'redo'})
  }
}
function keyup(e:KeyboardEvent) { if (e.key===' ') space.value=false }
function blur() { space.value=false; hideTip() }
onMounted(()=>{
  addEventListener('keydown',key)
  addEventListener('keyup',keyup)
  addEventListener('blur',blur)
  addEventListener('resize',resized)
})
onBeforeUnmount(()=>{
  removeEventListener('keydown',key)
  removeEventListener('keyup',keyup)
  removeEventListener('blur',blur)
  removeEventListener('resize',resized)
  void audio?.close()
})
const canAnnounce=computed(()=>{
  const n=inspected.value, r=raw.value
  if (!n || !r || !manage.value || r.live!==r.sceneId || n.hidden) return false
  if (n.groupId && !nodes.value.some(g=>g.id===n.groupId && !g.hidden)) return false
  return true
})
const allDraw=computed(()=>!!members.value.length && members.value.every(m=>board.value?.drawers?.includes(m)))
// Opens or closes drawing for everyone online, using the same per-member grant as the presence menu.
async function shareDrawing(on:boolean) {
  const drawers=board.value?.drawers??[]
  const users=on ? members.value.filter(m=>!drawers.includes(m)) : [...drawers]
  for (const user of users) if (!await send({type:'drawing',user,allow:on})) break
}
const lineEditable=computed(()=>manage.value && !preview.value)
const relationId=computed(()=>side.value?.kind==='relation'?side.value.id:undefined)
const menuAt=computed(()=>(menu.data as {at?:Point}|undefined)?.at)
const presetAdvance=computed(()=>{
  const ids=chosen.value.filter(n=>n.type==='clock').map(n=>n.id)
  return ids.length>1?ids:undefined
})
</script>

<template>
  <main :data-theme="theme" :class="{narrow, 'has-side':!!side}">
    <template v-if="board">
      <section ref="surface" class="surface" tabindex="-1" aria-label="画布"
        :class="{arrange:editable,sketch:drawing,hand:tool==='hand'||space,panning:gesture?.mode==='pan',far:view.zoom<.43,mid:view.zoom<.78,erasing:editable && tool==='erase'}"
        :style="{backgroundPosition:`${view.x}px ${view.y}px`,backgroundSize:`${24*view.zoom}px ${24*view.zoom}px`,'--z':view.zoom}"
        @pointerdown.capture="track" @pointerdown.self="start($event,'pan')" @pointermove="pointer" @pointerup="end" @pointercancel="cancel($event)"
        @dblclick.self="canvasDouble" @wheel.prevent="wheel" @contextmenu.self.prevent @auxclick.prevent>
        <div class="world" :style="{transform:`translate(${view.x}px,${view.y}px) scale(${view.zoom})`}">
          <svg class="wires">
            <defs>
              <marker id="arrow" orient="auto-start-reverse" markerWidth="8" markerHeight="8" refX="6.5" refY="4"><path d="M0.5 0.8 L7 4 L0.5 7.2" fill="none" stroke="var(--wire)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></marker>
              <marker id="arrow-rule" orient="auto-start-reverse" markerWidth="8" markerHeight="8" refX="6.5" refY="4"><path d="M0.5 0.8 L7 4 L0.5 7.2" fill="none" stroke="var(--rule)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></marker>
            </defs>
            <g v-for="edge in edges" :key="edge.id" class="edge" :class="{rule:edge.event,hot:edge.hot||activeEdge===edge.id,active:activeEdge===edge.id,dim:(chosen.length||activeEdge) && !edge.hot && activeEdge!==edge.id,off:edge.enabled===false}">
              <path class="wire" :class="{rule:edge.event,relation:!edge.event,interactive:lineEditable}" :d="edge.d"
                :marker-start="['backward','both'].includes(edge.direction||'')?(edge.event?'url(#arrow-rule)':'url(#arrow)'):undefined"
                :marker-end="['none','backward'].includes(edge.direction||'')?undefined:(edge.event?'url(#arrow-rule)':'url(#arrow)')"/>
              <path v-if="lineEditable" class="hit" :d="edge.d" :data-edge="edge.id" :data-source="edge.source" :data-target="edge.target" @click="openEdge(edge.id)"/>
              <text v-if="edge.label && (editable || (manage ? (edge.event ? edge.showHostLabel : edge.line) : edge.line || edge.showPlayerLabel))" :x="edge.x" :y="edge.y-8" :class="{interactive:lineEditable}" @click="lineEditable && openEdge(edge.id)">{{ edge.event?'⚡ ':'' }}{{ edge.label }}</text>
            </g>
            <line v-if="linkLine" class="wire link-preview" v-bind="linkLine"/>
          </svg>
          <Mark v-if="stroke.length" :tool="tool" :points="stroke" :color="ink" class="live"/>
          <Mark v-else-if="savingStroke" :tool="savingStroke.tool" :points="savingStroke.points" :color="savingStroke.color" class="live"/>
          <div v-if="marquee" class="marquee" :style="{left:marquee.x+'px',top:marquee.y+'px',width:marquee.width+'px',height:marquee.height+'px'}"/>
          <template v-if="snap && gesture?.mode==='move' && gesture.node">
            <i class="guide horizontal" :style="{top:position(gesture.node).y+'px'}"/>
            <i class="guide vertical" :style="{left:position(gesture.node).x+'px'}"/>
          </template>
          <StoryNode v-for="n in nodes" :key="n.id" :node="n" :manage="manage" :arrange="editable" :busy="blocked"
            :photo="n.image && photos.get(n.image.attachmentId)" :renaming="renaming===n.id" :hot="edges.some(e=>e.hot && (e.source===n.id || e.target===n.id)) && !selection.includes(n.id)"
            :user="board.userId" :interact="board.canInteract && !preview" :selected="selection.includes(n.id)"
            :style="{left:position(n).x+'px',top:position(n).y+'px'}"
            @drag="start($event,'move',n)" @link="start($event,'link',n)" @select="select(n,$event)" @send="send"
            @open="manage && (selection=[n.id],selected=n.id,inspect(true))" @edit-title="renaming=n.id" @rename="t=>rename(n,t)"/>
          <span v-for="s in marks.values()" :key="s.user" class="remote" :class="s.kind"
            :style="{left:s.x+'px',top:s.y+'px'}"><Icon :name="s.kind==='drag'?'select':s.kind==='laser'?'laser':'select'" :size="14"/>{{ memberName(s.user) }}</span>
        </div>
      </section>

      <TopBar :board="board" :manage="manage" :preview="preview" :arrange="arrange" :members="members" :member="member"
        @mode="setMode" @preview="togglePreview"/>
      <Dock :class="{'saving-stroke':pending?.command.type==='draw'}" :compact="narrow" :board="board" :manage="manage" :arrange="editable" :preview="preview" :busy="blocked" :tool="tool" :ink="ink" :laser="laser" :following="following"
        @tool="setTool" @quick="k=>create({nodeType:k})" @undo="send({type:'undo'})" @redo="send({type:'redo'})" @rule="openRule()"
        @laser="laser=!laser" @follow="follow" @ink="c=>ink=c"/>
      <ViewControls :zoom="view.zoom" :overview="overview" @zoom-by="zoomBy" @fit="fit(nodes)" @reset="zoomTo(1)" @overview="overview=!overview"/>
      <Overview v-if="overview" :nodes="nodes" :view="view" :area="visible()" @locate="locate" @center="(x,y)=>center(x,y)"/>

      <ContextBar v-if="showContext && selectionRect" :nodes="chosen" :arrange="editable" :busy="blocked" :rect="selectionRect" :inset="frame"
        @send="send" @inspect="inspect(true)" @remove="removeSelection" @duplicate="duplicate" @rule="openRule()" @relation="openRelation()"
        @align="batch" @group="send({type:'group',nodeIds:selection})"/>

      <div v-if="manage && !nodes.length" class="empty-board chrome">
        <b>{{ board.title }}</b>
        <div class="empty-actions">
          <button type="button" class="tile" :disabled="blocked" @click="create({nodeType:'clock',tone:'crisis'})"><Icon name="clock" :size="22" class="crisis"/><span>危机时钟</span></button>
          <button type="button" class="tile" :disabled="blocked" @click="create({nodeType:'clock',tone:'goal'})"><Icon name="clock" :size="22" class="goal"/><span>目标时钟</span></button>
          <button type="button" class="tile" :disabled="blocked" @click="create({nodeType:'note'})"><Icon name="note" :size="22"/><span>信息卡</span></button>
        </div>
        <button type="button" class="btn ghost" :disabled="blocked" @click="open('reset')"><Icon name="reset" :size="16"/>载入学院示例</button>
      </div>
      <div v-else-if="!nodes.length" class="empty-board chrome quiet"><Icon name="scenes" :size="20"/><span>{{ board.title }}</span></div>

      <aside v-if="side" class="side chrome" :class="side.kind" :aria-label="side.kind==='inspect'?'节点属性':('edge' in side && side.edge)?'连线':side.kind==='rule'?'联动':'普通关系'">
        <Inspector v-if="side.kind==='inspect' && inspected" :key="selected" v-model:tab="tab" :node="inspected" :board="board" :manage="manage" :busy="blocked"
          :send="send" :simulate="simulate" :execute="execute" :cards="manage?cards:undefined" :bound="bindings.get(selected)"
          :announce="canAnnounce && !!raw?.canAnnounce && ['clock','resource'].includes(inspected.type)" :sync="canAnnounce && !!raw?.clockTarget && inspected.type==='clock'"
          :announce-send="(c,s,r)=>announce(selected,c,s,r)"
          @close="closeSide" @rule="id=>openRule(id)" @relation="id=>openRelation(id)" @remove="removeSelection" @bind="id=>id?bindings.set(selected,id):bindings.delete(selected)"/>
        <template v-else-if="panelSide">
          <header class="panel-head">
            <IconButton v-if="inspected && !panelSide.edge" icon="chevronLeft" label="返回属性" @click="side={kind:'inspect'}"/>
            <span class="kind-badge" :class="{rule:panelSide.kind==='rule'}"><Icon :name="panelSide.kind==='rule'?'rule':'relation'" :size="16"/></span>
            <div class="panel-title"><small>{{ panelSide.edge ? edgeTitle : '编排' }}</small><b>{{ panelSide.edge ? '连线' : panelSide.kind==='rule' ? '建立联动' : '普通关系' }}</b></div>
            <IconButton icon="close" label="关闭" @click="closeSide"/>
          </header>
          <div v-if="panelSide.edge && (panelSide.kind==='relation' || ('replaces' in panelSide && panelSide.replaces))" class="tabs" role="tablist" aria-label="连线类型">
            <div class="edge-tabs">
              <button type="button" role="tab" :aria-selected="panelSide.kind==='relation'" v-tip="['关系',undefined,'仅标注，不执行动作']" @click="openEdge(panelSide.edge,'relation')">关系</button>
              <button type="button" role="tab" :aria-selected="panelSide.kind==='rule'" v-tip="['联动',undefined,'满足条件时自动执行动作；保存后替换这条关系线']" @click="openEdge(panelSide.edge,'rule')">联动</button>
            </div>
          </div>
          <div class="panel-body">
            <RuleEditor v-if="panelSide.kind==='rule'" :key="JSON.stringify(panelSide)" :source="panelSide.source" :target="panelSide.target" :rule="panelSide.rule" :label="panelSide.label" :nodes="board.nodes" :edges="board.edges" :busy="blocked" @edit="editEdge" @commit="sideCommit"/>
            <RelationEditor v-else :key="JSON.stringify(panelSide)" :edge="board.edges.find(e=>e.id===relationId)" :nodes="nodes" :source="panelSide.source" :target="panelSide.target" :busy="blocked" @edit="editEdge" @commit="sideCommit"/>
          </div>
        </template>
      </aside>

      <Popover v-if="menu.id==='clock' || menu.id==='create'" :anchor="menu.anchor" placement="top" :label="menu.id==='clock'?'时钟':'画板工具'">
        <CreateMenu :kind="menu.id==='clock'?'clock':'create'" :full="!!menu.data" v-model:hidden="createHidden" :uploads="uploads && !uploading" :can-paste="!!clipboard.length" :busy="blocked"
          @create="c=>create(c,menuAt)" @image="closeMenu();picker?.click()" @paste="paste" @relation="closeMenu();openRelation()"/>
      </Popover>
      <Popover v-else-if="menu.id==='draw'" :anchor="menu.anchor" placement="top" label="绘制">
        <div class="tool-grid">
          <button v-for="t in (manage ? drawTools : drawTools.filter(t=>t!=='erase'))" :key="t" type="button" class="tile small" :aria-pressed="tool===t" v-tip="tools[t]" @click="setTool(t)">
            <Icon :name="toolIcons[t]" :size="20"/><span>{{ tools[t] }}</span>
          </button>
        </div>
        <label v-if="manage && !preview" class="toggle-row small draw-share" v-tip="['玩家可绘制',undefined,'允许当前在线成员在画板上留下公开笔迹']">
          <Icon name="users" :size="16"/><span>玩家可绘制</span>
          <input type="checkbox" role="switch" class="switch-input" aria-label="玩家可绘制" :checked="allDraw" :disabled="blocked || !members.length" @change="shareDrawing(($event.target as HTMLInputElement).checked)"/><i class="switch"/>
        </label>
      </Popover>
      <Popover v-else-if="menu.id==='advance' && manage" :anchor="menu.anchor" placement="top" label="批量推进">
        <AdvancePanel :board="board" :busy="blocked" :simulate="simulate" :execute="execute" :preset="presetAdvance" @close="closeMenu"/>
      </Popover>
      <Popover v-else-if="menu.id==='settings'" :anchor="menu.anchor" placement="bottom" label="设置">
        <SettingsMenu v-model:links="links" v-model:overview="overview" v-model:snap="snap" v-model:muted="muted" :board="board" :manage="manage" :busy="blocked"
          @scenes="open('scenes')" @reset="open('reset')" @sound="sound"/>
      </Popover>
      <Popover v-else-if="menu.id==='themes'" :anchor="menu.anchor" placement="bottom" label="主题">
        <div class="menu themes">
          <button v-for="(name,id) in themes" :key="id" type="button" class="menu-row" :aria-pressed="theme===id" @click="personal=id;closeMenu()"><i :data-theme="id" class="swatch"><b/><b/><b/></i>{{ name }}<Icon v-if="theme===id" name="check" :size="16" class="end"/></button>
          <button type="button" class="menu-row" :aria-pressed="!personal" @click="personal='';closeMenu()"><Icon name="scenes" :size="16"/>跟随场景</button>
        </div>
      </Popover>
      <Popover v-else-if="menu.id==='navigator'" :anchor="menu.anchor" placement="bottom" label="节点列表">
        <Navigator :board="board" :nodes="nodes" :manage="manage" :busy="blocked" @locate="locate" @scenes="open('scenes')" @browse="id=>{closeMenu();browse(id)}"/>
      </Popover>
      <Popover v-else-if="menu.id==='presence'" :anchor="menu.anchor" placement="bottom" label="在线">
        <Presence v-model:member="member" :board="board" :members="members" :manage="manage" :preview="preview" :busy="blocked"
          @preview="closeMenu();togglePreview()" @drawing="(user,allow)=>send({type:'drawing',user,allow})"/>
      </Popover>
      <Popover v-else-if="menu.id==='node-more' && inspected" :anchor="menu.anchor" placement="bottom" label="更多">
        <div class="menu">
          <button v-if="!inspected.points" type="button" class="menu-row" :disabled="inspected.locked" @click="closeMenu();renaming=inspected.id"><Icon name="edit" :size="16"/>重命名<small class="end">F2</small></button>
          <button type="button" class="menu-row" :disabled="blocked || inspected.locked || (inspected.layer??0)>layers.max" @click="closeMenu();send({type:'style',nodeId:inspected.id,style:{layer:Math.min(100,layers.max+1)}})"><Icon name="front" :size="16"/>置于顶层</button>
          <button type="button" class="menu-row" :disabled="blocked || inspected.locked || (inspected.layer??0)<layers.min" @click="closeMenu();send({type:'style',nodeId:inspected.id,style:{layer:Math.max(-100,layers.min-1)}})"><Icon name="back" :size="16"/>置于底层</button>
          <button v-if="!inspected.points" type="button" class="menu-row" @click="closeMenu();copy()"><Icon name="copy" :size="16"/>复制<small class="end">Ctrl+C</small></button>
        </div>
      </Popover>
      <input ref="picker" class="sr-only" type="file" tabindex="-1" aria-label="仅公开素材" accept="image/png,image/jpeg,image/webp" @change="addImage"/>

      <dialog ref="modal" @cancel.prevent="close" @click.self="close" :aria-label="panel && titles[panel]" :class="panel">
        <section v-if="panel">
          <header class="panel-head">
            <div class="panel-title"><b>{{ titles[panel] }}</b></div>
            <IconButton icon="close" label="关闭窗口" @click="close"/>
          </header>
          <div class="panel-body">
            <Scenes v-if="panel==='scenes' && manage" :board="board" :busy="blocked" :change="change" :read-scene="readScene" @browse="browse" @close="close"/>
            <template v-else-if="panel==='remove'">
              <p>将删除 {{ impact.count }} 个对象、{{ impact.relations }} 条关系和 {{ impact.rules }} 条联动。</p>
              <div class="actions"><button type="button" class="btn" @click="close">取消</button><button type="button" class="btn danger-fill" :disabled="blocked" autofocus @click="commit({type:'delete',nodeIds:selection},version)">确认删除</button></div>
            </template>
            <template v-else-if="panel==='reset'">
              <p>当前节点和联动将替换为学院示例。</p>
              <div class="actions"><button type="button" class="btn" @click="close">取消</button><button type="button" class="btn primary" :disabled="blocked" @click="send({type:'reset'},version).then(ok=>{if(ok){close();fit(nodes)}})">确认替换</button></div>
            </template>
            <p v-if="error || uncertain" role="alert">{{ error }}<button v-if="uncertain" type="button" class="btn small" :disabled="!!pending" @click="retry">核对并重试</button></p>
          </div>
        </section>
      </dialog>
    </template>
    <div v-else class="empty-board chrome quiet"><Icon :name="online?'reset':'close'" :size="18"/>{{ online?'正在同步':'连接中断' }} <button type="button" class="btn small" @click="online ? retry() : reload()">重新连接</button></div>
    <div v-if="(error || uncertain) && !panel" role="alert" class="toast chrome">{{ error }}
      <button v-if="uncertain" type="button" class="btn small" :disabled="!board || !!pending" @click="retry">核对并重试</button>
      <button v-else type="button" class="ib" aria-label="关闭提示" @click="error=''"><Icon name="close" :size="16"/></button>
    </div>
  </main>
</template>
