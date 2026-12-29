'use strict'
// A private HTTPS origin with a tiny, read-only API. This listener never
// dispatches to the normal /login, owner page, document or reverse channels.
const https=require('node:https')
const fs=require('node:fs')
const crypto=require('node:crypto')
const path=require('node:path')
const {WebSocketServer}=require('ws')
const {stream}=require('./file-stream')
const reader=require('./directory-reader')
const {port,lifetime,range,hex,deviceLabel}=require('./home-wire')
const random=n=>crypto.randomBytes(n).toString('hex')
const digest=secret=>crypto.createHash('sha256').update(secret).digest('hex')
const matches=(secret,hash)=>hex(hash,64)&&crypto.timingSafeEqual(Buffer.from(digest(secret)),Buffer.from(hash))
const address=ip=>ip+':'+port

function reply(res,value,status=200){
 if(res.destroyed||res.writableEnded)return
 if(res.headersSent)return res.destroy()
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
 res.end(JSON.stringify(value))
}
function fail(res,code){
 reply(res,({400:'请求格式不正确',401:'请重新连接',403:'没有此操作权限',404:'内容已变化',
  423:'远程访问已暂停',429:'请求过于频繁，请稍后再试'})[code]||'请稍后重试',code)
}

module.exports=function listener({pending,approvalChanged,log,visibleName,resolvePath,
 current,updateTrust,ready,duration,label,onFailure,isolated}){
 const wss=new WebSocketServer({noServer:true,maxPayload:512,perMessageDeflate:false})
 const sessions=new Map(),limits=new Map()
 let server,invite,opening,room,activeGeneration=0
 const online=()=>!!server?.listening&&!!current()
 function checkSource(r){
  const host=current()
  if(!host||!online()||r.headers.host!==address(host.ip)||!r.socket.encrypted)return false
  const {remoteAddress:from,localAddress:to}=r.socket
  if(isolated)return from==='127.0.0.1'&&to==='127.0.0.1'
  if(host.ip!==to)return false
  // Traffic to a shared-range overlay address must return through that
  // network. A normal routed private site may have multiple private subnets.
  return !!range(to)&&range(to)===range(from)
 }
 function cancel(){
  invite=null
  for(const q of pending.values())if(q.method==='home')q.finish(false)
 }
 function issue(){
  if(!online()||!ready())throw Error('请先启用远程访问，确认组网和目录可用。')
  cancel()
  const host=current(),secret=random(24),expires=Date.now()+600000
  invite={hash:digest(secret),expires}
  return {code:['LPH1',address(host.ip),host.fp,secret].join('|'),expires}
 }
 function sessionInfo(s){
  const {id,name,ip,expire,trustId}=s
  return {id,name,ip,expire,trustId}
 }
 function active(){return [...sessions.values()].map(sessionInfo)}
 function end(s,reason){
  if(!s||!sessions.delete(s.token))return
  for(const ws of s.sockets)ws.terminate()
  for(const res of s.reads)res.destroy()
  log(reason||'远程访问已断开',s)
  approvalChanged()
 }
 function disconnect(id){
  const item=[...sessions.values()].find(s=>s.id===id)
  if(!item)throw Error('远程会话已结束。')
  end(item)
 }
 function revoke(id){
  updateTrust(list=>list.filter(item=>item.id!==id))
  for(const s of sessions.values())if(s.trustId===id)end(s,'远程信任已撤销')
 }
 function stop(){
  activeGeneration++
  cancel()
  for(const s of sessions.values())end(s,'远程访问已停止')
  const old=server
  server=null
  limits.clear()
  if(!old)return
  old.close()
  old.closeAllConnections()
 }
 function session(r){
  const token=r.headers.cookie?.split(/; */).find(v=>v.startsWith('lp'+port+'='))?.split('=')[1]
  const s=sessions.get(token)
  if(!s||s.ip!==r.socket.remoteAddress)return
  if(s.expire<=Date.now()){end(s,'远程会话到期');return}
  return s
 }
 function info(){
  const host=current()
  return {ok:true,remote:true,host:false,docs:false,reverse:false,phone:false,filesOnlySync:true,device:label(),room,
   folders:[{id:host.fid,name:path.basename(host.folder),write:false}]}
 }
 function approve(req,res,remember,ip,name){
  return new Promise(resolve=>{
   const id=random(8),expire=Date.now()+90000
   const q={id,method:'home',name,ip,expire,remember,folder:current().folder,acl:new Map(),docs:false}
   const abort=()=>q.finish(false)
   const timer=setTimeout(abort,90000)
   q.finish=(ok,persist=false)=>{
    if(!pending.delete(id))return
    clearTimeout(timer)
    res.off('close',abort)
    approvalChanged()
    const allowed=ok&&!res.destroyed&&Date.now()<expire
    if(!allowed)log('远程申请已拒绝、撤回或过期',q)
    resolve({allowed,persist:allowed&&remember&&persist})
   }
   pending.set(id,q)
   res.once('close',abort)
   log('收到远程访问申请',q)
   approvalChanged()
  })
 }
 function credential(value){
  const [id,token,...extra]=String(value||'').split('.')
  if(!hex(id,16)||extra.length||!hex(token,64))return
  const item=current().trusted.find(x=>x.id===id&&x.expires>Date.now())
  if(item&&matches(token,item.hash))return item
 }
 function budget(ip){
  const now=Date.now()
  let row=limits.get(ip)
  if(!row||now>=row.until){
   if(!row&&limits.size>=256)return false
   limits.set(ip,row={until:now+60000,count:0})
  }
  return ++row.count<=20
 }
 async function login(r,res,forget){
  const ip=r.socket.remoteAddress,h=r.headers,generation=activeGeneration
  if(!budget(ip))return fail(res,429)
  const usingTrust='x-home-trust' in h,usingInvite='x-home-invite' in h
  if(usingTrust===usingInvite)return fail(res,401)
  if(forget){
   const trust=usingTrust&&credential(h['x-home-trust'])
   if(!trust)return fail(res,401)
   revoke(trust.id)
   return reply(res,true)
  }
  if(sessions.size>=12)return fail(res,429)
  let trust,issued,name
  if(usingTrust){
   trust=credential(h['x-home-trust'])
   if(!trust)return fail(res,401)
   name=trust.name
  }else{
   if(!invite||invite.expires<=Date.now()||!hex(h['x-home-invite'],48)||
      !matches(h['x-home-invite'],invite.hash))return fail(res,401)
   if(pending.size>=12||[...pending.values()].some(q=>q.method==='home'))return fail(res,429)
   name=deviceLabel(decodeURIComponent(h['x-device']||''))
   invite=null // one request consumes this invitation, even after a denial
   const review=await approve(r,res,h['x-home-remember']==='1',ip,name)
   if(!review.allowed)return fail(res,403)
   if(generation!==activeGeneration||!online()||!ready())return fail(res,423)
   if(res.destroyed)return
   if(sessions.size>=12)return fail(res,429)
   if(review.persist){
    if(current().trusted.filter(x=>x.expires>Date.now()).length>=12)return fail(res,429)
    const id=random(8),token=random(32),expires=Math.min(Date.now()+lifetime,current().until)
    trust={id,name,approvedIp:ip,expires,hash:digest(token)}
    updateTrust(list=>list.filter(t=>t.expires>Date.now()).concat(trust))
    issued={id,token,expires}
   }
  }
  if(trust)for(const old of sessions.values())if(old.trustId===trust.id)end(old,'已由新的远程会话接替')
  const now=Date.now()
  const s={name,ip,id:random(8),token:random(24),trustId:trust?.id||'',created:now,
   expire:Math.min(now+duration(),trust?.expires||Infinity,current().until),sockets:new Set(),reads:new Set()}
  sessions.set(s.token,s)
  res.once('close',()=>{
   if(res.writableFinished)return
   end(s,'远程连接已取消')
   if(issued&&generation===activeGeneration&&current()){
    try{revoke(issued.id)}catch{onFailure('远程设置保存失败，请关闭后重新授权。')}
   }
  })
  log(trust&&!issued?'已信任设备远程连接':issued?'远程连接并记住设备':'已批准单次远程访问',s)
  res.setHeader('Set-Cookie','lp'+port+'='+s.token+'; HttpOnly; Path=/; SameSite=Strict; Secure')
  reply(res,{...info(),...(issued?{trusted:issued}:{})})
  approvalChanged()
 }
 async function handle(r,res){
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'")
  if(!checkSource(r)||!r.url.startsWith('/')||r.url.startsWith('//'))return fail(res,403)
  const origin='https://'+r.headers.host
  const u=new URL(r.url,origin),api=u.pathname
  if(u.origin!==origin||r.headers['transfer-encoding']||Number(r.headers['content-length']||0)!==0)return fail(res,400)
  const post=r.method==='POST'
  if(post&&(r.headers.origin!==origin||r.headers['x-lanpad']!=='1'))return fail(res,403)
  if(post&&(api==='/home-login'||api==='/home-forget')){
   if(!ready())return fail(res,423)
   return login(r,res,api==='/home-forget')
  }
  const s=session(r)
  if(!s)return api==='/info'&&r.method==='GET'?reply(res,{host:false,ok:false,folders:[]}):fail(res,401)
  if(post&&api==='/logout'){end(s,'远程设备已退出');return reply(res,true)}
  if(!['GET','HEAD'].includes(r.method))return fail(res,403)
  if(!ready())return fail(res,423)
  if(api==='/info')return reply(res,info())
  const host=current()
  if(!['/list','/download','/preview'].includes(api)||u.searchParams.get('fid')!==host.fid)return fail(res,403)
  if(s.reads.size>=20)return fail(res,429)
  const target=u.searchParams.get('path')||''
  const item=resolvePath(target,host.folder)
  const valid=()=>session(r)===s&&ready()&&current()===host&&resolvePath(target,host.folder)===item
  s.reads.add(res);res.once('close',()=>s.reads.delete(res))
  if(api==='/list'){
   const rows=await reader.list(item,visibleName,res)
   if(res.destroyed)return
   if(!valid())return fail(res,403)
   return reply(res,rows)
  }
  if(!target)return fail(res,400)
  return stream(r,res,item,path.basename(item),api==='/preview',opened=>{
   if(!valid())return false
   const entry=fs.lstatSync(item,{bigint:true})
   return entry.isFile()&&entry.nlink===1n&&entry.dev===opened.dev&&entry.ino===opened.ino
  })
 }
 function upgrade(r,socket,head){
  const s=session(r)
  if(!s||!checkSource(r)||r.headers.origin!=='https://'+r.headers.host||
   r.url!=='/sync/'+room+'?files=1'||s.sockets.size>=3||!ready())return socket.destroy()
  wss.handleUpgrade(r,socket,head,ws=>{
   s.sockets.add(ws)
   ws.on('error',()=>ws.terminate())
   ws.once('close',()=>s.sockets.delete(ws))
   ws.on('message',()=>ws.terminate())
   ws.send('limited')
  })
 }
 async function start(){
  const host=current()
  if(!host||online()||!ready())return
  if(opening)return opening
  const generation=activeGeneration
  const svc=https.createServer({key:host.key,cert:host.cert,minVersion:'TLSv1.2',handshakeTimeout:7500,
   headersTimeout:10000,requestTimeout:20000,keepAliveTimeout:8000},(r,res)=>{
   if(server!==svc)return fail(res,423)
   handle(r,res).catch(e=>fail(res,e.code==='ENOENT'?404:400))
  })
  svc.maxConnections=64
  svc.on('upgrade',(r,s,h)=>{
   try{if(server===svc)upgrade(r,s,h);else s.destroy()}catch{s.destroy()}
  })
  svc.on('error',()=>{
   if(server===svc)onFailure('远程监听中断，请检查私人网络和端口。')
  })
  opening=new Promise((resolve,reject)=>{
   const failed=()=>reject(Error('无法在所选地址启动远程访问，请检查网络及端口 17752 是否被占用。'))
   svc.once('error',failed)
   svc.listen({host:isolated?'127.0.0.1':host.ip,port,exclusive:true},()=>{
    svc.off('error',failed)
    if(activeGeneration!==generation||current()!==host){
     svc.close()
     return reject(Error('设置已更改，请重试。'))
    }
    room=random(32)+'.yjs'
    server=svc;resolve()
   })
  })
  try{await opening}finally{opening=null}
 }
 function tick(){
  const now=Date.now()
  if(invite&&now>=invite.expires)invite=null
  for(const [ip,v] of limits)if(now>=v.until)limits.delete(ip)
  for(const s of sessions.values()){
   s.expire=Math.min(s.expire,s.created+duration())
   if(s.expire<=now)end(s,'远程会话到期')
  }
 }
 return {start,online,stop,tick,cancel,issue,active,disconnect,revoke,
  until:()=>invite&&invite.expires>Date.now()?invite.expires:0}
}
