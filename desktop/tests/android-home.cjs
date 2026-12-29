'use strict'
// Disposable Android 15 AVD and a PC fixture bound to 127.0.0.1. Only the
// emulator sees the 10.0.2.2 alias. No VPN, user files or clipboard needed.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process')
const {chromium}=require('playwright')
const {host}=require('./harness.cjs')
const {call,until}=require('./server-harness.cjs')
const d=require('./android-device.cjs')
const {screens,activity,readQR}=require('./android-qr-image.cjs')
const {setTimeout:delay}=require('node:timers/promises')
process.env.LANPAD_TEST_HOME='1'
const [serial,port='5037']=process.argv.slice(2)
function launch(){
 d.device('shell','am','force-stop',d.app)
 d.device('shell','am','start','-W','-n',activity)
 return d.text('扫一扫')
}
async function leave(){
 await d.press('设备')
 await d.text('远程访问 · 只读')
 await d.press('断开连接');await d.press('断开');await d.text('扫一扫')
}
async function capture(name){
 if(process.env.LANPAD_HOME_SCREENSHOTS!=='1')return
 // Never capture an image picker, a QR, a password field or an invitation.
 const nodes=d.snapshot(screens)
 assert(nodes.length>0&&nodes.every(n=>n.package===d.app&&n.password!=='true'&&
  !/LPH1|[0-9a-f]{28}/i.test([n.text,n['content-desc']].join(' '))))
 const target=path.resolve(__dirname,'../../../qa-rc5-ui')
 fs.mkdirSync(target,{recursive:true})
 const png=execFileSync(process.env.LANPAD_ADB_PATH||'adb',['-P',port,'-s',serial,'exec-out','screencap','-p'],{windowsHide:true,maxBuffer:6291456,timeout:12000})
 assert.equal(png.toString('ascii',1,4),'PNG')
 fs.writeFileSync(path.join(target,'android-home-'+name+'.png'),png)
}
async function run(){
 d.checkPreview()
 if(d.native||d.device('emu','avd','name').split(/\s+/)[0]!=='LanPadQA')throw Error('Use the isolated LanPadQA AVD and preview APK')
 const stage=fs.mkdtempSync(path.join(__dirname,'stage-home-phone-'))
 const folder=path.join(stage,'出行资料'),name='资料-'+Date.now().toString(36)+'.bin'
 const body=crypto.randomBytes(1024*1024+123)
 const source=crypto.createHash('sha256').update(body).digest('hex')
 let browser,h
 try{
  fs.mkdirSync(folder)
  fs.writeFileSync(path.join(folder,name),body)
  fs.writeFileSync(path.join(folder,'行程安排.txt'),'周六上午九点，在车站东门集合。')
  h=await host('empty',false,[folder],true)
  const u=new URL(h.url),local={base:u.origin,headers:{'X-Admin':u.hash.slice(1)}}
  const security=async(op,q={})=>(await call(local,'/security',op?{op,...q}:{},{post:!!op})).json
  const state=async()=>(await call(local,'/home-access',{op:'state'},{post:true})).json
  await security('alias',{alias:'家中电脑'})
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
  const pg=await browser.newPage({viewport:{width:1080,height:760},locale:'zh-CN',serviceWorkers:'block'})
  pg.setDefaultTimeout(16000)
  await pg.route('**/*',route=>new URL(route.request().url()).origin===u.origin?route.continue():route.abort())
  await pg.goto(h.url)
  await pg.locator('#homeAccess').click();await pg.locator('#homeHost').click()
  await pg.locator('#homeFolder').click()
  assert.equal(await pg.locator('#homeNetwork').inputValue(),'10.0.2.2')
  await pg.locator('#homeEnable').click()
  await launch()
  await d.press('远程访问');await d.text('扫描远程邀请')
  await capture('panel')
  async function request(remember,first=false){
   await pg.locator('#homeInvite').click()
   const png=path.join(h.dir,'LH'+Date.now().toString(36)+'.png')
   await pg.locator('#homeQR').screenshot({path:png})
   const mark=(await pg.locator('.homeMark').innerText()).replace('设备标识','').trim()
   assert.equal(mark.replace(/[^0-9a-f]/gi,'').length,12)
   await readQR(png,'扫描远程邀请','连接远程电脑？')
   await d.waitFor(rows=>rows.some(n=>n.text.includes(mark)),'same PC mark on the phone')
   assert.equal((await security()).pending.length,0)
   const trust=await d.text('申请 30 天内免确认')
   assert.equal(trust.checked,'false')
   if(remember)d.tap(trust)
   if(first)await capture('review')
   await d.press('申请连接')
   const check=pg.locator('#homeTrust')
   await pg.locator('#allowDevice').waitFor()
   assert.equal(await check.isVisible(),remember)
   if(remember)assert(!await check.isChecked())
   assert.equal((await state()).active.length,0)
   return check
  }
  const check=await request(true,true)
  await check.check();await pg.locator('#allowDevice').click()
  await d.text(name)
  await d.text('远程只读 · 如何下载？')
  const visible=d.snapshot()
  for(const forbidden of ['上传文件','发送','协作','我的共享','协作文档'])assert(!d.find(visible,forbidden))
  assert.equal((await state()).trusted.length,1)
  await capture('files')
  console.log('PASS Android image picker, 12-digit mark, opt-in on both devices, single read-only folder')
  await d.press('更多操作 · '+name)
  await d.press('下载到手机')
  const result=await d.waitFor(rows=>rows.find(n=>n['resource-id']?.includes('permission_deny'))||
    rows.find(n=>n.text.includes('已保存到')),'download or notification permission',18000,screens)
  if(result.package.endsWith('.permissioncontroller'))d.tap(result)
  await d.waitFor(rows=>rows.some(n=>n.text.includes('已保存到')),'file saved')
  const copy=d.device('shell','sha256sum','/sdcard/Download/同桌/'+name).split(' ')[0]
  assert.equal(copy,source)
  console.log('PASS Android downloaded 1,048,699 bytes with matching SHA-256')
  await leave()
  await until(async()=>!(await state()).active.length)
  await launch()
  await d.press('远程访问');await d.text('连接 家中电脑')
  await capture('saved')
  await d.press('连接 家中电脑');await d.text(name)
  assert.equal((await security()).pending.length,0)
  assert.equal((await state()).active.length,1)
  await leave()
  await until(async()=>!(await state()).active.length)
  console.log('PASS Android process restart and trusted reconnect without an owner prompt')
  await d.press('远程访问');await d.press('忘记 家中电脑');await d.press('撤销授权并忘记')
  await until(async()=>!(await state()).trusted.length)
  await delay(500)
  await launch()
  await d.press('远程访问');await d.text('扫描远程邀请')
  assert(!d.find(d.snapshot(),'连接 家中电脑'))
  console.log('PASS Forget on Android removes the grant on both sides after restart')
  if(process.env.LANPAD_HOME_MATRIX==='1'){
   // The phone requested trust but the owner approves just one visit.
   await request(true)
   await pg.locator('#allowDevice').click()
   await d.text(name)
   const single=await state()
   assert.equal(single.trusted.length,0)
   assert.equal(single.active.length,1)
   await d.press('行程安排.txt')
   await d.waitFor(rows=>rows.some(n=>n.text.includes('在车站东门集合')),'remote text preview')
   d.input('keyevent',4)
   await d.text(name)
   const end=await call(local,'/home-access',{op:'disconnect',id:single.active[0].id},{post:true})
   assert.equal(end.status,200)
   await d.waitFor(rows=>d.find(rows,'扫一扫'),'revocation reaches the phone',30000)
   await d.press('远程访问');await d.text('扫描远程邀请')
   assert(!d.find(d.snapshot(),'连接 家中电脑'))
   console.log('PASS single approval, text preview and owner disconnect clear phone access')
   await request(false)
   await pg.locator('.homeApproval').getByRole('button',{name:'拒绝',exact:true}).click()
   await d.text('远程连接未成功')
   assert.equal((await state()).active.length+(await state()).trusted.length,0)
   console.log('PASS remote denial, no trust option without a request')
   await d.press('返回远程访问')
   await request(false)
   const expiry=(await security()).pending.find(item=>item.method==='home').expire
   await pg.locator('#allowDevice').waitFor({state:'hidden',timeout:104000})
   await d.waitFor(rows=>d.find(rows,'远程连接未成功'),'natural 90s timeout',18000)
   assert(Date.now()>=expiry)
   assert.equal((await security()).pending.length+(await state()).active.length+(await state()).trusted.length,0)
   console.log('PASS no response for 90 seconds, request expired without a grant')
  }
  d.input('keyevent',4)
 }finally{
  await browser?.close()
  await h?.dispose()
  if(path.dirname(stage)===__dirname&&/^stage-home-phone-[\w-]+$/.test(path.basename(stage))){
   fs.rmSync(stage,{recursive:true,force:true,maxRetries:4,retryDelay:100})
  }
 }
}
run().catch(e=>{console.error(String(e.stack).replace(/LPH1\S+|[0-9a-f]{24,}/gi,'[redacted]'));process.exitCode=1})
