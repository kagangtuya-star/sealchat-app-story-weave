import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'

const { chromium } = await import(process.env.STORY_PLAYWRIGHT || 'playwright')
const { startDev } = await import(process.env.STORY_TEST_CLI || '@sealchat/cli')
const root = fileURLToPath(new URL('../', import.meta.url))
const port = Number(process.env.STORY_PORT || 24567)
const dev = await startDev(root, { static:true, appDir:fileURLToPath(new URL('../dist/frontend',import.meta.url)), port })
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.STORY_CHROME })
  const page = await browser.newPage({ viewport:{width:1500,height:1050}, hasTouch:true, reducedMotion:'reduce' })
  page.setDefaultTimeout(5000)
  const errors = []
  // Delay one real SDK snapshot or drop selected events at the receiving port.
  await page.addInitScript(()=>{
    const descriptor=Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage')
    Object.defineProperty(MessagePort.prototype,'onmessage',{...descriptor,set(handler){
      descriptor.set.call(this,handler && function(event){
        const data=event.data
        if (window.strokeReplies && data?.result?.nodes?.some(n=>n.type==='pen')) {
          window.strokeReplies.push(()=>handler.call(this,event))
          return
        }
        if (window.dropDrag && data?.topic==='event:board.signal' && data.payload?.kind==='drag') {
          window.dropped=true
          return
        }
        if (window.delayRead && data?.result?.nodes?.some(n=>n.id==='sealed')) {
          window.delayRead=false
          window.release=()=>handler.call(this,event)
          return
        }
        return handler.call(this,event)
      })
    }})
  })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`http://127.0.0.1:${port}`)
  const [gm, player, spectator] = await Promise.all([0,1,2].map(async i =>
    (await page.locator('iframe').nth(i).elementHandle()).contentFrame()))
  const button = (frame,name) => frame.getByRole('button',{name,exact:true})
  const click = name => button(gm,name).click()
  const node = (frame,id) => frame.locator(`[data-id="${id}"]`)
  const show = async (frame,width=1440,height=900) => {
    await page.locator('iframe').evaluateAll(els=>els.forEach(el=>el.style.zIndex='0'))
    await (await frame.frameElement()).evaluate((el,[w,h])=>{
      el.style.cssText=`position:fixed;inset:0;width:${w}px;height:${h}px;z-index:1000`
    },[width,height])
    await frame.waitForFunction(([w,h])=>innerWidth===w && innerHeight===h,[width,height])
  }
  const popover = frame => frame.locator('.popover')
  const row = (frame,text) => popover(frame).locator('.menu-row').filter({hasText:text}).first()
  const toggle = async (frame,name,on) => {
    const input=frame.getByRole('switch',{name,exact:true})
    if (await input.isChecked()!==on) await frame.locator('.toggle-row').filter({has:input}).click()
  }
  const inspect = async (frame,tab) => {
    if (!await frame.locator('aside').count()) await button(frame,'属性').click()
    if (tab) await frame.getByRole('tab',{name:tab,exact:true}).click()
  }
  async function reset() {
    await click('设置')
    await button(popover(gm),'载入学院示例').click()
    await click('确认替换')
    await gm.locator('dialog').waitFor({state:'hidden'})
  }
  await show(gm)
  // Non-secure hosts can expose getRandomValues without randomUUID.
  await gm.evaluate(()=>{ Object.defineProperty(crypto,'randomUUID',{value:undefined,configurable:true}) })
  await reset()
  const firstRule=gm.locator('.hit[data-edge="rule-1"]')
  await firstRule.waitFor({state:'attached'})
  await gm.evaluate(()=>delete crypto.randomUUID)
  await firstRule.dispatchEvent('click')
  await gm.getByLabel('标签',{exact:true}).fill('同步说明')
  await gm.getByLabel('主持模式',{exact:true}).check()
  await gm.locator('.edge text').filter({hasText:'同步说明'}).waitFor()
  assert.equal(await player.locator('.edge text').filter({hasText:'同步说明'}).count(),0)
  await gm.getByLabel('玩家模式',{exact:true}).check()
  await player.locator('.edge text').filter({hasText:'同步说明'}).waitFor()
  await button(gm.locator('aside'),'关闭').click()
  await firstRule.dispatchEvent('click')
  assert.equal(await gm.getByLabel('标签',{exact:true}).inputValue(),'同步说明')
  await button(gm.locator('aside'),'关闭').click()
  await click('绘制')
  await click('画笔')
  await gm.evaluate(()=>{
    window.strokeOpacity=[]
    window.strokeReplies=[]
    const dock=document.querySelector('.dock-wrap')
    new MutationObserver(()=>{
      if (dock.classList.contains('saving-stroke'))
        window.strokeOpacity.push(getComputedStyle(dock.querySelector('[aria-label="资源"]')).opacity)
    }).observe(dock,{attributes:true,attributeFilter:['class']})
  })
  await page.mouse.move(100,130)
  await page.mouse.down()
  await page.mouse.move(220,160,{steps:8})
  const points=await gm.locator('.mark.live polyline').getAttribute('points')
  await page.mouse.up()
  await gm.waitForFunction(()=>window.strokeReplies.length>0)
  assert.equal(await gm.locator('.mark.live polyline').count(),1,'stroke vanished before save acknowledgement')
  assert.equal(await gm.locator('.mark.live polyline').getAttribute('points'),points)
  await gm.evaluate(()=>{
    const replies=window.strokeReplies
    delete window.strokeReplies
    replies.forEach(release=>release())
  })
  await gm.waitForFunction(()=>window.strokeOpacity.length && !document.querySelector('.saving-stroke'))
  assert.equal(await gm.locator('.mark.live').count(),0)
  assert.equal(await gm.locator('.node.drawing .mark polyline').count(),1)
  assert.deepEqual(await gm.evaluate(()=>window.strokeOpacity),['1'])
  await click('退出绘制')
  await reset()
  const other=await (await page.locator('iframe').nth(3).elementHandle()).contentFrame()
  const heading=(seat,id)=>node(seat,id).locator('.heading')
  const camera=seat=>seat.locator('.world').evaluate(el=>el.style.transform)
  const drag=async(seat,id,dx)=>{
    const box=await heading(seat,id).boundingBox()
    await page.mouse.move(box.x+30,box.y+12)
    await page.mouse.down()
    await page.mouse.move(box.x+30+dx,box.y+36,{steps:4})
  }
  await heading(gm,'sealed').tap()
  await inspect(gm,'权限')
  async function selectMember(id) {
    await gm.getByText('通过 ID 添加',{exact:true}).click()
    const input=gm.getByLabel('成员 ID',{exact:true})
    await input.fill(id)
    await input.press('Enter')
  }
  await selectMember('bob')
  await gm.getByLabel('移动',{exact:true}).check()
  await button(gm,'授权 1 人').press('Enter')
  await node(player,'sealed').getByText('可移动').waitFor()
  for(const seat of [other,spectator]) {
    await show(seat)
    await button(seat,'设置').click()
    await toggle(seat,'小地图',true)
    await page.keyboard.press('Escape')
    await seat.locator('.overview').waitFor()
    assert.doesNotMatch(await seat.locator('.overview').textContent(),/实验体苏醒/)
    await node(seat,'ritual').waitFor()
    assert.doesNotMatch(await seat.locator('body').innerText(),/实验体苏醒/)
    assert.equal(await node(seat,'sealed').count(),0)
  }
  await show(gm)
  await click('关闭属性')
  await gm.locator('.presence').click()
  await selectMember('bob')
  await click('只读预览')
  await node(gm,'sealed').getByText('指定成员').waitFor()
  assert.equal(await button(gm,'仪式失控增加').count(),0)
  await click('退出预览')
  await click('编排')
  await drag(gm,'sealed',-36)
  await page.waitForTimeout(300)
  for (const seat of [other,player,spectator]) assert.equal(await seat.locator('.remote.drag').count(),0)
  await page.mouse.up()
  await player.waitForFunction(()=>document.querySelector('[data-id=sealed]').style.left!=='800px',null,{polling:50})
  await click('主持')
  await show(player)
  const before=await node(gm,'sealed').evaluate(el=>el.style.left)
  await player.waitForFunction(x=>document.querySelector('[data-id=sealed]').style.left===x && !document.querySelector('.remote.drag'),before,{polling:50})
  await player.waitForTimeout(150)
  await drag(player,'sealed',-80)
  await page.mouse.up()
  await gm.waitForFunction(x=>document.querySelector('[data-id=sealed]').style.left!==x,before)
  await heading(player,'sealed').tap()
  await player.locator('aside').waitFor()
  await player.evaluate(()=>{window.delayRead=true;window.dispatchEvent(new Event('focus'))})
  await player.waitForFunction(()=>!!window.release,null,{polling:50})
  await show(gm)
  await heading(gm,'sealed').click()
  await inspect(gm,'权限')
  await gm.locator('aside .grants').getByRole('button',{name:/移动/}).click()
  await button(gm,'撤权').tap()
  await node(player,'sealed').waitFor({state:'detached'})
  await player.evaluate(()=>window.release())
  await player.evaluate(()=>new Promise(resolve=>setTimeout(resolve,100)))
  assert.equal(await node(player,'sealed').count(),0)
  assert.equal(await player.locator('aside').count(),0)
  await click('关闭属性')
  await show(player)
  const original=await camera(player)
  await button(player,'跟随 GM').press('Enter')
  await show(gm)
  await heading(gm,'ritual').click()
  await player.waitForFunction(t=>document.querySelector('.world').style.transform!==t,original)
  await show(player)
  await button(player,'退出跟随').tap()
  assert.equal(await camera(player),original)
  await show(gm)
  await click('编排')
  await spectator.evaluate(()=>{window.dropDrag=true})
  await drag(gm,'ritual',56)
  await other.locator('.remote.drag').waitFor()
  await spectator.waitForFunction(()=>window.dropped,null,{polling:50})
  assert.equal(await spectator.locator('.remote.drag').count(),0)
  await page.mouse.up()
  for (const seat of [other,spectator,player]) {
    await seat.waitForFunction(()=>document.querySelector('[data-id=ritual]').style.left!=='0px',null,{polling:50})
    assert.equal(await node(seat,'ritual').evaluate(el=>el.style.left),await node(gm,'ritual').evaluate(el=>el.style.left))
  }
  assert.equal(await camera(player),original)
  await click('主持')
  await reset()
  console.log('Four seats, private movement, withdrawal, GM follow, exit and public drag passed')
  for (const seat of [player,spectator]) {
    await node(seat,'ritual').waitFor()
    assert.equal(await seat.locator('.secret,.tools,.history,.modes,[data-id=sealed]').count(),0)
  }
  assert.equal(await button(spectator,'我来处理').count(),0)
  await show(player,390,844)
  await button(player,'节点列表').tap()
  await row(player,'组织学生撤离').tap()
  await node(player,'evacuation').getByText('我来处理').tap()
  await node(gm,'evacuation').getByText('1 人参与').waitFor()
  await show(gm)
  await gm.evaluate(()=>{
    window.tones=0
    const create=AudioContext.prototype.createOscillator
    AudioContext.prototype.createOscillator=function(){ window.tones++;return create.call(this) }
  })
  await click('仪式失控增加')
  await node(gm,'ritual').getByText('5/6').waitFor()
  assert.equal(await gm.evaluate(()=>window.tones),0)
  await click('设置')
  await toggle(gm,'静音',false)
  await page.keyboard.press('Escape')
  await click('仪式失控增加')
  for (const seat of [player,spectator]) {
    await node(seat,'sealed').waitFor()
    await node(seat,'ritual').getByText('6/6').waitFor()
    await node(seat,'leak').getByText('5/6').waitFor()
  }
  assert.equal(await gm.evaluate(()=>window.tones),2)
  assert.equal(await node(gm,'ritual').evaluate(el=>getComputedStyle(el).animationName),'none')
  await click('设置')
  await toggle(gm,'静音',true)
  await page.keyboard.press('Escape')
  if (process.env.STORY_EVIDENCE) {
    await mkdir(process.env.STORY_EVIDENCE,{recursive:true})
    for (const [label,seat] of [['player',player],['gm',gm]]) {
      await show(seat)
      await button(seat,'全景').click()
      await seat.locator('main').screenshot({path:process.env.STORY_EVIDENCE+'/'+label+'.png'})
    }
  }
  await click('撤销')
  await node(player,'leak').getByText('3/6').waitFor()
  assert.equal(await gm.evaluate(()=>window.tones),2)
  await node(player,'sealed').waitFor()
  await click('重做')
  await click('稳定法阵增加')
  await click('稳定法阵增加')
  for (const id of ['ritual','leak']) await node(player,id).getByText('已暂停').waitFor({state:'attached'})
  const host = page.locator('[data-client=alice]')
  await button(host,'断开').evaluate(el=>el.click())
  await gm.getByText('连接中断',{exact:false}).waitFor()
  assert.equal(await gm.locator('.node,.tools').count(),0)
  await button(host,'重连').evaluate(el=>el.click())
  await node(gm,'repair').getByText('4/4').waitFor()
  console.log('Three seats, disclosure, undo, pause and reconnect passed')

  await click('编排')
  for (const [i,theme] of ['黑曜','白瓷','秘仪','红线档案','信号'].entries()) {
    await show(gm)
    await reset()
    await click('主题')
    await click(theme)
    const contrast=await gm.locator('main').evaluate(el=>{
      const style=getComputedStyle(el)
      function luminance(key) {
        let hex=style.getPropertyValue('--'+key).trim().slice(1)
        if (hex.length===3) hex=[...hex].map(x=>x+x).join('')
        return hex.match(/../g).reduce((sum,pair,i)=>{
          const c=parseInt(pair,16)/255
          return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
        },0)
      }
      const paper=luminance('paper')
      return ['ink','sub','accent','gold','danger'].map(key=>{
        const color=luminance(key)
        return (Math.max(color,paper)+.05)/(Math.min(color,paper)+.05)
      })
    })
    assert.ok(Math.min(...contrast)>=4.5,theme+' '+contrast)
    await click('时钟')
    await click('普通时钟')
    await gm.locator('.rename').fill('调查')
    await gm.locator('.rename').press('Enter')
    const clock=gm.locator('.node.clock').last()
    const heading=clock.locator('.heading')
    await heading.getByText('调查').waitFor()
    const b=await heading.boundingBox()
    await page.mouse.move(b.x+30,b.y+15)
    await page.mouse.down()
    await page.mouse.move(b.x+210,b.y+15,{steps:10})
    await page.mouse.up()
    await gm.waitForFunction(x=>[...document.querySelectorAll('.clock .heading')].at(-1).getBoundingClientRect().x>x+150,b.x)
    await heading.click()
    await inspect(gm,'内容')
    const title='线'.repeat(59)+i
    await gm.getByLabel('名称').fill(title)
    const before=await clock.evaluate(el=>[el.style.left,el.style.top])
    await click('主题')
    await click(i?'黑曜':'白瓷')
    await click('主题')
    await click(theme)
    assert.deepEqual(await clock.evaluate(el=>[el.style.left,el.style.top]),before)
    assert.equal(await gm.getByLabel('名称').inputValue(),title)
    await heading.getByText(title).waitFor()
    if (i===0) {
      const source=await clock.locator('.port.source').boundingBox()
      const target=await node(gm,'ritual').boundingBox()
      await page.mouse.move(source.x+8,source.y+8)
      await page.mouse.down()
      await page.mouse.move(target.x+50,target.y+50,{steps:10})
      await page.mouse.up()
      // Dropping draws a plain line; clicking the line turns it into a linkage.
      const line=gm.locator('.edge:not(.rule) .hit[data-target="ritual"]').last()
      await line.waitFor({state:'attached'})
      await line.dispatchEvent('click')
      await gm.getByLabel('关系名称').fill('调查线索')
      await click('折线')
      await click('双向')
      await gm.locator('.edge.active text').filter({hasText:'调查线索'}).waitFor()
      await gm.locator('aside button:not(:disabled)').filter({hasText:'删除关系'}).waitFor()
      await button(gm.locator('aside'),'关闭').click()
      await line.dispatchEvent('click')
      assert.equal(await gm.getByLabel('关系名称').inputValue(),'调查线索')
      for (const name of ['折线','双向']) assert.equal(await button(gm,name).getAttribute('aria-pressed'),'true')
      await gm.getByRole('tab',{name:'联动',exact:true}).click()
      assert.equal(await gm.getByLabel('目标').inputValue(),'ritual')
    } else await click('联动')
    await gm.getByLabel('来源').selectOption({label:title})
    await gm.getByLabel('目标').selectOption({label:'仪式失控'})
    await click('保存联动')
    await gm.locator('.wire.rule').nth(4).waitFor()
    await click('玩家预览')
    assert.equal(await node(gm,'sealed').count(),0)
    await click('退出预览')
    for (const width of [768,390,320]) {
      await show(gm,width,width===768?800:844)
      await click('节点列表')
      await row(gm,title).click()
      await heading.tap()
      await inspect(gm)
      await click('关闭属性')
      assert.ok(await heading.evaluate(el=>document.activeElement===el))
    }
    await click(title+'增加')
    await clock.getByText('1/6').waitFor()
    await click(title+'减少')
    await clock.getByText('0/6').waitFor()
    await click('设置')
    assert.ok(await gm.getByLabel('静音').isChecked())
    await page.keyboard.press('Escape')
    await gm.locator('dialog').waitFor({state:'hidden'})
    assert.ok(await button(gm,'设置').evaluate(el=>document.activeElement===el))
    console.log(theme,'passed')
  }
  await show(gm)
  await reset()
  await click('联动')
  await gm.getByLabel('来源').selectOption('ritual')
  await gm.getByLabel('目标').selectOption('supplies')
  await gm.getByLabel('增减').fill('-2')
  await click('＋ 动作')
  await gm.getByLabel('目标').last().selectOption('sealed')
  await click('保存联动')
  await gm.locator('dialog').waitFor({state:'hidden'})
  await click('推进')
  await gm.getByLabel('增量',{exact:true}).fill('2')
  await click('预演推进')
  await popover(gm).getByText('魔力水晶 3 → 1').waitFor()
  assert.equal(await node(player,'sealed').count(),0)
  await click('确认结算')
  await node(player,'supplies').getByText('1/6').waitFor({state:'attached'})
  await node(spectator,'sealed').waitFor()
  await click('撤销')
  await node(player,'supplies').getByText('3/6').waitFor({state:'attached'})
  await node(player,'sealed').waitFor()
  for (const [kind,title,items] of [['选择投票','选路线','东\n西'],['任务','找钥匙','检查门锁'],['计时器','开门','']]) {
    await click('画板工具')
    await click(kind)
    await gm.getByLabel('名称').fill(title)
    if (items) await popover(gm).locator('textarea').last().fill(items)
    await click('创建')
    await popover(gm).waitFor({state:'detached'})
    await show(player,320,844)
    await player.locator('.heading').filter({hasText:title}).waitFor({state:'attached'})
    await button(player,'节点列表').press('Enter')
    await row(player,title).click()
    await player.locator('.heading').filter({hasText:title}).click()
    if (kind==='选择投票') {
      await button(player,'东 · 0 票').click()
      await player.locator('aside').getByRole('button',{name:/东 · 1 票/}).waitFor()
    } else if (kind==='任务') {
      await button(player,'认领任务').click()
      await gm.locator('.task').getByText('1 人参与').waitFor()
    } else {
      await player.locator('.timer .countdown').waitFor()
    }
    await button(player,'关闭属性').click()
    await show(gm)
  }
  console.log('P3 multi-action preview, compensation, voter, task and countdown passed')
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await dev.close()
}
