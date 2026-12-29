'use strict'
const https=require('node:https')
const os=require('node:os')
const crypto=require('node:crypto')
const {port,hex,invitation,scope,lifetime,deviceLabel}=require('./home-wire')

async function json(response){
 const chunks=[]
 let bytes=0
 for await(const chunk of response){
  if((bytes+=chunk.length)>16384)throw Error('远程响应过大')
  chunks.push(chunk)
 }
 return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function relayInfo(res,response,previous){
 const data=await json(response)
 if(res.destroyed||res.writableEnded)return
 const info=response.statusCode===200&&scope(data,previous)
 res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
 res.end(JSON.stringify(info||{host:false,ok:false,folders:[]}))
}

function post(base,route,options,headers,signal){
 return new Promise((resolve,reject)=>{
  const req=https.request(base+route,{method:'POST',agent:false,...options,signal,
   headers:{Origin:base,'X-LanPad':'1',...headers}},async response=>{
   try{
    if(response.statusCode!==200){
     response.resume()
     const message=({401:'邀请或信任已失效，请在家里电脑生成新的邀请。',
      403:'家里电脑拒绝了请求或未及时确认，请重新邀请。',
      423:'家里电脑已暂停远程访问，请检查远程文件夹。',
      429:'申请过于频繁或设备已满，请稍后重试。'})[response.statusCode]
     return reject(Error(message||'家里电脑未能完成请求，请检查同桌版本。'))
    }
    const data=await json(response)
    const cookie=response.headers['set-cookie']?.[0]?.split(';')[0]
    resolve({data,cookie})
   }catch{reject(Error('收到的远程连接信息不完整，请重新连接。'))}
  })
  req.setTimeout(97000,()=>req.destroy())
  req.on('error',()=>reject(Error('远程连接已中断，请检查两端网络。')))
  req.end()
 })
}

module.exports=function guest({peers,preflight,disconnectPeer,locked,isolated,test,
 getSaved,changeSaved,label,ensureVault,notice,localHost}){
 const pending=new Map()
 function cancel(){
  for(const controller of pending.values())controller.abort()
  pending.clear()
 }
 async function options(target,signal){
  let ca
  try{ca=await preflight(target.ip,port,target.fp,signal)}
  catch(e){
   if(signal.aborted)throw Error('已取消远程连接。')
   if(/设备指纹|证书/.test(e.message))throw Error('家里电脑的身份已变化，请核对后使用新邀请。')
   throw Error('无法连接家里电脑。请确认电脑和同桌已开启，两端已加入同一私人网络，且允许访问 17752 端口。')
  }
  return {ca,minVersion:'TLSv1.2',checkServerIdentity(host,cert){
   if(host!==target.ip||cert.fingerprint256?.replaceAll(':','')!==target.fp)
    return Error('远程设备身份不符。')
  }}
 }
 async function forget(id){
  const item=getSaved().find(x=>x.id===id)
  if(!item)throw Error('这台电脑已不在列表中。')
  changeSaved(list=>list.filter(x=>x!==item))
  pending.get(item.addr)?.abort()
  for(const [key,p] of peers)if(p.homeId===id)disconnectPeer(key,p,'忘记家里电脑')
  if(locked()){notice('已在本机删除记录。请在家里电脑上撤销这台设备的信任。');return}
  const signal=AbortSignal.timeout(5000)
  try{
   const opts=await options(item,signal)
   const result=await post('https://'+item.addr,'/home-forget',opts,{'X-Home-Trust':item.id+'.'+item.token},signal)
   if(result.data!==true)throw Error()
   notice('已忘记这台电脑，并通知对方撤销信任。')
  }catch{notice('已从本机删除。未能联系家里电脑，建议在该电脑上核对并撤销设备信任。')}
 }
 async function connect(get,headers,res){
  if(locked())throw Error('请先解除紧急锁定。')
  const savedId=get('id'),raw=headers['x-home-invite']
  if(isolated&&!test)throw Error('本机测试模式不允许远程连接。')
  const target=savedId?getSaved().find(x=>x.id===savedId):invitation(raw,test)
  if(!target||savedId&&raw||savedId&&target.expires<=Date.now())
   throw Error('请粘贴完整的远程邀请，或在家里电脑重新生成。')
  if(localHost()===target.ip)throw Error('这是本机的远程邀请，请在另一台设备使用。')
  const {addr}=target
  if(pending.has(addr))throw Error('正在连接这台电脑，请稍候。')
  const remember=!savedId&&get('remember')==='1'
  if(remember&&getSaved().length>=8&&!getSaved().some(x=>x.addr===addr))
   throw Error('已记住 8 台电脑，请先忘记不再使用的设备。')
  const controller=new AbortController(),{signal}=controller
  pending.set(addr,controller)
  let peer
  const id=crypto.randomBytes(24).toString('hex')
  res.once('close',()=>{
   if(res.writableFinished)return
   controller.abort()
   if(peer)disconnectPeer(id,peer,'取消远程连接')
  })
  const valid=()=>{
   if(signal.aborted||locked()||res.destroyed||savedId&&!getSaved().includes(target))throw Error('远程连接已取消。')
  }
  try{
   if(remember)await ensureVault()
   valid()
   const opts=await options(target,signal)
   valid()
   const base='https://'+addr
   const credentials=savedId?{'X-Home-Trust':target.id+'.'+target.token}:
    {'X-Home-Invite':target.secret,...(remember?{'X-Home-Remember':'1'}:{})}
   const {data,cookie}=await post(base,'/home-login',opts,{'X-Device':encodeURIComponent(label()||os.hostname()),...credentials},signal)
   const {trusted:trust,...rest}=data||{}
   const homeInfo=scope(rest)
   if(!/^lp17752=[a-f0-9]{48}$/.test(cookie)||!homeInfo)throw Error('远程设备未返回有效的只读会话。')
   const agent=new https.Agent({...opts,keepAlive:true,maxSockets:10,maxFreeSockets:2,timeout:45000})
   peer={base,cookie,ca:opts.ca,homeOptions:opts,agent,homeId:savedId||'',homeInfo,sockets:new Set(),requests:new Set()}
   peers.set(id,peer)
   valid()
   if(trust!==undefined){
    const now=Date.now()
    if(!remember||!trust||!hex(trust.id,16)||!hex(trust.token,64)||!Number.isSafeInteger(trust.expires)||
       trust.expires<=now||trust.expires>now+lifetime+300000)throw Error('远程信任信息无效，请检查设备时间。')
    const entry={addr,ip:target.ip,fp:target.fp,id:trust.id,name:deviceLabel(data.device),token:trust.token,expires:trust.expires}
    changeSaved(list=>[entry,...list.filter(v=>v.id!==entry.id&&v.addr!==addr)])
    peer.homeId=trust.id
   }
   return {id,addr,grant:'',saved:!!peer.homeId}
  }catch(error){
   if(peer)disconnectPeer(id,peer,'取消远程连接')
   throw error
  }finally{
   if(pending.get(addr)===controller)pending.delete(addr)
  }
 }
 return {connect,forget,cancel}
}
module.exports.relayInfo=relayInfo
