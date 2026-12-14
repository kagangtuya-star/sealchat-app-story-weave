import type { BoardContent } from '../../shared/types'

// Render only the Worker-projected data, never the GM's DOM or viewport.
export function picture(board:BoardContent) {
  const canvas=document.createElement('canvas')
  const nodes=board.nodes
  const left=Math.min(...nodes.map(n=>n.x),nodes.length?Infinity:0)-40
  const top=Math.min(...nodes.map(n=>n.y),nodes.length?Infinity:0)-90
  const width=Math.max(480,...nodes.map(n=>n.x+(n.width||272)-left+40))
  const height=Math.max(200,...nodes.map(n=>n.y+(n.height||202)-top+40))
  const scale=Math.min(2,2560/Math.max(width,height))
  canvas.width=Math.ceil(width*scale)
  canvas.height=Math.ceil(height*scale)
  const c=canvas.getContext('2d')
  if (!c) throw Error('无法创建图片')
  c.scale(scale,scale)
  c.fillStyle='#14202d'
  c.fillRect(0,0,width,height)
  c.fillStyle='#ecf5fb'
  c.font='bold 24px sans-serif'
  c.fillText(board.title,40,48,width-80)
  c.translate(-left,-top)
  c.lineWidth=3
  for (const e of board.edges) {
    const a=nodes.find(n=>n.id===e.source)!,b=nodes.find(n=>n.id===e.target)!
    c.strokeStyle='#83aaa8'
    c.beginPath()
    c.moveTo(a.x+(a.width||272)/2,a.y+(a.height||202)/2)
    c.lineTo(b.x+(b.width||272)/2,b.y+(b.height||202)/2)
    c.stroke()
    c.font='14px sans-serif'
    c.fillText(e.label,(a.x+b.x)/2+120,(a.y+b.y)/2+90,130)
  }
  for (const n of [...nodes].sort((a,b)=>(a.layer||0)-(b.layer||0))) {
    const w=n.width||272,h=n.height||202
    c.save()
    c.translate(n.x+w/2,n.y+h/2)
    c.rotate((n.rotation||0)*Math.PI/180)
    c.translate(-w/2,-h/2)
    c.strokeStyle=n.color||(n.tone==='crisis'?'#f99d83':'#79dbc2')
    if (n.points) {
      const pts=n.points
      c.beginPath()
      if (n.type==='ellipse') c.ellipse(w/2,h/2,w/2,h/2,0,0,Math.PI*2)
      else if (n.type==='rect') c.rect(0,0,w,h)
      else for (const p of pts) c.lineTo(p.x*w,p.y*h)
      c.stroke()
    } else {
      if (n.type!=='group') {
        c.fillStyle='#22354a'
        c.fillRect(0,0,w,h)
      }
      c.strokeRect(0,0,w,h)
      c.fillStyle='#f2f6fb'
      c.font='bold 20px sans-serif'
      c.fillText(n.title,16,34,w-32)
      c.font='16px sans-serif'
      const status=n.task?.status||n.ballot?.options.join(' / ')||(['clock','resource'].includes(n.type)?n.value+' / '+n.segments:'')
      c.fillText(status+(n.paused?' · 暂停':''),16,66,w-32)
      let line='',y=96
      for (const ch of n.description) {
        if (c.measureText(line+ch).width>w-32 || ch==='\n') {
          c.fillText(line,16,y);line='';y+=22
          if (y>h-10) break
        }
        if (ch!=='\n') line+=ch
      }
      if (y<=h-10) c.fillText(line,16,y)
    }
    c.restore()
  }
  const data=canvas.toDataURL('image/png')
  if (data==='data:,') throw Error('无法生成图片')
  return data
}
