import type { BoardContent, NarrativeNode } from './types.ts'

export function project(board:BoardContent, user:string, manage:boolean, interact:boolean):BoardContent {
  const grant=(n:NarrativeNode)=>interact ? n.grants?.find(g=>g.user===user) : undefined
  const allowed=(n:NarrativeNode)=>manage || !n.hidden || !!grant(n)
  const groups=new Set(board.nodes.filter(n=>n.type==='group' && allowed(n)).map(n=>n.id))
  const nodes=board.nodes.filter(n=>allowed(n) && (!n.groupId || groups.has(n.groupId))).map(original=>{
    const n:NarrativeNode=JSON.parse(JSON.stringify(original))
    if (n.image) n.image={attachmentId:n.image.attachmentId}
    if (!manage) {
      const g=grant(n)
      delete n.grants
      delete n.rights
      if (g && !n.locked) n.rights={move:g.move,advance:g.advance}
      if (n.assignees.length) n.participantCount=n.assignees.length
      n.assignees=n.assignees.filter(id=>id===user)
    }
    if (n.ballot) {
      const b=n.ballot
      b.totals=b.options.map((_,i)=>b.votes.filter(v=>v.option===i).length)
      if (!manage) b.votes=b.votes.filter(v=>v.user===user)
    }
    return n
  })
  const visible=new Set(nodes.map(n=>n.id))
  const edges=board.edges.filter(e=>visible.has(e.source)&&visible.has(e.target)).map(e=>{
    if (manage) return JSON.parse(JSON.stringify(e))
    const {id,source,target,line,direction,label}=e
    if (!e.event && line) return {id,source,target,line,direction,label}
    return e.event && e.showPlayerLabel===true ? {id,source,target,label,showPlayerLabel:true} : {id,source,target,label:'关联'}
  })
  return {title:board.title,nodes,edges}
}
