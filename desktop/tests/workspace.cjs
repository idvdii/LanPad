'use strict'
// Two fresh desktop profiles. Never put QR codes, pairing credentials or
// machine names in the screenshots included with the documentation.
const {chromium}=require('playwright')
const {host}=require('./harness.cjs')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const scratch=fs.mkdtempSync(path.join(__dirname,'stage-workspace-'))
const share=path.join(scratch,'项目资料')
const errors=[]
const screen={width:1280,height:820}
const shown=async(pg,selector,visible=true)=>pg.locator(selector).first().waitFor({state:visible?'visible':'hidden'})
async function client(browser,h,viewport){
 const pg=await browser.newPage({viewport})
 pg.setDefaultTimeout(13000)
 pg.on('pageerror',e=>errors.push(e.message))
 await pg.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(u.hostname==='127.0.0.1'||['data:','blob:','chrome-extension:','chrome:'].includes(u.protocol))return r.continue()
  errors.push('Unexpected external request');return r.abort()
 })
 await pg.goto(h.url)
 return pg
}
async function run(){
 let browser,a,b
 try{
  fs.mkdirSync(share)
  for(const name of ['01 会议记录','02 设计方案','03 培训材料'])fs.mkdirSync(path.join(share,name))
  for(const name of ['归档.pdf','工作周报.docx','项目进度.xlsx','演示文稿.pptx','会议纪要.md','电影片段.mp4','宽幅图片.png','联系表.csv','说明.txt']){
   fs.copyFileSync(path.join(__dirname,'samples',name),path.join(share,name))
  }
  a=await host(share)
  b=await host('empty')
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
  const admin=await client(browser,a,screen),visitor=await client(browser,b,{width:850,height:600})
  await shown(admin,'#list .name')
  await shown(visitor,'#join')
  const ticket=await admin.evaluate(async()=>{
   const info=await (await fetch('/info',{headers:{'X-Admin':sessionStorage.admin}})).json()
   if(!info.host||info.urls.length!==1||!info.urls[0].startsWith('127.0.0.1:'))throw Error('Expected own loopback service')
   return ['LP53',info.urls[0],info.fingerprint,info.pin].join('|')
  })
  await admin.waitForFunction(()=>document.getElementById('state').textContent==='已同步')
  // Let Chrome paint the background tab and sample thumbnails before capture.
  await admin.bringToFront()
  await admin.waitForFunction(()=>Array.from(document.querySelectorAll('#list img')).every(img=>img.complete))
  await admin.evaluate(async()=>{
   await document.fonts.ready
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
  })
  await admin.screenshot({path:path.join(__dirname,'workspace.png'),animations:'disabled'})
  await admin.locator('#share').click()
  await shown(admin,'#pairQR')
  assert(await admin.locator('#pairQR').evaluate(node=>node.width>120&&node.height>120))
  await admin.setViewportSize({width:830,height:550})
  await admin.locator('.manualInfo summary').click()
  await shown(admin,'.manualInfo .livepin')
  assert(await admin.locator('#modal').evaluate(d=>d.scrollWidth<=d.clientWidth+1))
  await admin.locator('#close').click()
  await admin.setViewportSize(screen)
  console.log('PASS host connection options, QR, manual address and compact layout')

  async function ask(){
   await visitor.locator('#join').click()
   await visitor.locator('.byCode>summary').click()
   await visitor.locator('#code').fill(ticket)
   await visitor.locator('.connectForm button.primary').click()
   await shown(admin,'.approval')
   assert.equal(await admin.locator('.approval select').inputValue(),'-')
   assert.equal(await admin.locator('.approval .allowDocs').isChecked(),false)
  }
  await ask()
  await visitor.locator('#close').click()
  await shown(admin,'.approval',false)
  assert.equal(await admin.evaluate(async()=>(await (await fetch('/security',{headers:{'X-Admin':sessionStorage.admin}})).json()).pending.length),0)
  console.log('PASS closing a pending request withdraws the prompt on the other desktop')
  await ask()
  assert.equal(await admin.locator('.approval .primary').innerText(),'允许只读')
  await admin.locator('.approval .primary').click()
  await shown(visitor,'#list .name')
  assert(await visitor.locator('#new').isDisabled())
  assert(!await visitor.locator('#upload').isVisible())
  assert.equal(await visitor.locator('#list .name').count(),12)
  console.log('PASS visitor can browse a read-only share without document access')
  const panel=admin.locator('#security')
  const edit=async()=>{
   if(!await panel.isVisible())await admin.locator('#prefs').click()
   await panel.locator('button[title="管理授权"]').filter({hasText:'限时码'}).first().click()
   await shown(admin,'#security .allowDocs')
  }
  async function change(mode,docs){
   await edit()
   await panel.locator('select[data-fid]').selectOption(mode)
   await panel.locator('.allowDocs').setChecked(docs)
   await panel.getByRole('button',{name:'保存权限'}).click()
   await shown(admin,'#security .allowDocs',false)
  }
  await change('w',false)
  await shown(visitor,'#upload')
  // Switching document access must not silently invalidate an unchanged
  // writable folder. Exercise a paused task during a live grant.
  const sample='来访者上传.txt',contents=Buffer.from('文件与文档授权分别处理')
  async function paused(name){
   const job=visitor.locator('.job').filter({hasText:name}).first()
   const hold='**/chunks?op=append*'
   let release
   const blocked=new Promise(resolve=>{release=resolve})
   await visitor.route(hold,async route=>{
    await blocked
    await route.abort().catch(()=>{})
   })
   try{
    const append=visitor.waitForRequest(r=>r.url().includes('/chunks?op=append'))
    await visitor.locator('#pick').setInputFiles({name,mimeType:'text/plain',buffer:contents})
    await append
    if(!await job.isVisible())await visitor.locator('button[title="传输管理"]:visible').first().click()
    await job.locator('button[title="暂停"]').click()
   }finally{release();await visitor.unroute(hold)}
   await job.locator('button[title="继续"]').waitFor()
   return job
  }
  const transfer=await paused(sample)
  await change('w',true)
  await shown(visitor,'#upload')
  await shown(visitor,'#docs button')
  await transfer.locator('button[title="继续"]').click()
  await transfer.getByText('已完成',{exact:true}).waitFor()
  assert.deepEqual(fs.readFileSync(path.join(share,sample)),contents)
  console.log('PASS a paused upload can resume after a document-only permission change')
  const withdrawn=await paused('被撤回的任务.txt')
  await visitor.locator('button[title="收起"]:visible').first().click()
  assert(!await visitor.locator('#new').isDisabled())
  await visitor.locator('#docs button').first().click()
  await visitor.locator('#title').fill('双端会议记录')
  await panel.locator('.secbar button').click()
  await admin.locator('#docs button').filter({hasText:'双端会议记录'}).waitFor()
  await visitor.waitForFunction(()=>document.getElementById('state').textContent==='已同步')
  await change('r',false)
  await shown(visitor,'#list .name')
  assert(!await visitor.locator('#upload').isVisible())
  assert.equal(await visitor.locator('#docs button').count(),0)
  assert.equal(await visitor.locator('#title').inputValue(),'')
  assert(await visitor.locator('#new').isDisabled())
  await visitor.locator('button[title="传输管理"]:visible').first().click()
  await withdrawn.getByText('已取消',{exact:true}).waitFor()
  assert(!fs.existsSync(path.join(share,'被撤回的任务.txt')))
  await visitor.locator('button[title="收起"]:visible').first().click()
  console.log('PASS permission upgrade, title convergence, live downgrade, stale editor removed')
  await edit()
  await panel.getByText('立即断开',{exact:true}).click()
  await shown(visitor,'#list .name',false)
  await shown(visitor,'#roots [title^="断开连接"]',false)
  assert.equal(await visitor.locator('#list .name').count(),0)
  assert.equal(await visitor.evaluate(()=>JSON.parse(sessionStorage.peers).length),0)
  await visitor.evaluate(()=>{sessionStorage.peers='{';sessionStorage.lanJobs='{'})
  await visitor.reload()
  await shown(visitor,'#join')
  console.log('PASS broken device metadata does not prevent a new connection')
  assert.deepEqual(errors,[])
  console.log('PASS revocation clears remote files and the saved peer, no external traffic')
 }finally{
  await browser?.close()
  await Promise.all([a?.dispose(),b?.dispose()])
  if(path.dirname(scratch)===__dirname&&path.basename(scratch).startsWith('stage-workspace-'))fs.rmSync(scratch,{recursive:true,force:true,maxRetries:4})
 }
}
run().catch(error=>{console.error(error);process.exitCode=1})
