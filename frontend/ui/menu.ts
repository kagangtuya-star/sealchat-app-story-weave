import { shallowReactive } from 'vue'
import type { Anchor } from './Popover.vue'

// At most one anchored popover is open at a time; opening another replaces it.
export const menu = shallowReactive<{ id: string; anchor: Anchor; data?: unknown }>({ id: '', anchor: null })
export function openMenu(id: string, anchor: Anchor, data?: unknown) {
  menu.id = id
  menu.anchor = anchor
  menu.data = data
}
export function toggleMenu(id: string, e: Event | Anchor, data?: unknown) {
  if (menu.id === id) return closeMenu()
  const anchor = e && 'currentTarget' in (e as Event) ? (e as Event).currentTarget as HTMLElement : e as Anchor
  openMenu(id, anchor, data)
}
export function closeMenu() {
  menu.id = ''
  menu.anchor = null
  menu.data = undefined
}
