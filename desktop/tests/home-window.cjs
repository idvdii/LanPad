'use strict'
// Two Windows desktop applications, two disposable profiles, a synthetic
// folder, loopback only and no real clipboard. Run on the packaged build.
const {_electron:electron}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {until}=require('./server-harness.cjs')
const version=require('../package.json').version
const dist=process.env.LANPAD_QA_PATH||fs.readFileSync(path.resolve(__dirname,'../../pack-desktop/current-win32-x64.txt'),'utf8').trim()
const exe=path.join(dist,'同桌.exe')
const apps=new Set(),errors=[]
const root=fs.mkdtempSync(path.join(__dirname,'window-home-'))
const folder=path.join(root,'出行资料'),name='行程安排.txt'
fs.mkdirSync(folder)
fs.writeFileSync(path.join(folder,name),'周六上午九点，在车站东门集合。')
async function open(profile){
 if(process.platform!=='win32')throw Error('This test requires a Windows package')
 const dir=path.join(root,profile)
 fs.mkdirSync(dir,{recursive:true})
 const env={...process.env,LOCALAPPDATA:dir,APPDATA:dir,USERPROFILE:dir,HOME:dir,
  LANPAD_LOOPBACK_ONLY:'1',LANPAD_TEST_HOME:'1'}
 for(const k of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','LANPAD_TEST','LANPAD_QUEUE','LANPAD_ANDROID_EMULATOR',
  'LANPAD_TEST_DISCOVERY','LANPAD_TEST_PEER_PORT'])delete env[k]
 const app=await electron.launch({executablePath:exe,env,cwd:dir,timeout:24000,
  args:['--lang=zh-CN','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling']})
 apps.add(app)
 await app.evaluate(({app,dialog,BrowserWindow},{dir,folder})=>{
  if(!app.getPath('userData').startsWith(dir))throw Error('Expected isolated profile')
  const hide=w=>{w.setOpacity(0);w.setSkipTaskbar(true)}
  for(const w of BrowserWindow.getAllWindows())hide(w)
  app.on('browser-window-created',(_,w)=>hide(w))
  dialog.showErrorBox=()=>{throw Error('Application startup failed')}
  dialog.showOpenDialog=async(win,opts)=>{
   if(!win||!opts.properties.includes('openDirectory'))throw Error('Expected folder picker')
   return {canceled:false,filePaths:[folder]}
  }
 },{dir,folder})
 const pg=await app.firstWindow({timeout:20000})
 pg.setDefaultTimeout(14000)
 pg.on('pageerror',()=>errors.push('Renderer error'))
 await pg.locator('#homeAccess').waitFor()
 assert((await pg.title()).includes(version))
 await pg.evaluate(()=>{
  if(location.hostname!=='127.0.0.1')throw Error('Non-loopback app origin')
  let text=''
  Object.defineProperty(navigator,'clipboard',{value:{
   readText:async()=>{throw Error('Do not read the system clipboard')},writeText:async value=>{text=value}
  }})
  window.takeTestCopy=()=>{const value=text;text='';return value}
 })
 async function state(){
  return pg.evaluate(async()=>{
   const res=await fetch('/home-access?op=state',{method:'POST',headers:{'X-Admin':sessionStorage.admin,'X-LanPad':'1'}})
   if(!res.ok)throw Error('Could not read local remote-access status')
   const status=await res.json()
   if(/"token"|"hash"|PRIVATE KEY|LPH1/.test(JSON.stringify(status)))throw Error('Unexpected private fields in owner panel')
   return status
  })
 }
 const status=await state()
 assert.deepEqual(status.options.map(x=>x.ip),['127.0.0.1'])
 assert(!status.notice,'Unexpected storage or network warning at startup')
 const click=selector=>pg.locator(selector).click()
 const close=async()=>{await app.close();apps.delete(app)}
 return {app,pg,click,dir,state,close}
}
function verifyFiles(dir){
 const base=path.join(dir,'.lanpad','home-test-v1')
 const envelope=fs.readFileSync(base+'.key','ascii')
 assert(envelope.length>64&&!/^[a-f0-9]{64}$/.test(envelope),'Expected an OS-wrapped data key')
 const bytes=fs.readFileSync(base+'.bin')
 assert(bytes.subarray(0,15).equals(Buffer.from('LanPad-home-v1\n')))
 for(const text of [folder,'出行资料','LPH1','PRIVATE KEY','127.0.0.1','"trusted"','"token"']){
  assert(!bytes.includes(text),'Plaintext remote data in profile')
 }
}
async function main(){
 let owner=await open('owner'),guest=await open('guest')
 const files=profile=>profile.pg.locator('#list .name').filter({hasText:name})
 assert(!(await owner.state()).enabled)
 await owner.click('#homeAccess');await owner.click('#homeHost')
 await owner.click('#homeFolder')
 await owner.click('#homeEnable')
 await owner.click('#homeInvite')
 await owner.click('#homeCopy')
 const invite=await owner.pg.evaluate(()=>window.takeTestCopy())
 assert(/^LPH1\|127\.0\.0\.1:17752\|/.test(invite))
 await guest.click('#homeAccess')
 await guest.pg.locator('#homeTicket').fill(invite)
 await guest.pg.locator('#homeRemember').check()
 await guest.click('#homeConnect')
 await owner.pg.locator('#homeTrust').check()
 await owner.click('#allowDevice')
 await files(guest).waitFor()
 assert(!(await guest.pg.locator('#upload').isVisible()))
 assert.equal((await owner.state()).trusted.length,1)
 assert.equal((await guest.state()).saved.length,1)
 verifyFiles(owner.dir);verifyFiles(guest.dir)
 console.log('PASS two Windows packages, wrapped keys and encrypted temporary profiles')
 await guest.close()
 await owner.close()
 owner=await open('owner')
 await until(async()=>(await owner.state()).online,12000)
 guest=await open('guest')
 assert.equal((await owner.state()).trusted.length,1)
 assert.equal((await guest.state()).saved.length,1)
 assert.equal((await owner.state()).active.length,0)
 await guest.click('#homeAccess')
 await guest.click('.homeSaved .primary')
 await files(guest).waitFor()
 assert.equal((await owner.state()).active.length,1)
 assert(!(await owner.pg.locator('#allowDevice').isVisible()))
 await files(guest).click()
 await guest.pg.getByText('周六上午九点，在车站东门集合。',{exact:true}).first().waitFor()
 await guest.click('#dismiss')
 console.log('PASS two application restarts, opt-in remembered connection and read-only preview')
 await owner.click('#homeAccess');await owner.click('#homeHost')
 owner.pg.once('dialog',dialog=>dialog.accept())
 await owner.pg.getByRole('button',{name:'撤销信任',exact:true}).click()
 await files(guest).waitFor({state:'hidden'})
 const revoked=await owner.state()
 assert.equal(revoked.trusted.length+revoked.active.length,0)
 owner.pg.once('dialog',dialog=>dialog.accept())
 await owner.click('#homeDisable')
 await owner.pg.locator('#homeEnable').waitFor()
 await owner.close()
 owner=await open('owner')
 const stopped=await owner.state()
 assert(!stopped.enabled&&!stopped.online&&!stopped.trusted.length)
 assert.deepEqual(errors,[])
 console.log('PASS Windows revocation cuts off access and disabled host stays off after restart')
}
main().catch(e=>{
 console.error(String(e.stack).replace(/LPH1\S+|[\da-f]{24,}/gi,'[redacted]').slice(0,1050))
 process.exitCode=1
}).finally(async()=>{
 for(const app of apps)await app.close().catch(()=>{})
 if(path.dirname(root)===__dirname&&/^window-home-[\w-]+$/.test(path.basename(root))){
  fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:220})
 }
})
