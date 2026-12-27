'use strict'
// A signed preview APK talks to the real Node host and compiled desktop page.
// The adapter translates emulator addresses only in a private test copy.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const udp=require('node:dgram'),net=require('node:net')
const {once}=require('node:events'),{setTimeout:delay}=require('node:timers/promises')
const {fixture,call,until}=require('./server-harness.cjs')
const {chromium}=require('playwright')
const {adapter}=require('./android-pc-adapter.cjs')
const [one,two,port='5037']=process.argv.slice(2)
const files=fixture()
async function test(a,crowd){
 const {device,app,find,snapshot,waitFor,tap,text,press}=a
 const connectedService=()=>device('shell','dumpsys','activity','services',app).includes('cn.lanpad.mobile.ConnectionService')
 const screens=[app,'com.android.documentsui','com.android.permissioncontroller']
 const collect=process.env.LANPAD_PAIR_SCREENS==='1'
 const shot=prefix=>{
  if(!collect)return
  const data=require('node:child_process').execFileSync(process.env.LANPAD_ADB_PATH||'adb',
   ['-P',port,'-s',one,'exec-out','screencap','-p'],{windowsHide:true,maxBuffer:4000000})
  fs.writeFileSync(path.join(__dirname,'pair-'+prefix+'.png'),data)
 }
 const sample='同桌 · Virtual Android 5588 共享测试'
 const source=path.join(files.dir,'hello-5588.txt')
 const tree='/sdcard/Download/LanPad5588'
 fs.writeFileSync(source,sample)
 device('shell','mkdir','-p',tree)
 device('push',source,tree+'/hello-5588.txt')
 async function shareTree(){
  await press('共享手机文件夹')
  await text('选择只读文件夹');shot('mobileFolder')
  await press('选择只读文件夹');await delay(45000)
  assert(connectedService(),'connection service should be active during system picker')
  for(let i=0;i<6;i++){
   const selected=await waitFor(rows=>{
    const allow=find(rows,'USE THIS FOLDER')
    const label=find(rows,'LanPad5588')
    if(allow?.enabled==='true'&&label&&rows.some(x=>x.text.includes('hello-5588')))return allow
    return label||find(rows,'Download')||find(rows,'Downloads')
   },'the synthetic test folder',6000,screens)
   tap(selected)
   if(selected.text==='USE THIS FOLDER')break
  }
  const permission=await waitFor(rows=>rows.some(n=>n.text.includes('Allow 同桌试用')&&n.text.includes('LanPad5588'))&&find(rows,'ALLOW'),'access to the synthetic folder',9000,screens)
  tap(permission)
  const confirm=await waitFor(rows=>rows.some(n=>n.text.includes('「LanPad5588」'))&&find(rows,'共享'),'confirm the same folder')
  tap(confirm)
 }
 const receiver=udp.createSocket('udp4'),errors=[]
 let browser,pg,actual
 try{
  // Explicit virtual Wi-Fi address translation ONLY in the temporary host fixture.
  // Same TLS comparison, pin, sessions, desktop assets, file APIs and signed APK.
  fs.copyFileSync(path.resolve(__dirname,'../assets.json'),path.join(files.dir,'assets.json'))
  const change=(file,a,b)=>{
   const f=path.join(files.dir,file),s=fs.readFileSync(f,'utf8')
   assert(s.includes(a));fs.writeFileSync(f,s.replaceAll(a,b))
  }
  change('server.js','10.0.2.2','10.0.2.17')
  change('phone-invites.js','headers={Origin:base,',"headers={Origin:'https://10.0.2.16:17652',Host:'10.0.2.16:17652',")
  receiver.on('message',(bytes,from)=>{
   if(from.address!=='127.0.0.1'||!/^LPD4\?[0-9a-f]{32}$/.test(bytes))return
   const probe=net.connect(17693,'127.0.0.1',()=>probe.write(bytes))
   let s=''
   probe.setTimeout(2000,()=>probe.destroy())
   probe.on('data',c=>s+=c);probe.on('error',()=>{})
   probe.on('end',()=>{
    if(!s.startsWith('LPD4!|'+bytes.toString().slice(5)+'|')||!s.includes('|17652|Android|0|1'))return
    actual=s
    try{receiver.send(s.replace('|17652|','|17692|'),from.port,from.address)}catch{}
   })
  })
  receiver.bind(17693,'127.0.0.1');await once(receiver,'listening')
  fs.writeFileSync(path.join(files.share,'PC-exchange.txt'),'PC to mobile, scoped folder')
  const h=await files.start('empty',[files.share],true,17693)
  assert.equal(h.info.urls[0],'10.0.2.17:17652')
  const local=async(op,params={})=>(await call(h.local,'/security',op?{op,...params}:{},{post:!!op})).json
  await local('alias',{alias:'会议室电脑'})
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
  pg=await browser.newPage({viewport:{width:1080,height:740}})
  pg.on('pageerror',e=>errors.push(e.message));pg.setDefaultTimeout(13000)
  await pg.goto(h.local.base+'/#'+h.local.headers['X-Admin'])
  const name='会议室电脑 · '+h.info.fingerprint.slice(0,4)
  device('shell','am','start','-W','-n',app+'/cn.lanpad.mobile.MainActivity')
  assert(!connectedService(),"no service while discovering")
  const who=await waitFor(nodes=>find(nodes,name),'desktop LPD4 name',18000)
  await pg.locator('#homeNearby .nearDevice').waitFor()
  assert(actual);assert((await pg.locator('#homeNearby .nearDevice').innerText()).includes('Android 手机'))
  const snap=async n=>collect&&pg.screenshot({path:path.join(__dirname,'pair-'+n+'.png'),animations:'disabled'})
  await snap('pcDevices');shot('mobilePC')
  console.log('PASS signed preview APK and desktop assets found each other over the isolated virtual adapter')
  tap(who)
  await pg.locator('#approvalTitle').waitFor()
  assert.equal(await pg.locator('#approvalTitle').innerText(),'附近的手机请求连接')
  const match=async selector=>{
   const code=await waitFor(nodes=>nodes.find(n=>/^\d{3} \d{3}$/.test(n.text)),'comparison on phone',10000)
   assert.equal(await pg.locator(selector+' .compareNumbers strong').innerText(),code.text)
  }
  await match('.approval');await snap('pcReview');shot('mobileWait')
  const q=(await local()).pending[0]
  assert(q.phone&&!q.docs&&q.method==='nearby')
  await pg.locator('#allowDevice').click()
  const share=pg.locator('#list').getByRole('button',{name:'向这台手机共享文件夹'})
  await share.waitFor()
  await text('共享手机文件夹')
  assert(Object.values((await local()).users[0].rights).every(v=>v==='-'))
  assert.equal((await local()).incoming.length,1)
  console.log('PASS phone → PC, matching TLS numbers, desktop approval, empty return channel')
  await snap('pcConnected');shot('mobileEmpty')
  await share.click();await pg.getByRole('button',{name:'选择文件夹并只读共享'}).click()
  await text('PC-exchange.txt');await text('只读')
  await press('上一级');await shareTree()
  await pg.locator('#roots').getByText('LanPad5588',{exact:true}).waitFor()
  await pg.locator('#roots').getByText('LanPad5588',{exact:true}).click()
  await pg.locator('#list .name').filter({hasText:'hello-5588.txt'}).waitFor()
  assert(!await pg.locator('#upload').isVisible())
  const spaces=pg.locator('#device')
  await spaces.waitFor()
  assert.equal(await spaces.locator('option:checked').innerText(),'选择协作设备')
  assert(await pg.locator('#note').isDisabled())
  await snap('pcShared')
  const row=(await local()).incoming[0]
  const readBack=(url,q={})=>call({base:h.local.base,headers:{Cookie:h.cookie}},'/peer/'+row.id+'/'+url,q)
  const phone=(await readBack('info')).json
  assert(phone.phone&&phone.reverse&&!phone.docs&&!phone.folders[0].write)
  assert.equal((await readBack('download',{fid:phone.folders[0].id,path:'hello-5588.txt'})).data.toString(),sample)
  await spaces.selectOption({value:''})
  await pg.waitForFunction(()=>!document.querySelector('#note').disabled)
  await pg.locator('#roots').getByText('LanPad5588',{exact:true}).click()
  assert.equal(await spaces.locator('option:checked').innerText(),'选择协作设备')
  console.log('PASS file-only phone shows an explicit workspace picker and can switch to local collaboration')
  console.log('PASS PC → mobile folder read only, mobile → PC signed-in HTTP/2 folder listing and byte-verified download')
  await press('管理手机共享');await press('停止共享')
  await until(async()=>!(await readBack('info')).json.folders.length)
  assert.equal((await readBack('download',{fid:phone.folders[0].id,path:'hello-5588.txt'})).status,403)
  const disconnect=pg.locator('#roots [title^="断开连接"]')
  await disconnect.click()
  await text('扫一扫')
  await until(async()=>!(await local()).users.length)
  await pg.locator('#pair').click()
  await pg.locator('#modal .nearDevice:enabled').first().click()
  await text('收到连接申请');await match('#modal')
  await snap('pcWait');shot('mobileReview')
  await press('确认连接');await text('共享手机文件夹')
  await share.waitFor();await delay(2500)
  assert.equal(await disconnect.count(),1)
  const connected=await local()
  assert.equal(connected.incoming.length,1);assert.equal(connected.users.length,1)
  assert.deepEqual(connected.users[0].rights,{});assert(!connected.users[0].docs)
  assert(!find(snapshot(),'管理手机共享'))
  console.log('PASS PC → phone with a pre-existing root, matching numbers, a single live device, no inherited grants')
  await disconnect.click();await text('扫一扫')
  await text(name);await press(name)
  await pg.locator('#approvalTitle').waitFor();await match('.approval')
  assert.equal(await pg.locator('#allowDevice').innerText(),'同意连接')
  await pg.locator('.approval .reviewOptions summary').click()
  await pg.locator('.approval select').selectOption('w')
  assert.equal(await pg.locator('#allowDevice').innerText(),'确认授权')
  await pg.locator('.approval .reviewOptions summary').click()
  assert.equal(await pg.locator('#allowDevice').innerText(),'同意连接')
  await pg.locator('#allowDevice').click();await text('共享手机文件夹')
  await disconnect.waitFor()
  assert(Object.values((await local()).users[0].rights).every(v=>v==='-'))
  await press('设备');await press('断开连接');await press('断开')
  await until(async()=>!(await local()).users.length)
  console.log('PASS optional permissions do not leak from collapsed desktop control, and phone logout clears both directions')
  await delay(600);assert(!connectedService(),"service must stop on disconnect")
  // Synthetic list entries are enabled only AFTER the real pairing tests.
  await crowd()
  const more='查看全部 3 台设备'
  const compact=await text(more)
  const hidden='连接 资料室 · FFFF'
  const list=snapshot()
  assert(find(list,'连接 这是一台用于测试长名称显示的电脑 · 0000'))
  assert(find(list,'扫一扫')&&!find(list,hidden))
  shot('compact')
  tap(compact)
  await text(hidden)
  await press('收起列表');await text(more)
  assert(!find(snapshot(),hidden));await text('扫一扫')
  console.log('PASS crowded device list, expand and collapse, QR still accessible')
  assert.deepEqual(errors,[])
 }finally{
  await browser?.close()
  try{receiver.close()}catch{}
 }
}
adapter(one,two,port,files.dir,test)
 .finally(()=>files.dispose())
 .catch(e=>{console.error(e.stack?.replace(/[0-9a-f]{26,}/gi,'[redacted]'));process.exitCode=1})
