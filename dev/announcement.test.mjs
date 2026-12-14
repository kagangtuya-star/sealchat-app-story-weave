import test from 'node:test'
import assert from 'node:assert/strict'
import {announce} from '../backend/announcement.ts'
import {exampleDocument,STORAGE_KEY} from '../backend/domain.ts'
import {encode} from '../backend/storage.ts'
import {characterLabel} from '../frontend/session/character.ts'
import {syncClock} from '../backend/clockSync.ts'

test('character binding only displays a matching active card name, independent of avatar and attributes',()=>{
  const card={identityId:'npc',identity:{id:'npc',displayName:'身份'},card:{name:'调查员',attrs:{secret:'秘密'},avatar:'invalid'}}
  assert.equal(characterLabel(card,'npc'),'调查员')
  assert.equal(characterLabel({...card,card:{name:''}},'npc'),'身份')
  for (const stale of [null,{...card,card:null},{...card,identity:{id:'someone'}}])
    assert.equal(characterLabel(stale,'npc'),'')
  assert.equal(characterLabel(card,'other'),'')
})

const gm={id:'gm',scope:'channel',canManage:true}
const input={user:'gm',scope:'channel',version:1,nodeId:'ritual',sceneId:'main'}
const confirmed={...input,confirm:'仪式失控 · 4/6'}
function fixture() {
  const doc=exampleDocument()
  doc.version=1
  const sent=[]
  let ledger
  const api={
    messages:{send:async data=>sent.push(data)},
    storage:{
      get:async key=>key===STORAGE_KEY?{value:encode(doc),revision:1}:structuredClone(ledger),
      set:async(key,value,{ifRevision})=>{
        if ((ledger?.revision??0)!==ifRevision) throw Error('conflict')
        ledger={value:structuredClone(value),revision:ifRevision+1}
      },
    },
  }
  return {api,doc,sent}
}
function clockFixture() {
  const {api,doc,sent}=fixture()
  const target={appId:'peer',instanceId:'one'}
  api.apps={
    bound:async alias=>{
      assert.equal(alias,'storyClock')
      return {...target,describe:async()=>({apiVersion:'1.0.0',exports:{rpc:[
        {name:'clock.sync',access:'write',approved:true,allowed:true},
      ]}})}
    },
    call:async(dest,method,data,{requestId})=>{
      sent.push({dest,method,data,requestId})
      if(sent.length===1) throw {code:'TIMEOUT'}
      return {applied:true}
    },
  }
  const run=(params={},execution='original')=>syncClock(api,gm,{...input,target,...params},execution)
  return {run,api,doc,sent}
}
test('unknown clock delivery requires explicit same-target retry with the original ID',async()=>{
  const {run,sent}=clockFixture()
  const {text:confirm}=await run()
  assert.equal((await run({confirm})).status,'unknown')
  assert.deepEqual(await run(),{status:'unknown',text:confirm})
  assert.equal(sent.length,1)
  assert.equal((await run({confirm,retry:true},'later')).status,'sent')
  assert.deepEqual(sent[1],sent[0])
  assert.equal(sent[1].requestId,'original')
  assert.equal((await run({confirm})).status,'sent')
  assert.equal(sent.length,2)
})
test('clock reservation, visibility and committed version are rechecked before delivery',async()=>{
  const {run,api,doc,sent}=clockFixture()
  const {text:confirm}=await run()
  await assert.rejects(run({nodeId:'sealed'}),{code:'NOT_FOUND'})
  await assert.rejects(run({user:'other'}),{code:'PERMISSION_DENIED'})
  await assert.rejects(run({confirm:'changed'}),{code:'INVALID_PARAMS'})
  const write=api.storage.set
  api.storage.set=async()=>{throw Error('quota')}
  await assert.rejects(run({confirm}),/quota/)
  api.storage.set=async(...args)=>{await write(...args);doc.version++}
  assert.equal((await run({confirm})).status,'failed')
  assert.equal(sent.length,0)
})
test('lost channel receipt never triggers automatic redelivery',async()=>{
  const {api,sent}=fixture()
  const write=api.storage.set
  api.storage.set=(...args)=>sent.length?Promise.reject(Error('offline')):write(...args)
  assert.equal((await announce(api,gm,confirmed)).status,'unknown')
  assert.equal((await announce(api,gm,confirmed)).status,'pending')
  assert.equal(sent.length,1)
})
test('public result requires current GM, scene, projection and exact confirmation',async()=>{
  const {api,doc,sent}=fixture()
  assert.deepEqual(await announce(api,gm,input),{status:'preview',text:confirmed.confirm})
  await assert.rejects(announce(api,{...gm,canManage:false},confirmed),{code:'PERMISSION_DENIED'})
  for (const patch of [{user:'other'},{scope:'other'},{nodeId:'sealed'},{sceneId:'draft'},{version:0},{confirm:'私密日志'}])
    await assert.rejects(announce(api,gm,{...confirmed,...patch}))
  doc.board.nodes[0].groupId='private'
  doc.board.nodes.push({...doc.board.nodes[0],id:'private',type:'group',hidden:true,groupId:undefined})
  await assert.rejects(announce(api,gm,confirmed),{code:'NOT_FOUND'})
  assert.deepEqual(sent,[])
})
test('two confirmations race for one durable reservation, duplicate never sends again',async()=>{
  const {api,sent}=fixture()
  await Promise.allSettled([announce(api,gm,confirmed),announce(api,gm,confirmed)])
  assert.equal((await announce(api,gm,confirmed)).status,'sent')
  assert.deepEqual(sent,[{text:confirmed.confirm}])
})
test('no send without durable reservation, uncertain or rejected calls require manual review',async()=>{
  for (const [code,status] of [['TIMEOUT','unknown'],['PERMISSION_DENIED','failed']]) {
    const {api,sent}=fixture()
    api.messages.send=async data=>{sent.push(data);throw {code}}
    assert.equal((await announce(api,gm,confirmed)).status,status)
    assert.equal((await announce(api,gm,confirmed)).status,status)
    assert.equal(sent.length,1)
  }
  const {api,sent}=fixture()
  api.storage.set=async()=>{throw Error('full')}
  await assert.rejects(announce(api,gm,confirmed),/full/)
  assert.equal(sent.length,0)
})
