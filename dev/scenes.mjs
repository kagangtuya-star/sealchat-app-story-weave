import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
const {chromium}=await import(process.env.STORY_PLAYWRIGHT||'playwright')
const {startDev}=await import(process.env.STORY_TEST_CLI||'@sealchat/cli')
const root=fileURLToPath(new URL('../',import.meta.url))
const dev=await startDev(root,{static:true,appDir:fileURLToPath(new URL('../dist/frontend',import.meta.url)),port:24658})
let browser
try {
  browser=await chromium.launch({executablePath:process.env.STORY_CHROME})
  const page=await browser.newPage({viewport:{width:1500,height:950}})
  page.setDefaultTimeout(4500)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    const d=Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage')
    Object.defineProperty(MessagePort.prototype,'onmessage',{...d,set(fn){
      d.set.call(this,fn&&function(e){
        if (window.delay && e.data?.result?.title==='学院调查' && e.data.result.nodes) {
          window.delay=false
          window.release=()=>fn.call(this,e)
        } else fn.call(this,e)
      })
    }})
  })
  await page.goto('http://127.0.0.1:24658')
  const [gm,player,viewer]=await Promise.all([0,1,2].map(async i=>(await page.locator('iframe').nth(i).elementHandle()).contentFrame()))
  const size=async w=>(await gm.frameElement()).evaluate((el,w)=>el.style.cssText='position:fixed;inset:0;z-index:9999;height:844px;width:'+w+'px',w)
  const click=name=>gm.getByRole('button',{name,exact:true}).click()
  const scenes=async()=>{await click('设置');await click('场景与存档')}
  const done=()=>gm.locator('dialog').waitFor({state:'hidden'})
  const create=async (source,name)=>{
    await scenes()
    await gm.getByLabel('场景或存档名称').fill(name)
    await gm.getByLabel('模板或快照').selectOption(source)
    await click('预览')
    await click('新建场景')
    await done()
  }
  await size(1440)
  await create('case','学院调查')
  await scenes()
  await click('切幕至当前场景')
  await done()
  const heading=(f,title)=>f.locator('.heading').filter({hasText:title})
  await heading(player,'失踪的馆员').waitFor()
  await heading(gm,'失踪的馆员').click()
  await click('属性')
  await gm.locator('aside').getByLabel('名称',{exact:true}).fill('保留草稿')
  // Inspector fields save on leave, so opening another panel never strands a draft.
  await scenes()
  await heading(player,'保留草稿').waitFor()
  assert.equal(await gm.locator('aside').getByLabel('名称',{exact:true}).inputValue(),'保留草稿')
  await click('关闭窗口')
  await click('撤销')
  await heading(player,'失踪的馆员').waitFor()
  await click('关闭属性')
  await create('ritual','失控仪式')
  await heading(gm,'仪式失控').waitFor()
  assert.equal(await heading(player,'仪式失控').count(),0)
  assert.equal(await gm.locator('main').getAttribute('data-theme'),'arcana')
  await size(320)
  await scenes()
  await gm.getByText('导出',{exact:true}).click()
  await click('公开 JSON')
  const json=gm.getByLabel('导出内容')
  await json.waitFor()
  assert.doesNotMatch(await json.inputValue(),/实验体|grants|receipts|log"/)
  await click('完整备份 JSON（含秘密与授权）')
  await gm.waitForFunction(()=>document.querySelector('dialog textarea')?.value.includes('实验体'))
  const backup=await json.inputValue()
  await click('公开 PNG')
  await gm.waitForFunction(()=>document.querySelector('dialog img')?.naturalWidth>0)
  const sandbox=await (await gm.frameElement()).getAttribute('sandbox')
  console.log('Host iframe sandbox:',sandbox)
  if (!sandbox || sandbox.includes('allow-downloads')) {
    const [download]=await Promise.all([page.waitForEvent('download'),gm.getByText('下载 PNG',{exact:true}).click()])
    assert.equal(await download.failure(),null)
  }
  assert.ok(await gm.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await player.evaluate(()=>{window.delay=true;window.dispatchEvent(new Event('focus'))})
  await player.waitForFunction(()=>!!window.release,null,{polling:50})
  await click('切幕至当前场景')
  await done()
  for (const f of [player,viewer]) {
    await heading(f,'仪式失控').waitFor()
    if (f===player) await f.evaluate(async()=>{window.release();await Promise.resolve()})
    assert.equal(await heading(f,'失踪的馆员').count(),0)
    assert.equal(await heading(f,'实验体').count(),0)
  }
  await scenes()
  await gm.locator('dialog input[type=file]').setInputFiles({name:'board.json',mimeType:'application/json',buffer:Buffer.from(backup)})
  await click('导入为副本')
  await done()
  await size(1440)
  await click('全景')
  await heading(gm,'实验体').waitFor()
  for (const [id,name,theme] of [['blank','空幕','obsidian'],['crisis','洪水','signal'],['action','车队','porcelain'],['faction','港口','obsidian']]) {
    await create(id,name)
    assert.equal(await gm.locator('main').getAttribute('data-theme'),theme)
    await heading(player,'仪式失控').waitFor()
  }
  await scenes()
  await click('学院调查')
  await done()
  await heading(gm,'失踪的馆员').waitFor()
  await heading(player,'仪式失控').waitFor()
  assert.deepEqual(errors,[])
  console.log('P5 scenes, saved-on-leave draft and undo, private editing, live switch, 320px JSON/PNG and backup import passed')
} finally {
  await browser?.close()
  await dev.close()
}
