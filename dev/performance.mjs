import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {applyCommand,initialDocument} from '../backend/domain.ts'
import {encode} from '../backend/storage.ts'
const {chromium}=await import(process.env.STORY_PLAYWRIGHT||'playwright')
const {startDev}=await import(process.env.STORY_TEST_CLI||'@sealchat/cli')
const root=fileURLToPath(new URL('../',import.meta.url))
const port=Number(process.env.STORY_PORT||24679)
const dev=await startDev(root,{static:true,appDir:fileURLToPath(new URL('../dist/frontend',import.meta.url)),port})
let browser,client
try {
  const instance=dev.runtime.worlds.get('magaambya').instances.get('story-weave')
  client=[...dev.runtime.clients].find(c=>c.user.id==='alice').openApp(instance).client
  let doc=initialDocument()
  const gm={id:'alice',canManage:true,canInteract:true}
  async function send(command) {
    const req={expectedVersion:doc.version,requestId:'perf-'+doc.version,command}
    const next=applyCommand(doc,gm,req).document
    const result=await client.backend.call('board.command',req)
    assert.equal(result.version,next.version)
    doc=next
  }
  await send({type:'reset'})
  const person=i=>({type:'create',nodeType:'person',title:'调查员'+i,description:'雨'.repeat(240),
    x:1500+i%5*320,y:Math.floor(i/5)*250})
  for(let i=0;i<24;i++) await send(person(i))
  const ids=doc.board.nodes.slice(6).map(n=>n.id)
  for(let i=0;i<56;i++) await send({type:'relation',source:ids[i%24],target:ids[(i+1+Math.floor(i/24))%24],
    relation:{direction:'forward',line:'curve',label:'怀疑'}})
  const bytes=d=>Buffer.byteLength(JSON.stringify(d))
  console.log('board / encoded document bytes',bytes(doc.board),bytes(encode(doc)))
  browser=await chromium.launch({executablePath:process.env.STORY_CHROME})
  const page=await browser.newPage({viewport:{width:1500,height:1050}})
  page.setDefaultTimeout(6000)
  const start=performance.now()
  await page.goto('http://127.0.0.1:'+port)
  const pane=page.locator('iframe').first()
  await pane.evaluate(el=>el.style.cssText='position:fixed;inset:0;width:1440px;height:900px;z-index:1000')
  const frame=await (await pane.elementHandle()).contentFrame()
  const click=name=>frame.getByRole('button',{name,exact:true}).click()
  await frame.locator('.wire').nth(59).waitFor({state:'attached'})
  assert.equal(await frame.locator('.node').count(),30)
  await click('编排')
  console.log('navigation through first mode action ms',Math.round(performance.now()-start))
  const frames=async(label,action)=>{
    await frame.evaluate(()=>{
      window.samples=[]
      const tick=t=>{window.samples.push(t);window.raf=requestAnimationFrame(tick)}
      window.raf=requestAnimationFrame(tick)
    })
    await action()
    const times=await frame.evaluate(()=>{
      cancelAnimationFrame(window.raf)
      return window.samples.slice(1).map((v,i)=>v-window.samples[i]).sort((a,b)=>a-b)
    })
    assert.ok(times.length>4)
    console.log(label,'frames / median / p95 ms',times.length,...[.5,.95].map(q=>times[Math.floor(q*times.length)].toFixed(1)))
  }
  await page.mouse.move(700,450)
  await frames('zoom',async()=>{
    for(let i=0;i<24;i++) await page.mouse.wheel(0,i<12?-50:50)
  })
  await click('节点列表')
  await frame.locator('.popover .menu-row').filter({hasText:/^调查员0$/}).click()
  const r=await frame.locator('[data-id="'+ids[0]+'"] .heading').boundingBox()
  const z=await frame.locator('.world').evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a)
  await page.mouse.move(r.x+30,r.y+15)
  await page.mouse.down()
  const drag=performance.now()
  await frames('drag',()=>page.mouse.move(r.x+30+48*z,r.y+15+48*z,{steps:16}))
  await page.mouse.up()
  let b
  do {
    b=await client.backend.call('board.get',{})
    if (performance.now()-drag>5000) assert.fail('drag timeout')
    if (b.version===doc.version) await page.waitForTimeout(25)
  } while (b.version===doc.version)
  assert.equal(b.version,doc.version+1)
  assert.equal(b.nodes.find(n=>n.id===ids[0]).x,1548)
  console.log('drag ms / committed versions',Math.round(performance.now()-drag),b.version-doc.version)
  const receiver=page.frameLocator('iframe').nth(1)
  const trigger=performance.now()
  await client.backend.call('board.command',{requestId:'finish',expectedVersion:b.version,command:{type:'adjust',nodeId:'ritual',delta:2}})
  await receiver.locator('[data-id=leak]').getByText('5/6').waitFor({state:'attached'})
  await receiver.locator('[data-id=sealed]').waitFor({state:'attached'})
  console.log('trigger through player DOM ms',Math.round(performance.now()-trigger))
  console.log('JS heap bytes (Chrome estimate)',await frame.evaluate(()=>performance.memory.usedJSHeapSize))
  // Continue the same fixture in the domain until the first rejected write.
  for(let i=24;i<121;i++) {
    try { doc=applyCommand(doc,gm,{expectedVersion:doc.version,requestId:'perf-'+doc.version,command:person(i)}).document }
    catch(e) {
      console.log('last accepted nodes / board bytes / next error',doc.board.nodes.length,bytes(doc.board),e.code)
      assert.equal(e.code,'PAYLOAD_TOO_LARGE')
      break
    }
  }
} finally {
  client?.close()
  await browser?.close()
  await dev.close()
}
