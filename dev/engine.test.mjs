import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, exampleDocument, preview, settleTimers, snapshot } from '../backend/domain.ts'
import { encode, decode } from '../backend/storage.ts'

const gm={id:'alice',canManage:true,canInteract:true}
const player={...gm,id:'bob',canManage:false}
const at=(d,id)=>d.board.nodes.find(n=>n.id===id)
const request=(d,command)=>({requestId:'r-'+d.version,expectedVersion:d.version,command})
const run=(d,c,actor=gm,now=1000)=>applyCommand(d,actor,request(d,c),now).document
const save=d=>decode(JSON.parse(JSON.stringify(encode(d))))
const adjust=(nodeId,delta)=>({type:'adjust',nodeId,delta})
const action=(target,amount)=>({target,action:'advance',amount})
const rule=(source,event,actions,extra={})=>({type:'rule',rule:{source,event,actions,...extra}})
const create=(nodeType,items)=>({type:'create',nodeType,items,title:nodeType,seconds:10})
const invalid={code:'INVALID_PARAMS'}

test('rule labels are opt-in for players and never expose rule internals',()=>{
  for (const showHostLabel of [true,false]) for (const showPlayerLabel of [true,false]) {
    const d=save(run(exampleDocument(),rule('ritual','complete',[action('supplies',-2)],{label:'消耗水晶',showHostLabel,showPlayerLabel})))
    const edge=d.board.edges.find(e=>e.label==='消耗水晶')
    assert.equal(edge.showHostLabel,showHostLabel)
    const visible=snapshot(d,player).edges.find(e=>e.id===edge.id)
    assert.equal(visible.label,showPlayerLabel?'消耗水晶':'关联')
    assert.equal(visible.actions,undefined)
    assert.equal(visible.event,undefined)
  }
})

test('v2 upgrade, atomic preview, stale confirmation, payment retry and undo',()=>{
  const old=JSON.parse(JSON.stringify(encode(exampleDocument())))
  old.schemaVersion=2
  let d=decode(old)
  assert.equal(d.schemaVersion,4)
  d=save(run(d,rule('ritual','complete',[action('supplies',-2),{target:'sealed',action:'reveal'}])))
  const req=request(d,adjust('ritual',2))
  const original=structuredClone(d)
  const plan=preview(d,gm,req,1000)
  assert.deepEqual(d,original)
  assert.match(plan.changes.join('；'),/魔力水晶 3 → 1/)
  assert.throws(()=>preview(d,player,req,1000),{code:'PERMISSION_DENIED'})
  assert.throws(()=>applyCommand(run(d,adjust('repair',1),{...gm,id:'c'}),gm,req),{code:'REVISION_CONFLICT'})
  d=save(applyCommand(d,gm,req).document)
  assert.equal(d.log.at(-1).text,plan.changes.join('；'))
  assert.equal(applyCommand(d,gm,req).duplicate,true)
  assert.throws(()=>applyCommand(d,gm,{...req,command:adjust('ritual',1)}),invalid)
  assert.equal(at(d,'supplies').value,1)
  d=run(d,{type:'undo'})
  assert.deepEqual(['ritual','leak','supplies'].map(id=>at(d,id).value),[4,3,3])
  assert.equal(at(d,'sealed').hidden,false)
  d=run(exampleDocument(),rule('ritual','complete',[{target:'sealed',action:'reveal'},action('supplies',-4)]))
  const before=structuredClone(d)
  assert.throws(()=>run(d,adjust('ritual',2)),invalid)
  assert.deepEqual(d,before)
})

test('repeat crossings, once per scene, grouped conditions, pause, explicit resume and cap',()=>{
  for (const once of [false,true]) {
    let d=run(exampleDocument(),rule('ritual','complete',[action('supplies',-1)],{once,match:'any',conditions:[
      {target:'leak',op:'gte',value:6},{target:'repair',op:'lte',value:2}]}))
    for (const delta of [1,1,1,-1,1]) d=save(run(d,adjust('ritual',delta)))
    assert.equal(at(d,'supplies').value,once?2:1)
    assert.throws(()=>run(d,{type:'update',nodeId:'ritual',segments:4}),invalid)
    d=run(d,{type:'pause',nodeId:'ritual'})
    d=run(d,adjust('ritual',-1))
    assert.equal(at(d,'ritual').value,6)
    d=run(d,{type:'resume',nodeId:'ritual'})
    assert.equal(at(run(d,adjust('ritual',-1)),'ritual').value,5)
  }
  let d=run(exampleDocument(),rule('ritual','advance',[action('supplies',-1)],{conditions:[
    {target:'repair',op:'gte',value:2},{target:'sealed',op:'visible'}]}))
  assert.equal(at(run(d,adjust('ritual',1)),'supplies').value,3)
  assert.throws(()=>run(d,rule('leak','manual',[action('supplies',1),action('ritual',1)])),invalid)
  const edit=rule('ritual','advance',[action('supplies',-1)],{enabled:false})
  d=run(d,{...edit,ruleId:'rule-7'})
  assert.equal(at(run(d,adjust('ritual',1)),'supplies').value,3)
  assert.equal(run(d,{type:'removeRule',ruleId:'rule-7'}).board.edges.length,4)
})

test('task participation, steps, failure, manual creation, depletion and branch activation',()=>{
  let d=run(exampleDocument(),create('task',['疏散','清点']))
  const nodeId='node-7'
  d=run(d,rule(nodeId,'claim',[action('supplies',-1)]))
  d=run(d,rule(nodeId,'fail',[action('supplies',-2)]))
  d=run(d,rule('supplies','empty',[{target:'sealed',action:'activate'}]))
  d=run(d,rule('repair','manual',[{target:'repair',action:'task',title:'检查'}]))
  for (let i=0;i<2;i++) d=run(d,{type:'claim',nodeId},player)
  assert.deepEqual(at(d,nodeId).assignees,[])
  assert.equal(at(d,'supplies').value,2)
  d=run(d,{type:'check',nodeId,index:0})
  d=save(run(d,{type:'fail',nodeId}))
  assert.equal(at(d,nodeId).task.steps[0].done,true)
  assert.equal(at(d,'sealed').active,true)
  d=run(d,{type:'manual',nodeId:'repair'})
  assert.equal(d.board.nodes.at(-1).title,'检查')
  assert.throws(()=>run(d,{type:'finish',nodeId},player),{code:'PERMISSION_DENIED'})
})

test('votes use trusted identity, hide other voters, enforce deadline and fire chosen option once',()=>{
  let d=run(exampleDocument(),create('choice',['东','西']))
  const nodeId='node-7'
  d=run(d,rule(nodeId,'choice',[action('supplies',-1)],{option:1}))
  const vote={type:'vote',nodeId,option:1,user:'mallory'}
  d=run(run(d,{...vote,option:0},player),vote,player)
  d=save(run(d,vote,gm))
  const view=snapshot(d,player)
  const b=view.nodes.at(-1).ballot
  assert.deepEqual(b.totals,[0,2])
  assert.deepEqual(b.votes,[{user:'bob',option:1}])
  assert.ok(view.edges.every(e=>!e.actions&&!e.conditions))
  assert.throws(()=>run(d,vote,player,11000),invalid)
  assert.throws(()=>run(d,vote,{...player,canInteract:false}),{code:'PERMISSION_DENIED'})
  d=run(d,{...vote,type:'settle'},gm,12000)
  assert.equal(at(d,'supplies').value,2)
  assert.throws(()=>run(d,{...vote,type:'settle'}),invalid)
})

test('timer uses server deadline, paused remainder, persisted rounds and idempotent wakeups',()=>{
  let d=run(exampleDocument(),create('timer'))
  const nodeId='node-7'
  d=run(d,rule(nodeId,'timeout',[action('supplies',-1)]))
  d=save(run(d,{type:'pause',nodeId},gm,4000))
  assert.equal(at(d,nodeId).timer.remaining,7000)
  assert.equal(settleTimers(d,90000),undefined)
  d=run(d,{type:'resume',nodeId},gm,90000)
  assert.equal(settleTimers(d,96999),undefined)
  d=save(settleTimers(d,97000))
  assert.equal(at(d,'supplies').value,2)
  assert.equal(settleTimers(d,99000),undefined)
  d=run(d,{type:'restart',nodeId,seconds:1},gm,99000)
  assert.equal(at(d,nodeId).timer.round,2)
  assert.equal(at(settleTimers(d,100000),'supplies').value,1)
})

test('batch freezes base deltas before checking conditions and fires a rule only once per transaction',()=>{
  let d=run(exampleDocument(),rule('leak','advance',[action('supplies',-1)],{
    conditions:[{target:'ritual',op:'gte',value:6},{target:'repair',op:'lte',value:2}]}))
  const batch=nodeIds=>run(d,{type:'advance',nodeIds,delta:2})
  const first=batch(['ritual','leak'])
  assert.deepEqual(first.board,batch(['leak','ritual']).board)
  assert.equal(at(first,'supplies').value,2)
  assert.equal(at(first,'leak').value,6)
})

test('secondary targets and condition references survive copy, delete and save/undo',()=>{
  let d=run(exampleDocument(),rule('ritual','manual',[action('leak',1),action('supplies',-1)],{
    conditions:[{target:'repair',op:'gte',value:1}]}))
  d=save(run(d,{type:'copy',nodeIds:['ritual','leak','supplies','repair']}))
  const copy=d.board.edges.find(e=>e.event==='manual'&&e.source!=='ritual')
  assert.ok(copy.conditions[0].target!=='repair')
  assert.ok(copy.actions[1].target!=='supplies')
  const removed=save(run(d,{type:'delete',nodeIds:[copy.actions[1].target]}))
  assert.ok(!removed.board.edges.some(e=>e.id===copy.id))
  const restored=save(run(removed,{type:'undo'}))
  assert.deepEqual(restored.board.edges.find(e=>e.id===copy.id),copy)
  const result=run(restored,{type:'manual',nodeId:copy.source})
  assert.equal(at(result,'supplies').value,3)
  assert.equal(at(result,copy.actions[1].target).value,2)
})

test('a failed wake leaves the round pending and retries after funding',()=>{
  let d=run(exampleDocument(),create('timer'))
  d=run(d,rule('node-7','timeout',[{target:'sealed',action:'reveal'},action('supplies',-4)]))
  assert.throws(()=>settleTimers(d,11000),invalid)
  assert.equal(at(d,'sealed').hidden,true)
  assert.equal(at(d,'node-7').timer.ended,false)
  const funded=run(d,adjust('supplies',1),gm,12000)
  const settled=settleTimers(funded,12001)
  assert.equal(at(settled,'supplies').value,0)
  assert.equal(at(settled,'sealed').hidden,false)
})
