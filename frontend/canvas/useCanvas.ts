import { computed, ref, type ComputedRef, type Ref } from 'vue'
import type { BoardCommand, BoardSnapshot, NarrativeNode, Point } from '../../shared/types'
import { box, h, w, sample, type Tool } from './geometry'
import { useViewport } from './useViewport'

type Mode = 'pan' | 'move' | 'link' | 'draw' | 'marquee'
export function useCanvas(
  board: Ref<BoardSnapshot | undefined>,
  nodes: ComputedRef<NarrativeNode[]>,
  editable: ComputedRef<boolean>,
  blocked: ComputedRef<boolean>,
  theme: Ref<string>,
  links: Ref<boolean>,
  send: (cmd: BoardCommand, version?: number) => Promise<boolean>,
  connect: (source: NarrativeNode, target: string, at: Point) => void,
  space: Ref<boolean>,
) {
  const { view, center, fit, world, zoomBy, zoomTo, visible } = useViewport()
  const selected = ref(''),
    target = ref('')
  const selection = ref<string[]>([]),
    stroke = ref<Point[]>([])
  const tool = ref<Tool>('select'),
    ink = ref('#e67954'),
    snap = ref(true)
  const gesture = ref<{
    mode: Mode
    id: number
    start: Point
    pos: Point
    base: Point
    node?: NarrativeNode
    version: number
    additive?: boolean
  }>()
  let skipClick = false
  const touches = new Map<number, Point>()
  let pinch: { distance: number; mid: Point; view: { x: number; y: number; zoom: number } } | undefined
  const drawing = computed(() => (editable.value || !!board.value?.canDraw) && ['pen', 'highlight', 'rect', 'ellipse', 'arrow'].includes(tool.value))
  function suppressClick() {
    skipClick = true
    setTimeout(() => (skipClick = false), 0)
  }
  function start(e: PointerEvent, requested: Mode, node?: NarrativeNode) {
    if (pinch || !board.value || gesture.value) return
    let mode = requested
    const panning = e.button === 1 || (e.button === 0 && (tool.value === 'hand' || space.value))
    if (panning) mode = 'pan'
    else if (e.button !== 0) return
    else if (mode === 'move' && (node?.locked || tool.value !== 'select')) return
    else if (mode === 'link' && node?.locked) return
    else if (mode === 'pan' && drawing.value) mode = 'draw'
    else if (mode === 'pan' && editable.value && (tool.value === 'box' || (tool.value === 'select' && e.pointerType !== 'touch'))) mode = 'marquee'
    const delegated = mode === 'move' ? node?.rights?.move : mode === 'draw' && board.value?.canDraw
    if (mode !== 'pan' && ((!editable.value && !delegated) || blocked.value)) return
    if (mode === 'draw') stroke.value = [world(e.clientX, e.clientY)]
    const at = { x: e.clientX, y: e.clientY }
    gesture.value = {
      mode, id: e.pointerId, start: at, pos: at, base: { x: view.x, y: view.y }, node,
      version: board.value.version, additive: e.shiftKey || e.metaKey || e.ctrlKey,
    }
    if (mode === 'pan' && e.button === 1) e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }
  // Two touch points always mean pinch-zoom; any half-started gesture is dropped rather than committed.
  function track(e: PointerEvent) {
    if (e.pointerType !== 'touch') return
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (touches.size !== 2) return
    gesture.value = undefined
    stroke.value = []
    const [a, b] = [...touches.values()]
    pinch = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view: { ...view } }
  }
  function untrack(e: PointerEvent) {
    if (!touches.delete(e.pointerId)) return
    if (pinch && touches.size < 2) {
      pinch = undefined
      suppressClick()
    }
  }
  function move(e: PointerEvent) {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()]
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const zoom = Math.max(.1, Math.min(2.5, pinch.view.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance))
      const wx = (pinch.mid.x - pinch.view.x) / pinch.view.zoom, wy = (pinch.mid.y - pinch.view.y) / pinch.view.zoom
      Object.assign(view, { zoom, x: mid.x - wx * zoom, y: mid.y - wy * zoom })
      return
    }
    const g = gesture.value
    if (!g || g.id !== e.pointerId) return
    g.pos = { x: e.clientX, y: e.clientY }
    if (g.mode === 'draw') sample(stroke.value, world(e.clientX, e.clientY))
    if (g.mode === 'pan') {
      view.x = g.base.x + g.pos.x - g.start.x
      view.y = g.base.y + g.pos.y - g.start.y
    }
  }
  const delta = computed(() => {
    const g = gesture.value
    if (g?.mode !== 'move' || !g.node) return { x: 0, y: 0 }
    const step = snap.value ? 12 : 1
    return {
      x: Math.round((g.pos.x - g.start.x) / view.zoom / step) * step,
      y: Math.round((g.pos.y - g.start.y) / view.zoom / step) * step,
    }
  })
  const moving = computed(() => {
    const n = gesture.value?.node
    return n && gesture.value?.mode === 'move' ? (selection.value.includes(n.id) ? selection.value : [n.id]) : []
  })
  function position(n: NarrativeNode) {
    if (!moving.value.includes(n.id) && !moving.value.includes(n.groupId || '')) return n
    return { x: n.x + delta.value.x, y: n.y + delta.value.y }
  }
  const marquee = computed(() => {
    const g = gesture.value
    if (g?.mode !== 'marquee') return
    return box(world(g.start.x, g.start.y), world(g.pos.x, g.pos.y))
  })
  function end(e: PointerEvent) {
    untrack(e)
    const g = gesture.value
    if (!g || g.id !== e.pointerId) return
    move(e)
    const moved = Math.hypot(g.pos.x - g.start.x, g.pos.y - g.start.y) > 3
    if (moved) suppressClick()
    if (g.mode === 'marquee') {
      const r = marquee.value
      if (moved && r) {
        const hits = nodes.value
          .filter((n) => n.x <= r.x + r.width && n.y <= r.y + r.height && n.x + w(n) >= r.x && n.y + h(n) >= r.y)
          .map((n) => n.id)
        selection.value = g.additive ? [...new Set([...selection.value, ...hits])] : hits
        selected.value = selection.value.length === 1 ? selection.value[0] : ''
      } else if (!g.additive) clear()
      if (tool.value === 'box') tool.value = 'select'
    } else if (g.mode === 'draw') {
      const points = stroke.value
      if (points.length > 1 && drawing.value) {
        void send(
          {
            type: 'draw',
            tool: tool.value as 'pen',
            color: ink.value,
            points: ['pen', 'highlight'].includes(tool.value) ? points : [points[0], points[points.length - 1]],
          },
          g.version,
        )
      }
      stroke.value = []
    } else if (g.mode === 'move' && moved && g.node) {
      const positions = nodes.value
        .filter((n) => moving.value.includes(n.id))
        .map((n) => ({ id: n.id, x: position(n).x, y: position(n).y }))
      void send({ type: 'positions', positions }, g.version)
    } else if (g.mode === 'link' && g.node) {
      const dest = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-id]')?.dataset.id
      if (dest && dest !== g.node.id) connect(g.node, dest, { x: e.clientX, y: e.clientY })
    } else if (!moved && g.mode === 'pan' && e.button !== 1) clear()
    gesture.value = undefined
  }
  function cancel(e?: PointerEvent) {
    if (e) untrack(e)
    gesture.value = undefined
    stroke.value = []
  }
  function clear() {
    selected.value = ''
    selection.value = []
  }
  const linkLine = computed(() => {
    const g = gesture.value
    if (g?.mode !== 'link' || !g.node) return
    const p = world(g.pos.x, g.pos.y), n = position(g.node)
    return { x1: n.x + w(g.node), y1: n.y + h(g.node) / 2, x2: p.x, y2: p.y }
  })
  const edges = computed(() => {
    if (!links.value) return []
    const map = new Map(nodes.value.map((n) => [n.id, n]))
    const hot = new Set(selection.value)
    return (board.value?.edges || []).flatMap((edge) => {
      const from = map.get(edge.source),
        to = map.get(edge.target)
      if (!from || !to) return []
      const a = position(from),
        b = position(to)
      // Attach to the facing sides so edges never loop around their own cards.
      const fw = w(from), fh = h(from), tw = w(to), th = h(to)
      const ax = a.x + fw / 2, ay = a.y + fh / 2, bx = b.x + tw / 2, by = b.y + th / 2
      const dx = bx - ax, dy = by - ay
      const horizontal = Math.abs(dx) - (fw + tw) / 2 >= Math.abs(dy) - (fh + th) / 2
      const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1
      const x = horizontal ? ax + sx * fw / 2 : ax,
        y = horizontal ? ay : ay + sy * fh / 2,
        X = horizontal ? bx - sx * tw / 2 : bx,
        Y = horizontal ? by : by - sy * th / 2
      const bend = Math.max(40, Math.min(160, (horizontal ? Math.abs(X - x) : Math.abs(Y - y)) / 2))
      const mx = (x + X) / 2, my = (y + Y) / 2
      const d =
        edge.line === 'straight'
          ? `M${x} ${y} L${X} ${Y}`
          : edge.line === 'step' || (!edge.line && theme.value === 'signal')
            ? horizontal ? `M${x} ${y} H${mx} V${Y} H${X}` : `M${x} ${y} V${my} H${X} V${Y}`
            : horizontal
              ? `M${x} ${y} C${x + sx * bend} ${y} ${X - sx * bend} ${Y} ${X} ${Y}`
              : `M${x} ${y} C${x} ${y + sy * bend} ${X} ${Y - sy * bend} ${X} ${Y}`
      return [{ ...edge, d, x: mx, y: my, hot: hot.has(edge.source) || hot.has(edge.target) }]
    })
  })
  return {
    selected, target, selection, stroke, tool, ink, snap, view, center, fit, world, zoomBy, zoomTo, visible,
    gesture, drawing, marquee, linkLine, start, track, move, end, cancel, clear, position, edges,
    ignoreClick: () => skipClick,
  }
}
