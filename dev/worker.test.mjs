import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

test('channel member directory requires GM and approved read capability',async()=>{
  const handlers=new Map(), permissions=[]
  const list={items:[{userId:'a',displayName:'小林'}],truncated:true}
  const sealchat={rpc:{handle:(name,fn)=>handlers.set(name,fn)},capabilities:{list:()=>permissions},members:{listOnline:()=>list}}
  runInNewContext(readFileSync(new URL('../dist/backend/worker.js',import.meta.url),'utf8'),{sealchat})
  const read=handlers.get('board.members')
  const ctx={kind:'foreground',channelId:'a',instance:{},executionUser:{id:'a'}}
  await assert.rejects(read(ctx,{canManage:true}),{code:'PERMISSION_DENIED'})
  ctx.executionUser.canManageChannel=true
  assert.equal((await read(ctx)).unavailable,true)
  permissions.push('members.read')
  assert.deepEqual(await read(ctx),list)
})

test('presence publishes only the authenticated sender name and tolerates denied reads',async()=>{
  const handlers=new Map(), frames=[]
  const sealchat={rpc:{handle:(name,fn)=>handlers.set(name,fn)},events:{publishChannel:(_,frame)=>frames.push(frame)},
    members:{listOnline:()=>({items:[{userId:'b',displayName:'其他人'},{userId:'a',displayName:'小林'}]})}}
  runInNewContext(readFileSync(new URL('../dist/backend/worker.js',import.meta.url),'utf8'),{sealchat})
  const pulse=()=>handlers.get('board.signal')({kind:'foreground',channelId:'a',instance:{},executionUser:{id:'a'}},
    {kind:'online',withName:true,user:'b',displayName:'伪造'})
  await pulse()
  assert.equal(frames[0].displayName,'小林')
  assert.doesNotMatch(JSON.stringify(frames),/其他人|伪造/)
  sealchat.members.listOnline=()=>{throw Error('denied')}
  await pulse()
  assert.equal(frames[1].displayName,undefined)
})

test('storage failure, missed notification and lost reply have distinct recovery paths',async()=>{
  let root,failWrite=true,failNotify=true
  const events=[],handlers=new Map()
  const sealchat={
    rpc:{handle:(key,fn)=>handlers.set(key,fn)},
    events:{publishChannel:(topic,payload)=>{
      if (failNotify) throw Error('offline')
      events.push([topic,payload.version])
    }},
    storage:{
      get:()=>root,
      set:(key,value,{ifRevision})=>{
        if (failWrite) throw Error('write failed')
        assert.equal(ifRevision,root?.revision||0)
        root={value:structuredClone(value),revision:ifRevision+1}
      },
    },
  }
  runInNewContext(readFileSync(new URL('../dist/backend/worker.js',import.meta.url),'utf8'),{sealchat})
  const ctx={kind:'foreground',executionId:'one',channelId:'a',instance:{id:'one',worldId:'w',generation:'1'},
    executionUser:{id:'gm',canManageChannel:true}}
  const request={requestId:'reset',expectedVersion:0,command:{type:'reset'}}
  const send=()=>handlers.get('board.command')(ctx,request)
  await assert.rejects(handlers.get('board.announce')(ctx,{}),{code:'PERMISSION_DENIED'})
  for (const binding of [{scope:'different',user:'gm'},{scope:(await handlers.get('board.get')(ctx)).scope,user:'other'}]) {
    await assert.rejects(handlers.get('board.command')(ctx,{...request,binding}),{code:'PERMISSION_DENIED'})
  }
  await assert.rejects(send(),/write failed/)
  assert.equal(root,undefined)
  failWrite=false
  assert.equal((await send()).notificationPending,true)
  assert.equal((await handlers.get('board.get')(ctx)).version,1)
  failNotify=false
  assert.equal((await send()).version,1)
  assert.equal(root.revision,1)
  assert.deepEqual(events,[['board.changed',1]])
  const unknown={...ctx,executionUser:{id:'guest'}}
  const view=await handlers.get('board.get')(unknown)
  assert.equal(view.canManage,false)
  assert.equal(view.canInteract,false)
  assert.doesNotMatch(JSON.stringify(view),/sealed|实验体苏醒/)
  await assert.rejects(handlers.get('board.command')(unknown,{...request,canManage:true}),{code:'PERMISSION_DENIED'})
})
