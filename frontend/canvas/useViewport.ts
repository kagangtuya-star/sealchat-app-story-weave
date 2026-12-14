import { reactive } from 'vue'
import type { NarrativeNode } from '../../shared/types'
import {w,h} from './geometry'

export const width = 272, height = 202
export type Point = { x: number; y: number }
// Screen area the canvas may use; floating chrome (top bar, dock, side panel) is subtracted by the app.
export const frame = reactive({ top: 64, right: 0, bottom: 76, left: 0 })
export function useViewport() {
  const view = reactive({ x: 0, y: 0, zoom: 1 })
  function world(x: number, y: number) {
    return { x: Math.round((x - view.x) / view.zoom), y: Math.round((y - view.y) / view.zoom) }
  }
  function visible() {
    const left = frame.left, right = innerWidth - frame.right
    const top = frame.top, bottom = innerHeight - frame.bottom
    return { left, top, width: Math.max(80, right - left), height: Math.max(80, bottom - top) }
  }
  function center(x: number, y: number, zoom = view.zoom || 1) {
    const v = visible()
    view.zoom = zoom
    view.x = v.left + v.width / 2 - x * zoom
    view.y = v.top + v.height / 2 - y * zoom
  }
  function fit(nodes: NarrativeNode[]) {
    if (!nodes.length) return center(0, 0, 1)
    const left = Math.min(...nodes.map(n => n.x)), right = Math.max(...nodes.map(n => n.x + w(n)))
    const top = Math.min(...nodes.map(n => n.y)), bottom = Math.max(...nodes.map(n => n.y + h(n)))
    const v = visible(), pad = innerWidth <= 640 ? 16 : 48
    center((left + right) / 2, (top + bottom) / 2,
      Math.max(.1, Math.min(1.1, (v.width - pad * 2) / (right - left), (v.height - pad) / (bottom - top))))
  }
  function zoomTo(zoom: number, x = innerWidth / 2, y = innerHeight / 2) {
    const next = Math.max(.1, Math.min(2.5, zoom))
    view.x = x - (x - view.x) * next / view.zoom
    view.y = y - (y - view.y) * next / view.zoom
    view.zoom = next
  }
  function zoomBy(factor: number, x = innerWidth / 2, y = innerHeight / 2) {
    zoomTo(view.zoom * factor, x, y)
  }
  return { view, world, center, fit, zoomBy, zoomTo, visible }
}
