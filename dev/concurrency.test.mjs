import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
const { startDev } = await import(process.env.STORY_TEST_CLI || '@sealchat/cli')

// This is a real SDK/DevRuntime test, not a mock of the command reducer.
// Run `npm run build` once first. The published CLI creates its own isolated
// in-memory world and uses port 0, so an existing interactive Dev Host is safe.
const projectDir = fileURLToPath(new URL('../', import.meta.url))
const appDir = path.join(projectDir, 'dist/frontend')

async function withRuntime(run) {
  assert.ok(existsSync(path.join(appDir, 'index.html')), 'Run npm run build before concurrency tests.')
  const dev = await startDev(projectDir, { static: true, appDir, port: 0 })
  const sdkClients = []
  try {
    const world = dev.runtime.worlds.get('magaambya')
    assert.ok(world, 'scenario world exists')
    const instance = world.instances.get('story-weave')
    assert.ok(instance, 'scenario app instance exists')
    function open(userId) {
      const virtualClient = [...dev.runtime.clients].find(client => client.user.id === userId)
      assert.ok(virtualClient, `scenario client ${userId} exists`)
      const { client } = virtualClient.openApp(instance)
      sdkClients.push(client)
      return client
    }
    const gm = open('alice')
    assert.deepEqual((await gm.backend.call('board.get', {})).nodes, [])
    await gm.backend.call('board.command', { requestId:'seed', expectedVersion:0, command:{type:'reset'} })
    await run({ world, open })
  } finally {
    for (const client of sdkClients) client.close()
    await dev.close()
  }
}

test('scene migration, GM isolation, shared resources, CAS recovery and duplicate requests',async()=>{
  await withRuntime(async({open})=>{
    const gm=open('alice'),bob=open('bob'),other=open('alice')
    const get=(client,sceneId)=>client.backend.call('board.get',{sceneId})
    let v=await get(gm),serial=0
    const binding={scope:v.scope,user:v.userId}
    const request=command=>({binding,requestId:'sc'+serial++,sceneId:v.sceneId,expectedVersion:v.version,command})
    const scene=async command=>v=await gm.backend.call('scene.command',request(command))
    const edit=async command=>v=await gm.backend.call('board.command',request(command))
    const old=request({type:'adjust',nodeId:'ritual',delta:1})
    const create=request({type:'create',source:'ritual',name:'失控仪式'})
    v=await gm.backend.call('scene.command',create)
    const draft=v.sceneId
    assert.equal(v.library.length,2)
    assert.equal((await gm.backend.call('scene.command',create)).version,v.version)
    assert.equal((await get(bob,draft)).sceneId,'main')
    assert.equal((await get(bob)).library,undefined)
    await assert.rejects(bob.backend.call('scene.read',{type:'full'}),{code:'PERMISSION_DENIED'})
    const ritual=v.nodes[0].id
    assert.notEqual(ritual,'ritual')
    await edit({type:'adjust',nodeId:ritual,delta:2})
    assert.equal(v.nodes[1].value,5)
    assert.equal(v.nodes[2].hidden,false)
    assert.equal((await get(bob)).nodes[0].value,4)
    await scene({type:'link',source:'main',node:'supplies',gate:v.nodes[5].id})
    await scene({type:'publish'})
    assert.equal((await get(bob)).sceneId,draft)
    assert.equal((await get(bob)).resources[0].value,3)
    await assert.rejects(gm.backend.call('board.command',old),{code:'REVISION_CONFLICT'})
    await assert.rejects(scene({type:'archive'}),{code:'INVALID_PARAMS'})
    v=await get(gm,'main')
    await edit({type:'adjust',nodeId:'supplies',delta:-1})
    assert.equal((await get(bob)).resources[0].value,2)
    await edit({type:'visibility',nodeId:'supplies',hidden:true})
    assert.deepEqual((await get(bob)).resources,[])
    await assert.rejects(scene({type:'archive'}),{code:'INVALID_PARAMS'})
    v=await get(gm,draft)
    await scene({type:'unlink'})
    await scene({type:'snapshot',name:'第一幕'})
    const source=v.library.at(-1).id
    const replace=request({type:'replace',source,confirmed:true})
    await other.backend.call('board.command',request({type:'adjust',nodeId:ritual,delta:-1}))
    await assert.rejects(gm.backend.call('scene.command',replace),{code:'REVISION_CONFLICT'})
    v=await get(gm,draft)
    assert.equal(v.nodes[0].value,5)
    await scene({type:'replace',source,confirmed:true})
    assert.equal(v.nodes[0].value,6)
    await scene({type:'create',source:v.library.at(-1).id})
    assert.equal(v.nodes[0].value,5)
    await scene({type:'archive'})
    assert.equal(v.sceneId,draft)
    await scene({type:'archive',replacement:'main'})
    assert.equal((await get(bob)).sceneId,'main')
    await scene({type:'restore',source:draft})
    assert.equal(v.nodes[0].value,6)
  })
})

test('simultaneous claims from two real users preserve both assignments', { timeout: 20000 }, async () => {
  await withRuntime(async ({ open }) => {
    const alice = open('alice')
    const bob = open('bob')
    await Promise.all([
      alice.backend.call('board.command', { requestId: 'alice-claim', command: { type: 'claim', nodeId: 'evacuation' } }),
      bob.backend.call('board.command', { requestId: 'bob-claim', command: { type: 'claim', nodeId: 'evacuation' } }),
    ])
    const view = await bob.backend.call('board.get', {})
    assert.deepEqual(view.nodes.find(node => node.id === 'evacuation').assignees, ['bob'])
    const full=await alice.backend.call('board.get',{})
    assert.deepEqual(full.nodes.find(node=>node.id==='evacuation').assignees.sort(),['alice','bob'])
    assert.equal(view.version, 3)
  })
})

test('simultaneous retries through separate SDK sessions apply a request only once', { timeout: 20000 }, async () => {
  await withRuntime(async ({ open }) => {
    const aliceTabOne = open('alice')
    const aliceTabTwo = open('alice')
    const request = { requestId: 'same-committed-request', expectedVersion: 1, command: { type: 'adjust', nodeId: 'ritual', delta: 1 } }
    const responses = await Promise.all([
      aliceTabOne.backend.call('board.command', request),
      aliceTabTwo.backend.call('board.command', request),
    ])
    assert.deepEqual(responses.map(response => response.version), [2, 2])
    const view = await aliceTabTwo.backend.call('board.get', {})
    assert.equal(view.nodes.find(node => node.id === 'ritual').value, 5)
    assert.equal(view.nodes.find(node => node.id === 'leak').value, 3)
    assert.equal(view.version, 2)
  })
})

test('two GMs editing the same expected version produce one commit and one conflict', { timeout: 20000 }, async () => {
  await withRuntime(async ({ world, open }) => {
    world.setChannelManager('bob', 'raincourt', true)
    const alice = open('alice')
    const bob = open('bob')
    assert.equal((await bob.backend.call('board.get', {})).canManage, true)
    const results = await Promise.allSettled([
      alice.backend.call('board.command', { requestId: 'alice-edit', expectedVersion: 1, command: { type: 'adjust', nodeId: 'ritual', delta: 1 } }),
      bob.backend.call('board.command', { requestId: 'bob-edit', expectedVersion: 1, command: { type: 'adjust', nodeId: 'ritual', delta: 2 } }),
    ])
    const successes = results.filter(result => result.status === 'fulfilled')
    const failures = results.filter(result => result.status === 'rejected')
    assert.equal(successes.length, 1)
    assert.equal(failures.length, 1)
    assert.equal(failures[0].reason.code, 'REVISION_CONFLICT')
    const view = await alice.backend.call('board.get', {})
    assert.equal(view.version, 2)
    assert.deepEqual(view.nodes, successes[0].value.nodes)
  })
})

test('layout undo preserves a claim and refuses a later manager position', async () => {
  await withRuntime(async ({world,open}) => {
    const a=open('alice'), b=open('bob')
    const move=x=>({type:'move',nodeId:'repair',x,y:310})
    const send=(client,v,command)=>client.backend.call('board.command',{expectedVersion:v,requestId:`rpc-${v}`,command})
    await send(a,1,move(90))
    await send(b,2,{type:'claim',nodeId:'repair'})
    const undo=await send(a,3,{type:'undo'})
    const repair=undo.nodes.find(n=>n.id==='repair')
    assert.equal(repair.x,400)
    assert.deepEqual(repair.assignees,['bob'])
    await send(a,4,{type:'redo'})
    world.setChannelManager('bob','raincourt',true)
    const manager=open('bob')
    assert.equal((await manager.backend.call('board.get',{})).canManage,true)
    await send(manager,5,move(500))
    await assert.rejects(send(open('alice'),6,{type:'undo'}),{code:'REVISION_CONFLICT',message:'相关字段已被修改，无法整次恢复'})
    assert.equal((await manager.backend.call('board.node',{nodeId:'repair'})).x,500)
  })
})

test('real multi-block commits remain readable to a second client', {timeout:30000}, async () => {
  await withRuntime(async ({open})=>{
    const a=open('alice'), b=open('bob')
    for(let i=0;i<25;i++) {
      await a.backend.call('board.command',{requestId:`large-${i}`,expectedVersion:i+1,
        command:{type:'create',nodeType:'person',title:`人物${i}`,description:'线'.repeat(240)}})
    }
    const view=await b.backend.call('board.get',{})
    assert.equal(view.version,26)
    assert.equal(view.nodes.length,30)
    assert.equal(view.nodes.at(-1).description,'线'.repeat(240))
    assert.ok(!view.nodes.some(n=>n.id==='sealed'))
    await assert.rejects(a.backend.call('board.command',{requestId:'no-image',command:{type:'image'}}),{code:'PERMISSION_DENIED'})
  })
})

test('preview is read-only and a second GM invalidates the confirmation', async()=>{
  await withRuntime(async ({open,world})=>{
    const gm=open('alice'), player=open('bob')
    const req={requestId:'preview',expectedVersion:1,command:{type:'adjust',nodeId:'ritual',delta:2}}
    await assert.rejects(player.backend.call('board.preview',req),{code:'PERMISSION_DENIED'})
    const plan=await gm.backend.call('board.preview',req)
    assert.match(plan.changes.join('；'),/魔力泄漏 3 → 5/)
    assert.equal((await gm.backend.call('board.get',{})).version,1)
    world.setChannelManager('bob','raincourt',true)
    await open('bob').backend.call('board.command',{...req,requestId:'other'})
    await assert.rejects(gm.backend.call('board.command',req),{code:'REVISION_CONFLICT'})
  })
})

test('concurrent voters and simultaneous timer reads use authenticated identities and one CAS',async()=>{
  await withRuntime(async ({open})=>{
    const gm=open('alice'), pl=open('bob')
    const command=(client,requestId,command)=>client.backend.call('board.command',{requestId,command})
    const choice=await command(gm,'choice',{type:'create',nodeType:'choice',title:'路线',items:['东','西']})
    const nodeId=choice.nodes.at(-1).id
    const vote={type:'vote',nodeId,option:1}
    await Promise.all([command(gm,'a',vote),command(pl,'b',{...vote,user:'alice'})])
    const view=await pl.backend.call('board.get',{})
    assert.deepEqual(view.nodes.at(-1).ballot.totals,[0,2])
    assert.deepEqual(view.nodes.at(-1).ballot.votes,[{user:'bob',option:1}])
    const timer=await command(gm,'timer',{type:'create',nodeType:'timer',title:'倒计时',seconds:1})
    const source=timer.nodes.at(-1).id
    const configured=await command(gm,'rule',{type:'rule',rule:{source,event:'timeout',actions:[
      {action:'advance',target:'supplies',amount:-1},{action:'reveal',target:'sealed'}]}})
    await new Promise(resolve=>setTimeout(resolve,1100))
    const views=await Promise.all([gm,pl,open('alice')].map(client=>client.backend.call('board.get',{})))
    for (const v of views) {
      assert.equal(v.version,configured.version+1)
      assert.equal(v.nodes.find(n=>n.id==='supplies').value,2)
      assert.ok(v.nodes.some(n=>n.id==='sealed'))
      assert.ok(v.nodes.find(n=>n.id===source).timer.ended)
    }
  })
})
test('four seats isolate private cards and signals and reject stale grants',async()=>{
  await withRuntime(async({open})=>{
    const [gm,a,b,c]=['alice','bob','dave','carol'].map(open)
    const frames=[]
    for(const client of [a,b,c]) {
      await client.request('events.subscribe',{topic:'board.signal'})
      client.on('event:board.signal',frame=>frames.push(frame))
    }
    const send=(client,expectedVersion,command)=>client.backend.call('board.command',{
      requestId:crypto.randomUUID(),expectedVersion,command,canManage:true,userId:'alice'})
    const access={type:'access',nodeId:'sealed',hidden:true,grants:[{user:'bob',move:true,advance:false}]}
    await send(gm,1,access)
    const move={type:'move',nodeId:'sealed',x:510,y:271}
    for (const client of [b,c]) {
      assert.equal(await client.backend.call('board.node',{nodeId:'sealed'}),null)
      assert.equal(await client.backend.call('board.node',{nodeId:'missing'}),null)
      assert.doesNotMatch(JSON.stringify(await client.backend.call('board.get',{})),/sealed|实验体苏醒|grants/)
      await assert.rejects(send(client,2,move),{code:'PERMISSION_DENIED'})
    }
    const card=await a.backend.call('board.node',{nodeId:'sealed'})
    assert.equal(card.rights.move,true)
    assert.equal(card.grants,undefined)
    for (const cmd of [access,{type:'adjust',nodeId:'sealed',delta:1},{type:'removeRule',ruleId:'rule-1'},
      {type:'positions',positions:[{id:'sealed',x:0,y:0},{id:'ritual',x:2,y:2}]}])
      await assert.rejects(send(a,2,cmd),{code:'PERMISSION_DENIED'})
    for (const nodeId of ['sealed','ritual'])
      await gm.backend.call('board.signal',{kind:'drag',nodeId,x:60,y:70,version:2})
    await new Promise(resolve=>setTimeout(resolve,100))
    assert.deepEqual(frames.map(f=>f.nodeId),['ritual','ritual','ritual'])
    await send(a,2,move)
    await send(gm,3,{...access,grants:[]})
    assert.equal(await a.backend.call('board.node',{nodeId:'sealed'}),null)
    await assert.rejects(send(a,4,move),{code:'PERMISSION_DENIED'})
  })
})
