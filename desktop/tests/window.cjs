const { _electron:electron }=require('../node_modules/playwright')
const fs=require('node:fs'),p=require('node:path'),assert=require('node:assert/strict')
const parent=p.resolve(__dirname,'../../pack-desktop')
const path=process.env.LANPAD_QA_PATH||fs.readFileSync(p.join(parent,'current-win32-x64.txt'),'utf8').trim()
const exe=p.join(path,'同桌.exe')
const dir=fs.mkdtempSync(p.join(__dirname,'window-')),samples=p.resolve(__dirname,'samples')
const env={...process.env,LOCALAPPDATA:dir,APPDATA:dir,USERPROFILE:dir,HOME:dir,LANPAD_LOOPBACK_ONLY:"1"}
for(const k of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','LANPAD_TEST','LANPAD_QUEUE'])delete env[k]
let app
async function test(){
 assert(fs.existsSync(exe))
 const data=fs.readFileSync(exe);assert.equal(data.readUInt16LE(data.readUInt32LE(60)+24+68),2)
 console.log('PASS GUI executable, PE Windows subsystem')
 app=await electron.launch({executablePath:exe,env,cwd:dir,args:['--lang=zh-CN','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding'],timeout:20000})
 app.on('console',m=>{if(m.type()==='error')console.log('Main error',m.text().replace(/\b[0-9a-f]{16,}\b/ig,'[id]').slice(0,130))})
 await app.evaluate(({app,dialog,BrowserWindow})=>{
  for(const w of BrowserWindow.getAllWindows())w.hide()
  app.on('browser-window-created',(_,w)=>w.on('show',()=>w.hide()))
  dialog.showErrorBox=(title,error)=>console.error('Application error',title,error)
 })
 const pg=await app.firstWindow({timeout:18000})
 const window=await app.browserWindow(pg)
 await window.evaluate(w=>{w.removeAllListeners('show');w.setOpacity(0);w.setSkipTaskbar(true);w.showInactive()})
 pg.setDefaultTimeout(10000)
 await pg.locator('#create').waitFor()
 assert((await pg.title()).includes(require('../package.json').version))
 const check=await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0],s=w.webContents.getLastWebPreferences();return {title:w.getTitle(),windows:BrowserWindow.getAllWindows().length,sandbox:s.sandbox,contextIsolation:s.contextIsolation,nodeIntegration:s.nodeIntegration}})
 assert(check.title.includes(require('../package.json').version),'Native window title must include the packaged version')
 assert.equal(check.windows,1);assert(check.sandbox&&check.contextIsolation&&!check.nodeIntegration);console.log('PASS native window',JSON.stringify(check))
 assert.equal(await pg.evaluate(()=>location.hostname),'127.0.0.1')
 await pg.screenshot({path:p.join(__dirname,'native-landing.png')})
 await app.evaluate(({dialog},folder)=>{
  let n=0
  dialog.showOpenDialog=async (w,opts)=>{
   if(!w?.webContents||!opts?.properties.includes('openDirectory'))throw Error('native picker not attached')
   n++;return {canceled:n===1,filePaths:n===1?[]:[folder]}
  }
 },samples)
 await pg.locator('#create').click()
 await pg.waitForTimeout(700)
 await pg.locator('#create').click()
 await pg.locator('#list .name').filter({hasText:'工作周报.docx'}).waitFor()
 assert(fs.existsSync(p.join(dir,'.lanpad')));console.log('PASS isolated test-only profile')
 await pg.locator('#pairQR').waitFor()
 const qr=await pg.locator('#pairQR').boundingBox()
 assert(qr.width>=180&&Math.abs(qr.width-qr.height)<1)
 assert.match(await pg.locator('.deviceMark strong').innerText(),/^[0-9A-F]{4}( [0-9A-F]{4}){2}$/)
 await pg.getByRole('button',{name:'另一台电脑',exact:true}).click()
 await pg.locator('.pcFallback>summary').click()
 await pg.locator('#copyDirect').waitFor()
 assert(!await pg.locator('#pairQR').isVisible())
 await pg.locator('#close').click()
 console.log('PASS native host QR is square, device mark visible and computer tab opens')
 await pg.locator('#list .name').filter({hasText:'工作周报.docx'}).click()
 await pg.getByText('两个平台协作。',{exact:true}).waitFor()
 await pg.locator('#dismiss').click()
 await pg.locator('#list .name').filter({hasText:'归档.pdf'}).click()
 await pg.waitForTimeout(1600);await pg.screenshot({path:p.join(__dirname,'native-pdf.png')});await pg.locator('#dismiss').click()
 await pg.locator('#list .name').filter({hasText:'电影片段.mp4'}).click()
 await pg.waitForFunction(()=>document.querySelector('#screen video')?.readyState>=2)
 console.log('PASS native picker cancel and reselect, document and video preview')
 await pg.locator('#dismiss').click()
 await pg.locator('#mkdir').click();await pg.locator('.lp-entry-dialog input').fill('窗口检查');await pg.locator('.lp-entry-dialog').getByText('取消').click()
 await pg.locator('#docs button').first().click();await pg.locator('#tableTool').click();await pg.locator('.lp-pick-controls .lp-primary').click()
 await pg.getByLabel('单元格 A1',{exact:true}).first().fill('桌面端')
 await pg.waitForTimeout(850)
 await pg.screenshot({path:p.join(__dirname,'native-editor.png')})
 console.log('PASS folder UI, table')
 const profile=p.join(dir,'.lanpad')
 const record=fs.readdirSync(profile).find(f=>f.endsWith('.yjs'))
 assert(record)
 const temporary=p.join(profile,record+'.tmp')
 await pg.waitForFunction(()=>document.querySelector('#state').textContent==='已同步')
 // Simulate a write failure inside this test's own profile only. The first
 // dialog accepts leaving despite pending changes, the next returns to work.
 await app.evaluate(({dialog})=>{
  globalThis.qaPrompts=[]
  dialog.showMessageBox=async (...args)=>{
   const opts=args.at(-1)
   globalThis.qaPrompts.push(opts.message)
   return {response:opts.message==='仍有未完成的操作'?1:0}
  }
 })
 fs.mkdirSync(temporary)
 try{
  await pg.locator('#title').fill('临时写入失败后继续编辑')
  await pg.waitForFunction(()=>document.querySelector('#state').textContent.includes('保存失败'))
  await window.evaluate(w=>w.close())
  for(let i=0;i<60;i++){
   if((await app.evaluate(()=>globalThis.qaPrompts)).includes('无法保存协作文档'))break
   await pg.waitForTimeout(100)
  }
  assert((await app.evaluate(()=>globalThis.qaPrompts)).includes('无法保存协作文档'))
  await pg.waitForFunction(()=>!document.body.inert)
  assert.equal(await pg.locator('#title').inputValue(),'临时写入失败后继续编辑')
 }finally{fs.rmdirSync(temporary)}
 await pg.waitForFunction(()=>document.querySelector('#state').textContent==='已同步')
 console.log('PASS disk error keeps editor open and retries the same document')
 await pg.locator('#title').fill('结束前的最后一次修改')
 const exit=new Promise(ok=>app.process().once('exit',c=>ok(c)))
 await window.evaluate(w=>w.close())
 const ret=await Promise.race([exit,new Promise(ok=>setTimeout(()=>ok('timeout'),6000))])
 assert.equal(ret,0)
 const Y=require('yjs'),saved=new Y.Doc()
 Y.applyUpdate(saved,fs.readFileSync(p.join(profile,record)))
 assert.equal(saved.getMap('titles').get('first'),'结束前的最后一次修改')
 saved.destroy()
 console.log('PASS exit on window close with final edit durable')
 app=null
}
test().catch(e=>{console.error(String(e.stack).replace(/#\w+/g,'#…').slice(0,675));process.exitCode=1}).finally(async()=>{if(app)await Promise.race([app.close().catch(()=>{}),new Promise(ok=>setTimeout(ok,4500))])
 if(app?.process()?.exitCode===null)app.process().kill()
 if(p.dirname(dir)===__dirname&&p.basename(dir).startsWith('window-')){
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:150})
 }})
