const fs=require('node:fs'),p=require('node:path'),{spawn}=require('node:child_process')
const {chromium}=require('playwright'),assert=require('node:assert/strict')
async function host(share=p.resolve(__dirname,'samples'),measure=false,queue=[],emulator=false,peerPort=null){
 const dir=fs.mkdtempSync(p.join(__dirname,'stage-'))
 const kid=spawn(process.execPath,[...(measure?['--require',p.join(__dirname,'measure.cjs')]:[]),p.resolve(__dirname,'../main.cjs')],{cwd:dir,env:{...process.env,HOME:dir,USERPROFILE:dir,LANPAD_TEST:share,LANPAD_QUEUE:JSON.stringify(queue),LANPAD_TEST_DISCOVERY:peerPort===null?'':'1',LANPAD_TEST_PEER_PORT:String(peerPort||''),LANPAD_LOOPBACK_ONLY:'1',LANPAD_ANDROID_EMULATOR:emulator?'1':'',LANPAD_DESKTOP:''},windowsHide:true})
 let text=''
 const closed=new Promise(resolve=>kid.once('close',resolve))
 const url=await new Promise((ok,bad)=>{
  kid.stderr.on('data',d=>console.log('server',String(d).slice(-170)))
  const t=setTimeout(()=>{kid.kill();bad(Error('launch timeout'))},15000)
  kid.stdout.on('data',d=>{text+=d;if(text.includes('\n')){clearTimeout(t);ok(text.trim().split(' ')[0])}})
  kid.on('exit',()=>{clearTimeout(t);bad(Error('server unavailable'))})
 })
 assert.equal(new URL(url).hostname,'127.0.0.1')
 async function dispose(){
  if(kid.exitCode===null)kid.kill()
  await closed
  if(p.dirname(dir)===__dirname&&p.basename(dir).startsWith('stage-')){
   fs.rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100})
  }
 }
 return {url,kid,dir,share,dispose}
}
async function run(test,share){
 const h=await host(share);let browser,page,errors=[]
 try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server','--autoplay-policy=no-user-gesture-required']})
  const setup=async()=>{
   const pg=await browser.newPage({viewport:{width:1280,height:820}})
   pg.setDefaultTimeout(9000)
   pg.on('pageerror',err=>{errors.push(err.message); console.log('JS',String(err.stack).replace(/127\.0\.0\.1:\d+/g,'local').slice(0,330))})
   pg.on('console',msg=>{if(msg.type()==='error')console.log('console',msg.text().slice(0,170))})
   await pg.route('**/*',async route=>{const u=new URL(route.request().url());if(u.protocol==='chrome:'||u.protocol==='chrome-extension:'||u.hostname==='127.0.0.1'||u.protocol==='data:'||u.protocol==='blob:')return route.continue();errors.push('unexpected third-party traffic '+u.protocol+'//'+u.hostname+' '+route.request().resourceType());return route.abort()})
   await pg.goto(h.url);await pg.locator('.grid .name').first().waitFor();return pg
  }
  page=await setup()
  await test(page,setup,h)
  assert.deepEqual(errors,[])
 }catch(e){if(page)await page.screenshot({path:'error-desktop.png'}).catch(()=>{});throw e}
 finally{if(browser)await browser.close();await h.dispose()}
}
module.exports={run,host}
