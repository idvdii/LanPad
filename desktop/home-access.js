'use strict'
const fs=require('node:fs'),os=require('node:os'),crypto=require('node:crypto')
const wire=require('./home-wire')

function folderStamp(dir){
 const st=fs.statSync(dir,{bigint:true})
 if(!st.isDirectory()||!st.ino||fs.realpathSync(dir)!==dir)throw Error('需要能识别原目录的本机文件系统。')
 return [st.dev,st.ino,st.birthtimeNs].join('/')
}

// One remote share, independent of the current local workspace, the list of
// LAN folders and the regular approval defaults. Only the owner API can turn
// it on. Neither an invitation nor a development/test flag opens a port.
module.exports=function homeAccess(ctx){
 const {configDir,isolated,emulator,locked,log,approvalChanged,sharedFolder,choose,peers,disconnectPeer}=ctx
 const test=isolated&&process.env.LANPAD_TEST_HOME==='1'
 const vault=require('./home-vault')(configDir,isolated)
 const label=()=>wire.deviceLabel(ctx.alias()||os.hostname())
 const options=()=>isolated?(test?[{ip:emulator?'10.0.2.2':'127.0.0.1',adapter:'测试专用回环',kind:'tailscale'}]:[]):wire.options()
 let host=null,saved=[],selection=null,notice='',unreadable=false
 let generation=0,loaded=false,chore=false,retry=0,working=false
 const nowSaved=()=>saved.filter(x=>x.expires>Date.now())
 const isPaused=()=>locked()||!loaded||ctx.stopping()
 const persistent=()=>({version:1,host,saved:nowSaved()})
 function changeSaved(fn){
  const next=fn(nowSaved())
  if(next.length>8)throw Error('已记住 8 台电脑，请先忘记其他电脑。')
  vault.save({...persistent(),saved:next})
  saved=next
 }
 function updateTrust(fn){
  const next=fn(host.trusted.filter(x=>x.expires>Date.now()))
  vault.save({...persistent(),host:{...host,trusted:next}})
  host.trusted=next
 }
 async function ensureVault(){
  if(unreadable)throw Error('本机远程配置不可读取，请先恢复原登录账户和配置。')
  if(!vault.persistent)throw Error('请使用同桌桌面应用保存远程授权。')
  await vault.unlock()
 }
 const visitor=require('./home-guest')({...ctx,locked:isPaused,test,getSaved:nowSaved,changeSaved,ensureVault,
  label,localHost:()=>host?.ip,notice:value=>{notice=value}})
 const listener=require('./home-listener')({...ctx,label,current:()=>host,updateTrust,ready,
  onFailure:reason=>{listener.stop();notice=reason;retry=Date.now()+10000}})

 function disable(reason){
  generation++
  const active=!!host
  host=null
  listener.stop()
  retry=0
  if(active){
   try{vault.save(persistent())}
   catch(error){
    // If a full disk prevented replacing the settings, fail closed on the
    // next start by invalidating the old encrypted file.
    vault.invalidate()
    saved=[]
    notice='无法保存远程设置，已停用并清理本机远程记录。'
    throw error
   }
   log(reason||'远程访问已关闭，已撤销对其他设备的信任')
  }
  approvalChanged()
 }
 function reset(){
  visitor.cancel()
  for(const [id,peer] of peers)if(peer.homeOptions)disconnectPeer(id,peer,'停止远程访问')
  disable('远程访问已重置')
 }
 function ready(){
  if(!host||isPaused())return false
  let good=false
  try{good=host.until>Date.now()&&folderStamp(host.folder)===host.stamp}catch{}
  if(!good){
   selection=null
   notice='远程文件夹已变化、不可用或证书已到期。请重新选择后再邀请。'
   try{disable('远程文件夹或身份已变化，停止访问')}catch{}
   return false
  }
  return true
 }
 function matching(profile){
  return options().some(o=>o.ip===profile.ip&&o.adapter===profile.adapter)
 }
 async function restore(){
  try{
   const state=await vault.load()
   if(state){
    if(state.version!==1||!Array.isArray(state.saved)||state.saved.length>8)throw Error()
    const keep=state.saved.filter(item=>item.expires>Date.now())
    for(const item of keep){
     if(!wire.invitation(['LPH1',item.addr,item.fp,'0'.repeat(48)].join('|'),test)||
      item.addr!==item.ip+':'+wire.port||!wire.hex(item.id,16)||!wire.hex(item.token,64)||
      !Number.isSafeInteger(item.expires)||typeof item.name!=='string')throw Error()
    }
    saved=keep
    const item=state.host
    // A reset can occur while the OS is still unwrapping the data key.
    if(item&&(generation!==0||locked())){
     vault.save(persistent())
    }else if(item){
     const cert=new crypto.X509Certificate(item.cert)
     if(!(isolated?options().some(x=>x.ip===item.ip):wire.range(item.ip))||
      !wire.hex(item.fid,16)||!Array.isArray(item.trusted)||item.trusted.length>12||
      !cert.checkIP(item.ip)||cert.fingerprint256.replaceAll(':','')!==item.fp||
      !cert.checkPrivateKey(crypto.createPrivateKey(item.key)))throw Error()
     item.until=Date.parse(cert.validTo)
     for(const record of item.trusted){
      if(!wire.hex(record.id,16)||!wire.hex(record.hash,64)||!Number.isSafeInteger(record.expires)||
       typeof record.name!=='string')throw Error()
     }
     host=item
     selection={folder:item.folder,stamp:item.stamp}
    }
   }
  }catch{
   host=null;saved=[];unreadable=true
   notice='无法读取本机远程记录。请检查系统凭据和配置文件，远程访问保持关闭。'
  }finally{loaded=true}
 }
 async function maintain(){
  listener.tick()
  if(!loaded||chore||!host||isPaused()||working)return
  chore=true
  try{
   if(!ready())return
   if(!matching(host)){
    if(listener.online())listener.stop()
    notice='原来的组网地址已离线。请恢复同一私人网络，或关闭后重新选择地址。'
    return
   }
   if(!listener.online()&&Date.now()>=retry){
    const prev=host
    await listener.start()
    if(host===prev&&listener.online())notice=''
   }
  }catch{
   notice='等待远程服务恢复，请检查私人网络和 17752 端口。'
   retry=Date.now()+10000
  }finally{chore=false}
 }
 const init=restore().then(maintain)
 setInterval(maintain,3000).unref()
 function summary(){
  return {enabled:!!host,online:listener.online(),count:listener.active().length}
 }
 function state(){
  return {...summary(),options:options(),locked:locked(),folder:selection?.folder||'',ip:host?.ip||'',
   name:label(),notice,until:listener.until(),active:listener.active(),
   trusted:(host?.trusted||[]).filter(x=>x.expires>Date.now()).map(({id,name,approvedIp,expires})=>({id,name,approvedIp,expires})),
   saved:nowSaved().map(({id,name,addr,expires})=>({id,name,addr,expires}))}
 }
 async function enable(ip,res){
  if(host)throw Error('请先关闭原来的远程访问。')
  if(!selection)throw Error('请先选择一个只读文件夹。')
  const net=options().find(n=>n.ip===ip)
  if(!net)throw Error('没有找到所选组网地址，请刷新后重试。')
  const before=generation
  await ensureVault()
  const created=Date.now()
  const cert=await require('selfsigned').generate([{name:'commonName',value:'LanPad Home'}],{
   keyType:'ec',curve:'P-256',algorithm:'sha256',
   notBeforeDate:new Date(created-300000),notAfterDate:new Date(created+365*86400000),
   extensions:[{name:'subjectAltName',altNames:[{type:7,ip}]}]
  })
  if(res.destroyed||generation!==before||isPaused())throw Error('已取消启用。')
  const leaf=new crypto.X509Certificate(cert.cert)
  if(folderStamp(selection.folder)!==selection.stamp)throw Error('所选文件夹已变更，请重新选择。')
  const next={...selection,ip,adapter:net.adapter,fp:leaf.fingerprint256.replaceAll(':',''),
   cert:cert.cert,key:cert.private,until:Date.parse(leaf.validTo),trusted:[],fid:crypto.randomBytes(8).toString('hex')}
  if(!matching(next))throw Error('所选的组网连接已变化，请刷新。')
  host=next
  try{
   await listener.start()
   if(host!==next||isPaused()||!listener.online()||res.destroyed)throw Error('已取消启用。')
   vault.save(persistent())
   log('已开启远程访问，仅共享指定的只读文件夹')
   approvalChanged()
  }catch(e){
   if(host===next){host=null;listener.stop()}
   throw e
  }
 }
 async function control(get,r,res){
  await init
  const op=get('op'),id=get('id')
  if(op==='state')return state()
  if(op==='disable'){disable();if(!unreadable)notice='';return state()}
  if(isPaused())throw Error('请先解除紧急锁定。')
  if(op==='connect')return visitor.connect(get,r.headers,res)
  if(op==='forget'){notice='';await visitor.forget(id);return state()}
  if(op==='revoke'){
   if(!host?.trusted.some(t=>t.id===id))throw Error('这台设备的信任已失效。')
   listener.revoke(id);log('已移除远程信任');return state()
  }
  if(op==='disconnect'){listener.disconnect(id);return state()}
  if(op==='cancel'){listener.cancel();return state()}
  if(working)throw Error('请先完成当前操作。')
  if(op==='invite')return listener.issue()
  if(unreadable)throw Error(notice)
  working=true
  try{
   if(op==='folder'){
    if(host)throw Error('更换文件夹前请先关闭远程访问。')
    const before=generation
    const selected=await choose(res)
    if(res.destroyed||generation!==before||isPaused())throw Error('已取消选择。')
    const folder=sharedFolder(selected)
    selection={folder,stamp:folderStamp(folder)}
   }else if(op==='enable')await enable(get('ip'),res)
   else throw Error('不支持的远程操作。')
   notice=''
   return state()
  }finally{working=false}
 }
 function shutdown(){
  visitor.cancel()
  listener.stop()
 }
 return {summary,control,reset,shutdown}
}
