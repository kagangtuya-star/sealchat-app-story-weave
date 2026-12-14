import type { BoardContent, NarrativeNode, NarrativeEdge, NodeKind, Tone } from '../shared/types.ts'
import type { Transaction } from './history.ts'

/** Pure ES2020 domain code; no browser, Node or Goja host APIs. */
export interface Actor { id: string; canManage: boolean; canInteract: boolean; scope?:string }
interface Receipt { actor: string; id: string; fingerprint: string; version: number }
export interface BoardDocument {
  schemaVersion: 4
  drawers?:string[]
  version: number
  nextId: number
  board: BoardContent
  history: Transaction[]
  receipts: Receipt[]
  log: Array<{ text: string; version: number }>
}

export const STORAGE_KEY = 'story-weave.board.v1'
export const MAX_DOCUMENT_BYTES = 384 * 1024
export const MAX_NODES = 120
export const MAX_EDGES = 240
export const MAX_RECEIPTS = 32

export function fail(code: string, message: string): never {
  const error = new Error(message) as Error & { code: string }
  error.code = code
  throw error
}

export function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T }

export function utf8Bytes(value: string): number {
  let bytes = 0
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x80) bytes++
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length && value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) { bytes += 4; i++ }
    else bytes += 3
  }
  return bytes
}

export function node(id: string, type: NodeKind, title: string, x: number, y: number, value: number, segments: number, tone: Tone, description: string, hidden = false): NarrativeNode {
  return { id, type, title, x, y, value, segments, tone, hidden, description, assignees: [], paused: false }
}

export function initialDocument(): BoardDocument {
  return {
    schemaVersion: 4, version: 0, nextId: 7, history: [], receipts: [], log: [],
    board: { title: '叙事织网', nodes: [], edges: [] },
  }
}

export function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('INVALID_PARAMS', '需要对象参数。')
  return input as Record<string, unknown>
}
export function text(input: unknown, max: number, fallback?: string): string {
  if (input === undefined && fallback !== undefined) return fallback
  if (typeof input !== 'string' || input.length > max) fail('INVALID_PARAMS', `文本不得超过 ${max} 个字符。`)
  return input as string
}
export function integer(input: unknown, min: number, max: number, fallback?: number): number {
  if (input === undefined && fallback !== undefined) return fallback
  if (!Number.isSafeInteger(input) || (input as number) < min || (input as number) > max) fail('INVALID_PARAMS', `数值应为 ${min} 至 ${max} 的整数。`)
  return input as number
}
export function boolean(input: unknown, fallback?: boolean): boolean {
  if (input === undefined && fallback !== undefined) return fallback
  if (typeof input !== 'boolean') fail('INVALID_PARAMS', '需要布尔值。')
  return input as boolean
}
export function id(input: unknown): string {
  const value = text(input, 80)
  if (!/^[A-Za-z0-9._:-]+$/.test(value)) fail('INVALID_PARAMS', 'ID 格式无效。')
  return value
}
export function choice<T extends string>(input: unknown, choices: readonly T[], fallback?: T): T {
  if (input === undefined && fallback !== undefined) return fallback
  if (!choices.includes(input as T)) fail('INVALID_PARAMS', '选项不受支持。')
  return input as T
}

export function findNode(doc: BoardDocument, nodeId: string): NarrativeNode {
  const found = doc.board.nodes.find(n => n.id === nodeId)
  if (!found) fail('NOT_FOUND', '节点不存在或当前不可见。')
  return found as NarrativeNode
}

export function hasCycle(edges: NarrativeEdge[]): boolean {
  edges=edges.filter(e=>!!e.event)
  const visited = new Set<string>()
  const visiting = new Set<string>()
  function visit(id: string): boolean {
    if (visiting.has(id)) return true
    if (visited.has(id)) return false
    visiting.add(id)
    for (const edge of edges.filter(e => e.source === id)) if (visit(edge.target)) return true
    visiting.delete(id)
    visited.add(id)
    return false
  }
  return edges.some(e => visit(e.source))
}

