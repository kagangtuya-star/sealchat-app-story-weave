import type { NarrativeNode, Point } from '../../shared/types'
import type { IconName } from '../ui/icons'
export const tools = {select:'选择',hand:'平移',box:'框选',pen:'画笔',highlight:'荧光笔',rect:'矩形',ellipse:'圆形',arrow:'箭头',erase:'橡皮擦'}
export type Tool=keyof typeof tools
export const toolIcons:Record<Tool,IconName>={select:'select',hand:'hand',box:'marquee',pen:'pen',highlight:'highlight',rect:'rect',ellipse:'ellipse',arrow:'arrow',erase:'eraser'}
export const toolKeys:Partial<Record<Tool,string>>={select:'V',hand:'H',box:'M',pen:'P',erase:'E'}
export const drawTools=['pen','highlight','rect','ellipse','arrow','erase'] as const
export const w=(n:NarrativeNode)=>n.collapsed?272:n.width??272
export const h=(n:NarrativeNode)=>n.collapsed?60:n.height??202
export function box(a:Point,b:Point) {
  return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)}
}
export function bounds(nodes:NarrativeNode[]) {
  if (!nodes.length) return
  const left=Math.min(...nodes.map(n=>n.x)), top=Math.min(...nodes.map(n=>n.y))
  return {x:left,y:top,width:Math.max(...nodes.map(n=>n.x+w(n)))-left,height:Math.max(...nodes.map(n=>n.y+h(n)))-top}
}
export function arrangeNodes(nodes:NarrativeNode[],axis:'x'|'y',spread:boolean) {
  const sorted=nodes.slice().sort((a,b)=>a[axis]-b[axis])
  const first=sorted[0][axis]
  const distance=sorted[sorted.length-1][axis]-first
  return sorted.map(({id,x,y},i)=>({id,x,y,[axis]:first+(spread?Math.round(i*distance/Math.max(1,sorted.length-1)):0)}))
}
// Nearest free slot to a point, so quick creation never stacks cards on top of each other.
export function freeSpot(nodes:NarrativeNode[],x:number,y:number,area?:{x:number;y:number;width:number;height:number},width=272,height=202) {
  const hit=(px:number,py:number)=>nodes.some(n=>!n.points && n.type!=='group' &&
    px<n.x+w(n)+16 && px+width+16>n.x && py<n.y+h(n)+16 && py+height+16>n.y)
  const snap=(v:number)=>Math.round(v/12)*12
  const inside=(px:number,py:number)=>!area || (px>=area.x && py>=area.y && px+width<=area.x+area.width && py+height<=area.y+area.height)
  // Prefer free slots that are already on screen, on a finer grid, before falling back to anything free.
  for (const strict of [true,false]) for (let ring=0;ring<12;ring++) {
    for (let i=-ring;i<=ring;i++) for (const [dx,dy] of [[i,-ring],[i,ring],[-ring,i],[ring,i]]) {
      const px=snap(x+dx*(strict?(width+24)/2:width+24)), py=snap(y+dy*(strict?(height+24)/2:height+24))
      if ((!strict || inside(px,py)) && !hit(px,py)) return {x:px,y:py}
    }
  }
  return {x:snap(x),y:snap(y)}
}
export function sample(points:Point[],p:Point) {
  const last=points[points.length-1]
  if (last && Math.hypot(last.x-p.x,last.y-p.y)<2) return
  if (points.length>=512) points.splice(0,points.length,...points.filter((_,i)=>i%2===0))
  points.push(p)
}
