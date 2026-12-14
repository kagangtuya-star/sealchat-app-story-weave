import type { Directive } from 'vue'
import { hints } from './hints'

// One shared tooltip element, positioned inside the iframe viewport and inside the themed <main>.
type Tip = string | [string, string?, string?] | undefined
let box: HTMLDivElement | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let current: HTMLElement | undefined
const data = new WeakMap<HTMLElement, [string, string?, string?]>()

function host() {
  if (!box || !box.isConnected) {
    box = document.createElement('div')
    box.className = 'tooltip'
    box.setAttribute('role', 'tooltip')
    ;(document.querySelector('main') ?? document.body).appendChild(box)
  }
  return box
}
function place(target: HTMLElement) {
  const value = data.get(target)
  if (!value || !target.isConnected) return
  const tip = host()
  const head = document.createElement('span')
  head.className = 'tip-head'
  const b = document.createElement('b')
  b.textContent = value[0]
  head.append(b)
  if (value[1]) {
    const k = document.createElement('kbd')
    k.textContent = value[1]
    head.append(k)
  }
  tip.replaceChildren(head)
  const desc = value[2] ?? hints[value[0]]
  if (desc) {
    const p = document.createElement('span')
    p.className = 'tip-desc'
    p.textContent = desc
    tip.append(p)
  }
  tip.classList.add('on')
  const r = target.getBoundingClientRect(), t = tip.getBoundingClientRect()
  const below = r.top - t.height - 8 < 4
  const top = below ? r.bottom + 8 : r.top - t.height - 8
  const left = Math.min(Math.max(4, r.left + r.width / 2 - t.width / 2), innerWidth - t.width - 4)
  tip.style.transform = `translate(${Math.round(left)}px,${Math.round(Math.max(4, Math.min(top, innerHeight - t.height - 4)))}px)`
}
function hide() {
  clearTimeout(timer)
  current = undefined
  box?.classList.remove('on')
}
function normalize(value: Tip): [string, string?, string?] | undefined {
  if (!value) return
  return typeof value === 'string' ? [value] : value
}
export const vTip: Directive<HTMLElement, Tip> = {
  mounted(el, binding) {
    const v = normalize(binding.value)
    if (v) data.set(el, v)
    el.addEventListener('pointerenter', e => {
      if (e.pointerType !== 'mouse' || !data.has(el)) return
      clearTimeout(timer)
      current = el
      const warm = box?.classList.contains('on')
      timer = setTimeout(() => current === el && place(el), warm ? 30 : 420)
    })
    el.addEventListener('pointerleave', hide)
    el.addEventListener('pointerdown', hide)
    el.addEventListener('focus', () => {
      if (!el.matches(':focus-visible')) return
      current = el
      place(el)
    })
    el.addEventListener('blur', hide)
  },
  updated(el, binding) {
    const v = normalize(binding.value)
    if (v) data.set(el, v)
    else data.delete(el)
    if (current === el && box?.classList.contains('on')) v ? place(el) : hide()
  },
  beforeUnmount(el) {
    if (current === el) hide()
  },
}
export const hideTip = hide
