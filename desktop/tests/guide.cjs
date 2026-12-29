'use strict'
const path=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict')
const {chromium}=require('playwright')
const href=pathToFileURL(path.resolve(__dirname,'../../outputs/首次连接指南.html')).href
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
 try{
  const errors=[],external=[]
  for(const [w,h,suffix] of [[1366,900,'desktop'],[375,812,'phone'],[320,640,'compact'],[850,850,'tablet'],[920,700,'smallpc']]){
   const page=await browser.newPage({viewport:{width:w,height:h},offline:true,locale:'zh-CN'})
   page.setDefaultTimeout(3800)
   page.on('pageerror',e=>errors.push(String(e)))
   page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,170))})
   page.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('data:'))external.push(r.url().slice(0,130))})
   await page.goto(href)
   assert((await page.locator('.edition').innerText()).includes(require('../package.json').version))
   await page.locator('#shot').evaluate(img=>img.decode())
   if(process.env.LANPAD_GUIDE_SCREENS==='1')await page.screenshot({path:path.resolve(__dirname,'guide-'+suffix+'.png')})
   const layouts=[]
   for(let m=0;m<6;m++){
    await page.locator('.mode').nth(m).click()
    assert.equal((await page.locator('#networkText').innerText()).includes('私人网络'),m===5)
    const n=[6,6,5,4,6,8][m];assert.equal(await page.locator('.step').count(),n)
    assert.equal(await page.locator('.mode[aria-pressed=true]').innerText(),['手机连电脑','电脑连手机','两部手机','两台电脑','扫码与上传','远程访问'][m])
    for(let i=0;i<n;i++){
     await page.locator('.step').nth(i).click()
     await page.locator('#shot').evaluate(img=>img.decode())
     const {x,box,area,curr,issue}=await page.evaluate(()=>{
      const $=s=>document.querySelector(s)
      const el=$('#shot'),r=el.getBoundingClientRect(),g=$('.guide').getBoundingClientRect()
      return {x:document.documentElement.scrollWidth,box:Math.round(r.width),area:Math.round(g.height),curr:$('.step[aria-current]').textContent,
       issue:[...document.querySelectorAll('.mode,.step,.actions,.network,#title,#body,.tip,#next,#back,.picture,figcaption,.guide,figure,summary')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className||e.id||e.tagName)}
     })
     assert.equal(x,w,[w,m,i,x]);assert.equal(curr,String(i+1))
     assert(box>=150,[w,m,i,box]);assert.equal(issue.length,0,JSON.stringify({w,m,i,issue}))
     const required=m===5?5:m===4?4:3,optional=i>=required
     const count=await page.locator('#count').innerText()
     assert.equal(count.startsWith('可选'),optional)
     assert.equal(await page.locator('.step[data-extra]').count(),n-required)
     if(i+1===required)assert((await page.locator('#next').innerText()).includes('查看'))
     layouts.push(area)
     if(m===0&&i===1&&process.env.LANPAD_GUIDE_SCREENS==='1')await page.screenshot({path:path.resolve(__dirname,'guide-'+suffix+'-2.png')})
     if(m===4&&i===4&&process.env.LANPAD_GUIDE_SCREENS==='1')await page.screenshot({path:path.resolve(__dirname,'guide-'+suffix+'-write.png')})
     if(m===5&&i===0&&process.env.LANPAD_GUIDE_SCREENS==='1')await page.screenshot({path:path.resolve(__dirname,'guide-'+suffix+'-home.png')})
     if(i===2||m===0&&i===0||m===4&&i===5){
      await page.locator('.zoom').click()
      await page.locator('dialog[open]').waitFor();await page.locator('#enlarged').evaluate(img=>img.decode())
      assert(await page.locator('dialog').isVisible())
      assert(await page.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1))

      if(m===0&&i===0&&process.env.LANPAD_GUIDE_SCREENS==='1')await page.screenshot({path:path.resolve(__dirname,'guide-'+suffix+'-zoom.png')})
      assert(await page.locator('#pan').evaluate(d=>d.classList.contains('closeup')))
      await page.locator('#size').click()
      assert(await page.locator('#pan').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.scrollHeight<=d.clientHeight+1))
      await page.locator('#size').click()
      if(i===2)await page.keyboard.press('Escape');else await page.locator('#close').click()
      assert(!await page.locator('dialog').isVisible())
     }
    }
    await page.locator('#next').click()
    assert(await page.locator('#back').isDisabled())
    await page.locator('#next').click();assert(!(await page.locator('#back').isDisabled()))
    await page.locator('#back').click()
    await page.locator('.step').first().focus()
    await page.keyboard.press('ArrowRight');assert.equal(await page.locator('.step[aria-current]').innerText(),'2')
   }
   await page.locator('summary').first().click()
   assert(await page.locator('details p').first().isVisible())
   await page.emulateMedia({media:'print'})
   assert(await page.locator('#paper').isVisible())
   assert.equal(await page.locator('#paper li').count(),35)
   console.log('PASS',w,'px · 35 steps, offline, zoom, key navigation, help + print. Guide heights',Math.min(...layouts),Math.max(...layouts))
   await page.close()
  }
  const fallback=await browser.newPage({javaScriptEnabled:false,offline:true})
  await fallback.goto(href)
  assert(await fallback.locator('#paper').isVisible())
  assert(!(await fallback.locator('.guide').isVisible()))
  assert.equal(await fallback.locator('#paper li').count(),35)
  const groups=await fallback.locator('#paper article').count()
  assert.equal(groups,6)
  assert((await fallback.locator('body').innerText()).includes('列出 '+groups+' 种连接方式'))
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('PASS no script fallback, no browser errors or network requests')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
