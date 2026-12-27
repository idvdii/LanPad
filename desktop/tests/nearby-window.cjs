'use strict'
// Exercise the actual packaged executable twice. Both profiles are temporary,
// both services bind only 127.0.0.1, and no personal folders are selected.
const {_electron:electron}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const dist=process.env.LANPAD_QA_PATH||fs.readFileSync(path.resolve(__dirname,'../../pack-desktop/current-win32-x64.txt'),'utf8').trim()
const exe=path.join(dist,'同桌.exe')
const apps=[],errors=[]
const root=fs.mkdtempSync(path.join(__dirname,'window-nearby-'))
const sample=path.join(root,'会议资料')
fs.mkdirSync(sample);fs.writeFileSync(path.join(sample,'会议纪要.txt'),'LanPad local test')
async function open(profile,peer){
 const dir=path.join(root,profile);fs.mkdirSync(dir)
 const env={...process.env,LOCALAPPDATA:dir,APPDATA:dir,USERPROFILE:dir,HOME:dir,LANPAD_LOOPBACK_ONLY:'1',
  LANPAD_TEST_DISCOVERY:'1',LANPAD_TEST_PEER_PORT:String(peer)}
 for(const k of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','LANPAD_TEST','LANPAD_QUEUE','LANPAD_ANDROID_EMULATOR'])delete env[k]
 const app=await electron.launch({executablePath:exe,env,cwd:dir,timeout:22000,
  args:['--lang=zh-CN','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling']})
 apps.push(app)
 await app.evaluate(({app,dialog,BrowserWindow},dir)=>{
  if(!app.getPath('userData').startsWith(dir))throw Error('Expected isolated profile')
  const hide=w=>{w.setOpacity(0);w.setSkipTaskbar(true)}
  for(const w of BrowserWindow.getAllWindows())hide(w)
  app.on('browser-window-created',(_,w)=>hide(w))
  dialog.showErrorBox=()=>{throw Error('Application startup failed')}
 },dir)
 const pg=await app.firstWindow({timeout:18000})
 pg.setDefaultTimeout(12000)
 pg.on('pageerror',err=>errors.push(err.message))
 await pg.locator('#create').waitFor()
 assert((await pg.title()).includes(require('../package.json').version))
 const info=await pg.evaluate(async()=>{
  if(location.hostname!=='127.0.0.1')throw Error('Non-loopback window')
  const r=await fetch('/info',{headers:{'X-Admin':sessionStorage.admin}})
  const data=await r.json()
  window.clipboardUses=0
  const fail=()=>{window.clipboardUses++;throw Error('Unexpected clipboard operation')}
  Object.defineProperty(navigator,'clipboard',{value:{readText:fail,writeText:fail}})
  return {urls:data.urls,nearby:data.nearby}
 })
 assert.equal(info.urls.length,1);assert.match(info.urls[0],/^127\.0\.0\.1:176\d\d$/)
 assert(info.nearby)
 return {app,pg,port:Number(info.urls[0].split(':')[1])}
}
async function main(){
 const first=await open('first',0),admin=first.pg
 const second=await open('second',first.port),visitor=second.pg
 const row=visitor.locator('#homeNearby .nearDevice')
 await row.waitFor()
 assert((await row.innerText()).includes('127.0.0.1:'+first.port))
 const adminNumbers=admin.locator('.nearApproval .compareNumbers strong')
 const waiting=visitor.locator('.nearWaiting .compareNumbers strong')
 const ask=async()=>{
  await row.click()
  await adminNumbers.waitFor()
  await waiting.filter({hasText:/\d{3} \d{3}/}).waitFor()
  assert.equal(await adminNumbers.textContent(),await waiting.textContent())
  assert(!await visitor.locator('#code').isVisible())
 }
 await ask()
 await visitor.locator('#close').click()
 await adminNumbers.waitFor({state:'hidden'})
 console.log('PASS packaged applications, isolated profiles, loopback UDP, comparison and cancellation')
 await ask()
 await admin.locator('#allowDevice').filter({hasText:'同意连接'}).click()
 for(const pg of [admin,visitor])await pg.getByText('已连接，可以共享文件夹了').waitFor()
 await first.app.evaluate(({dialog},folder)=>{
  dialog.showOpenDialog=async(win,opts)=>{
   if(!win||!opts.properties.includes('openDirectory'))throw Error('Expected folder picker')
   return {canceled:false,filePaths:[folder]}
  }
 },sample)
 await admin.locator('#list button').filter({hasText:'向这台电脑共享文件夹'}).click()
 await admin.getByRole('button',{name:'选择文件夹并只读共享'}).click()
 await visitor.locator('#list .name').filter({hasText:'会议纪要.txt'}).waitFor()
 assert(!await visitor.locator('#upload').isVisible())
 assert(await visitor.locator('#new').isDisabled())
 await visitor.locator('#list .name').filter({hasText:'会议纪要.txt'}).click()
 await visitor.getByText('LanPad local test',{exact:true}).first().waitFor()
 await visitor.locator('#dismiss').click()
 for(const pg of [admin,visitor])assert.equal(await pg.evaluate(()=>window.clipboardUses),0)
 await visitor.locator('#roots [title^="断开连接"]').click()
 await admin.locator('#roots [title^="断开连接"]').waitFor({state:'hidden'})
 assert.deepEqual(errors,[])
 console.log('PASS owner accepted on first launch, explicit read-only share, text preview and disconnect without clipboard')
}
main().catch(e=>{console.error(String(e.stack).replace(/#\w{20,}/g,'#…').slice(0,1100));process.exitCode=1}).finally(async()=>{
 for(const app of apps.reverse())await app.close().catch(()=>{})
 if(path.dirname(root)===__dirname&&path.basename(root).startsWith('window-nearby-')){
  fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:220})
 }
})
