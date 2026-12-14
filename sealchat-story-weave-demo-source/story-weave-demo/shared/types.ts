export type NodeKind = 'clock' | 'note' | 'resource'
export type Tone = 'crisis' | 'goal' | 'neutral'
export type RuleEvent = 'complete' | 'advance' | 'threshold'
export type RuleAction = 'advance' | 'reveal' | 'pause'

export interface NarrativeNode {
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
  paused: boolean
}

export interface NarrativeEdge {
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
  version: number
  userId: string
  canManage: boolean
  canInteract: boolean
  canUndo: boolean
  log: Array<{ text: string; version: number }>
  notificationPending?: boolean
}

export type BoardCommand =
  | { type: 'adjust'; nodeId: string; delta: number }
  | { type: 'move'; nodeId: string; x: number; y: number }
  | { type: 'create'; nodeType: NodeKind; title: string; segments?: number; tone?: Tone; hidden?: boolean; x?: number; y?: number; description?: string }
  | { type: 'update'; nodeId: string; title?: string; description?: string }
  | { type: 'visibility'; nodeId: string; hidden: boolean }
  | { type: 'connect'; source: string; target: string; event: RuleEvent; threshold?: number; action: RuleAction; amount?: number; label?: string }
  | { type: 'advance'; nodeIds: string[]; delta: number }
  | { type: 'undo' }
  | { type: 'claim'; nodeId: string }
  | { type: 'reset' }

export interface BoardCommandRequest {
  requestId: string
  expectedVersion?: number
  command: BoardCommand
}
