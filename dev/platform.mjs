import assert from 'node:assert/strict'
import {cp,mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const {startDev}=await import(process.env.STORY_TEST_CLI||'@sealchat/cli')
const {chromium}=await import(process.env.STORY_PLAYWRIGHT||'playwright')
const root=fileURLToPath(new URL('../',import.meta.url))
const dir=await mkdtemp(join(tmpdir(),'story-platform-'))
let dev,browser
try {
  const manifest=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'))
  manifest.frontend.capabilities.push('attachments.upload','attachments.read','characterCard.read')
  manifest.backend.capabilities.push('messages.send')
  manifest.interop={imports:{peer:{rpc:['clock.sync']}}}
  await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest))
  for (const name of ['backend','shared']) await cp(join(root,name),join(dir,name),{recursive:true})
  await mkdir(join(dir,'dev'))
  await cp(join(root,'dev/scenario.json'),join(dir,'dev/scenario.json'))
  dev=await startDev(dir,{static:true,appDir:join(root,'dist/frontend'),port:0})
  const world=dev.runtime.worlds.get('magaambya'),instance=world.instances.get('story-weave')
  const open=user=>[...dev.runtime.clients].find(c=>c.user.id===user).openApp(instance).client
  const gm=open('alice'),player=open('bob'),observer=open('carol')
  const get=()=>gm.backend.call('board.get',{})
  const base=await get()
  let binding={user:base.userId,scope:base.scope}
  assert.equal(base.canAnnounce,true)
  await assert.rejects(gm.characterCard.getStatus(),{code:'NOT_SUPPORTED'})
  browser=await chromium.launch({executablePath:process.env.STORY_CHROME})
  const page=await browser.newPage({viewport:{width:1500,height:1000}})
  page.setDefaultTimeout(8000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=400 && !r.url().endsWith('favicon.ico')) console.error(r.status(),new URL(r.url()).pathname)})
  await page.goto(dev.http.url)
  const frames=await Promise.all([0,1,2].map(async i=>(await page.locator('iframe').nth(i).elementHandle()).contentFrame()))
  const frame=frames[0]
  await (await frame.frameElement()).evaluate(el=>el.style.cssText='position:fixed;inset:0;width:1440px;height:900px;z-index:1000')
  const click=name=>frame.getByRole('button',{name,exact:true}).click()
  try { await click('编排') } catch(e) {
    console.error(errors,frames.map(f=>f.url().split('?')[0]),(await frame.locator('body').innerText()).slice(0,300))
    throw e
  }
  await click('画板工具')
  await click('图片')
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
  await frame.locator('input[type=file]').setInputFiles({name:'现场.png',mimeType:'image/png',buffer:png})
  const loaded=f=>f.waitForFunction(()=>document.querySelector('.photo img')?.naturalWidth===1,null,{polling:100})
  try { await Promise.all(frames.map(loaded)) } catch(e) {
    console.error(errors,dev.runtime.attachments.inspect().length,(await get()).nodes.length,
      await Promise.all(frames.map(f=>f.locator('body').innerText())))
    throw e
  }
  const photo=(await get()).nodes[0]
  assert.deepEqual(Object.keys(photo.image),['attachmentId'])
  for (const client of [gm,player,observer]) assert.equal((await client.attachments.get(photo.image.attachmentId)).mimeType,'image/png')
  await assert.rejects(observer.attachments.uploadImage(new Blob([png],{type:'image/png'})),{code:'PERMISSION_DENIED'})
  let seq=0
  async function send(command) {
    const view=await get()
    return gm.backend.call('board.command',{binding,requestId:'local-'+(++seq),expectedVersion:view.version,sceneId:view.sceneId,command})
  }
  const crop={x:20,y:80,zoom:175}
  await send({type:'style',nodeId:photo.id,style:{crop,width:310,height:270}})
  await send({type:'group',nodeIds:[photo.id]})
  const group=(await get()).nodes.find(n=>n.type==='group')
  await assert.rejects(send({type:'visibility',nodeId:group.id,hidden:true}),{code:'INVALID_PARAMS'})
  const copy=await send({type:'copy',nodeIds:[group.id]})
  await send({type:'delete',nodeIds:[copy.nodes.at(-1).id]})
  await send({type:'undo'})
  await page.reload()
  for (let i=0;i<3;i++) {
    const f=await (await page.locator('iframe').nth(i).elementHandle()).contentFrame()
    await f.waitForFunction(()=>Array.from(document.querySelectorAll('.photo img')).filter(img=>img.naturalWidth===1 && img.style.transform==='scale(1.75)').length===2,null,{polling:100})
  }
  const saved=await get()
  const scope={sceneId:saved.sceneId,expectedVersion:saved.version}
  const file=await gm.backend.call('scene.read',{...scope,type:'full'})
  assert.doesNotMatch(JSON.stringify(file),/https?:/)
  const imported=await gm.backend.call('scene.command',{...scope,binding,requestId:'backup',command:{type:'import',file}})
  assert.deepEqual(imported.nodes.filter(n=>n.image).map(n=>n.crop),[crop,crop])
  const {url}=await gm.attachments.get(photo.image.attachmentId)
  const approved=instance.app.approved.slice()
  const approve=async caps=>{
    const changed=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Missing context change')),5000)
      const off=gm.context.onChanged(()=>{clearTimeout(timer);off();resolve()})
    })
    instance.app.approve(caps)
    await changed
  }
  await approve(approved.filter(c=>!c.startsWith('attachments.') && c!=='messages.send'))
  for (let i=0;i<3;i++) {
    const f=await (await page.locator('iframe').nth(i).elementHandle()).contentFrame()
    await f.waitForFunction(()=>document.querySelectorAll('.photo').length===2 && !document.querySelector('.photo img'),null,{polling:100})
  }
  assert.equal((await get()).canAnnounce,false)
  await assert.rejects(gm.attachments.get(photo.image.attachmentId),{code:'CAPABILITY_DENIED'})
  assert.equal(new URL(url).origin,new URL(dev.http.url).origin)
  const direct=await fetch(url,{redirect:'error'})
  console.log('Anonymous local attachment GET after revocation:',direct.status)
  await direct.body?.cancel()
  await approve(approved)
  const refreshed=await get()
  binding={user:refreshed.userId,scope:refreshed.scope}
  assert.equal(refreshed.canAnnounce,true)
  assert.deepEqual(errors,[])
  console.log('Attachment upload, three readers, crop, group, copy, restore, reload and import passed')
  await send({type:'reset'})
  const live=await send({type:'create',nodeType:'person',title:'板内人物',x:10,y:10})
  // DevRuntime deliberately returns NOT_SUPPORTED for cards. Simulate only those
  // three reads; board state, permissions, and commands still use the real SDK.
  await page.addInitScript(()=>{
    const post=MessagePort.prototype.postMessage
    window.cardName='本席姓名'
    MessagePort.prototype.postMessage=function(data,...args) {
      if (!data?.method?.startsWith('characterCard.')) return post.call(this,data,...args)
      const card={identityId:'local',identity:{id:'local'},card:{name:window.cardName}}
      const result=data.method==='characterCard.getStatus'?{available:true}:
        data.method==='characterCard.listSnapshots'?[card]:window.cardName?card:null
      queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:{
        version:1,type:'sealchat.embed.response',sessionId:data.sessionId,requestId:data.requestId,ok:true,result,
      }})))
    }
  })
  await page.reload()
  const pane=page.locator('iframe').first()
  await pane.evaluate(el=>el.style.cssText='position:fixed;inset:0;width:1440px;height:900px;z-index:1000')
  const seat=await (await pane.elementHandle()).contentFrame()
  const press=name=>seat.getByRole('button',{name,exact:true}).click()
  await seat.locator('.person .heading').click()
  await press('属性')
  await press('选择本席角色')
  await press('绑定角色')
  await seat.getByText('本席角色 · 本席姓名').waitFor()
  await seat.evaluate(()=>window.cardName='新姓名')
  await press('更新角色')
  await seat.getByText('本席角色 · 新姓名').waitFor()
  assert.doesNotMatch(JSON.stringify(await get()),/新姓名|本席姓名/)
  await seat.evaluate(()=>window.cardName='')
  await press('更新角色')
  await seat.getByText('角色不可用，保留人物原名').waitFor()
  await press('解绑角色')
  await seat.getByRole('button',{name:'选择本席角色'}).waitFor()
  assert.deepEqual(errors,[])
  console.log('Card UI with simulated reads: bind, refresh, fallback, unbind and privacy passed')
  await browser.close()
  browser=undefined
  const input={...binding,sceneId:live.sceneId,version:live.version,nodeId:'ritual'}
  const announce=params=>gm.backend.call('board.announce',params)
  const preview=await announce(input)
  assert.equal(preview.text,'仪式失控 · 4/6')
  const confirm={...input,confirm:preview.text}
  await assert.rejects(player.backend.call('board.announce',confirm),{code:'PERMISSION_DENIED'})
  for(let i=0;i<2;i++) assert.equal((await announce(confirm)).status,'sent')
  assert.equal(dev.runtime.messages.length,1)
  assert.equal(dev.runtime.messages[0].text,preview.text)
  const peer=world.installApp({manifest:{schemaVersion:1,kind:manifest.kind,id:'peer',name:'Clock',
    frontend:{entry:'frontend/index.html',capabilities:['backend.call']},
    backend:{entry:'backend/worker.js',capabilities:['storage.write']},
    interop:{apiVersion:'1.0.0',exports:{rpc:{'clock.sync':{access:'write'}}}}}},
    {approve:'all',backend:`sealchat.rpc.handle('clock.sync',async(ctx,data)=>{
      await sealchat.storage.set('received',{data,user:ctx.executionUser.id,request:ctx.requestId},{ifRevision:0})
      return {applied:true}
    })`})
  const channel=world.channels.get('raincourt')
  const one=channel.installInstance(peer,{id:'first'})
  const two=channel.installInstance(peer,{id:'second'})
  await assert.rejects(gm.apps.resolve('peer'),{code:'APP_AMBIGUOUS'})
  assert.equal((await get()).clockTarget,undefined)
  const target={appId:'peer',instanceId:'second'}
  await gm.apps.bind('storyClock',target,{level:'instance'})
  assert.deepEqual((await get()).clockTarget,target)
  const sync=params=>gm.backend.call('board.syncClock',{...input,target,...params})
  const draft=await sync({})
  assert.equal(draft.status,'preview')
  await gm.apps.bind('storyClock',{appId:'peer',instanceId:'first'},{level:'instance'})
  await assert.rejects(sync({confirm:draft.text}),{code:'REVISION_CONFLICT'})
  await gm.apps.bind('storyClock',target,{level:'instance'})
  for(let i=0;i<2;i++) assert.equal((await sync({confirm:draft.text})).status,'sent')
  assert.ok(!dev.runtime.storage.get(one.owner(),'received'))
  const result=dev.runtime.storage.get(two.owner(),'received')
  assert.equal(result.revision,1)
  assert.equal(result.value.user,'alice')
  assert.ok(result.value.request)
  assert.deepEqual(result.value.data,{sceneId:'main',nodeId:'ritual',version:live.version,value:4,segments:6,paused:false})
  peer.approve(peer.approved.filter(c=>!c.endsWith('/clock.sync')))
  assert.equal((await get()).clockTarget,undefined)
  await assert.rejects(sync({confirm:draft.text}),{code:'PERMISSION_DENIED'})
  console.log('Channel delivery, two peer instances, rebind, deduplication and revocation passed')
} finally {
  await browser?.close()
  await dev?.close()
  await rm(dir,{recursive:true,force:true})
}
