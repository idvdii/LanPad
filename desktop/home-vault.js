'use strict'
// The desktop utility process owns the files. Only the Electron main process
// can wrap or unwrap the data key. Neither one sends it to the renderer.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const prefix=Buffer.from('LanPad-home-v1\n')
const unavailable='系统凭据存储不可用，远程访问保持关闭。请检查当前登录账户。'
const broken='无法读取本机远程设置，已停止远程访问。请检查本机账户和配置文件。'
function atomic(file,bytes){
 const tmp=file+'.'+crypto.randomBytes(12).toString('hex')
 try{
  fs.writeFileSync(tmp,bytes,{mode:0o600,flag:'wx',flush:true})
  fs.renameSync(tmp,file)
 }catch{
  try{fs.unlinkSync(tmp)}catch{}
  throw Error('无法保存远程设置，请检查磁盘空间和用户目录权限。')
 }
}
function protect(envelope){
 const id=crypto.randomUUID(),port=process.parentPort
 return new Promise((resolve,reject)=>{
  const finish=data=>{
   clearTimeout(timer)
   port.off('message',reply)
   if(!data||!/^[0-9a-f]{64}$/.test(data.key)||!data.envelope)return reject(Error(unavailable))
   resolve(data)
  }
  const reply=event=>{
   if(event.data?.type==='home-unlocked'&&event.data.id===id)finish(event.data)
  }
  const timer=setTimeout(()=>finish(),30000)
  port.on('message',reply)
  port.postMessage({type:'home-unlock',id,envelope})
 })
}

module.exports=function vault(dir,isolated){
 const desktop=!!process.parentPort&&process.env.LANPAD_DESKTOP==='1'
 // Tests never access the real profile. Standalone Node deployments can
 // approve temporary visits, but cannot persist trust without OS storage.
 const persistent=desktop||isolated
 const base=path.join(dir,isolated?'home-test-v1':'home-v1')
 const file=base+'.bin',envelopeFile=base+'.key'
 let key,busy
 async function unlock(){
  if(!persistent||key)return
  if(busy)return busy
  busy=(async()=>{
   fs.mkdirSync(dir,{recursive:true,mode:0o700})
   let blob=''
   if(fs.existsSync(envelopeFile)){
    if(fs.statSync(envelopeFile).size>16384)throw Error(broken)
    blob=fs.readFileSync(envelopeFile,'ascii')
    if(!blob)throw Error(broken)
   }else if(fs.existsSync(file))throw Error(broken)
   if(desktop){
    const result=await protect(blob)
    if(result.envelope!==blob)atomic(envelopeFile,result.envelope)
    key=Buffer.from(result.key,'hex')
   }else{
    // A disposable key, only for tests confined to loopback.
    if(blob&&!/^[0-9a-f]{64}$/.test(blob))throw Error(broken)
    const testKey=blob||crypto.randomBytes(32).toString('hex')
    if(!blob)atomic(envelopeFile,testKey)
    key=Buffer.from(testKey,'hex')
   }
  })()
  try{await busy}finally{busy=null}
 }
 async function load(){
  if(!persistent||!fs.existsSync(file))return
  await unlock()
  try{
   if(fs.statSync(file).size>256*1024)throw Error()
   const bytes=fs.readFileSync(file)
   if(!bytes.subarray(0,prefix.length).equals(prefix))throw Error()
   const start=prefix.length
   const decrypt=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(start,start+12))
   decrypt.setAAD(prefix)
   decrypt.setAuthTag(bytes.subarray(-16))
   const raw=Buffer.concat([decrypt.update(bytes.subarray(start+12,-16)),decrypt.final()])
   return JSON.parse(raw.toString('utf8'))
  }catch{throw Error(broken)}
 }
 function save(value){
  if(!persistent)return
  if(!key)throw Error(unavailable)
  const iv=crypto.randomBytes(12),encrypt=crypto.createCipheriv('aes-256-gcm',key,iv)
  encrypt.setAAD(prefix)
  const bytes=Buffer.concat([prefix,iv,encrypt.update(JSON.stringify(value),'utf8'),encrypt.final(),encrypt.getAuthTag()])
  if(bytes.length>256*1024)throw Error('远程设备记录过多，请先移除不再使用的设备。')
  atomic(file,bytes)
 }
 function invalidate(){
  if(!persistent)return
  try{fs.unlinkSync(file)}catch(e){
   if(e.code!=='ENOENT')throw Error('无法停用已保存的远程设置，请检查配置目录权限。')
  }
 }
 return {load,unlock,save,invalidate,persistent}
}
