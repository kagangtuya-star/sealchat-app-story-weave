import test from 'node:test'
import assert from 'node:assert/strict'
import {applyCommand,exampleDocument,snapshot} from '../backend/domain.ts'
import {encode,decode} from '../backend/storage.ts'

const gm={id:'gm',canManage:true,canInteract:true}
const player={id:'bob',canManage:false,canInteract:true}
const run=(doc,command,actor=gm)=>applyCommand(doc,actor,{requestId:'test-'+doc.version,expectedVersion:doc.version,command}).document
const access=(nodeId,hidden,advance=false)=>({type:'access',nodeId,hidden,grants:[{user:'bob',move:false,advance}]})
const save=d=>decode(JSON.parse(JSON.stringify(encode(d))))
test('v3 hidden defaults to GM, nested grants intersect and copies drop access',()=>{
  const legacy=encode(exampleDocument())
  legacy.schemaVersion=3
  let d=decode(legacy)
  const visible=actor=>snapshot(d,actor).nodes.some(n=>n.id==='sealed')
  assert.equal(d.schemaVersion,4)
  assert.equal(visible(player),false)
  d=run(d,{type:'group',nodeIds:['sealed','repair']})
  const group=d.board.nodes.find(n=>n.type==='group')
  d=run(d,{type:'visibility',nodeId:group.id,hidden:true})
  d=run(d,access('sealed',true))
  assert.equal(visible(player),false)
  d=save(run(d,access(group.id,true)))
  assert.equal(visible(player),true)
  assert.equal(visible({...player,canInteract:false}),false)
  d=run(d,{type:'copy',nodeIds:['sealed'],dx:1,dy:1})
  assert.equal(snapshot(d,player).nodes.filter(n=>n.title.includes('实验体苏醒')).length,1)
  d=run(d,{type:'style',nodeId:'sealed',style:{locked:true}})
  d=run(d,{...access('sealed',true),grants:[]})
  assert.equal(visible(player),false)
})
test('public drawing and per-node progress are independent, atomic, revocable grants',()=>{
  let d=run(exampleDocument(),access('ritual',false,true))
  const draw={type:'draw',tool:'pen',points:[{x:1,y:2},{x:4,y:8}],color:'#112233'}
  const denied=c=>assert.throws(()=>run(d,c,player),{code:'PERMISSION_DENIED'})
  denied(draw)
  denied({type:'advance',nodeIds:['ritual','leak'],delta:1})
  d=run(d,{type:'adjust',nodeId:'ritual',delta:1},player)
  assert.equal(d.board.nodes.find(n=>n.id==='ritual').value,5)
  d=save(run(d,{type:'drawing',user:'bob',allow:true}))
  d=run(d,draw,player)
  d=run(d,{type:'drawing',user:'bob',allow:false})
  denied(draw)
  assert.throws(()=>run(d,access('sealed',true),player),{code:'PERMISSION_DENIED'})
})
test('undoing a reveal preserves disclosure without restoring delegated writes',()=>{
  let d=run(exampleDocument(),{...access('sealed',true),grants:[{user:'bob',move:true,advance:false}]})
  d=run(d,{type:'adjust',nodeId:'ritual',delta:2})
  d=run(d,{type:'undo'})
  const card=snapshot(d,player).nodes.find(n=>n.id==='sealed')
  assert.equal(card.hidden,false)
  assert.equal(card.rights,undefined)
  d=run(d,{type:'redo'})
  assert.equal(snapshot(d,player).nodes.find(n=>n.id==='sealed').rights,undefined)
})
