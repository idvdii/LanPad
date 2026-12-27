'use strict'

const https=require('node:https'),tls=require('node:tls')
const {comparison}=require('./nearby')

// The phone remains the file client even when the desktop initiates. Its
// pinned HTTPS response and its authenticated return channel can arrive in
// either order. Publish just the one reverse peer after both are ready.
module.exports=function phoneInvites({random,preflight,loginFailure,revoke,approvalChanged}){
 const outgoing=new Map(),waiting=new Map()
 const unavailable='手机连接已中断，请刷新附近的设备后重试。'
 const timeout='未能建立手机文件连接，请在手机上打开同桌后重试。'
 function start({row,port,device,alias,res,notify}){
  const [ip,num]=row.addr.split(':')
  const base='https://'+row.addr
  const controller=new AbortController()
  return new Promise((resolve,reject)=>{
   const state={ip,ticket:random(),expires:Date.now()+90000,fail,finish}
   outgoing.set(row.fp,state)
   state.timer=setTimeout(()=>fail(Error('手机未及时确认，请重新连接。')),90000)
   function remove(){
    if(outgoing.get(row.fp)!==state)return false
    clearTimeout(state.timer)
    outgoing.delete(row.fp)
    waiting.delete(state.user)
    return true
   }
   function fail(error){
    if(!remove())return
    controller.abort()
    if(state.user)revoke(state.user,'手机连接未完成')
    reject(error)
   }
   function finish(){
    if(!state.accepted||!state.peer||!remove())return
    approvalChanged()
    resolve(state.peer)
   }
   res.once('close',()=>{
    if(res.writableFinished)return
    fail(Error('已取消连接'))
    if(state.user)revoke(state.user,'取消手机连接')
   })
   async function send(){
    const ca=await preflight(ip,num,row.fp,controller.signal)
    if(controller.signal.aborted)return
    const headers={Origin:base,'X-LanPad':'1','X-Nearby-Host':row.fp,
     'X-Nearby-Device':device,'X-Nearby-Alias':encodeURIComponent(alias),
     'X-Nearby-Port':String(port),'X-Nearby-Return':state.ticket}
    const req=https.request(base+'/nearby-request',{
     method:'POST',ca,agent:false,signal:controller.signal,headers,
     checkServerIdentity:(host,cert)=>tls.checkServerIdentity(host,cert)||
      (cert.fingerprint256?.replaceAll(':','')===row.fp?undefined:Error(unavailable))
    },up=>{
     if(up.statusCode!==200)return loginFailure(up,fail,true)
     let body=''
     up.setEncoding('utf8')
     up.on('data',chunk=>{
      if(body.length+chunk.length>1024)return fail(Error(unavailable))
      body+=chunk
     })
     up.once('error',()=>fail(Error(unavailable)))
     up.once('end',()=>{
      let reply
      try{reply=JSON.parse(body)}catch{}
      if(!state.user||reply?.ok!==true)return fail(Error(unavailable))
      state.accepted=true
      finish()
     })
    })
    req.once('socket',socket=>socket.once('secureConnect',()=>{
     state.local=socket.localAddress
     try{notify(comparison(socket))}
     catch{fail(Error('无法核对本次连接，请重新连接。'))}
    }))
    req.on('error',()=>fail(Error(unavailable)))
    req.end()
   }
   send().catch(()=>fail(Error('手机已离线或设备标识已变化，请刷新附近的设备。')))
  })
 }
 // Claim once, only on the original pair of IP addresses and while the
 // initiating HTTPS connection is waiting for the phone's approval.
 function confirm(r,user){
  const state=outgoing.get(user.nearbyPeer)
  if(!state||state.user||!state.local||state.local!==r.socket.localAddress||
   state.ip!==user.ip||Date.now()>=state.expires||
   r.headers['x-nearby-return']!==state.ticket)return false
  state.user=user
  clearTimeout(state.timer)
  state.timer=setTimeout(()=>state.fail(Error(timeout)),15000)
  waiting.set(user,state)
  return true
 }
 function expectReturn(user){
  // Phone-initiated connections also need a channel, even with no folders.
  const timer=setTimeout(()=>revoke(user,'手机文件连接超时'),15000)
  waiting.set(user,{timer})
 }
 function opened(user,id,addr){
  const state=waiting.get(user)
  if(!state)return
  if(!state.finish){clearTimeout(state.timer);waiting.delete(user);return}
  state.peer={id,addr,grant:user.id}
  state.finish()
 }
 function disconnected(user){
  const state=waiting.get(user)
  if(!state)return
  clearTimeout(state.timer)
  waiting.delete(user)
  state.fail?.(Error(unavailable))
 }
 function cancel(fp){
  outgoing.get(fp)?.fail(Error('对方也在连接，请在本机确认对方的申请。'))
 }
 function clear(){
  for(const state of outgoing.values())state.fail(Error('连接设置已变化，请重新连接。'))
  for(const user of waiting.keys())revoke(user,'手机连接已取消')
 }
 return {start,confirm,expectReturn,opened,disconnected,cancel,clear,pending:user=>waiting.has(user)}
}
