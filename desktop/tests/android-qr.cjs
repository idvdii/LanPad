'use strict'
// Optional integration test for a disposable Android 15 AVD named LanPadQA.
// It stages a temporary loopback-only QR in the AVD's Pictures folder. Never
// save this image as a doc screenshot. Destroy the scratch AVD after testing.
const {chromium}=require('playwright')
const {host}=require('./harness.cjs')
const {app,native,checkPreview,device,input,snapshot,waitFor,find,text,tap,press}=require('./android-device.cjs')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
const screens=[app,'com.android.permissioncontroller','com.google.android.permissioncontroller','com.android.documentsui','com.google.android.documentsui']
const denyCamera=n=>n.package.endsWith('.permissioncontroller')&&n['resource-id']?.includes('permission_deny')
const activity=app+'/cn.lanpad.mobile.MainActivity'
async function readQR(png){
 const file=path.basename(png)
 const onPhone='/sdcard/Pictures/'+file
 device('push',png,onPhone)
 device('shell','am','broadcast','-a','android.intent.action.MEDIA_SCANNER_SCAN_FILE','-d','file://'+onPhone)
 await press('扫一扫')
 const first=await waitFor(nodes=>nodes.find(denyCamera)||find(nodes,'从相册识别'),'scanner or camera permission prompt',20000,screens)
 if(first.package!==app)tap(first)
 await press('从相册识别')
 const exactImage=nodes=>nodes.find(n=>n.package.endsWith('.documentsui')&&
  [n.text,n['content-desc']].some(v=>v?.startsWith(file)||v===file.slice(0,-4)))
 const picker=(test,name)=>waitFor(test,name,16000,screens)
 const current=await picker(nodes=>exactImage(nodes)||find(nodes,'Show roots')||find(nodes,'显示根目录'),'the Android document picker')
 if(exactImage([current]))tap(current)
 else{
  // AOSP sometimes shows an empty Recent list even for indexed media.
  tap(current)
  tap(await picker(nodes=>nodes.find(n=>['Images','图片'].includes(n.text)&&n['resource-id']?.endsWith('title'))||nodes.filter(n=>['Images','图片'].includes(n.text)).at(-1),'Images location'))
  tap(await picker(nodes=>find(nodes,'Pictures'),'Pictures location'))
  tap(await picker(exactImage,'the exact test QR'))
 }
 await text('确认连接')
}
async function run(){
 checkPreview()
 if(native||device('emu','avd','name').split(/\s+/)[0]!=='LanPadQA')throw Error('Use the disposable LanPadQA emulator and normal preview.')
 const stage=fs.mkdtempSync(path.join(__dirname,'stage-scan-'))
 const dir=path.join(stage,'项目资料'),other=path.join(stage,'其他资料')
 const marker='已连接.txt'
 for(const folder of [dir,other])fs.mkdirSync(folder)
 fs.writeFileSync(path.join(dir,marker),'OK')
 let browser,h
 try{
  h=await host('empty',false,[dir,other],true)
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
  const pg=await browser.newPage({viewport:{width:870,height:565}})
  pg.setDefaultTimeout(18000)
  await pg.goto(h.url)
  await pg.locator('#create').click()
  await pg.locator('#pairQR').waitFor()
  const security=async options=>pg.evaluate(async options=>{
   const u='/security?'+new URLSearchParams(options)
   const res=await fetch(u,{method:options?'POST':'GET',headers:{'X-Admin':sessionStorage.admin,'X-LanPad':'1'}})
   if(!res.ok)throw Error('Loopback host refused a test operation')
   return res.json()
  },options)
  assert.match((await security()).urls[0],/^10\.0\.2\.2:176\d\d$/)
  device('shell','am','start','-W','-n',activity)
  // A failed previous test may have stopped at the disposable AVD's picker.
  for(let i=0;i<4;i++){
   const nodes=snapshot(screens)
   if(find(nodes,'扫一扫'))break
   if(nodes.some(denyCamera))tap(nodes.find(denyCamera))
   else if(find(nodes,'关闭扫码'))tap(find(nodes,'关闭扫码'))
   else if(nodes.some(n=>n.package.endsWith('.documentsui')))input('keyevent',4)
   else break
  }
  const allow=pg.locator('#allowDevice')
  async function scan(){
   const match=await pg.locator('.deviceMark strong').innerText()
   const file=path.join(h.dir,'LP'+Date.now().toString(36)+'.png')
   // Exercise the pixels actually rendered at compact desktop size.
   await pg.locator('#pairQR').screenshot({path:file})
   await readQR(file)
   await waitFor(nodes=>nodes.some(n=>n.text.includes(match)),'same 12-character device label on phone and desktop')
   assert.equal((await security()).pending.length,0)
   await press('确认连接')
   await allow.waitFor()
   const requester=await pg.locator('.requestDevice strong').innerText()
   await waitFor(nodes=>nodes.some(n=>n.text===requester),'same requester name on phone and computer')
  }
  async function revoke(){
   const user=(await security()).users.find(u=>u.method==='auto')
   assert(user)
   await security({op:'revoke',id:user.id})
   await text('手动连接')
  }
  await scan()
  assert.equal(await allow.innerText(),'允许只读')
  await allow.click()
  await text(marker)
  await text('只读')
  const user=(await security()).users.find(u=>u.method==='auto')
  assert.equal(user.docs,false)
  assert.deepEqual(Object.values(user.rights),['r'])
  await revoke()
  console.log('PASS compact desktop QR → Android image picker → matching mark → confirmation → one read-only click → first file')
  await pg.locator('#share').click()
  await scan()
  await pg.locator('.reviewOptions summary').click()
  await pg.locator('.approval .allowDocs').check()
  await allow.click()
  await waitFor(nodes=>nodes.some(n=>n.text.startsWith('实时文本'))&&nodes.some(n=>n.text==='协作文档'),'collaboration home and real-time note')
  await revoke()
  console.log('PASS docs-only approval opens collaboration')
  // A synthetic share intent carries an inert content ID. It must reach the
  // destination chooser. The test never opens, uploads or grants this URI.
  device('shell','am','start','-W','-a','android.intent.action.SEND','-t','text/plain',
   '--eu','android.intent.extra.STREAM','content://cn.lanpad.qa/sample/1','-n',activity)
  await text('1 个文件待发送')
  await pg.locator('#share').click()
  await scan()
  await pg.locator('.reviewOptions summary').click()
  await pg.locator('.approval select').selectOption('w')
  await allow.click()
  await text('电脑文件')
  await waitFor(nodes=>nodes.some(n=>n.text.includes('待发送 1 项')),'system share destination confirmation')
  assert.deepEqual(fs.readdirSync(dir),[marker])
  await press('取消待发送文件')
  await revoke()
  console.log('PASS Android system share still prompts for the destination with only one writable root')
  await pg.locator('#add').click()
  await pg.locator('#roots').getByText('其他资料',{exact:true}).waitFor()
  await pg.locator('#share').click()
  await scan()
  const controls=pg.locator('.approval select')
  assert.equal(await controls.count(),2)
  for(const control of await controls.all())await control.selectOption('r')
  await allow.click()
  await text('电脑文件')
  await text('项目资料')
  await text('其他资料')
  await delay(500)
  await revoke()
  console.log('PASS Android retains a chooser for multiple authorized folders')
 }finally{
  await browser?.close()
  await h?.dispose()
  if(path.dirname(stage)===__dirname&&path.basename(stage).startsWith('stage-scan-')){
   fs.rmSync(stage,{recursive:true,force:true,maxRetries:4,retryDelay:100})
  }
 }
}
run().catch(e=>{console.error(e.stack?.replace(/[0-9a-f]{26,}/gi,'[redacted]'));process.exitCode=1})
