<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { closeMenu } from './menu'

// Anchored, non-modal surface: auto placement, viewport clamping, outside click and Escape share one lifecycle.
export type Anchor = HTMLElement | { x: number; y: number } | null | undefined
const props = withDefaults(defineProps<{
  anchor: Anchor; placement?: 'top' | 'bottom' | 'left' | 'right'; label: string; gap?: number; inset?: { top?: number; right?: number; bottom?: number; left?: number }
}>(), { placement: 'bottom', gap: 8 })
const emit = defineEmits<{ close: [] }>()
function dismiss() {
  emit('close')
  closeMenu()
}
const root = ref<HTMLElement>()
const style = ref<Record<string, string>>({ visibility: 'hidden' })
let observer: ResizeObserver | undefined
let restore: Element | null = null

function rect() {
  const a = props.anchor
  if (!a) return { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2, width: 0, height: 0 }
  if ('getBoundingClientRect' in a) return a.getBoundingClientRect()
  return { left: a.x, right: a.x, top: a.y, bottom: a.y, width: 0, height: 0 }
}
function position() {
  const el = root.value
  if (!el) return
  const r = rect(), w = el.offsetWidth, h = el.offsetHeight, g = props.gap
  const m = { top: 8, right: 8, bottom: 8, left: 8, ...props.inset }
  const room = {
    top: r.top - m.top, bottom: innerHeight - m.bottom - r.bottom,
    left: r.left - m.left, right: innerWidth - m.right - r.right,
  }
  let side = props.placement
  const vertical = side === 'top' || side === 'bottom'
  const need = vertical ? h + g : w + g
  const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const
  if (room[side] < need && room[opposite[side]] > room[side]) side = opposite[side]
  let x: number, y: number
  if (vertical) {
    x = r.left + r.width / 2 - w / 2
    y = side === 'top' ? r.top - g - h : r.bottom + g
  } else {
    y = r.top + r.height / 2 - h / 2
    x = side === 'left' ? r.left - g - w : r.right + g
  }
  x = Math.max(m.left, Math.min(x, innerWidth - m.right - w))
  y = Math.max(m.top, Math.min(y, innerHeight - m.bottom - h))
  style.value = {
    transform: `translate(${Math.round(x)}px,${Math.round(y)}px)`,
    maxHeight: `${Math.max(120, innerHeight - m.top - m.bottom)}px`,
    maxWidth: `${innerWidth - m.left - m.right}px`,
  }
  el.dataset.side = side
}
function outside(e: PointerEvent) {
  const t = e.target as Node
  if (root.value?.contains(t)) return
  const a = props.anchor
  if (a && 'contains' in a && a.contains(t)) return
  // A second popover or dialog opened from inside this one owns its own clicks.
  if ((t as Element).closest?.('.popover,dialog,.tooltip')) return
  dismiss()
}
function key(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (document.querySelector('dialog[open]')) return
  e.stopPropagation()
  e.preventDefault()
  dismiss()
}
onMounted(async () => {
  restore = document.activeElement
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('keydown', key, true)
  addEventListener('resize', position)
  await nextTick()
  position()
  await nextTick()
  observer = new ResizeObserver(position)
  if (root.value) observer.observe(root.value)
  const focus = root.value?.querySelector<HTMLElement>('[autofocus]')
  if (focus) focus.focus({ preventScroll: true })
})
watch(() => props.anchor, () => nextTick(position))
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside, true)
  document.removeEventListener('keydown', key, true)
  removeEventListener('resize', position)
  observer?.disconnect()
  if (root.value?.contains(document.activeElement) && restore instanceof HTMLElement && restore.isConnected) restore.focus({ preventScroll: true })
})
defineExpose({ position })
</script>
<template>
  <div ref="root" class="popover chrome" role="dialog" :aria-label="label" :style="style" @pointerdown.stop @wheel.stop>
    <slot/>
  </div>
</template>
