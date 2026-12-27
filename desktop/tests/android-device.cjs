'use strict'
// Only permit a developer-specified emulator with the expected preview build.
const {spawnSync}=require('node:child_process')
const {setTimeout:delay}=require('node:timers/promises')
function previewDevice(serial,port='5037',native=false){
  const app=native?'cn.lanpad.mobile.preview.reader':'cn.lanpad.mobile.preview'
  const adb=process.env.LANPAD_ADB_PATH||'adb'

  function device(...args){
    const r=spawnSync(adb,['-P',port,'-s',serial,...args.map(String)],{
      timeout:15000,windowsHide:true,encoding:'utf8',maxBuffer:4194304
    })
    // Do not echo command arguments, login codes or the emulator's UI tree.
    if(r.status!==0)throw Error('ADB action failed. Check the isolated emulator and platform-tools.')
    return r.stdout.trim()
  }
  const input=(...args)=>device('shell','input',...args)
  function snapshot(packages=[app]){
    const xml=device('exec-out','uiautomator','dump','/dev/tty')
    const nodes=[]
    for(const [raw] of xml.matchAll(/<node\b[^>]*>/g)){
      const entry=Object.fromEntries([...raw.matchAll(/([\w-]+)="([^"]*)"/g)].map(([,k,v])=>[k,v]))
      if(!packages.includes(entry.package))continue
      const rect=entry.bounds?.match(/\d+/g)?.map(Number)
      if(rect?.length!==4||rect[2]<=rect[0]||rect[3]<=rect[1])continue
      nodes.push({...entry,rect,x:Math.floor((rect[2]+rect[0])/2),y:Math.floor((rect[3]+rect[1])/2)})
    }
    return nodes
  }
  async function waitFor(test,label,ms=16000,packages){
    const end=Date.now()+ms
    do{
      const visible=snapshot(packages)
      const result=test(visible)
      if(result)return result
      await delay(320)
    }while(Date.now()<end)
    throw Error('Did not find '+label+' in the isolated preview app.')
  }
  const find=(nodes,text)=>nodes.find(n=>n.text===text||n['content-desc']===text)
  const text=label=>waitFor(nodes=>find(nodes,label),label)
  function tap(node){input('tap',node.x,node.y)}
  async function press(label){tap(await text(label))}
  function checkPreview(){
    if(!/^emulator-\d{4,5}$/.test(serial)||!/^\d{1,5}$/.test(port)||+port<1||+port>65535){
      throw Error('Supply a dedicated Android emulator serial and optional ADB port.')
    }
    if(device('shell','getprop','ro.boot.qemu')!=='1')throw Error('Emulator required')
    if(native&&Number(device('shell','getprop','ro.build.version.sdk'))<28)throw Error('Reader probe requires API 28+')
    if(!device('shell','pm','path',app).startsWith('package:'))throw Error('Install the preview APK on the emulator first')
    const pkg=device('shell','dumpsys','package',app)
    if(!pkg.includes('versionName='+require('../package.json').version))throw Error('Unexpected preview version')
  }
  return {checkPreview,app,native,device,input,snapshot,waitFor,find,text,tap,press}
}
const [serial,port]=process.argv.slice(2)
module.exports={previewDevice,...previewDevice(serial,port,process.argv.includes('--native'))}
