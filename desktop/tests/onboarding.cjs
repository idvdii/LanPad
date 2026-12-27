'use strict'
// Join tests supply a discovery list and intercept clipboard writes. The full
// code, TLS connection, decisions and grants are real. Adapter changes at the
// end use a separate page with simulated info responses only.
const {chromium}=require('playwright')
const {host}=require('./harness.cjs')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const scratch=fs.mkdtempSync(path.join(__dirname,'stage-onboarding-'))
const folders=['项目资料','交付文件'].map(name=>path.join(scratch,name))
const format=fp=>fp.slice(0,12).match(/.{4}/g).join(' ')
const visible=(pg,s)=>pg.locator(s).first().waitFor()
const gone=(pg,s)=>pg.locator(s).first().waitFor({state:'hidden'})
async function request(pg,action,options){
 return pg.evaluate(async({action,options})=>{
  const response=await fetch('/'+action+'?'+new URLSearchParams(options),{
   method:options?'POST':'GET',headers:{'X-Admin':sessionStorage.admin,'X-LanPad':'1'}
  })
  if(!response.ok)throw Error('Unexpected response for '+action)
  return response.json()
 },{action,options})
}
async function adapterChanges(browser,h,errors){
 const pg=await browser.newPage({viewport:{width:810,height:550}})
 pg.setDefaultTimeout(11000)
 pg.on('pageerror',e=>errors.push(e.name))
 let urls=[],approval=false,visibleLAN=false
 await pg.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>window.saved=s}}))
 await pg.route('**/*',async route=>{
  const url=new URL(route.request().url())
  if(url.hostname!=='127.0.0.1')return route.abort()
  if(!['/info','/security'].includes(url.pathname))return route.continue()
  const response=await route.fetch(),json=await response.json()
  json.urls=urls
  if(json.config){
   json.config.approval=approval;json.visible=visibleLAN
  }else json.approval=approval
  await route.fulfill({response,json})
 })
 await pg.goto(h.url)
 await pg.locator('#share').click()
 await pg.getByText('还没有可用的局域网地址').waitFor()
 assert(!await pg.locator('#pairQR').isVisible())
 urls=['192.0.2.17:17652','192.0.2.18:17652']
 await visible(pg,'#pairQR')
 const picker=pg.locator('.pairAddress select')
 assert.equal(await picker.locator('option').count(),2)
 const old=await pg.locator('#pairQR').evaluate(n=>n.toDataURL())
 await picker.selectOption(urls[1])
 assert(await pg.locator('#pairQR').evaluate((n,old)=>n.toDataURL()!==old,old))
 await pg.locator('.connectionStage').getByText('已关闭人工审批').waitFor()
 await pg.getByRole('button',{name:'另一台电脑',exact:true}).click()
 await pg.locator('#copyDirect').click()
 await pg.waitForFunction(addr=>window.saved?.split('|')[1]===addr,urls[1])
 await pg.locator('.pinAlternative summary').click()
 await pg.locator('.pinAlternative').getByText(/本机已关闭局域网发现/).waitFor()
 urls=[urls[0]];approval=true;visibleLAN=true
 await pg.locator('.computerStage').getByText('回到这台电脑确认').waitFor()
 assert(!await picker.isVisible())
 assert(!await pg.locator('#pairQR').isVisible())
 await pg.locator('.pcFallback>summary').click()
 await pg.locator('#copyDirect').click()
 await pg.waitForFunction(addr=>window.saved?.split('|')[1]===addr,urls[0])
 await pg.close()
 console.log('PASS offline recovery, selected NIC for QR and direct code, visibility and approval changes, PC tab retained')
}
async function run(){
 let browser,a,b,nearby=[]
 const errors=[]
 async function client(h,visitor=false){
  const pg=await browser.newPage({viewport:{width:870,height:565}})
  pg.setDefaultTimeout(12000)
  pg.on('pageerror',e=>errors.push(e.name))
  await pg.route('**/*',r=>{
   const u=new URL(r.request().url())
   if(u.hostname==='127.0.0.1'){
    if(visitor&&u.pathname==='/discover')return r.fulfill({json:nearby})
    return r.continue()
   }
   if(['data:','blob:','chrome-extension:','chrome:'].includes(u.protocol))return r.continue()
   errors.push('Unexpected network access');return r.abort()
  })
  await pg.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{
   writeText:async s=>window.saved=s,readText:async()=>{throw Error('No ambient clipboard access')}
  }}))
  // Prove that approval does not depend on the normal 1.8 s fallback.
  if(!visitor)await pg.addInitScript(()=>{
   const original=window.setInterval
   window.setInterval=(fn,ms,...args)=>ms===1800?0:original(fn,ms,...args)
  })
  await pg.goto(h.url)
  return pg
 }
 try{
  for(const f of folders){fs.mkdirSync(f);fs.writeFileSync(path.join(f,path.basename(f)+'.txt'),'OK')}
  a=await host('empty',false,folders)
  b=await host('empty')
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
  const admin=await client(a),visitor=await client(b,true)
  await admin.locator('#create').click()
  await visible(admin,'#pairQR')
  const info=await request(admin,'info')
  const mark=format(info.fingerprint),id=info.folders[0].id
  assert.equal(await admin.locator('.deviceMark strong').textContent(),mark)
  assert(await admin.locator('#pairQR').evaluate(n=>{
   const q=n.getBoundingClientRect(),m=n.closest('dialog').getBoundingClientRect()
   return q.top>=m.top&&q.bottom<=m.bottom&&Math.abs(q.width-q.height)<1&&q.width>=180
  }))
  assert(!await admin.locator('#copyDirect').isVisible())
  await admin.getByRole('button',{name:'另一台电脑',exact:true}).click()
  await gone(admin,'#pairQR')
  await admin.locator('.pcFallback>summary').click()
  await admin.locator('#copyDirect').click()
  await admin.waitForFunction(()=>!!window.saved)
  const ticket=await admin.evaluate(()=>window.saved)
  assert(ticket===['LP53',info.urls[0],info.fingerprint,info.pin].join('|'),'Incorrect direct code')
  console.log('PASS first folder opens scannable panel and shows the same mark as the computer tab')
  const real={type:'Windows',addr:info.urls[0],fp:info.fingerprint,ready:true}
  const other={...real,fp:'0'.repeat(64),type:'Mac'}
  nearby=[real,other]
  await visitor.locator('#join').click()
  await visitor.locator('.byCode>summary').click()
  const code=visitor.locator('#code'),send=visitor.locator('.connectForm .primary')
  await visitor.waitForFunction(()=>document.activeElement===document.getElementById('code'))
  assert.equal(await visitor.locator('.offer').count(),0)
  assert(!await visitor.locator('#crossBox').evaluate(n=>n.open))
  await code.fill(ticket)
  await visitor.locator('.nearDevice').filter({hasText:'Mac'}).click()
  assert(await code.inputValue()===ticket,'Selection erased pasted code')
  await send.click()
  assert.match(await visitor.locator('#problem').innerText(),/不符/)
  assert.equal((await request(admin,'security')).pending.length,0)
  await visitor.locator('.deselect').click()
  await code.fill('LP53|bad')
  await send.click()
  assert.match(await visitor.locator('#problem').innerText(),/不完整/)
  await code.fill('LP54|example')
  await send.click()
  assert.equal(await visitor.locator('#crossInput').inputValue(),'LP54|example')
  await visitor.locator('#crossBox summary').click()
  await code.fill(info.pin)
  assert((await visitor.locator('#targetHint').innerText()).includes(mark))
  await visitor.locator('.nearDevice').filter({hasText:'Windows'}).click()
  nearby=[]
  await visitor.locator('#modal .nearTop button').click()
  await gone(visitor,'.nearDevice')
  await visitor.locator('#modal .nearTop button').click()
  await visitor.getByText(/所选电脑已离线/).waitFor()
  assert(await code.inputValue()===info.pin,'Transient discovery loss erased typed code')
  nearby=[real]
  await visitor.locator('#modal .nearTop button').click()
  await visible(visitor,'.nearDevice')
  await visitor.locator('.byAddress summary').click()
  await visible(visitor,'#addr')
  await visitor.locator('#addr').fill('https://'+real.addr+'#'+real.fp)
  await send.click()
  await visible(admin,'.approval')
  assert.equal(await visitor.locator('#close').innerText(),'取消连接')
  assert(await admin.locator('#approvalTitle').evaluate(n=>n===document.activeElement))
  await admin.keyboard.press('Enter')
  assert.equal((await request(admin,'security')).pending.length,1)
  await admin.keyboard.press('Escape')
  await gone(admin,'.approval')
  await admin.locator('.resumeApproval').click()
  await visible(admin,'.approval')
  assert.match(await admin.locator('.approvalExpiry').textContent(),/秒后失效/)
  const requester=(await request(visitor,'info')).device
  assert(requester&&(await visitor.locator('#problem').textContent()).includes(requester))
  assert.equal(await admin.locator('.requestDevice strong').textContent(),requester)
  await admin.locator('.decisionBar button').first().click()
  await visitor.getByText(/拒绝|超时/).first().waitFor()
  assert(!await code.isDisabled())
  console.log('PASS paste, mismatched device, discovery loss, full PIN match, manual address, rejection and retry')
  const ask=async()=>{
   if(!await code.isVisible()){
    await visitor.locator('#pair').click()
    await visitor.locator('.byCode>summary').click()
   }
   await code.fill(ticket)
   assert(!await visitor.locator('#addr').isVisible())
   await send.click()
   await visible(admin,'.approval')
  }
  const allow=admin.locator('#allowDevice')
  await ask()
  const advanced=admin.locator('.reviewOptions summary')
  await advanced.click()
  assert(await allow.isDisabled())
  assert.equal(await allow.textContent(),'确认授权')
  await admin.locator('.approval select').selectOption('w')
  await admin.locator('.approval .allowDocs').check()
  await advanced.click()
  await allow.filter({hasText:'允许只读'}).waitFor()
  await allow.click()
  await visible(visitor,'#list .name')
  await gone(admin,'#modal')
  const current=async()=> (await request(admin,'security')).users.find(x=>x.method==='auto')
  const first=await current()
  assert.equal(first.rights[id],'r')
  assert.equal(first.docs,false)
  assert(!await visitor.locator('#upload').isVisible())
  assert.notEqual((await request(admin,'security')).defaults[id],'r')
  console.log('PASS one-click read-only ignores collapsed draft permissions and leaves future grants unchanged')
  async function revoke(){
   await request(admin,'security',{op:'revoke',id:(await current()).id})
   await gone(visitor,'#roots [title^="断开连接"]')
  }
  await revoke()
  await ask()
  await advanced.click()
  await admin.locator('.connectOnly').click()
  await visitor.getByText('已连接，等待对方开放文件夹').waitFor()
  const waiting=await current()
  assert.equal(waiting.rights[id],'-')
  await request(admin,'security',{op:'grant',id:waiting.id,rights:'{}',docs:1})
  await visible(visitor,'#note.active')
  await revoke()
  console.log('PASS explicit connect-only, waiting guidance and automatic transition to docs-only')
  await ask()
  assert.equal(await allow.innerText(),'允许只读')
  // A different owner window adds another root while review is in progress.
  await request(admin,'create',{old:''})
  await admin.locator('.reviewChange').waitFor()
  await admin.locator('#roots').getByText('交付文件',{exact:true}).waitFor()
  assert.equal(await advanced.count(),0)
  assert(await allow.isDisabled())
  const controls=admin.locator('.approval select')
  assert.equal(await controls.count(),2)
  await controls.nth(1).selectOption('w')
  assert(!await allow.isDisabled())
  await allow.click()
  await visible(visitor,'#upload')
  await visitor.locator('#list .name').filter({hasText:'交付文件.txt'}).waitFor()
  assert.equal(await visitor.locator('#list .name').count(),1)
  assert.equal((await current()).rights[id],'-')
  assert.equal((await current()).docs,false)
  await revoke()
  await request(admin,'security',{op:'default',id,value:'r'})
  await ask()
  assert.equal(await controls.first().inputValue(),'r')
  assert(!await allow.isDisabled())
  await allow.click()
  await visitor.locator('#list .name').filter({hasText:'项目资料.txt'}).waitFor()
  assert.equal(await visitor.locator('#list .name').count(),1)
  console.log('PASS multiple roots require explicit scope, writable selection and configured defaults survive')

  await revoke()
  await request(admin,'codes',{op:'auto',enabled:0,ttl:15})
  await admin.locator('#share').click()
  await admin.getByText('限时码已关闭',{exact:true}).first().waitFor()
  assert.equal(await admin.locator('#pairQR').count(),0)
  assert.equal(await admin.locator('#copyDirect').count(),0)
  await admin.locator('.shareGuide button.primary').click()
  await visible(admin,'#autoEnabled')
  await admin.locator('#autoEnabled').check()
  await visible(admin,'#security .livepin')
  await admin.locator('#security .secbar button').click()
  await admin.locator('#share').click()
  await visible(admin,'#pairQR')
  await admin.getByRole('button',{name:'另一台电脑',exact:true}).click()
  await admin.locator('.pcFallback>summary').click()
  await admin.locator('#copyDirect').click()
  await admin.locator('#copyDirect').filter({hasText:'已复制'}).waitFor()
  assert(await admin.evaluate(old=>window.saved!==old,ticket),'Re-enabling must use a fresh ticket')
  await admin.locator('#close').click()
  await visitor.locator('#pair').click()
  await visitor.locator('.byCode>summary').click()
  await code.fill(ticket)
  await send.click()
  await visitor.locator('#problem').filter({hasText:/无效|过期/}).waitFor()
  assert.equal((await request(admin,'security')).pending.length,0)
  await visitor.locator('#close').click()
  console.log('PASS disabled pairing offers recovery, re-enabling rotates the ticket and stale codes do not open prompts')
  await adapterChanges(browser,a,errors)
  assert.deepEqual(errors,[])
 }finally{
  await browser?.close()
  await Promise.all([a?.dispose(),b?.dispose()])
  if(path.dirname(scratch)===__dirname&&path.basename(scratch).startsWith('stage-onboarding-')){
   fs.rmSync(scratch,{recursive:true,force:true,maxRetries:4,retryDelay:100})
  }
 }
}
run().catch(e=>{console.error(e.stack?.replace(/[0-9A-F]{26,}/gi,'[redacted]'));process.exitCode=1})
