'use strict'
// Dedicated AOSP test pair only. Start from the default display names and
// default controls. The test changes them, verifies discovery and restores them.
const assert=require('node:assert/strict')
const {previewDevice}=require('./android-device.cjs')
const {setTimeout:delay}=require('node:timers/promises')
const runAdb=require('node:util').promisify(require('node:child_process').execFile)
const [one,two,port]=process.argv.slice(2)
const a=previewDevice(one,port),b=previewDevice(two,port)
const auto='自动搜索附近设备',receive='接收附近设备的申请'
const who=d=>d.waitFor(nodes=>nodes.find(n=>n.text.startsWith('本机  '))?.text.slice(4),'device name')
const choose=async (d,key,value)=>{
 const sw=await d.waitFor(nodes=>nodes.find(n=>n.class==='android.widget.Switch'&&n['content-desc']===key),key)
 if((sw.checked==='true')!==value)d.tap(sw)
 await d.waitFor(nodes=>nodes.some(n=>n.class==='android.widget.Switch'&&n['content-desc']===key&&n.checked===String(value)),key)
}
async function settings(search,accept){
 await b.press('设置')
 await choose(b,auto,search);await choose(b,receive,accept)
 await b.press('关闭')
}
async function rename(value){
 await b.press('设置')
 await b.press(value?'本机名称 · Android 手机':'本机名称 · DeskQA')
 const field=await b.waitFor(rows=>rows.find(n=>n.class==='android.widget.EditText'),'name field')
 b.tap(field)
 if(value)b.input('text','DeskQA')
 else{
  b.input('keyevent','KEYCODE_MOVE_END')
  for(let i=0;i<6;i++)b.input('keyevent','KEYCODE_DEL')
 }
 await b.press('保存名称')
}
function serving(d){
 return d.device('shell','dumpsys','activity','services',d.app).includes('cn.lanpad.mobile.ConnectionService')
}
async function boundaries(aName,bName){
 const mark=rows=>rows.find(n=>/^\d{3} \d{3}$/.test(n.text))?.text
 const action=(serial,row)=>runAdb(process.env.LANPAD_ADB_PATH||'adb',[
  '-P',port||'5037','-s',serial,'shell','input','tap',String(row.x),String(row.y)
 ],{timeout:7000,windowsHide:true})
 // Launch both taps without waiting for ADB to finish the other one.
 const first=await a.text('连接 '+bName),second=await b.text('连接 '+aName)
 await Promise.all([action(one,first),action(two,second)])
 await delay(1300)
 const av=await a.waitFor(rows=>mark(rows)&&rows,'settled comparison on first phone')
 const bv=await b.waitFor(rows=>mark(rows)&&rows,'settled comparison on second phone')
 assert.equal(mark(av),mark(bv))
 assert.equal([a.find(av,'确认连接'),b.find(bv,'确认连接')].filter(Boolean).length,1)
 assert.equal([a.find(av,'取消连接'),b.find(bv,'取消连接')].filter(Boolean).length,1)
 assert(!serving(a)&&!serving(b))
 const recipient=a.find(av,'确认连接')?a:b
 await recipient.press('确认连接')
 for(const d of [a,b]){
  await d.text('等待对方共享文件夹')
  assert(serving(d))
 }
 await recipient.press('设备');await recipient.press('断开连接');await recipient.press('断开')
 await a.text('扫一扫');await b.text('扫一扫')
 assert(!serving(a)&&!serving(b))
 console.log('PASS simultaneous taps settle into one matched approval, one connection and no inherited folders')
 await a.press('连接 '+bName)
 await b.text('收到连接申请')
 const expires=Date.now()+92000
 assert.equal(await a.waitFor(mark,'sender digits'),await b.waitFor(mark,'recipient digits'))
 assert(!serving(a)&&!serving(b))
 // Keep both unlocked, untouched and in the foreground beyond the actual TTL.
 await delay(Math.max(0,expires-Date.now()))
 for(const d of [a,b]){
  await d.text('扫一扫')
  const rows=d.snapshot()
  assert(!d.find(rows,'确认连接')&&!d.find(rows,'取消连接')&&!serving(d))
 }
 await a.text('连接 '+bName);await b.text('连接 '+aName)
 console.log('PASS real 90-second unattended Android request expires and restores discovery on both phones')
}
async function run(){
 assert.notEqual(one,two)
 for(const [d,avd] of [[a,'LanPadQA'],[b,'LanPadQA2']]){
  d.checkPreview()
  assert.equal(d.device('emu','avd','name').split(/\s+/)[0],avd)
  assert.equal(d.device('shell','getprop','ro.build.version.sdk'),'35')
  await d.text('扫一扫')
 }
 const aName=await who(a),bName=await who(b)
 assert(bName.startsWith('Android 手机 · '))
 await a.text('连接 '+bName)
 if(process.env.LANPAD_NEARBY_TIMEOUT_TEST==='1')await boundaries(aName,bName)
 await settings(true,false)
 await b.text('已关闭接收申请 · 可在设置中开启')
 await a.text('暂未发现设备')
 assert(!a.find(a.snapshot(),'连接 '+bName))
 await b.press('连接 '+aName)
 await a.text('收到连接申请');await a.press('确认连接')
 for(const d of [a,b])await d.text('等待对方共享文件夹')
 await b.press('设备');await b.press('断开连接');await b.press('断开')
 await a.text('扫一扫');await b.text('扫一扫')
 assert(!serving(a)&&!serving(b))
 console.log('PASS hidden recipient absent from list, can still initiate')
 await settings(false,true)
 await b.text('点此搜索附近设备')
 await a.text('连接 '+bName)
 assert(!b.find(b.snapshot(),'连接 '+aName))
 await b.press('重新搜索');await b.text('连接 '+aName)
 console.log('PASS search off is independent of visibility, manual search still works')
 await a.press('连接 '+bName);await b.text('收到连接申请')
 b.input('keyevent','KEYCODE_HOME')
 await a.text('扫一扫')
 await a.text('暂未发现设备')
 b.device('shell','am','start','-W','-n',b.app+'/cn.lanpad.mobile.MainActivity')
 await b.text('扫一扫')
 assert(!b.find(b.snapshot(),'确认连接'))
 await settings(true,true)
 console.log('PASS moving the reviewing app to the background rejects and hides the request')
 await rename(true)
 const alias='DeskQA'+bName.slice(-7)
 await b.text('本机  '+alias);await a.text('连接 '+alias)
 await rename(false)
 await b.text('本机  '+bName);await a.text('连接 '+bName)
 console.log('PASS temporary nickname and reset, both device lists match')
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
