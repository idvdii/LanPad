'use strict'
// Run ONLY on two disposable AOSP 35 test emulators with the signed preview.
// Uses their virtual Wi-Fi (no injected discovery), the system tree chooser
// and MediaStore. Leaves synthetic samples on the disposable guests.
const {previewDevice}=require('./android-device.cjs')
const {setTimeout:delay}=require('node:timers/promises')
const {randomBytes,createHash}=require('node:crypto')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const [one,two,port]=process.argv.slice(2)
const a=previewDevice(one,port),b=previewDevice(two,port)
const system=[a.app,'com.android.documentsui','com.android.permissioncontroller','android']
const runId=randomBytes(3).toString('hex')
function capture(d,label){
 if(!process.env.LANPAD_PAIR_SCREENS)return
 const image=require('node:child_process').execFileSync(process.env.LANPAD_ADB_PATH||'adb',
  ['-P',port||'5037','-s',d===a?one:two,'exec-out','screencap','-p'],{windowsHide:true,maxBuffer:4194304})
 assert.equal(image.toString('ascii',1,4),'PNG')
 fs.writeFileSync(path.join(__dirname,'phone-pair-'+label+'.png'),image)
}
const file=d=>'LanPad-'+(d===a?'a':'b')+runId+'.bin'
const folder=d=>'LPNearby'+(d===a?'A':'B')
const nested='项目 + 资料'
const note='读我 #1 + 50%.md'
const marker='来自另一部手机'+runId
const service=d=>d.device('shell','dumpsys','activity','services',d.app).includes('cn.lanpad.mobile.ConnectionService')
const mobileName=async d=>d.waitFor(nodes=>nodes.find(n=>n.text.startsWith('本机  '))?.text.slice(4),'local display name')
const locate=async(d,name)=>d.text('连接 '+name)
function check(d,avd){
 d.checkPreview()
 const model=d.device('emu','avd','name').split(/\s+/)[0]
 assert.equal(model,avd,'Use the two dedicated test emulators')
 assert.equal(d.device('shell','getprop','ro.build.version.sdk'),'35')
 assert.match(d.device('shell','ip','-4','addr','show','dev','wlan0'),/inet 10\.0\.2\.\d+\//)
}
function prepare(d,scratch){
 const bin=path.join(scratch,file(d)),bytes=randomBytes(1024*1024+123)
 const dir='/sdcard/Download/'+folder(d)
 fs.writeFileSync(bin,bytes)
 d.device('shell','mkdir','-p',dir)
 d.device('push',bin,dir+'/'+file(d))
 if(d===a){
  // Unicode, spaces, literal plus/percent and a URL fragment character
  // must survive both directory lookup and preview.
  const markdown=path.join(scratch,'sample.md')
  fs.writeFileSync(markdown,'# 同桌测试\n\n'+marker+'\n')
  d.device('push',markdown,dir+'/'+nested+'/'+note)
 }
 d.device('shell','am','force-stop',d.app)
 d.device('shell','am','start','-W','-n',d.app+'/cn.lanpad.mobile.MainActivity')
 return createHash('sha256').update(bytes).digest('hex')
}
async function request(from,to){
 const name=await mobileName(to)
 from.tap(await locate(from,name))
 const mark=async d=>d.waitFor(nodes=>nodes.find(n=>/^\d{3} \d{3}$/.test(n.text))?.text,'comparison digits')
 assert.equal(await mark(from),await mark(to),'both ends of a TLS request should agree')
 await to.text('收到连接申请')
 assert(!service(from)&&!service(to))
}
async function empty(d){
 await d.text('等待对方共享文件夹')
 const rows=d.snapshot()
 assert(d.find(rows,'共享手机文件夹'))
 assert(!d.find(rows,'管理手机共享')&&!d.find(rows,'上传文件')&&service(d))
}
async function choose(d,hold=0){
 const target=folder(d)
 await d.press('共享手机文件夹')
 await d.press('选择只读文件夹')
 if(hold)await delay(hold)
 assert(service(d),'connection must stay active in the system folder chooser')
 const pick=(fn,label)=>d.waitFor(fn,label,10000,system)
 let used=false
 for(let tries=0;tries<5;tries++){
  const item=await pick(rows=>{
   const use=d.find(rows,'USE THIS FOLDER')
   if(!use)return null
   const f=d.find(rows,target)
   if(use.enabled==='true'&&f){
    // Only select the synthetic directory under Download, never another tree.
    return rows.some(n=>n.text===file(d)||n.text===file(d).slice(0,-4))?use:null
   }
   if(f)return f
   const root=d.find(rows,'Download')||d.find(rows,'Downloads')
   if(root)return root
   const up=rows.find(n=>n.text==='Android SDK built for x86_64')
   return up||d.find(rows,'Show roots')
  },'a dedicated QA directory in DocumentsUI')
  d.tap(item)
  if(item.text==='USE THIS FOLDER'){used=true;break}
  await delay(350)
 }
 assert(used,'Could not select test folder')
 const approve=await pick(rows=>rows.some(n=>n.text.includes('Allow 同桌试用')&&n.text.includes(target))&&d.find(rows,'ALLOW'),'confirmation for this exact test folder')
 d.tap(approve)
 const share=await pick(rows=>rows.some(n=>n.text.includes('「'+target+'」'))&&d.find(rows,'共享'),'in-app share confirmation')
 d.tap(share)
 await d.text('管理手机共享')
}

async function download(from,to,digest){
 const row=await to.text(folder(from))
 if(!to.find(to.snapshot(),'只读'))to.tap(row)
 await to.text('只读')
 await to.text(file(from))
 const list=to.snapshot()
 assert(!to.find(list,'上传文件'))
 await to.press('更多操作 · '+file(from))
 await to.press('下载到手机')
 const done=await to.waitFor(rows=>rows.find(n=>n['resource-id']?.includes('permission_deny'))||
   rows.find(n=>n.text.includes('已保存到')),'downloads notification or success',15000,system)
 if(done.package.endsWith('.permissioncontroller'))to.tap(done)
 await to.waitFor(rows=>rows.some(n=>n.text.includes('已保存到')),'download completion')
 const copy=to.device('shell','sha256sum','/sdcard/Download/同桌/'+file(from)).split(' ')[0]
 assert.equal(copy,digest)
 await to.press('文件');await to.text(file(from))
}
async function exit(d,other){
 await d.press('设备');await d.press('断开连接');await d.press('断开')
 await d.text('扫一扫');await other.text('扫一扫')
 assert(!service(d)&&!service(other))
}
async function run(){
 assert.notEqual(one,two);check(a,'LanPadQA');check(b,'LanPadQA2')
 const scratch=fs.mkdtempSync(path.join(__dirname,'stage-phone-pair-'))
 try{
  const first=prepare(a,scratch),second=prepare(b,scratch)
  await locate(a,await mobileName(b));await locate(b,await mobileName(a))
  assert(!service(a)&&!service(b))
  capture(a,'home')
  console.log('PASS two actual preview apps found each other over virtual Wi-Fi')
  await request(a,b);await a.press('取消连接');await b.text('扫一扫')
  await request(b,a);await a.press('拒绝');await b.text('扫一扫')
  console.log('PASS comparison, cancellation and rejection, no background grant')
  await request(a,b);capture(a,'sent');capture(b,'review');await b.press('确认连接')
  await empty(a);await empty(b);capture(b,'empty')
  await choose(a,14000);await choose(b)
  await download(a,b,first);await download(b,a,second);capture(b,'files')
  console.log('PASS two independently selected SAF folders, both read-only, both downloads matched SHA-256')
  await b.press(nested);await b.text('只读')
  await b.press(note);await b.text('查看原文')
  await b.waitFor(rows=>rows.some(n=>n.text.includes(marker)),'nested document preview')
  console.log('PASS nested Unicode directory and Markdown preview with literal plus, percent, space and hash')
  await a.press('管理手机共享');await a.press('停止共享')
  await b.text('等待对方共享文件夹')
  const revoked=b.snapshot()
  assert(!b.find(revoked,'关闭预览')&&!b.find(revoked,note)&&!b.find(revoked,marker))
  await b.text('管理手机共享')
  await a.press('刷新目录');await a.text(file(b))
  await exit(a,b)
  await request(b,a);await a.press('确认连接')
  await empty(a);await empty(b);await exit(b,a)
  console.log('PASS independent revocation, disconnect both ways, reverse initiation, no carried grants or service')
 }finally{
  if(path.dirname(scratch)===__dirname&&path.basename(scratch).startsWith('stage-phone-pair-')){
   fs.rmSync(scratch,{recursive:true,force:true,maxRetries:3})
  }
 }
}
run().catch(e=>{console.error(e.stack?.replace(/[a-f0-9]{26,}/gi,'[redacted]'));process.exitCode=1})
