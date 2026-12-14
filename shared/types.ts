export const kinds = ['task','choice','timer','clock','note','resource','person','sticky','group','image','pen','highlight','text','rect','ellipse','arrow'] as const
export type NodeKind = typeof kinds[number]
export type MemberList = { items:{userId:string;displayName:string}[]; truncated:boolean } | { unavailable:true }
export type Point = { x:number; y:number }
export interface Appearance {
  locked?: boolean
  width?: number
  height?: number
  color?: string
  icon?: string
  layer?: number
  rotation?: number
  groupId?: string
  collapsed?: boolean
  crop?: { x:number; y:number; zoom:number }
}
export interface Relation {
  line: 'straight'|'curve'|'step'
  direction: 'none'|'forward'|'backward'|'both'
  label: string
}
export type Tone = 'crisis' | 'goal' | 'neutral'
export type RuleEvent = 'complete' | 'advance' | 'threshold' | 'decrease' | 'empty' | 'fail' | 'claim' | 'choice' | 'timeout' | 'manual'
export type RuleAction = 'advance' | 'reveal' | 'pause' | 'resume' | 'hide' | 'activate' | 'task' | 'finish' | 'fail' | 'reopen'

export interface Effect { action:RuleAction; target:string; amount?:number; title?:string }
export interface Condition { target:string; op:'gte'|'lte'|'visible'|'paused'|'done'|'active'; value?:number }
export interface Rule {
  showHostLabel?:boolean; showPlayerLabel?:boolean
  source:string; event:RuleEvent; threshold?:number; option?:number; label:string
  enabled:boolean; once:boolean; match:'all'|'any'; conditions:Condition[]; actions:Effect[]
}
export interface Countdown { round:number; deadline:number; remaining:number; ended:boolean }
export interface Ballot { options:string[]; deadline:number; votes:{user:string; option:number}[]; result?:number; totals?:number[] }
export type EngineCommand =
  | {type:'rule'; ruleId?:string; rule:Rule}
  | {type:'removeRule'; ruleId:string}
  | {type:'pause'|'resume'|'manual'|'finish'|'fail'|'reopen'; nodeId:string}
  | {type:'restart'; nodeId:string; seconds:number}
  | {type:'vote'|'settle'; nodeId:string; option:number}
  | {type:'check'; nodeId:string; index:number}


export type Grant = {user:string; move:boolean; advance:boolean}
export interface NarrativeNode extends Appearance {
  grants?:Grant[]
  rights?:{move:boolean; advance:boolean}
  active?:boolean
  timer?:Countdown
  ballot?:Ballot
  task?:{status:'open'|'done'|'failed'; steps:{title:string; done:boolean}[]}
  points?: Point[]
  image?: { attachmentId:string }
  id: string
  type: NodeKind
  title: string
  x: number
  y: number
  value: number
  segments: number
  tone: Tone
  hidden: boolean
  description: string
  assignees: string[]
  participantCount?:number
  paused: boolean
}

export interface NarrativeEdge extends Partial<Omit<Rule,'source'|'event'|'label'>> {
  fired?:boolean
  title?:string
  line?: Relation['line']
  direction?: Relation['direction']
  id: string
  source: string
  target: string
  label: string
  event?: RuleEvent
  threshold?: number
  action?: RuleAction
  amount?: number
}

export interface BoardContent {
  title: string
  nodes: NarrativeNode[]
  edges: NarrativeEdge[]
}

export interface BoardSnapshot extends BoardContent {
  clockTarget?:{appId:string;instanceId:string}
  canAnnounce?:boolean
  sceneId?:string
  theme?:string
  library?:SceneInfo[]
  live?:string
  resources?:{title:string;value:number;segments:number}[]
  scope?:string
  drawers?:string[]
  canDraw?:boolean
  version: number
  userId: string
  canManage: boolean
  canInteract: boolean
  canUndo: boolean
  canRedo: boolean
  undoCount: number
  redoCount: number
  log: Array<{ text: string; version: number }>
  timerError?:string
  notificationPending?: boolean
}

export type BoardCommand =
  | {type:'access'; nodeId:string; hidden:boolean; grants:Grant[]}
  | {type:'drawing'; user:string; allow:boolean}
  | EngineCommand
  | { type:'redo' }
  | { type:'style'; nodeId:string; style:Appearance }
  | { type:'positions'; positions:(Point & {id:string})[] }
  | { type:'copy'|'delete'|'group'; nodeIds:string[]; dx?:number; dy?:number }
  | { type:'relation'; source:string; target:string; relation:Relation; edgeId?:string }
  | { type:'unlink'; edgeId:string }
  | { type:'draw'; tool:'pen'|'highlight'|'rect'|'ellipse'|'arrow'; points:Point[]; color:string }
  | { type:'image'; image:{attachmentId:string}; title:string; x:number; y:number }
  | { type: 'adjust'; nodeId: string; delta: number }
  | { type: 'move'; nodeId: string; x: number; y: number }
  | { type: 'create'; seconds?:number; items?:string[]; nodeType: NodeKind; title: string; segments?: number; tone?: Tone; hidden?: boolean; x?: number; y?: number; description?: string }
  | { type: 'update'; segments?:number; nodeId: string; title?: string; description?: string }
  | { type: 'visibility'; nodeId: string; hidden: boolean }
  | { type: 'connect'; source: string; target: string; event: RuleEvent; threshold?: number; action: RuleAction; amount?: number; label?: string }
  | { type: 'advance'; nodeIds: string[]; delta: number }
  | { type: 'undo' }
  | { type: 'claim'; nodeId: string }
  | { type: 'reset' }

export interface BoardCommandRequest {
  sceneId?:string
  requestId: string
  expectedVersion?: number
  command: BoardCommand
}

export type SceneInfo={id:string;name:string;theme:string;kind:'scene'|'archive'|'snapshot'|'template';resources:{id:string;title:string}[]}
export type SceneOp={type:'create'|'copy'|'rename'|'publish'|'archive'|'restore'|'snapshot'|'template'|'replace'|'link'|'unlink'|'import'
  source?:string;name?:string;theme?:string;replacement?:string;confirmed?:boolean;file?:unknown;node?:string;gate?:string}
export const themes = { obsidian:'黑曜', porcelain:'白瓷', arcana:'秘仪', thread:'红线档案', signal:'信号' }
export const presets=[
  ['blank','空白画板','obsidian'],['crisis','危机时钟','signal'],['action','行动策划','porcelain'],
  ['case','调查档案','thread'],['faction','阵营关系','obsidian'],['ritual','仪式失控','arcana'],
].map(([id,name,theme])=>({id,name,theme}))
