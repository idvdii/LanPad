'use strict'
// Two fresh desktop profiles. Only the application's own loopback origin is
// reachable from each browser context. The system clipboard is never touched.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {host}=require('./harness.cjs')
process.env.LANPAD_TEST_HOME='1'
const common={width:1120,height:760},compact={width:800,height:550}
const label='出行资料',file='行程安排.txt',sample='周六上午九点，在车站东门集合。'
const root=fs.mkdtempSync(path.join(__dirname,'stage-home-ui-'))
const folder=path.join(root,label)
const shots=process.env.LANPAD_HOME_SCREENSHOTS==='1'&&path.resolve(__dirname,'../../../qa-rc5-ui')
const failures=new Set(),secrets=new Set()
const wait=(page,selector)=>page.locator(selector).first().waitFor()
const gone=(page,selector)=>page.locator(selector).first().waitFor({state:'hidden'})
const click=(page,selector)=>page.locator(selector).click()
const button=(page,name)=>page.getByRole('button',{name,exact:true})
const hasSecret=text=>/LPH1(?:\||%7c)/i.test(text)||[...secrets].some(s=>text.includes(s))

async function desktop(browser,app,name){
 const page=await browser.newPage({viewport:common,locale:'zh-CN',serviceWorkers:'block'})
 page.setDefaultTimeout(9000)
 const origin=new URL(app.url).origin
 page.on('pageerror',()=>failures.add('浏览器脚本异常'))
 page.on('console',msg=>{if(hasSecret(msg.text()))failures.add('控制台包含远程邀请')})
 page.on('websocket',ws=>{
  if(new URL(ws.url()).origin!==origin.replace('http:','ws:')||hasSecret(ws.url()))failures.add('非预期的连接地址')
 })
 page.on('request',req=>{
  if(hasSecret(req.url())||hasSecret(req.postData()||''))failures.add('邀请出现在地址或正文')
  const header=req.headers()['x-home-invite']
  if(header&&(!req.url().startsWith(origin+'/home-access?op=connect&')||req.method()!=='POST'||
      !secrets.has(header.split('|')[3])))failures.add('邀请未通过专用接口发送')
 })
 await page.route('**/*',route=>{
  const u=new URL(route.request().url())
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return route.continue()
  failures.add('浏览器请求离开了本机测试服务')
  return route.abort()
 })
 await page.addInitScript(()=>{
  let copied=''
  Object.defineProperty(navigator,'clipboard',{value:{
   writeText:async text=>{copied=text},
   readText:async()=>{throw Error('禁止读取剪贴板')}
  }})
  window.takeCopy=()=>{const text=copied;copied='';return text}
 })
 await page.goto(app.url)
 await click(page,'#setup')
 await click(page,'.aliasBox summary')
 await page.locator('#nearbyAlias').fill(name)
 await click(page,'button[title="保存显示名称"]')
 await page.locator('#localIdentity').filter({hasText:name}).waitFor()
 await click(page,'#security .secbar button')
 await gone(page,'#toast')
 return page
}

async function clean(page){
 const text=await page.evaluate(()=>JSON.stringify([location.href,localStorage,sessionStorage,
  document.body.innerText,performance.getEntriesByType('resource').map(r=>r.name)]))
 assert(!hasSecret(text),'邀请出现在浏览器存储、地址或可见文本')
 assert(await page.evaluate(()=>!JSON.parse(sessionStorage.peers||'[]').length&&
   !/\/peer\//.test(sessionStorage.lanJobs||'')),'远程会话被写入恢复记录')
 assert.deepEqual([...failures],[])
}

async function capture(page,name,selector){
 if(!shots)return
 await clean(page)
 // Never take a screenshot of an invitation, even behind another dialog.
 assert(!await page.locator('canvas:visible,.livepin:visible').count())
 assert(await page.locator('input[type=password]').evaluateAll(fields=>fields.every(el=>!el.value)))
 fs.mkdirSync(shots,{recursive:true})
 await page.mouse.move(1,1)
 const target=selector?page.locator(selector):page
 // The real path is checked by the test. Exclude the runner's user name
 // and random staging directory from the cropped dialog illustrations.
 const style='dialog::backdrop{background:#e6efed}'+
  '.homeApproval .readOffer strong,.homeHost .homePath{font-size:0}'+
  '.homeApproval .readOffer strong::after{content:"… / '+label+'";font-size:16px}'+
  '.homeHost .homePath::after{content:"只读共享 · … / '+label+'";font-size:13px}'
 await target.screenshot({path:path.join(shots,'home-'+name+'.png'),animations:'disabled',style})
}

async function fits(page,selector){
 const ok=await page.locator(selector).evaluate(el=>{
  const r=el.getBoundingClientRect()
  return el.scrollWidth<=el.clientWidth+1&&r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1
 })
 assert(ok,'组件越出视口或横向溢出 '+selector)
}

async function summary(page){
 return page.evaluate(async()=>{
  const response=await fetch('/home-access?op=state',{method:'POST',headers:{'X-Admin':sessionStorage.admin,'X-LanPad':'1'}})
  const {active,saved,trusted,until}=await response.json()
  return {online:active.length,saved:saved.length,trust:trusted.length,invited:!!until,expires:(trusted[0]||saved[0])?.expires||0}
 })
}

async function issue(owner){
 await click(owner,'#homeInvite')
 await wait(owner,'#homeQR')
 assert(await owner.locator('#homeQR').evaluate(el=>el.width>=180&&el.width===el.height))
 await fits(owner,'#modal')
 await fits(owner,'#homeQR')
 await click(owner,'#homeCopy')
 const code=await owner.evaluate(()=>window.takeCopy())
 assert(/^LPH1\|127\.0\.0\.1:17752\|[A-F0-9]{64}\|[a-f0-9]{48}$/.test(code),'未复制有效测试邀请')
 secrets.add(code.split('|')[3])
 const mark=code.split('|')[2].slice(0,12).match(/.{4}/g).join(' ')
 assert((await owner.locator('.homeMark').innerText()).includes(mark))
 await fits(owner,'.homeMark')
 await clean(owner)
 return code
}

async function send(visitor,code,remember){
 const field=visitor.locator('#homeTicket')
 assert.equal(await field.getAttribute('type'),'password')
 assert(!await visitor.locator('#homeRemember').isChecked())
 if(!await field.inputValue())await field.fill(code)
 await visitor.locator('#homeHint').filter({hasText:'127.0.0.1:17752'}).waitFor()
 const mark=code.split('|')[2].slice(0,12).match(/.{4}/g).join(' ')
 assert((await visitor.locator('#homeHint').innerText()).includes(mark))
 if(remember)await visitor.locator('#homeRemember').check()
 await clean(visitor)
 await click(visitor,'#homeConnect')
 assert(!await field.inputValue())
}

async function request(owner,visitor,remember){
 const code=await issue(owner)
 await send(visitor,code,remember)
 await wait(owner,'.homeApproval[open]')
 await gone(owner,'#homeQR')
 await visitor.locator('.homeWait').filter({hasText:'外出笔记本'}).waitFor()
 assert.equal(await visitor.locator('#close').innerText(),'取消连接')
 assert.equal(await owner.locator('.homeApproval .requestDevice strong').innerText(),'外出笔记本')
 assert(await owner.locator('.homeApproval .readOffer strong').evaluate((el,path)=>el.textContent===path,fs.realpathSync(folder)))
 assert.equal(await owner.locator('#homeTrust').isVisible(),remember)
 if(remember)assert(!await owner.locator('#homeTrust').isChecked())
 assert.equal(await owner.locator('#allowDevice').innerText(),'允许本次访问')
 assert.equal(await owner.locator('.homeApproval select,.homeApproval .allowDocs').count(),0)
 assert.equal((await summary(owner)).online,0)
 await fits(owner,'.homeApproval')
 await fits(owner,'#allowDevice')
 await clean(visitor)
}

async function connected(visitor){
 await visitor.locator('#list .name').filter({hasText:file}).waitFor()
 await visitor.locator('#state').filter({hasText:'已连接'}).waitFor()
 assert.equal(await visitor.locator('#count').innerText(),'远程访问')
 await wait(visitor,'#remoteAccess')
 assert.equal(await visitor.locator('#accessBadge').innerText(),'只读')
 assert.equal(await visitor.locator('#folderName').innerText(),label)
 assert.equal(await visitor.locator('#mkdir:visible,#upload:visible,#drop:visible,#list [title="重命名"],#list [title="移到回收目录"]').count(),0)
 for(const id of ['new','note'])assert(await visitor.locator('#'+id).isDisabled())
 assert(!await visitor.locator('#roots [title="设置我共享给对方的目录"]').count())
 await fits(visitor,'#remoteAccess')
 await clean(visitor)
}

async function trust(owner,visitor){
 await request(owner,visitor,true)
 const before=Date.now()
 await owner.locator('#homeTrust').check()
 assert.equal(await owner.locator('#allowDevice').innerText(),'允许并信任 30 天')
 await click(owner,'#allowDevice')
 await connected(visitor)
 await button(owner,'撤销信任').waitFor()
 assert((await owner.locator('.homeHost').innerText()).includes('首次授权地址 127.0.0.1'))
 const a=await summary(owner),b=await summary(visitor)
 assert.equal(a.trust,1);assert.equal(b.saved,1)
 assert.equal(b.expires,a.expires)
 assert(a.expires>=before+30*86400000-1000&&a.expires<=Date.now()+30*86400000+1000)
}

async function check(browser,a,b){
 const [owner,visitor]=await Promise.all([desktop(browser,a,'家里电脑'),desktop(browser,b,'外出笔记本')])
 const left='#roots [title^="断开连接"]'
 await capture(owner,'welcome')
 await owner.setViewportSize(compact)
 await fits(owner,'#entry')
 await fits(owner,'#homeAccess')
 await capture(owner,'welcome-compact')
 await click(owner,'#homeAccess')
 await click(owner,'#homeHost')
 await fits(owner,'#modal')
 await fits(owner,'#homeEnable')
 assert(await owner.locator('#homeEnable').isDisabled())
 assert.equal(await owner.locator('#homeNetwork').inputValue(),'127.0.0.1')
 await capture(owner,'setup','#modal')
 await click(owner,'#homeFolder')
 await owner.locator('.homeHost .homeRow').filter({hasText:label}).waitFor()
 await owner.locator('#homeNetwork').selectOption('')
 assert(await owner.locator('#homeEnable').isDisabled())
 await owner.locator('#homeNetwork').selectOption('127.0.0.1')
 await click(owner,'#homeEnable')
 await wait(owner,'#homeInvite')
 await owner.locator('#homeAccess[data-status="已开启"]').waitFor()
 await capture(owner,'enabled','#modal')
 await click(visitor,'#setup')
 await click(visitor,'button[title="管理远程访问"]')
 await wait(visitor,'#homeTicket')
 await capture(visitor,'guest','#modal')
 await click(visitor,'.homeHelp summary')
 await click(visitor,'#homeDownload')
 assert.equal(await visitor.evaluate(()=>window.takeCopy()),'https://tailscale.com/download')
 await click(visitor,'.homeHelp summary')
 await visitor.setViewportSize(compact)
 await fits(visitor,'#modal')
 await fits(visitor,'#close')
 assert(await visitor.locator('#homeConnect').isDisabled())
 await visitor.locator('#homeTicket').fill('LP53|invalid')
 assert(await visitor.locator('#homeConnect').isDisabled())
 await visitor.locator('#homeHint').filter({hasText:'局域网'}).waitFor()
 await click(visitor,'#close')
 console.log('通过  首页、设置、选择文件夹与地址、空白表单、局域网码提示')

 const cancelled=await issue(owner)
 await click(owner,'#close')
 await gone(owner,'#homeQR')
 await click(owner,'#homeAccess')
 await wait(owner,'#homeCancel')
 assert(!await owner.locator('#homeQR').count())
 await click(owner,'#homeCancel')
 await wait(owner,'#homeInvite')
 assert(!(await summary(owner)).invited)
 // An accidental paste into the LAN address field must be masked and handed
 // off for review. Nothing goes to the remote service before explicit submit.
 await click(visitor,'#join')
 await click(visitor,'.byCode > summary')
 await click(visitor,'.byAddress summary')
 await visitor.locator('#addr').fill(cancelled)
 assert(!await visitor.locator('#addr').inputValue())
 assert.equal(await visitor.locator('#code').getAttribute('type'),'password')
 await button(visitor,'前往远程访问').click()
 await wait(visitor,'#homeTicket')
 assert(await visitor.locator('#homeTicket').inputValue()===cancelled)
 await send(visitor,cancelled,false)
 await visitor.locator('.homeFeedback').filter({hasText:'已失效'}).waitFor()
 assert(!await owner.locator('.homeApproval').isVisible())

 await request(owner,visitor,true)
 await owner.keyboard.press('Escape')
 await click(owner,'.homeAccess .resumeApproval')
 await wait(owner,'.homeApproval[open]')
 await click(visitor,'#close')
 await gone(owner,'.homeApproval')
 await click(visitor,'#homeAccess')
 await request(owner,visitor,true)
 await button(owner,'拒绝').click()
 await visitor.locator('.homeFeedback').filter({hasText:'拒绝'}).waitFor()
 assert.equal((await summary(owner)).trust,0)
 assert.equal((await summary(visitor)).saved,0)
 console.log('通过  撤销、误粘贴转交、双端标识、取消申请、暂缓及拒绝')

 await request(owner,visitor,false)
 await click(owner,'#allowDevice')
 await connected(visitor)
 await button(owner,'断开').waitFor()
 assert.equal((await summary(visitor)).saved,0)
 await owner.locator('#homeAccess[data-status="1 台"]').waitFor()
 await gone(visitor,'#toast')
 await capture(visitor,'connected-compact')
 await visitor.setViewportSize(common)
 await capture(visitor,'connected')
 await visitor.locator('#list .name').filter({hasText:'车票'}).click()
 await visitor.locator('#list .name').filter({hasText:'返程.txt'}).waitFor()
 await click(visitor,'#trail [title="根目录"]')
 await visitor.locator('#list .name').filter({hasText:file}).click()
 await visitor.locator('#screen').getByText(sample,{exact:false}).first().waitFor()
 const download=visitor.waitForEvent('download')
 await click(visitor,'#saveFile')
 const received=await download
 assert.equal(received.suggestedFilename(),file)
 assert.equal(fs.readFileSync(await received.path(),'utf8'),sample)
 await button(owner,'断开').click()
 await gone(visitor,left)
 await gone(visitor,'#viewer')
 await gone(visitor,'#list .name')
 await clean(visitor)
 console.log('通过  单次访问、禁用写入和协作、子目录、预览、下载字节、主人断开')

 await click(visitor,'#remoteAccess')
 await request(owner,visitor,true)
 await capture(owner,'approval-compact','.homeApproval')
 await owner.setViewportSize(common)
 await capture(owner,'approval','.homeApproval')
 await click(owner,'#allowDevice')
 await connected(visitor)
 assert.equal((await summary(owner)).trust,0)
 assert.equal((await summary(visitor)).saved,0)
 await click(visitor,left)
 await button(owner,'断开').waitFor({state:'hidden'})
 console.log('通过  访客申请 30 天、主人只批准本次、双方不保存')

 await click(visitor,'#remoteAccess')
 await trust(owner,visitor)
 await capture(owner,'manage','#modal')
 await visitor.reload()
 await wait(visitor,'#homeAccess')
 await button(owner,'断开').waitFor({state:'hidden'})
 assert.equal((await summary(owner)).trust,1)
 await click(visitor,'#homeAccess')
 await wait(visitor,'.homeSaved .homeRow')
 await capture(visitor,'saved','#modal')
 await visitor.locator('.homeSaved .primary').click()
 await connected(visitor)
 assert(!await owner.locator('.homeApproval').isVisible())
 await button(owner,'断开').waitFor()
 owner.once('dialog',d=>d.accept())
 await button(owner,'撤销信任').click()
 await gone(visitor,left)
 assert.equal((await summary(owner)).trust,0)
 await click(visitor,'#remoteAccess')
 await click(visitor,'.homeSaved .primary')
 await visitor.locator('.homeFeedback').filter({hasText:'已失效'}).waitFor()
 visitor.once('dialog',d=>d.accept())
 await button(visitor,'忘记').click()
 await gone(visitor,'.homeSaved .homeRow')
 console.log('通过  双方勾选、30 天、刷新断开、免确认重连、撤销后立即退出且重连失败')

 await trust(owner,visitor)
 await click(visitor,'#remoteAccess')
 visitor.once('dialog',d=>d.accept())
 await button(visitor,'忘记').click()
 await visitor.locator('.homeFeedback').filter({hasText:'已忘记'}).waitFor()
 await gone(visitor,left)
 await button(owner,'撤销信任').waitFor({state:'hidden'})
 const state=await summary(owner)
 assert.equal(state.trust+state.online+(await summary(visitor)).saved,0)
 owner.once('dialog',d=>d.accept())
 await click(owner,'#homeDisable')
 await wait(owner,'#homeEnable')
 await clean(visitor);await clean(owner)
 assert.equal(fs.readFileSync(path.join(folder,file),'utf8'),sample)
 console.log('通过  访客忘记时双端移除、关闭共享、地址与浏览器存储检查')
}

async function main(){
 let a,b,browser
 try{
  fs.mkdirSync(folder);fs.mkdirSync(path.join(folder,'车票'))
  fs.writeFileSync(path.join(folder,file),sample)
  fs.writeFileSync(path.join(folder,'车票','返程.txt'),'周日下午五点')
  fs.writeFileSync(path.join(folder,'行李清单.md'),'# 随身物品\n\n- 水杯\n- 充电器\n')
  fs.writeFileSync(path.join(folder,'交通预算.csv'),'项目,预算\n火车,180\n公交,10\n')
  a=await host('empty',false,[folder])
  b=await host('empty')
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server','--disable-background-networking',
   '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  await check(browser,a,b)
 }finally{
  await browser?.close()
  await Promise.all([b?.dispose(),a?.dispose()])
  if(path.dirname(root)===__dirname&&/^stage-home-ui-[a-zA-Z0-9]+$/.test(path.basename(root))&&fs.realpathSync(root)===root)
   fs.rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:100})
 }
}
main().catch(err=>{
 // Failure diagnostics must not log clipboard values, launch URLs, or the
 // Playwright call log for a password field. There is no error screenshot.
 const where=String(err.stack).match(/home-ui\.cjs:\d+:\d+/)?.[0]||'启动'
 const message=String(err.message).split('\n')[0].replace(/https?:\/\/\S+|[a-f0-9]{24,}/gi,'[已隐藏]')
 console.error(where,hasSecret(message)?'邀请检查失败':message)
 process.exitCode=1
})
