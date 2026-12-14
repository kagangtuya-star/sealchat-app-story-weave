import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
const { chromium } = await import(process.env.STORY_PLAYWRIGHT || 'playwright')
const { startDev } = await import(process.env.STORY_TEST_CLI || '@sealchat/cli')
const root = fileURLToPath(new URL('../', import.meta.url))
const port = Number(process.env.STORY_PORT || 24641)
const dev = await startDev(root, { static:true, appDir:fileURLToPath(new URL('../dist/frontend',import.meta.url)), port })
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.STORY_CHROME })
  const page = await browser.newPage({viewport:{width:1500,height:1050}})
  page.setDefaultTimeout(4000)
  const errors=[]
  page.on('pageerror', error=>errors.push(error.message))
  await page.goto(`http://127.0.0.1:${port}`)
  const frame = await page.locator('iframe').first().elementHandle()
  const gm = await frame.contentFrame()
  await frame.evaluate(el=>el.style.cssText='position:fixed;inset:0;width:1440px;height:900px;z-index:1000')
  const click = name=>gm.getByRole('button',{name,exact:true}).click()
  const tool = async name=>{ await click('画板工具'); await click(name) }
  const count = async (selector,total)=>gm.waitForFunction(([s,n])=>document.querySelectorAll(s).length===n,[selector,total])
  const drag = async (x,y,X,Y)=>{
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(X,Y,{steps:16})
    await page.mouse.up()
  }
  await click('编排')
  await count('.node',0)
  // New cards open in a free spot with an inline title field; drag each to a fixed screen slot.
  for(const [i,title] of ['证人甲','证人乙','证人丙','证词'].entries()){
    await tool(i===3?'便签':'人物')
    await gm.locator('.rename').fill(title)
    await gm.locator('.rename').press('Enter')
    const heading=gm.locator('.heading').filter({hasText:title})
    const b=await heading.boundingBox()
    const top=await heading.evaluate(el=>el.closest('.node').style.top)
    await drag(b.x+30,b.y+15,[340,700,1060,700][i],i===3?640:230+12*i)
    await gm.waitForFunction(([t,y])=>Array.from(document.querySelectorAll('.heading')).find(n=>n.textContent.includes(t))?.closest('.node').style.top!==y,[title,top])
  }
  await page.keyboard.press('Escape')
  for(const [i,title] of ['证人甲','证人乙','证人丙'].entries()){
    await tool('关系')
    await gm.locator('aside select').nth(0).selectOption({label:title})
    await gm.locator('aside select').nth(1).selectOption({label:['证人乙','证人丙','证人甲'][i]})
    await gm.getByLabel('关系名称').fill('怀疑')
    await click('保存关系')
    await count('.wire.relation',i+1)
  }
  await tool('框选')
  await drag(150,140,1330,475)
  for (const zoom of ['缩小','放大']) {
    await click(zoom)
    await gm.locator('.context-bar').getByText('3',{exact:true}).waitFor()
    await click('顶对齐')
    await gm.waitForFunction(()=>new Set([...document.querySelectorAll('.person')].map(n=>n.style.top)).size===1)
    if (zoom==='缩小') {
      await click('撤销')
      await gm.waitForFunction(()=>new Set([...document.querySelectorAll('.person')].map(n=>n.style.top)).size===3)
    }
  }
  await click('分组')
  await count('.group',1)
  const group=gm.locator('.group .heading')
  const b=await group.boundingBox()
  const scale=await gm.locator('.world').evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a)
  const member=gm.locator('.person').first()
  const before=await member.boundingBox()
  await drag(b.x+30,b.y+10,b.x+30+48*scale,b.y+10+48*scale)
  await page.waitForTimeout(150)
  assert.equal(Math.round(((await group.boundingBox()).x-b.x)/scale),48)
  assert.equal(Math.round(((await member.boundingBox()).x-before.x)/scale),48)
  await group.click()
  await click('创建副本')
  await count('.group',2)
  await count('.wire.relation',6)
  await group.last().click()
  await click('删除')
  await click('确认删除')
  await count('.group',1)
  await click('撤销')
  await count('.group',2)
  await click('重做')
  await count('.group',1)
  await click('全景')
  for (const zoom of ['缩小','放大']) {
    await click(zoom)
    await click('绘制')
    await click('画笔')
    await drag(240,635,480,735)
    await count('.drawing',1)
    const [start,end]=await gm.locator('.drawing polyline').evaluate(el=>
      [0,el.points.length-1].map(i=>{
        const {x,y}=el.points.getItem(i).matrixTransform(el.getScreenCTM())
        return {x,y}
      }))
    assert.ok(Math.hypot(start.x-240,start.y-635)<1)
    assert.ok(Math.hypot(end.x-480,end.y-735)<1)
    await click('绘制')
    await click('橡皮擦')
    await page.mouse.click(360,685)
    await count('.drawing',0)
  }
  await tool('选择')
  await click('设置')
  await gm.locator('.popover .toggle-row').filter({hasText:'小地图'}).click()
  await page.keyboard.press('Escape')
  await count('.overview rect.mini',5)
  await click('全景')
  for (const theme of ['黑曜','白瓷','秘仪','红线档案','信号']) {
    await click('主题')
    await click(theme)
    await frame.evaluate(el=>el.style.width='320px')
    await gm.waitForFunction(()=>innerWidth===320)
    await click('节点列表')
    await gm.locator('.popover .menu-row').filter({hasText:'证词'}).click()
    await gm.locator('.sticky .heading').click()
    if (!await gm.locator('aside').count()) await click('属性')
    await gm.getByLabel('正文').fill(theme)
    await click('关闭属性')
    await gm.locator('aside').waitFor({state:'hidden'})
    await gm.locator('.sticky p').getByText(theme).waitFor()
    await frame.evaluate(el=>el.style.width='1440px')
    await gm.waitForFunction(()=>innerWidth===1440)
  }
  await page.reload()
  await page.frameLocator('iframe').first().locator('.group').waitFor()
  assert.equal(await page.frameLocator('iframe').first().locator('.wire').count(),3)
  console.log('Investigation: cycle, group, duplicate, delete, undo/redo, pen, eraser, minimap, reload passed')

  const world=dev.runtime.worlds.get('magaambya')
  const alice=[...dev.runtime.clients].find(c=>c.user.id==='alice')
  const {client}=alice.openApp(world.instances.get('story-weave'))
  try {
    let board=await client.backend.call('board.get',{})
    async function send(command) {
      board=await client.backend.call('board.command',{
        requestId:'baseline-'+board.version,expectedVersion:board.version,command,
      })
    }
    for (let i=0;i<25;i++) {
      await send({type:'create',nodeType:'person',title:'调查员'+i,description:'雨'.repeat(240),
        x:1500+i%5*320,y:Math.floor(i/5)*250})
    }
    const ids=board.nodes.slice(-25).map(n=>n.id)
    for (let i=0;i<57;i++) {
      await send({type:'relation',source:ids[i%25],target:ids[(i+1+Math.floor(i/25))%25],
        relation:{direction:'forward',line:'curve',label:'怀疑'}})
    }
    const pane=page.locator('iframe').first()
    await pane.evaluate(el=>el.style.cssText='position:fixed;inset:0;width:1440px;height:900px;z-index:1000')
    const boardFrame=page.frameLocator('iframe').first()
    await boardFrame.locator('.wire').nth(59).waitFor({state:'attached'})
    assert.equal(await boardFrame.locator('.node').count(),30)
    await boardFrame.getByText('编排',{exact:true}).click()
    await boardFrame.getByLabel('节点列表').click()
    await boardFrame.locator('.popover .menu-row').filter({hasText:/^调查员0$/}).click()
    const heading=boardFrame.locator(`[data-id="${ids[0]}"] .heading`)
    const rect=await heading.boundingBox()
    const start=performance.now()
    await drag(rect.x+30,rect.y+20,rect.x+78,rect.y+68)
    async function waitForMove() {
      while (performance.now()-start<5000) {
        const n=await client.backend.call('board.node',{nodeId:ids[0]})
        if (n.x===1548) return n
        await page.waitForTimeout(25)
      }
      assert.fail('Drag did not commit')
    }
    assert.equal((await waitForMove()).y,48)
    console.log('30 nodes / 60 relations, 16-step drag through RPC readback:',Math.round(performance.now()-start),'ms')
    assert.deepEqual(errors,[])
  } finally {
    client.close()
  }
} finally {
  await browser?.close()
  await dev.close()
}
