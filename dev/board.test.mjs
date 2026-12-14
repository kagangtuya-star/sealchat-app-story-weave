import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, initialDocument, exampleDocument, snapshot, STORAGE_KEY, utf8Bytes } from '../backend/domain.ts'
import { commit, readDocument, readBlocks, encode, decode, INLINE } from '../backend/storage.ts'
import * as legacy from '../sealchat-story-weave-demo-source/story-weave-demo/backend/domain.ts'

const gm={id:'a',canManage:true,canInteract:true}, player={...gm,id:'b',canManage:false}
const run=(d,command,actor=gm)=>applyCommand(d,actor,{requestId:`test-${d.version}`,expectedVersion:d.version,command}).document
const get=(d,id)=>d.board.nodes.find(n=>n.id===id)
const save=d=>decode(JSON.parse(JSON.stringify(encode(d))))
const relation=(source,target)=>({type:'relation',source,target,relation:{direction:'forward',line:'curve',label:'怀疑'}})
test('legacy projections and last transaction survive migration',()=>{
  const v1=legacy.applyCommand(legacy.initialDocument(),gm,{requestId:'old',command:{type:'adjust',nodeId:'ritual',delta:1}}).document
  v1.board.edges.push({id:'plain',source:'repair',target:'ritual',label:'私有旧标签'})
  const doc=save(decode(v1))
  for(const actor of [gm,player]){
    const old=legacy.snapshot(v1,actor), next=snapshot(doc,actor)
    assert.deepEqual(next.nodes,old.nodes)
    assert.deepEqual(next.edges.sort((a,b)=>a.id.localeCompare(b.id)),old.edges.sort((a,b)=>a.id.localeCompare(b.id)))
  }
  assert.equal(encode(doc).rules.length,4)
  assert.equal(encode(doc).relations.length,1)
  assert.equal(get(run(doc,{type:'undo'}),'ritual').value,4)
})
test('field history preserves claims, rejects ABA position edits and drops redo on branch',()=>{
  const move=x=>({type:'move',nodeId:'repair',x,y:2})
  let d=run(exampleDocument(),move(40))
  d=run(d,{type:'claim',nodeId:'repair'},player)
  d=run(save(d),{type:'undo'})
  assert.deepEqual(get(d,'repair').assignees,['b'])
  assert.equal(get(d,'repair').x,400)
  d=run(d,{type:'redo'})
  assert.equal(get(d,'repair').x,40)
  const other={...gm,id:'other'}
  const conflict=run(run(d,move(80),other),move(40),other)
  assert.throws(()=>run(conflict,{type:'undo'}),{code:'HISTORY_CONFLICT'})
  d=run(run(d,{type:'undo'}),move(70))
  assert.equal(snapshot(d,gm).canRedo,false)
})
test('ordinary cycles cannot execute, overwrite or delete rules',()=>{
  let d=run(exampleDocument(),relation('leak','ritual'))
  d=run(d,relation('ritual','leak'))
  d=run(d,{type:'adjust',nodeId:'ritual',delta:1})
  assert.equal(get(d,'leak').value,3)
  assert.throws(()=>run(d,{type:'unlink',edgeId:'rule-1'}))
  d=run(d,{type:'unlink',edgeId:'edge-7'})
  assert.equal(encode(d).rules.length,4)
})
test('group copy remaps only internal links; delete, undo and redo preserve secrecy',()=>{
  let d=initialDocument()
  for(const title of ['甲','乙','丙']) d=run(d,{type:'create',nodeType:'person',title,hidden:title==='甲'})
  for(const [a,b] of [[7,8],[8,9],[9,7]]) d=run(d,relation(`node-${a}`,`node-${b}`))
  d=run(d,{type:'group',nodeIds:d.board.nodes.map(n=>n.id)})
  const group=d.board.nodes.at(-1).id
  d=run(d,{type:'move',nodeId:group,x:100,y:200})
  d=run(d,{type:'copy',nodeIds:[group]})
  assert.equal(d.board.edges.length,6)
  const copy=d.board.nodes.find(n=>n.type==='group'&&n.id!==group)
  assert.ok(d.board.edges.slice(3).every(e=>[e.source,e.target].every(id=>get(d,id).groupId===copy.id)))
  const original=save(d)
  d=run(original,{type:'delete',nodeIds:[copy.id]})
  assert.equal(d.board.edges.length,3)
  d=run(save(d),{type:'undo'})
  assert.equal(snapshot(d,player).nodes.some(n=>n.title==='甲'),false)
  assert.equal(d.board.nodes.length,8)
  d=run(d,{type:'redo'})
  assert.equal(d.board.nodes.length,4)
  d=run(d,{type:'style',nodeId:'node-7',style:{locked:true}})
  assert.throws(()=>run(d,{type:'move',nodeId:group,x:80,y:0}))
})
test('copying or regrouping a private group member cannot disclose it',()=>{
  let d=run(exampleDocument(),{type:'group',nodeIds:['repair']})
  d=run(d,{type:'visibility',nodeId:d.board.nodes.at(-1).id,hidden:true})
  for (const type of ['copy','group']) {
    const edited=save(run(d,{type,nodeIds:['repair']}))
    for (const state of [edited,run(edited,{type:'undo'}),run(run(edited,{type:'undo'}),{type:'redo'})]) {
      assert.ok(!snapshot(state,player).nodes.some(n=>n.title==='稳定法阵'))
    }
  }
})
test('public image crop, pen coordinates and marks round trip',()=>{
  let d=run(initialDocument(),{type:'image',image:{attachmentId:'abc',url:'https://example.invalid/api/v1/attachment/abc'},title:'照片',x:10,y:11})
  const crop={x:55,y:70,zoom:180}
  d=run(d,{type:'style',nodeId:'node-7',style:{crop,width:300,height:250}})
  assert.throws(()=>run(d,{type:'visibility',nodeId:'node-7',hidden:true}))
  for(const tool of ['pen','highlight','ellipse','rect','arrow']) d=run(d,{type:'draw',tool,points:[{x:-1,y:13},{x:50,y:30}],color:'#005544'})
  assert.deepEqual(save(d).board,d.board)
})
function storage() {
  const map=new Map()
  return {
    map, async get(k){return map.get(k)},
    async list(){return {items:[...map.values()]}},
    async set(k,value,{ifRevision}){
      if ((map.get(k)?.revision??0)!==ifRevision) throw Object.assign(Error(),{code:'REVISION_CONFLICT'})
      assert.ok(Buffer.byteLength(JSON.stringify(value))<=65536)
      map.set(k,{value:structuredClone(value),revision:ifRevision+1})
    },
    async delete(k){map.delete(k)},
  }
}
test('30 nodes, 60 edges, staged failure, CAS loser, missing block and intact previous state',async t=>{
  let d=initialDocument()
  const start=performance.now()
  for(let i=0;i<30;i++) d=run(d,{type:'create',nodeType:'person',title:'调查员'+i,description:'雨'.repeat(240)})
  for(let i=0;i<60;i++) d=run(d,relation(`node-${7+i%30}`,`node-${7+(i+(i<30?1:2))%30}`))
  const bytes=utf8Bytes(JSON.stringify(encode(d)))
  t.diagnostic(`${bytes} bytes; ${Math.round(performance.now()-start)}ms / 90 commands`)
  const s=storage()
  await commit(s,await readDocument(s),exampleDocument(),'first')
  const old=await readDocument(s)
  while(utf8Bytes(JSON.stringify(encode(d)))<=INLINE) d=run(d,{type:'create',nodeType:'sticky',title:'记录',description:'雨'.repeat(240)})
  await assert.rejects(commit({...s,set(k,...args){if(k.endsWith('.1')) throw Error('interrupted');return s.set(k,...args)}},old,d,'fail'),/interrupted/)
  assert.equal((await readDocument(s)).document.version,0)
  await commit(s,old,d,'win')
  await assert.rejects(commit(s,old,d,'lose'),{code:'REVISION_CONFLICT'})
  assert.equal((await readDocument(s)).document.version,d.version)
  const full=await readDocument(s)
  await assert.rejects(commit({...s,async list(){return {items:Array(40).fill({value:'雨'.repeat(20000)})}}},full,d,'quota'),{code:'QUOTA_EXCEEDED'})
  assert.equal((await readDocument(s)).document.version,d.version)
  await commit(s,full,run(d,{type:'move',nodeId:'node-7',x:50,y:10}),'new')
  const index=s.map.get(STORAGE_KEY).value
  s.map.delete(index.blocks[0].key)
  await assert.rejects(readDocument(s),{code:'DATA_INTEGRITY'})
  assert.equal(decode(JSON.parse(await readBlocks(s,index.retired))).version,d.version)
})
