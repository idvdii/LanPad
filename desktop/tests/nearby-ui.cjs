'use strict'
// Two independent desktop instances, real UDP on explicit loopback ports,
// pinned HTTPS, owner approval and the normal file channel. No LAN traffic.
const {chromium}=require('playwright')
const {host}=require('./harness.cjs')
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const errors=[]
const scratch=fs.mkdtempSync(path.join(__dirname,'stage-nearby-'))
const wait=(page,selector)=>page.locator(selector).first().waitFor()
const gone=(page,selector)=>page.locator(selector).first().waitFor({state:'hidden'})
const capture=async(page,name,selector)=>{
 if(!process.env.LANPAD_NEARBY_SCREENSHOTS)return
 const source=selector?page.locator(selector):page
 await source.screenshot({path:path.join(__dirname,'nearby-'+name+'.png'),animations:'disabled'})
}
async function local(page,action,params){
 return page.evaluate(async({action,params})=>{
  const r=await fetch('/'+action+'?'+new URLSearchParams(params),{method:params?'POST':'GET',headers:{'X-Admin':sessionStorage.admin,'X-LanPad':'1'}})
  if(!r.ok)throw Error('Local action failed '+action)
  return r.json()
 },{action,params})
}

async function setup(browser,h,poll=false){
 const page=await browser.newPage({viewport:{width:870,height:565}})
 page.setDefaultTimeout(8000)
 page.on('pageerror',err=>errors.push(err.message))
 await page.addInitScript(poll=>{
  window.clipboardUses=0
  const fail=()=>{window.clipboardUses++;throw Error('Clipboard use during nearby flow')}
  Object.defineProperty(navigator,'clipboard',{value:{readText:fail,writeText:fail}})
  // No fallback polling should be needed for the approval or its withdrawal.
  const real=window.setInterval
  if(!poll)window.setInterval=(fn,ms,...args)=>ms===1800?0:real(fn,ms,...args)
 },poll)
 await page.route('**/*',route=>{
  const u=new URL(route.request().url())
  if(u.pathname==='/pair'||u.pathname==='/cross'||u.pathname==='/login'){
   errors.push('Unexpected credential flow '+u.pathname);return route.abort()
  }
  if(u.hostname==='127.0.0.1'||['data:','blob:','chrome:','chrome-extension:'].includes(u.protocol))return route.continue()
  errors.push('Unexpected network access');return route.abort()
 })
 await page.goto(h.url)
 return page
}
async function checkMark(admin,visitor){
 await wait(admin,'.nearApproval')
 await visitor.locator('.nearWaiting .compareNumbers strong').filter({hasText:/\d{3} \d{3}/}).waitFor()
 const value=await admin.locator('.nearApproval .compareNumbers strong').innerText()
 assert.match(value,/^\d{3} \d{3}$/)
 assert.equal(value,await visitor.locator('.nearWaiting .compareNumbers strong').innerText())
 assert(!await visitor.locator('#code').isVisible())
 assert.equal(await visitor.locator('#close').innerText(),'取消连接')
 assert.equal(await admin.locator('#approvalTitle').evaluate(n=>document.activeElement===n),true)
 assert.equal((await local(admin,'security')).users.length,0)
 assert(await admin.locator('.nearApproval').evaluate(d=>d.scrollWidth<=d.clientWidth+1))
}
async function run(browser,withFolder,sendFirst=false){
 let a,b,admin,visitor
 const dir=path.join(scratch,withFolder?'项目资料':sendFirst?'发起方资料':'会议资料')
 fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'会议纪要.txt'),'示例')
 try{
  a=await host(withFolder?dir:'empty',false,[dir],false,0)
  admin=await setup(browser,a,sendFirst)
  if(!withFolder&&!sendFirst){
   await admin.locator('#setup').click()
   await admin.locator('.aliasBox summary').click()
   await admin.locator('#nearbyAlias').fill('会议室电脑')
   await admin.locator('button[title="保存显示名称"]').click()
   await admin.getByText(/本机在附近显示为 会议室电脑/).waitFor()
   await admin.locator('#security .secbar button').click()
  }
  const info=await local(admin,'info')
  b=await host('empty',false,sendFirst?[dir]:[],false,Number(info.urls[0].split(':')[1]))
  visitor=await setup(browser,b)
  const inline=visitor.locator('#homeNearby .nearDevice')
  await inline.waitFor()
  const mark=info.fingerprint.slice(0,4)
  assert((await inline.innerText()).includes(mark))
  if(!withFolder&&!sendFirst)assert((await inline.innerText()).includes('会议室电脑'))
  assert.equal(await visitor.locator('#entry').evaluate(d=>d.scrollWidth<=d.clientWidth+1),true)
  assert.equal((await local(admin,'security')).pending.length,0)
  if(sendFirst){
   // A person who clicked first may be the one holding the file. The
   // receiving window uses its normal heartbeat for reverse folder changes.
   await inline.click()
   await checkMark(admin,visitor)
   await admin.locator('#allowDevice').click()
   for(const page of [visitor,admin])await page.getByText('已连接，可以共享文件夹了').waitFor()
   await visitor.locator('#list').getByRole('button',{name:'向这台电脑共享文件夹'}).click()
   await visitor.getByRole('button',{name:'选择文件夹并只读共享'}).click()
   await admin.locator('#list .name').filter({hasText:'会议纪要.txt'}).waitFor()
   assert(!await admin.locator('#upload').isVisible())
   assert.deepEqual((await local(admin,'security')).users[0].rights,{})
   assert.deepEqual(Object.values((await local(visitor,'security')).users[0].rights),['r'])
   await admin.locator('#roots [title^="断开连接"]').click()
   await gone(visitor,'#roots [title^="断开连接"]')
   for(const page of [admin,visitor])assert.equal(await page.evaluate(()=>window.clipboardUses),0)
   assert.deepEqual(errors,[])
   console.log('PASS initiator sharing back to the approver, one read-only folder and no reciprocal grant')
   return
  }
  await capture(visitor,withFolder?'home':'other')
  if(!withFolder){
   await visitor.setViewportSize({width:1120,height:780})
   await capture(visitor,'landing')
  }
  if(withFolder){
   await local(admin,'security',{op:'default',id:info.folders[0].id,value:'w'})
   await local(admin,'security',{op:'config',approval:0,minutes:120,limit:50})
   await inline.click()
   await checkMark(admin,visitor)
   await visitor.locator('#close').click()
   await gone(admin,'.nearApproval')
   assert.equal((await local(admin,'security')).pending.length,0)
   await visitor.locator('#join').click()
   await wait(visitor,'#modal .quickRequest')
   await capture(visitor,'join','#modal')
   await visitor.locator('#modal .quickRequest').click()
   await checkMark(admin,visitor)
   await admin.locator('.decisionBar button').first().click()
   await visitor.locator('#problem').filter({hasText:/拒绝/}).waitFor()
   await visitor.locator('#modal .quickRequest').click()
   await checkMark(admin,visitor)
   await capture(visitor,'waiting','#modal');await capture(admin,'approve','.approval')
   assert.equal(await admin.locator('#allowDevice').innerText(),'允许只读')
   await admin.locator('#allowDevice').click()
   await visitor.locator('#list .name').filter({hasText:'会议纪要.txt'}).waitFor()
   assert(!await visitor.locator('#upload').isVisible())
   assert(await visitor.locator('#new').isDisabled())
   await visitor.locator('#pair').click()
   await visitor.locator('#modal .nearDevice').filter({hasText:'已连接'}).waitFor()
   assert(await visitor.locator('#modal .nearDevice').isDisabled())
   await visitor.locator('#close').click()
   const user=(await local(admin,'security')).users.find(u=>u.method==='nearby')
   assert(!user.docs&&user.rights[info.folders[0].id]==='r')
   await local(admin,'security',{op:'revoke',id:user.id})
   await gone(visitor,'#roots [title^="断开连接"]')
   console.log('PASS nearby click, withdrawal, rejection, retry, read-only despite defaults, revocation')
  }else{
   assert((await admin.locator('#localIdentity').innerText()).includes(mark))
   await inline.click()
   await checkMark(admin,visitor)
   await admin.keyboard.press('Escape')
   await wait(admin,'#waitingApproval')
   await admin.locator('#waitingApproval').click()
   await checkMark(admin,visitor)
   await capture(visitor,'first-wait','#modal')
   await capture(admin,'empty','.approval')
   assert.equal(await admin.locator('#allowDevice').innerText(),'同意连接')
   await admin.locator('#allowDevice').click()
   for(const pg of [visitor,admin]){
    await pg.getByText('已连接，可以共享文件夹了').waitFor()
    assert(!await pg.locator('#upload').isVisible())
    const users=(await local(pg,'security')).users
    assert(users.length===1&&!users[0].docs)
    assert.deepEqual(users[0].rights,{})
   }
   await capture(admin,'connected')
   await admin.locator('#list').getByRole('button',{name:'向这台电脑共享文件夹'}).click()
   await admin.getByRole('button',{name:'选择文件夹并只读共享'}).click()
   await visitor.locator('#list .name').filter({hasText:'会议纪要.txt'}).waitFor()
   assert(!await visitor.locator('#upload').isVisible())
   assert.equal((await local(admin,'security')).users.length,1)
   await visitor.locator('#roots [title^="断开连接"]').click()
   await gone(admin,'#roots [title^="断开连接"]')
   console.log('PASS empty desktops, Esc and resume, approval without content, later scoped share, disconnect')
  }
  for(const page of [admin,visitor])assert.equal(await page.evaluate(()=>window.clipboardUses),0)
  assert.deepEqual(errors,[])
 }catch(err){
  if(admin)await capture(admin,'admin-error')
  if(visitor)await capture(visitor,'join-error')
  throw err
 }finally{
  await visitor?.close();await admin?.close();await b?.dispose();await a?.dispose()
 }
}
async function main(){
 let browser
 try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
  await run(browser,false);await run(browser,true);await run(browser,false,true)
 }finally{
  await browser?.close()
  if(path.dirname(scratch)===__dirname&&path.basename(scratch).startsWith('stage-nearby-'))fs.rmSync(scratch,{recursive:true,force:true,maxRetries:3})
 }
}
main().catch(e=>{console.error(e.stack);process.exitCode=1})
