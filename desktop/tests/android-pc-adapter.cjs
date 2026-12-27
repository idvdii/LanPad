'use strict'
// Only the two disposable, named AOSP test instances. Nothing in the app
// depends on the adapter. Android's virtual Wi-Fi does not include the host.
const path=require('node:path'),net=require('node:net')
const assert=require('node:assert/strict')
const {execFileSync,spawn}=require('node:child_process')
const {once}=require('node:events')
const {randomBytes}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const {previewDevice}=require('./android-device.cjs')

function compile(dir){
 const sdk=process.env.ANDROID_HOME,jdk=process.env.JAVA_HOME
 assert(sdk&&jdk,'Set ANDROID_HOME and JAVA_HOME to build the isolated test adapter')
 const bin=tool=>path.join(jdk,'bin',tool+(process.platform==='win32'?'.exe':''))
 const d8=path.join(sdk,'build-tools','36.0.0','lib','d8.jar')
 const api=path.join(sdk,'platforms','android-37.0','android.jar')
 const src=path.resolve(__dirname,'../../android/qa/VirtualLan.java')
 const jar=path.join(dir,'VirtualLan.jar')
 const options={windowsHide:true,timeout:40000}
 execFileSync(bin('javac'),['--release','8','-Xlint:-options','-encoding','UTF-8','-d',dir,src],options)
 execFileSync(bin('java'),['-cp',d8,'com.android.tools.r8.D8','--release','--min-api','35',
  '--lib',api,'--output',jar,path.join(dir,'VirtualLan.class')],options)
 return jar
}
function signal(command){
 return new Promise((resolve,reject)=>{
  const socket=net.connect(17693,'127.0.0.1')
  socket.setTimeout(2000,()=>socket.destroy(Error('Adapter timeout')))
  socket.on('error',reject)
  socket.once('connect',()=>socket.write(command.padEnd(37,'.')))
  socket.on('data',data=>{if(command==='C')resolve(data[0]===1)})
  socket.once('end',()=>resolve(command==='X'))
 })
}
async function adapter(one,two,port,dir,run){
 assert.notEqual(one,two)
 const a=previewDevice(one,port),b=previewDevice(two,port)
 for(const [d,name,ip] of [[a,'LanPadQA','10.0.2.16'],[b,'LanPadQA2','10.0.2.17']]){
  d.checkPreview()
  assert.equal(d.device('emu','avd','name').split(/\s+/)[0],name)
  assert.equal(d.device('shell','getprop','ro.build.version.sdk'),'35')
  assert(d.device('shell','ip','-4','addr','show','dev','wlan0').includes('inet '+ip+'/'),'Unexpected virtual Wi-Fi address')
 }
 const jar=compile(dir)
 const remote='/data/local/tmp/LanPadQA-'+randomBytes(8).toString('hex')+'.jar'
 const adb=process.env.LANPAD_ADB_PATH||'adb',forwarded=[]
 let helper,exit,ready=false
 try{
  for(const d of [a,b])d.device('shell','am','force-stop',d.app)
  b.device('push',jar,remote)
  b.device('shell','chmod','444',remote)
  for(const n of [17692,17693]){
   b.device('forward','--no-rebind','tcp:'+n,'tcp:'+n)
   forwarded.push(n)
  }
  helper=spawn(adb,['-P',port,'-s',two,'shell','CLASSPATH='+remote,'app_process','/','VirtualLan'],
   {windowsHide:true,stdio:['ignore','pipe','ignore']})
  exit=once(helper,'exit')
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Virtual adapter did not start')),12000)
   let response=''
   helper.stdout.on('data',chunk=>{
    response+=chunk
    if(response.includes('READY VirtualLan')){clearTimeout(timer);ready=true;resolve()}
   })
   helper.once('error',reject)
   helper.once('exit',()=>{clearTimeout(timer);reject(Error('Virtual adapter stopped'))})
  })
  await run(a,async()=>assert(await signal('C')))
 }finally{
  if(ready&&helper.exitCode===null)await signal('X').catch(()=>{})
  if(exit)await Promise.race([exit,delay(2500,null,{ref:false})])
  if(helper&&helper.exitCode===null)helper.kill()
  for(const n of forwarded)b.device('forward','--remove','tcp:'+n)
  if(/^\/data\/local\/tmp\/LanPadQA-[0-9a-f]{16}\.jar$/.test(remote))b.device('shell','rm','-f',remote)
 }
}
module.exports={adapter}
