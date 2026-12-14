import assert from 'node:assert/strict'
import test from 'node:test'
import {applyCommand,exampleDocument,STORAGE_KEY} from '../backend/domain.ts'
import {parseFile,portable,presets,preset,instantiate} from '../backend/portable.ts'
import {changeScene,sceneRead,viewScene} from '../backend/scenes.ts'
import {encode,readDocument} from '../backend/storage.ts'

const actor={id:'alice',canManage:true,canInteract:true}
const edit=(doc,command)=>applyCommand(doc,actor,{requestId:'edit'+doc.version,expectedVersion:doc.version,command},1000).document

test('six independent presets, internal references and template privacy',()=>{
  const ids=new Set()
  assert.equal(presets.length,6)
  for (const spec of presets) {
    const board=preset(spec.id)
    const {doc}=instantiate(board,spec.id,1000,true)
    for (const n of doc.board.nodes) {
      assert.ok(!ids.has(n.id))
      ids.add(n.id)
    }
    const parsed=parseFile(portable(doc.board,spec.theme,true))
    assert.equal(parsed.theme,spec.theme)
    assert.deepEqual(parsed.board.nodes,doc.board.nodes)
  }
  const a=instantiate(preset('ritual'),'a',1000,true).doc
  const b=instantiate(preset('ritual'),'b',1000,true).doc
  assert.equal(edit(a,{type:'adjust',nodeId:'a-n0',delta:2}).board.nodes[1].value,5)
  assert.equal(b.board.nodes[1].value,3)
  let d=edit(exampleDocument(),{type:'create',nodeType:'timer',seconds:90,title:'计时'})
  d=edit(d,{type:'claim',nodeId:'evacuation'})
  d=edit(d,{type:'access',nodeId:'sealed',hidden:true,grants:[{user:'bob',move:true,advance:false}]})
  d=edit(d,{type:'rule',rule:{event:'manual',source:'ritual',label:'多动作',conditions:[{target:'leak',op:'gte',value:2}],actions:[{action:'reveal',target:'sealed'},{action:'advance',target:'supplies',amount:-1}]}})
  const copy=instantiate(d.board,'copy',2000,true).doc
  assert.doesNotMatch(JSON.stringify(copy),/alice|bob/)
  assert.equal(copy.board.nodes.at(-1).paused,true)
  assert.equal(copy.board.nodes.at(-1).timer.remaining,89000)
  assert.equal(edit(copy,{type:'manual',nodeId:'copy-n0'}).board.nodes[5].value,2)
  assert.deepEqual(copy.receipts,[])
  const full=portable(d.board,'thread',true,['bob'])
  assert.deepEqual(parseFile(full).drawers,['bob'])
  assert.deepEqual(parseFile(full).board.nodes,d.board.nodes)
  const pub=portable(d.board,'thread',false,['bob'])
  assert.doesNotMatch(JSON.stringify(pub),/实验体|sealed|alice|bob|grants|receipts|多动作/)
  assert.equal(parseFile(pub).board.nodes.length,d.board.nodes.length-1)
})

test('reject damaged, unknown, oversized, cyclic, dangling, untrusted or missing attachments',()=>{
  const file=portable(preset('ritual'),'arcana',true)
  for (const mutate of [
    f=>f.version++, f=>f.board.nodes=null, f=>f.theme='missing',
    f=>f.board.nodes[0].type='html', f=>f.board.nodes[0].x=10001,
    f=>f.board.nodes[0].type='image', f=>f.board.nodes[0].image={url:'https://private.invalid'},
    f=>f.board.nodes[0].groupId='missing',f=>f.board.edges[0].actions[0].action='unknown',
    f=>f.board.edges[0].source='missing', f=>f.board.edges[0].source='leak',
    f=>f.padding='x'.repeat(111*1024)
  ]) {
    const bad=structuredClone(file)
    mutate(bad)
    assert.throws(()=>parseFile(bad))
  }
})

test('v4 migration, template, named snapshot, interrupted staging and quota preserve the old root',async t=>{
  const original=exampleDocument()
  const map=new Map([[STORAGE_KEY,{revision:1,value:JSON.parse(JSON.stringify(encode(original)))}]])
  const storage={
    get:key=>map.get(key),list:()=>({items:[...map.values()]}),
    set(key,value,{ifRevision}) {
      assert.equal(ifRevision,map.get(key)?.revision??0)
      map.set(key,{revision:ifRevision+1,value:structuredClone(value)})
    },
    delete:key=>map.delete(key)
  }
  const req={sceneId:'main',requestId:'first',expectedVersion:0,command:{type:'copy'}}
  await assert.rejects(changeScene({...storage,set(k,...a){
    if (k.endsWith('.1')) throw Error('interrupted')
    storage.set(k,...a)
  }},actor,req,'failure'),/interrupted/)
  assert.equal(map.size,1)
  assert.deepEqual((await readDocument(storage)).document,original)
  const change=async(command,store=storage)=>{
    const s=await readDocument(storage)
    const key='op'+s.document.version
    return changeScene(store,actor,{sceneId:'main',requestId:key,expectedVersion:s.document.version,command},key)
  }
  await change({type:'snapshot',name:'起点'})
  await change({type:'template',name:'模板'})
  for (const p of presets) {
    const key=await change({type:'create',source:p.id})
    const v=await viewScene(storage,await readDocument(storage,key),actor)
    assert.equal(v.theme,p.theme)
    assert.equal(v.nodes.length,preset(p.id).nodes.length)
  }
  const state=await readDocument(storage)
  assert.deepEqual(state.document.board,original.board)
  for (const e of state.catalog.entries.slice(1,3)) {
    const preview=await sceneRead(storage,state,{type:'preview',source:e.id})
    assert.equal(preview.board.edges.length,4)
  }
  const full=await sceneRead(storage,state,{type:'full'})
  const imported=await change({type:'import',file:full})
  assert.equal((await readDocument(storage,imported)).document.board.nodes[2].hidden,true)
  const before=structuredClone(map)
  await assert.rejects(change({type:'snapshot'},{...storage,list:()=>({items:Array(40).fill({value:'x'.repeat(55000)})})}),{code:'QUOTA_EXCEEDED'})
  await assert.rejects(change({type:'import',file:{version:99}}))
  await assert.rejects(change({type:'replace',source:state.catalog.entries[1].id}))
  assert.deepEqual(map,before)
  t.diagnostic(map.size+' documents, '+[...map.values()].reduce((sum,item)=>sum+Buffer.byteLength(JSON.stringify(item.value)),0)+' UTF-8 bytes')
})
