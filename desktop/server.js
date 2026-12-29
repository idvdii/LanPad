const http=require('node:http'),fs=require('node:fs'),p=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),cp=require('node:child_process'),{pipeline}=require('node:stream/promises'),{WebSocketServer}=require('ws')
const assets=require('./assets.json'),random=()=>crypto.randomBytes(24).toString('hex'),admin=random(),key=random(),room=random().slice(0,32)+random().slice(0,32)+'.yjs'
const openStore=require('./document-store')
let root,store,port=17652,stopping=null
const testDirs=process.env.LANPAD_TEST?JSON.parse(process.env.LANPAD_QUEUE||"[]"):[]
// Exercise both HTTP and HTTPS locally without opening the host to the LAN.
// Packaged window tests use the second flag because Electron strips LANPAD_TEST.
const loopbackOnly=!!process.env.LANPAD_TEST||process.env.LANPAD_LOOPBACK_ONLY==='1'
const bindAddress=loopbackOnly?'127.0.0.1':'0.0.0.0'
// The Android emulator reaches the host's loopback listener via this alias.
const emulator=loopbackOnly&&process.env.LANPAD_ANDROID_EMULATOR==='1'
const attempts=new Map()
const channel=require('./document-channel')({
 active:user=>!stopping&&(user.owner||getBack(user)===user),denied,budget,revoke
})
const {clients,sendAll,acknowledge}=channel
const isVirtualAdapter=require('./network-adapter')
const nearby=require('./nearby')
const {nearbyLabel,validAlias}=require('./nearby-label')
const admitPrompt=nearby.promptBudget()
const phones=require('./phone-invites')({random,preflight,loginFailure,revoke,approvalChanged})
const waitingPanels=new Set(),askingNearby=new Set()
// Public discovery IDs only suppress duplicates. They never establish
// identity or authorize access. Both peers still review the TLS comparison.
function nearbyConnected(fp){
 return [...peers.values(),...sessions.values()].some(x=>x.nearbyPeer===fp)
}
const platform=process.platform==='win32'?'Windows':'Mac'
let nearVersion=0
const directoryReader=require('./directory-reader')
function interfaces(){
 if(loopbackOnly)return [{ip:emulator?'10.0.2.2':'127.0.0.1',virtual:false}]
 const rows=[]
 for(const [name,items] of Object.entries(os.networkInterfaces())){
  for(const x of items)if(x.family==='IPv4'&&!x.internal&&privateIP(x.address)){
   const virtual=isVirtualAdapter(name)||x.netmask==='255.255.255.255'
   rows.push({ip:x.address,virtual})
  }
 }
 return rows.sort((a,b)=>Number(a.virtual)-Number(b.virtual)||a.ip.localeCompare(b.ip))
}
const addresses=()=>[...new Set(interfaces().map(x=>x.ip))]
function preferred(){
 const list=interfaces(),lan=list.filter(x=>!x.virtual)
 return [...new Set((lan.length?lan:list).map(x=>x.ip))]
}
let certified=[],networkBusy=false
function endpoints(){
 return preferred().filter(ip=>certified.includes(ip)).map(ip=>ip+':'+port)
}
function privateIP(ip){return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.0\.0\.1$)/.test(ip)}
const local=r=>!backs.has(r)&&!r.socket.encrypted&&r.socket.remoteAddress==='127.0.0.1'&&r.headers.host==='127.0.0.1:'+localPort
// Validate the endpoint of this exact connection; scanning every network
// adapter on each media chunk is both unnecessary and costly on Windows.
const trusted=r=>local(r)||r.socket.encrypted&&privateIP(r.socket.remoteAddress)&&privateIP(r.socket.localAddress)&&(
 r.headers.host===r.socket.localAddress+':'+port||
 emulator&&r.socket.localAddress==='127.0.0.1'&&r.headers.host==='10.0.2.2:'+port
)
const check=(test,msg='无法访问')=>{if(!test)throw Error(msg)}
const peers=new Map(),folders=new Map(),{WebSocket}=require('ws')
const tls=require('node:tls'),https=require('node:https')
const sessions=new Map(),pending=new Map(),defaults=new Map(),audit=[],blocks=new Map()
const configDir=p.join(os.homedir(),'.lanpad'),configFile=p.join(configDir,'settings.json')
const config={approval:true,minutes:120,limit:65536,nearby:true,alias:''}
function settings(a,m,l,allow=config.nearby){
 check(typeof a==='boolean'&&[15,30,60,120,480].includes(m)&&[50,250,1024,5120,16384,65536,131072].includes(l),'设置无效')
 return {approval:a,minutes:m,limit:l,nearby:allow!==false,alias:config.alias}
}
let nearbyPreference=false
try{
 const v=JSON.parse(fs.readFileSync(configFile))
 Object.assign(config,settings(v.approval,v.minutes,v.limit,v.nearby))
 if(validAlias(v.alias))config.alias=v.alias
 nearbyPreference=typeof v.nearby==='boolean'
}catch{}
let fingerprint='',pin='',localPort=0
const hiddenFile=p.join(configDir,'discovery.off')
let visible=!fs.existsSync(hiddenFile),discover
const lockFile=p.join(configDir,'sharing.lock')
let locked=fs.existsSync(lockFile),epoch=0
const outgoing=new Set()
const cross=require('./cross-link')(configDir,
 ()=>({enabled:!loopbackOnly&&visible&&!locked,urls:endpoints(),fp:fingerprint,ready:!!root}),()=>{
  for(const q of pending.values())if(q.method==='cross')q.finish(false)
  for(const s of sessions.values())if(s.method==='cross'||s.cross)revoke(s,'解除跨网段配对')
  for(const [id,peer] of peers)if(peer.cross)disconnectPeer(id,peer,'解除跨网段配对')
 })
const homeAccess=require('./home-access')({
 configDir,isolated:loopbackOnly,emulator,pending,approvalChanged,peers,disconnectPeer,preflight,log,sharedFolder,resolvePath,visibleName,
 choose:res=>testDirs.length?testDirs.shift():selectFolder(res),
 locked:()=>locked,stopping:()=>!!stopping,alias:()=>config.alias,duration:()=>config.minutes*60000
})
function emergency(enable){
 if(enable){
 locked=true;epoch++;cross.reset();clearNearby()
 for(const s of sessions.values())revoke(s,'紧急锁定')
 for(const q of pending.values())q.finish(false)
 for(const req of outgoing)req.destroy()
 for(const [id,peer] of peers)disconnectPeer(id,peer,'紧急锁定')
 defaults.clear()
 log('紧急锁定，停止外部访问')
 fs.mkdirSync(configDir,{recursive:true,mode:0o700});fs.writeFileSync(lockFile,'locked',{mode:0o600})
 rotate()
 }else{
 rotate()
 fs.rmSync(lockFile,{force:true});locked=false;log('管理员已恢复共享')
 }
}

const owner={owner:true,docs:true,id:'owner',token:key,streams:new Set()}
function log(event,user={}){
 audit.unshift({time:Date.now(),event,ip:user.ip||'',name:user.name||'',id:user.id?.slice(0,6)||''})
 audit.length=Math.min(audit.length,80)
}
function access(s,id){return s?.owner?'w':s?.acl.get(id)||'-'}
function getSession(r){
 if(backs.has(r))return getBack(backs.get(r))
 const token=r.headers.cookie?.split(/; */).find(t=>t.startsWith('lp'+port+'='))?.split('=')[1]
 if(local(r)&&token===key)return owner
 if(!r.socket.encrypted)return null
 const s=sessions.get(token)
 if(!s)return null
 if(s.ip!==r.socket.remoteAddress||s.expire<=Date.now()){revoke(s,'来源变化或会话到期');return null}
 return s
}
function closeStreams(s,id){
 abortStages(s,id)
 for(const x of s.streams)if(!id||x.id===id)x.res.destroy()
}
function stopWrites(s,id){
 abortStages(s,id)
 for(const x of s.streams)if(x.id===id&&x.write)x.res.destroy()
}
function revoke(s,why){
 if(!s||s.owner||!sessions.delete(s.token))return
 phones.disconnected(s)
 s.cut?.();log(why,s);closeStreams(s)
 for(const c of clients)if(c.user===s)c.terminate()
}
function denied(s){
 if(!s||s.owner)return
 const now=Date.now()
 s.denials=s.denials.filter(t=>now-t<60000);s.denials.push(now)
 log('权限不足，拒绝访问',s)
 if(s.denials.length>=5)revoke(s,'连续越权，自动断开')
}
function track(s,res,id,attachment,write){
 const item={id,res,attachment,write};s.streams.add(item);res.once('close',()=>s.streams.delete(item))
}
function detachFolder(id){
 check(folders.delete(id));defaults.delete(id)
 for(const s of [owner,...sessions.values()]){s.acl?.delete(id);closeStreams(s,id)}
}
const codesFile=p.join(configDir,'codes.json')
const periods=[5,15,30,60,1440]
let codes={auto:true,ttl:15,verifier:null},deadline=0,checking=0
try{
 const raw=JSON.parse(fs.readFileSync(codesFile))
 if(periods.includes(raw.ttl)&&typeof raw.auto==='boolean'&&(!raw.verifier||/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(raw.verifier)))codes=raw
}catch{}
// Respect existing installations that disabled the temporary-code path.
// An explicit setting thereafter controls nearby requests independently.
if(!nearbyPreference&&!codes.auto)config.nearby=false
function saveSettings(next){
 fs.mkdirSync(configDir,{recursive:true,mode:0o700})
 // Keep the previous visibility preferences intact if saving is interrupted.
 const tmp=configFile+'.'+random().slice(0,10)
 fs.writeFileSync(tmp,JSON.stringify(next),{mode:0o600,flag:'wx',flush:true})
 fs.renameSync(tmp,configFile)
 Object.assign(config,next)
 nearbyPreference=true
}
function publicLabel(){return nearbyLabel(platform,fingerprint,config.alias)}
function offeringNearby(){return visible&&config.nearby&&!locked&&!stopping}
function clearNearby(){
 nearVersion++
 phones.clear()
 discover?.clear?.()
 for(const q of pending.values())if(q.method==='nearby')q.finish(false)
}
function storeCodes(next){
 if(!nearbyPreference)saveSettings(config)
 fs.mkdirSync(configDir,{recursive:true,mode:0o700})
 const tmp=codesFile+'.'+random().slice(0,10)
 fs.writeFileSync(tmp,JSON.stringify(next),{mode:0o600,flag:'wx',flush:true})
 fs.renameSync(tmp,codesFile);codes=next
}
async function derive(pass,salt){
 check(checking<2,'正在验证其他连接，请稍后重试')
 checking++
 try{return await require('node:util').promisify(crypto.scrypt)(pass,Buffer.from(salt,'hex'),32,{N:131072,r:8,p:1,maxmem:192*1024*1024})}
 finally{checking--}
}
function invalidate(method){
 for(const q of pending.values())if(q.method===method)q.finish(false)
 for(const s of sessions.values())if(s.method===method)revoke(s,'连接码停用或更换')
}
function renew(){
 pin=codes.auto?fingerprint.slice(0,16)+random().slice(0,10).toUpperCase():''
 deadline=pin?Date.now()+codes.ttl*60000:0
 for(const q of pending.values())if(q.method==='auto')q.finish(false)
}
function codeStatus(){
 if(deadline&&deadline<=Date.now())renew()
 return {auto:codes.auto,ttl:codes.ttl,custom:!!codes.verifier,deadline,pin}
}
function rotate(){
 homeAccess.reset()
 clearNearby();cross.forget()
 storeCodes({...codes,auto:true,verifier:null})
 renew()
 for(const s of sessions.values())revoke(s,'重置连接码，已断开')
 for(const q of pending.values())q.finish(false)
 log('已重置临时码并移除自定义码')
}
async function setCodes(r,get){
 const op=get('op')
 if(op==='auto'){
 const ttl=Number(get('ttl'));check(periods.includes(ttl),'请选择有效时长')
 storeCodes({...codes,auto:get('enabled')==='1',ttl})
 if(!codes.auto)invalidate('auto')
 renew();log(codes.auto?'已刷新限时码':'已关闭限时码')
 }else if(op==='custom'){
 const pass=decodeURIComponent(r.headers['x-secret']||'').normalize('NFC')
 check([...pass].length>=12&&[...pass].length<=64&&pass===pass.trim()&&!/^[0-9a-f]{26}$/i.test(pass)&&!/[\x00-\x1f]/.test(pass),'自定义码需为 12–64 个字符，不能与限时码格式相同或首尾留空')
 const salt=crypto.randomBytes(16).toString('hex'),prev=codes
 const hash=await derive(pass,salt)
 check(prev===codes,'设置已更改，请重试')
 storeCodes({...codes,verifier:salt+':'+hash.toString('hex')})
 invalidate('custom');log('已设置自定义码')
 }else if(op==='clear'){
 storeCodes({...codes,verifier:null});invalidate('custom');log('已移除自定义码')
 }else throw Error('操作无效')
 return summary()
}
async function authenticate(r){
 if(r.headers['x-cross-ticket'])return cross.verify(r)
 codeStatus()
 const a=(r.headers['x-pin']||'').toUpperCase()
 if(pin&&/^[A-F0-9]{26}$/.test(a)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(pin)))return {method:'auto',version:pin}
 const encoded=r.headers['x-secret']
 if(!codes.verifier||!encoded||encoded.length>1024)return
 const pass=decodeURIComponent(encoded).normalize('NFC'),version=codes.verifier
 const [salt,hash]=version.split(':')
 const actual=await derive(pass,salt)
 if(crypto.timingSafeEqual(actual,Buffer.from(hash,'hex')))return {method:'custom',version}
}
function fresh(login){
 if(locked)return false
 if(login.method==='nearby')return (login.returning||offeringNearby())&&login.version===nearVersion&&login.host===fingerprint
 if(login.method==='cross')return cross.current(login.version)
 return login.method==='auto'?pin===login.version&&Date.now()<deadline:codes.verifier===login.version
}
function summary(){
 const describe=s=>({...(s.method==='home'?{folder:s.folder,remember:s.remember}:{}),method:s.method,id:s.id,ip:s.ip,name:s.name,docs:s.docs,expire:s.expire,rights:Object.fromEntries(s.acl),...(s.mark?{mark:s.mark}:{}),...(s.phone?{phone:true}:{})})
 const incoming=[...peers].filter(([,p])=>p.reverse&&sessions.has(p.grant.token)&&!phones.pending(p.grant))
  .map(([id,p])=>({id,addr:p.addr,grant:p.grant.id,...(p.grant.phone?{phone:true}:{})}))
 return {homeAccess:homeAccess.summary(),cross:cross.state(),incoming,visible,locked,fingerprint,urls:endpoints(),codes:codeStatus(),config,defaults:Object.fromEntries(defaults),pending:[...pending.values()].map(describe),users:[...sessions.values()].filter(s=>!phones.pending(s)).map(describe),audit}
}
function provision(s,rights,docs){
 check(rights&&typeof rights==='object'&&!Array.isArray(rights)&&typeof docs==='boolean')
 check(!docs||root,'请先共享文件夹，创建本机协作空间。')
 const next=new Map()
 for(const id of folders.keys()){
 const v=rights[id]||'-';check(['-','r','w'].includes(v))
 next.set(id,v)
 }
 // Validate the entire selection before interrupting any in-progress work.
 for(const [id,value] of next){
  if(value==='-'&&access(s,id)!=='-')closeStreams(s,id)
  if(value==='r'&&access(s,id)==='w')stopWrites(s,id)
 }
 if(s.docs!==docs){
  if(!docs)for(const item of s.streams)if(item.attachment)item.res.destroy()
  for(const c of clients)if(c.user===s&&!c.filesOnly)c.terminate()
 }
 s.docs=docs;s.acl=next
 for(const c of clients)if(c.user===s&&c.readyState===1)c.send('folders')
}
function control(get){
 const op=get('op'),id=get('id')
 if(op==='visibility'){
 const show=get('enabled')==='1'
 if(show)fs.rmSync(hiddenFile,{force:true})
 else{fs.mkdirSync(configDir,{recursive:true,mode:0o700});fs.writeFileSync(hiddenFile,'off',{mode:0o600})}
 visible=show;if(!show){cross.reset();clearNearby()}
 }else if(op==='lock'||op==='unlock')emergency(op==='lock')
 else if(op==='alias'){
  const alias=get('alias').trim().normalize('NFC')
  check(validAlias(alias),'请输入 1 至 16 个字母、汉字或数字，可含空格、括号、点、短横线或下划线。清空可恢复默认。')
  saveSettings({...config,alias})
 }else if(op==='config'){
 const enabled=get('nearby')
 check(['','0','1'].includes(enabled),'设置无效')
 const next=settings(get('approval')==='1',Number(get('minutes')),Number(get('limit')),enabled===''?config.nearby:enabled==='1')
 const before={...config}
 saveSettings(next)
 if(before.approval!==next.approval){
 for(const q of pending.values())if(q.method!=='nearby'&&q.method!=='home')q.finish(false)
 if(next.approval)for(const s of sessions.values())if(!s.approved)revoke(s,'已开启人工审批')
 }
 if(next.nearby!==before.nearby)clearNearby()
 for(const s of sessions.values()){
  s.expire=Math.min(s.expire,s.created+config.minutes*60000)
  if(s.expire<=Date.now())revoke(s,'会话到期')
 }
 log('安全设置已更新')
 }else if(op==='rotate')rotate()
 else if(op==='default'){
 check(folders.has(id)&&['-','r','w'].includes(get('value')))
 defaults.set(id,get('value'));log('新连接的目录权限已更新')
 }else if(op==='approve'||op==='deny'){
 const q=pending.get(id);check(q&&q.expire>Date.now(),'请求已过期')
 if(q.method==='home'){
  q.finish(op==='approve',get('remember')==='1')
  return summary()
 }
 if(op==='approve'){
  const rights=JSON.parse(get('rights'))
  // A second owner window can remove or replace a root during review. A
  // missing selection should be reviewed again, not silently become empty.
  check(rights&&Object.entries(rights).every(([fid,level])=>level==='-'||folders.has(fid)),'共享文件夹已变化，请重新核对权限')
  provision(q,rights,get('docs')==='1')
 }
 q.finish(op==='approve')
 }else{
 const s=[...sessions.values()].find(x=>x.id===id);check(s,'设备已断开')
 if(op==='revoke')revoke(s,'管理员断开')
 else if(op==='folder'){
 const fid=get('fid');check(folders.has(fid))
 provision(s,{...Object.fromEntries(s.acl),[fid]:get('value')},s.docs);log('单个目录权限已更新',s)
 }
 else if(op==='grant'){provision(s,JSON.parse(get('rights')),s.method!=='duplex'&&get('docs')==='1');log('设备权限已更新',s)}
 else throw Error('操作无效')
 }
 return summary()
}
// Wake the owner's local panel without sending request details to anyone.
// Collapse a batch (expiry, emergency stop, code rotation) into one refresh.
let approvalNotice
function approvalChanged(){
 if(stopping||approvalNotice)return
 approvalNotice=setImmediate(()=>{
  approvalNotice=null
  for(const panel of waitingPanels)if(panel.readyState===1)panel.send('requests')
  if(process.parentPort&&process.env.LANPAD_DESKTOP==='1')process.parentPort.postMessage({type:'requests',pending:pending.size>0})
  for(const client of clients){
   if(client.user===owner&&client.readyState===1)client.send('requests')
  }
 })
}
async function admit(r,res,fromNearby=false,returning=false){
 const ip=r.socket.remoteAddress,now=Date.now()
 check(r.socket.encrypted&&(fromNearby||root),'请使用同桌的加密地址')
 check(!(blocks.get(ip)>now),'尝试过多，请稍后再试')
 let login
 if(fromNearby){
  // Nearby is its own interactive invitation, never a fallback for a bad code.
  check((returning||offeringNearby()&&discover?.canAsk?.(ip,r.socket.localAddress))&&
   r.headers['x-nearby-host']===fingerprint&&
   !['x-pin','x-secret','x-cross-ticket'].some(k=>k in r.headers),'附近连接不可用')
  check(/^(Windows|Mac|Android) [A-F0-9]{64}$/.test(r.headers['x-nearby-device']||''),'附近连接不可用')
  const [type,fp]=r.headers['x-nearby-device'].split(' ')
  const alias=decodeURIComponent(r.headers['x-nearby-alias']||'')
  check(validAlias(alias)&&(!returning||type==='Android'),'附近连接不可用')
  check(fp!==fingerprint&&!nearbyConnected(fp),type==='Android'?'这两台设备已经连接':'这两台电脑已经连接')
  // If both clicked simultaneously, only the lower fingerprint's outbound
  // request survives. The other device still has to approve it explicitly.
  check(returning||!askingNearby.has(fp)||fingerprint>fp,'对方也在连接')
  check(![...pending.values()].some(q=>q.nearbyPeer===fp),'已有待处理请求或设备数量已满')
  login={method:'nearby',type,returning,version:nearVersion,host:fingerprint,peer:fp,name:nearbyLabel(type,fp,alias)}
 }else login=await authenticate(r)
 check(!res.destroyed&&!stopping,'请求已取消')
 if(!login||!fresh(login)){
 const a=(attempts.get(ip)||[]).filter(x=>now-x<60000);a.push(now);attempts.set(ip,a)
 if(a.length>=5){blocks.set(ip,now+300000);log('连接码多次错误，暂停新登录 5 分钟',{ip})}
 throw Error('连接码无效')
 }
 check(sessions.size<48&&pending.size<12&&![...pending.values()].some(q=>q.ip===ip),'已有待处理请求或设备数量已满')
 if(fromNearby&&!returning){
  check([...pending.values()].filter(q=>q.method==='nearby').length<4&&admitPrompt(ip),'附近请求过于频繁')
 }
 const name=fromNearby?login.name:decodeURIComponent(r.headers['x-device']||'浏览器').replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,40)||'未知设备'
 const isCross=login.method==='cross'
 const s={method:login.method,ip,name,id:random().slice(0,16),token:random(),approved:fromNearby||isCross||config.approval,docs:false,acl:fromNearby||isCross?new Map():new Map(defaults),streams:new Set(),denials:[],expire:now+90000}
 if(fromNearby){
  s.localLabel=publicLabel();s.nearbyPeer=login.peer
  s.phone=login.type==='Android'
  if(!returning){
   s.mark=nearby.comparison(r.socket)
   if(s.phone)phones.cancel(login.peer)
  }
 }
 if(s.approved&&!returning){
 const allowed=await new Promise(resolve=>{
 const cancel=()=>s.finish(false)
 const t=setTimeout(cancel,90000)
 s.finish=ok=>{
  if(!pending.delete(s.id))return
  approvalChanged()
  clearTimeout(t);res.off('close',cancel);delete s.finish
  delete s.mark
  log(ok?'已批准':'拒绝或请求过期',s);resolve(ok)
 }
 pending.set(s.id,s);res.once('close',cancel);log(s.phone?'附近手机申请连接':fromNearby?'附近电脑申请连接':'请求加入',s);approvalChanged()
 })
 check(allowed&&!res.destroyed,'主机拒绝或请求超时')
 }
 check(!stopping&&fresh(login)&&Date.now()<s.expire,fromNearby?'附近连接不可用':'连接码已过期或更换')
 check(sessions.size<48,'已达到设备数量上限')
 s.created=Date.now();s.expire=s.created+config.minutes*60000
 if(returning)check(phones.confirm(r,s),'附近连接不可用')
 else if(s.phone)phones.expectReturn(s)
 sessions.set(s.token,s);log(s.phone?'正在建立手机文件连接':'设备已连接',s)
 res.once('close',()=>{if(!res.writableFinished)revoke(s,'连接请求已取消')})
 return s
}
setInterval(()=>{
 const now=Date.now();codeStatus()
 for(const s of sessions.values())if(s.expire<=now)revoke(s,'会话到期')
 for(const [ip,t] of blocks)if(t<=now)blocks.delete(ip)
 for(const [ip,a] of attempts)if(a.at(-1)<now-60000)attempts.delete(ip)
},1000)
function budget(s,channel,limit){
 if(s.owner)return true
 const now=Date.now()
 if(!s[channel]||now-s[channel].since>=10000)s[channel]={since:now,count:0}
 if(++s[channel].count>limit){revoke(s,'请求频率异常，自动断开');return false}
 return true
}
function preflight(ip,num,expected,signal){
 return new Promise((resolve,reject)=>{
 let reached=false
 const where=ip+':'+num
 const socket=tls.connect({host:ip,port:+num,rejectUnauthorized:false,minVersion:'TLSv1.2',signal},()=>{
 try{
 const cert=socket.getPeerCertificate()
 if(!new crypto.X509Certificate(cert.raw).checkIP(ip))return reject(Error('对方证书未包含当前地址。请在对方更新或重启同桌，重新复制地址和连接码。'))
 if(!cert.fingerprint256?.replaceAll(':','').startsWith(expected)||![16,64].includes(expected.length))return reject(Error('设备指纹与连接码不匹配'))
 resolve(new crypto.X509Certificate(cert.raw).toString())
 }catch{reject(Error('无法读取对方设备证书，请重新复制地址并重试'))}
 finally{socket.destroy()}
 })
 socket.once('connect',()=>{reached=true})
 const timer=setTimeout(()=>socket.destroy(Error(reached?'已到达 '+where+'，但加密握手超时。请核对同桌端口并在对方重启应用。':'未能连到 '+where+'，尚未发送连接码。请确认双方在同一局域网，使用对方最新的 Wi-Fi 地址，并检查访客网络隔离、VPN 局域网访问及防火墙。')),9000)
 socket.once('close',()=>{clearTimeout(timer);reject(Error('对方已关闭连接，请确认同桌正在运行'))})
 socket.once('error',e=>{
  if(!e.code)return reject(e)
  if(e.code==='ECONNREFUSED')return reject(Error(where+' 拒绝连接，请确认对方已开启同桌，并重新复制含端口的地址。'))
  reject(Error((reached?'加密握手失败，请确认对方运行的是同桌。':'无法到达对方，请核对 Wi-Fi 地址、局域网权限和 VPN 分流。')+'（'+e.code+'）'))
 })
 })
}

const {types,stream}=require('./file-stream')
// One staging file per transfer. Authorization is rechecked before every write and commit.
const stages=new Map(),MiB=1048576,blockSize=8*MiB,capacity=128*1024*MiB
const downloadDir=p.join(os.homedir(),'Downloads','LanPad')
function dropStage(t){
 if(t.done){stages.delete(t.token);return}
 t.cancel=true
 if(!t.busy){
 try{if(fs.existsSync(t.tmp)&&fs.lstatSync(t.tmp).ino===t.ino)fs.unlinkSync(t.tmp)}catch{return}
 stages.delete(t.token)
 }
}
function abortStages(s,id){
 for(const t of stages.values())if(t.s===s&&(!id||t.id===id))dropStage(t)
}
setInterval(()=>{for(const t of stages.values())if(Date.now()-t.at>(t.done?3600000:86400000))dropStage(t)},60000)
process.once('exit',()=>{for(const t of stages.values()){t.busy=false;dropStage(t)}})
function ensureStage(t){
 check(!t.cancel&&fs.realpathSync(t.dir)===t.dir,'目录或任务已变化')
 const st=fs.lstatSync(t.tmp)
 check(st.isFile()&&st.nlink===1&&st.ino===t.ino,'临时文件已变更')
}
function finalName(dir,name,localSave){
 const ext=p.extname(name),stem=p.basename(name,ext)
 for(let n=0;n<10000;n++){
 const out=p.join(dir,n?stem+' ('+n+')'+ext:name)
 if(!fs.lstatSync(out,{throwIfNoEntry:false}))return out
 check(localSave,'已有同名文件，请先重命名')
 }
 throw Error('同名文件过多')
}
// Prefer an exclusive link. On volumes without hard links, do the final
// collision check and rename together with no intervening event-loop turn.
function publish(tmp,out){
 try{fs.linkSync(tmp,out)}
 catch(error){
  if(!['ENOTSUP','EOPNOTSUPP','EPERM','ENOSYS'].includes(error.code))throw error
  check(!fs.lstatSync(out,{throwIfNoEntry:false}),'已有同名文件，请先重命名')
  fs.renameSync(tmp,out)
  return
 }
 try{fs.unlinkSync(tmp)}
 catch(error){
  // Leave the staged source retryable if the directory denied the unlink.
  const a=fs.lstatSync(tmp),b=fs.lstatSync(out)
  if(a.ino===b.ino&&a.dev===b.dev)fs.unlinkSync(out)
  throw error
 }
}
async function receiveChunks({r,res,s,id,dir,get,reply,localSave=false}){
 const op=get('op'),token=r.headers['x-transfer']
 check(typeof token==='string'&&/^[a-f0-9]{48}$/.test(token),'无效的传输编号')
 let t=stages.get(token)
 if(t)check(t.s===s&&t.id===id&&t.dir===dir,'任务归属不匹配')
 if(op==='cancel'){if(t)dropStage(t);return reply(true)}
 if(!t&&op==='start'){
 const name=part(get('name')),total=Number(get('total'))
 check(get('total')!==''&&Number.isSafeInteger(total)&&total>=0&&total<=capacity,'文件大小无效或超过 128 GiB')
 check(s.owner||total<=config.limit*MiB,'超过主机访客上传限制，请先在主机设置中调高上限')
 check([...stages.values()].filter(x=>x.s===s&&!x.done).length<24,'未完成任务太多，请先取消一些任务')
 finalName(dir,name,localSave)
 const tmp=p.join(dir,'.lanpad-part-'+random())
 const fd=fs.openSync(tmp,'wx',0o600)
 let ino
 try{ino=fs.fstatSync(fd).ino}finally{fs.closeSync(fd)}
 t={token,s,id,dir,name,total,tmp,ino,at:Date.now(),offset:0}
 stages.set(token,t)
 }
 check(t&&!t.cancel,'断点不存在，可能已过期或权限已变更')
 t.at=Date.now()
 const state=()=>({offset:t.offset,done:t.done||false,name:t.output})
 if(op==='start'||op==='status')check(t.name===get('name')&&get('total')!==''&&t.total===Number(get('total')),'传输信息不匹配')
 if(t.done)return reply(state())
 check(!t.busy,'上一块尚在写入，请稍后继续')
 ensureStage(t)
 if(op==='start'||op==='status')return reply(state())
 check(s.owner||t.total<=config.limit*MiB,'已超过主机上传限制')
 const authorized=()=>!t.cancel&&!res.destroyed&&!stopping&&(s.owner||t.total<=config.limit*MiB&&getSession(r)===s&&access(s,id)==='w')
 t.busy=true
 try{
 if(op==='finish'){
  check(t.offset===t.total&&authorized(),'文件不完整或授权已失效')
  const handle=await fs.promises.open(t.tmp,fs.constants.O_RDWR|(fs.constants.O_NOFOLLOW||0))
  try{
   const stat=await handle.stat()
   check(stat.ino===t.ino&&stat.nlink===1&&stat.size===t.total,'临时文件已变更')
   await handle.sync()
  }finally{await handle.close()}
  check(authorized(),'任务已取消或授权已失效')
  ensureStage(t)
  check(fs.statSync(t.tmp).size===t.total,'临时文件已变更')
  const out=finalName(dir,t.name,localSave)
  publish(t.tmp,out)
  t.done=true;t.output=p.basename(out)
  if(!localSave)filesChanged(id,dir)
  return reply(state())
 }
 const length=Number(r.headers['content-length'])
 check(op==='append'&&Number.isSafeInteger(length)&&length>0&&length<=blockSize+8192&&t.offset+length<=t.total&&get('offset')!==''&&Number(get('offset'))===t.offset,'分块位置或大小不匹配')
 const data=Buffer.allocUnsafe(length)
 const digest=crypto.createHash('sha256')
 let n=0
 for await(const b of r){check(n+b.length<=length);digest.update(b);data.set(b,n);n+=b.length}
 check(n===length&&authorized(),'接收中断')
 check(digest.digest('hex')===r.headers['x-digest'],'分块校验失败')
 ensureStage(t)
 const fileHandle=await fs.promises.open(t.tmp,fs.constants.O_RDWR|(fs.constants.O_NOFOLLOW||0))
 try{
 const stats=await fileHandle.stat()
 check(stats.ino===t.ino&&stats.nlink===1&&stats.size>=t.offset&&authorized(),'临时文件或授权已变更')
 let pos=0
 while(pos<length){
 const {bytesWritten}=await fileHandle.write(data,pos,length-pos,t.offset+pos)
 check(bytesWritten>0);pos+=bytesWritten
 }
 }finally{await fileHandle.close()}
 check(authorized(),'任务已取消')
 t.offset+=length
 return reply(state())
 }finally{t.busy=false;if(t.cancel)dropStage(t)}
}

function normalized(path){
 return process.platform==='linux'?path:path.toLowerCase()
}
function contains(parent,child){
 return normalized(child+p.sep).startsWith(normalized(parent+p.sep))
}
function sharedFolder(input){
 const dir=fs.realpathSync(input)
 check(fs.statSync(dir).isDirectory(),'请选择文件夹')
 check(dir!==p.parse(dir).root&&normalized(dir)!==normalized(os.homedir()),'请选择独立文件夹')
 check(!contains(configDir,dir)&&!contains(dir,configDir),'不能共享应用的数据目录或其上级文件夹')
 return dir
}
async function addFolder(old,res){
 const chosen=testDirs.length?testDirs.shift():await selectFolder(res)
 check(!res.destroyed,'已取消选择')
 const dir=sharedFolder(chosen)
 check(![...folders.values()].some(x=>contains(x,dir)||contains(dir,x)),'目录重复或包含其他共享目录，请选择独立目录')
 check(!old||folders.has(old),'目录已经更改')
 if(!root)start(dir)
 const id=random().slice(0,16)
 folders.set(id,dir);if(old)detachFolder(old)
 sendAll('folders');return id
}
// The initiator opens a pinned WSS link. HTTP/2 streams inside it run in
// the opposite direction and may only invoke file APIs under this session.
const h2=require('node:http2'),{createWebSocketStream}=require('ws')
const backs=new WeakMap()
function disconnectPeer(id,peer,reason){
 if(peers.get(id)!==peer)return
 peers.delete(id)
 if(peer.grant)revoke(peer.grant,reason)
 peer.connecting?.terminate()
 for(const socket of peer.sockets)socket.terminate()
 if(peer.reverse){peer.h.destroy();approvalChanged();return}
 for(const request of peer.requests)request.destroy()
 peer.agent.destroy()
 const headers={cookie:peer.cookie,origin:peer.base,'x-lanpad':'1'}
 const req=https.request(peer.base+'/logout',{method:'POST',ca:peer.ca,...peer.homeOptions,agent:false,headers},response=>response.resume())
 req.on('error',()=>{})
 req.setTimeout(5000,()=>req.destroy());req.end()
}
function linkLifecycle(ws,h,user,peer,id){
 let alive=true
 const timer=setInterval(()=>{
  if(!alive||ws.readyState!==1)return ws.terminate()
  alive=false;ws.ping()
 },15000)
 ws.on('pong',()=>alive=true)
 const stop=()=>ws.terminate()
 user.cut=stop
 h.on('error',stop);h.on('close',stop);ws.on('error',stop)
 ws.once('close',()=>{
  clearInterval(timer);h.destroy()
  disconnectPeer(id,peer,'双向连接已关闭')
 })
}
function acceptReturn(user,ws){
 const id=random(),duplex=createWebSocketStream(ws)
 duplex.on('error',()=>ws.terminate())
 const h=h2.connect('http://lanpad.invalid',{createConnection:()=>duplex,settings:{enablePush:false}})
 const peer={reverse:true,h,sockets:new Set(),grant:user,addr:user.ip+' · 双向'}
 peers.set(id,peer);linkLifecycle(ws,h,user,peer,id)
 if(user.phone){phones.opened(user,id,peer.addr);log('手机文件连接已建立',user)}
 approvalChanged()
}
function returnFiles(peer,id,ip,name,rights){
 return new Promise(resolve=>{
  const ws=new WebSocket('ws'+peer.base.slice(4)+'/return-files',{ca:peer.ca,headers:{Cookie:peer.cookie,Origin:peer.base},handshakeTimeout:7500,maxPayload:1024*1024,perMessageDeflate:false})
  peer.connecting=ws
  ws.on('error',()=>ws.terminate());ws.once('close',()=>{peer.connecting=null;resolve(false)})
  ws.once('open',()=>{
   peer.connecting=null
   if(locked||peers.get(id)!==peer||sessions.size>=48){ws.terminate();return}
   const now=Date.now()
   const user={method:'duplex',localLabel:peer.localLabel,cross:!!peer.cross,ip,name,id:random().slice(0,16),token:random(),approved:true,docs:false,acl:new Map(),streams:new Set(),denials:[],created:now,expire:now+config.minutes*60000}
   for(const [fid,v] of Object.entries(rights))if(folders.has(fid)&&['r','w'].includes(v))user.acl.set(fid,v)
   sessions.set(user.token,user);peer.grant=user
   const duplex=createWebSocketStream(ws)
   duplex.on('error',()=>ws.terminate())
   const h=h2.performServerHandshake(duplex,{settings:{maxConcurrentStreams:24,maxHeaderListSize:16384}})
   linkLifecycle(ws,h,user,peer,id)
   h.on('stream',(stream,headers)=>{
    stream.on('error',()=>{})
    const route=headers[':path'],method=headers[':method']
    if(locked||getBack(user)!==user||!['GET','POST','HEAD'].includes(method)||typeof route!=='string'||!/^\/(?:info|list|download|preview|mkdir|rename|delete|chunks)(?:\?[^#]*)?$/.test(route)){
     stream.respond({':status':403});stream.end();return
    }
    const out={}
    stream.url=route;stream.method=method;stream.headers=headers
    stream.setHeader=(k,v)=>{out[k.toLowerCase()]=v}
    stream.writeHead=(code,extra={})=>{
     for(const [k,v] of Object.entries(extra))stream.setHeader(k,v)
     stream.respond({...out,':status':code})
    }
    backs.set(stream,user)
    handler(stream,stream).catch(()=>stream.destroy())
   })
   log('双向文件连接已建立',user);resolve(true)
  })
 })
}
function getBack(s){return !locked&&s.expire>Date.now()&&sessions.get(s.token)===s?s:null}
function relayHeaders(r,headers){
 for(const k of ['range','content-length','x-transfer','x-digest','if-match'])if(r.headers[k])headers[k]=r.headers[k]
 return headers
}
function relayResponse(res,source,status,headers){
 if(res.destroyed||res.writableEnded){source.destroy();return}
 const out={}
 for(const k of ['etag','accept-ranges','content-length','content-range','content-disposition'])if(headers[k])out[k]=headers[k]
 const type=headers['content-type']
 out['content-type']=Object.values(types).includes(type)||type==='application/octet-stream'?type:'application/json; charset=utf-8'
 res.writeHead(status,out)
 pipeline(source,res).catch(()=>{})
}
function relayError(res){
 if(res.destroyed||res.writableEnded)return
 if(res.headersSent)return res.destroy()
 res.writeHead(502,{'Content-Type':'application/json; charset=utf-8'})
 res.end(JSON.stringify('设备连接已中断，请重新连接'))
}
function reverseRelay(r,res,peer,route){
 const headers=relayHeaders(r,{':path':route,':method':r.method})
 const stream=peer.h.request(headers,{endStream:false})
 stream.on('error',()=>relayError(res))
 stream.once('close',()=>{if(!res.headersSent)relayError(res)})
 stream.once('response',up=>relayResponse(res,stream,up[':status'],up))
 stream.setTimeout(60000,()=>stream.destroy(Error('timeout')))
 res.once('close',()=>stream.destroy());r.pipe(stream)
}
// Surface known, actionable pairing outcomes without showing a remote
// service's arbitrary response text in the local settings dialog.
function loginFailure(response,reject,fromNearby){
 const unavailable=fromNearby?'对方暂时不能接收附近请求，请在对方打开同桌后刷新列表。':'连接失败，请检查连接码和对方的审批结果'
 const messages=new Map([
  ['主机拒绝或请求超时','对方拒绝连接或未及时审批，请与对方确认后重试'],
  ['附近连接不可用','对方暂时不能接收附近请求，请在对方打开同桌后刷新列表。'],
  ['附近请求过于频繁','附近连接请求过多，请稍后再试。'],
  ['这两台电脑已经连接','这两台电脑已经连接，请在共享文件中查看。'],
  ['这两台设备已经连接','这两台设备已经连接，请在共享文件中查看。'],
  ['对方也在连接','对方也在连接，请在本机确认对方的申请。'],
  ['尝试过多，请稍后再试','输入错误次数过多，请等待 5 分钟再试'],
  ['已有待处理请求或设备数量已满','对方已有待处理请求或连接已满，请等待对方处理'],
  ['连接码无效','连接码无效，请使用对方最新的连接码'],
  ['连接码已过期或更换','连接码已过期或更换，请向对方获取最新的连接码'],
  ['共享已锁定','对方已暂停共享，请等待对方恢复后再连接']
 ])
 let text=''
 response.setEncoding('utf8')
 response.on('data',data=>{if(text.length<512)text+=data.slice(0,512)})
 response.once('error',()=>reject(Error(unavailable)))
 response.once('end',()=>{
  let reason
  try{reason=JSON.parse(text)}catch{}
  reject(Error(messages.get(reason)||unavailable))
 })
}
async function pair(addr,headers,res,grants,link=null,notify=null){
 const rights=JSON.parse(grants||'{}')
 check(rights&&typeof rights==='object'&&!Array.isArray(rights),'无效目录权限')
 let duplex=false,name='对方设备'
 check(!locked,'已紧急锁定')
 const startEpoch=epoch
 const [target,fp]=addr.split('#')
 addr=target
 const code=(headers['x-pin']||'').toUpperCase()
 const auto=/^[0-9A-F]{26}$/.test(code)
 check(auto||/^[0-9a-f]{64}$/i.test(fp||''),'自定义码请使用主机复制的完整地址（含指纹）')
 const [ip,num='17652']=addr.replace(/^https:\/\//,'').replace(/\/$/,'').split(':')
 check(!loopbackOnly||ip==='127.0.0.1','本机测试模式仅能连接回环地址')
 check(require('node:net').isIPv4(ip)&&privateIP(ip)&&/^176[5-9]\d$/.test(num)&&+num>=17652,'请输入同桌的局域网地址和端口')
 check(!([...addresses(),'127.0.0.1'].includes(ip)&&+num===port),'这是本机的地址')
 const base='https://'+ip+':'+num
 const expected=fp?.toUpperCase()||(auto?code.slice(0,16):'')
 check(/^(?:[0-9A-F]{64}|[0-9A-F]{16})$/.test(expected)&&(!fp||fp.length===64),'地址不完整，请使用对方的复制地址按钮')
 if(auto&&fp)check(expected.startsWith(code.slice(0,16)),'连接码与所选设备不符，请检查设备或刷新列表')
 const controller=new AbortController()
 let peer
 const id=random()
 res.once('close',()=>{
  if(res.writableFinished)return
  controller.abort()
  if(peer)disconnectPeer(id,peer,'取消配对')
 })
 let ca
 try{ca=await preflight(ip,num,expected,controller.signal)}
 catch(error){if(notify)throw Error('对方已离线或设备标识已变化，请刷新附近的设备。');throw error}
 check(!res.destroyed&&!stopping,'已取消连接')
 check(!locked&&startEpoch===epoch,'已紧急锁定')
 if(link)check(cross.current(link.version),'跨网段连接已变化，请重试')
 const localLabel=notify?publicLabel():undefined
 const credential=notify?{'X-Nearby-Host':expected,'X-Nearby-Device':platform+' '+fingerprint,'X-Nearby-Alias':encodeURIComponent(config.alias)}:
  {'X-Device':encodeURIComponent(os.hostname()),...(link?{'X-Cross-Ticket':link.ticket}:auto?{'X-Pin':code}:{'X-Secret':headers['x-secret']||''})}
 const cookie=await new Promise((resolve,reject)=>{
 const req=https.request(base+(notify?'/nearby-request':'/login'),{method:'POST',ca,agent:false,signal:controller.signal,headers:{Origin:base,'X-LanPad':'1',...credential}},up=>{
 if(up.statusCode!==200)return loginFailure(up,reject,!!notify)
 up.resume()
 duplex=up.headers['x-lanpad-duplex']==='1'
 try{name=decodeURIComponent(up.headers['x-lanpad-name']||'').slice(0,64)||name}catch{}
 resolve(up.headers['set-cookie']?.[0]?.split(';')[0])
 })
 if(notify)req.on('socket',socket=>socket.once('secureConnect',()=>{
  try{notify(nearby.comparison(socket))}
  catch{req.destroy(Error('无法核对本次连接，请重新连接。'))}
 }))
 outgoing.add(req);req.on('close',()=>outgoing.delete(req))
 req.setTimeout(97000,()=>req.destroy(Error('审批超时')));req.on('error',e=>reject(e.code?Error(notify?'连接已中断，请刷新附近的设备。':'安全连接已中断，请重新复制对方地址和连接码。（'+e.code+'）'):e));req.end()
 })
 check(cookie&&/^lp\d+=[a-f0-9]+$/.test(cookie))
 const agent=new https.Agent({ca,keepAlive:true,maxSockets:12,maxFreeSockets:3,timeout:45000})
 peer={base,cookie,ca,agent,localLabel,nearbyPeer:notify?expected:undefined,cross:!!link,sockets:new Set(),requests:new Set()}
 peers.set(id,peer)
 try{
 check(!res.destroyed&&!stopping&&!locked&&startEpoch===epoch,'已取消连接')
 if(link)check(cross.current(link.version),'跨网段连接已变化，请重试')
 if(duplex)await returnFiles(peer,id,ip,name,rights)
 check(!res.destroyed&&!stopping&&!locked&&startEpoch===epoch&&peers.get(id)===peer,'已取消连接')
 if(link)check(peer.grant&&cross.current(link.version),'跨网段连接已变化，请重试')
 return {id,addr:ip+':'+num,grant:peer.grant?.id||''}
 }catch(error){disconnectPeer(id,peer,'取消配对');throw error}
}
function relay(r,res,peer,route){
 if(peer.homeOptions&&!require('./home-wire').permits(r.method,route,peer.homeInfo)){
  res.writeHead(403,{'Content-Type':'application/json; charset=utf-8'})
  return res.end(JSON.stringify('远程访问仅读取文件。'))
 }
 if(peer.reverse)return reverseRelay(r,res,peer,route)
 const headers=relayHeaders(r,{cookie:peer.cookie,origin:peer.base,'x-lanpad':'1'})
 const req=https.request(peer.base+route,{method:r.method,headers,ca:peer.ca,...peer.homeOptions,agent:peer.agent},up=>{
  if(peer.homeOptions&&route==='/info'&&r.method==='GET')return require('./home-guest').relayInfo(res,up,peer.homeInfo).catch(()=>relayError(res))
  relayResponse(res,up,up.statusCode,up.headers)
 })
 peer.requests.add(req)
 req.once('close',()=>peer.requests.delete(req))
 req.setTimeout(45000,()=>req.destroy(Error('timeout')))
 req.on('error',()=>relayError(res))
 res.once('close',()=>{if(!res.writableFinished)req.destroy()})
 r.pipe(req)
}
function bridge(r,s,h,peer,route){
 const fileOnly=!!peer.homeOptions
 if(fileOnly&&route!=='/sync/'+peer.homeInfo.room+'?files=1')return s.destroy()
 const remote=new WebSocket('ws'+peer.base.slice(4)+route,{ca:peer.ca,...peer.homeOptions,headers:{Cookie:peer.cookie,Origin:peer.base},handshakeTimeout:6000,maxPayload:fileOnly?512:32*1024*1024,perMessageDeflate:!fileOnly})
 remote.on('error',()=>s.destroy());peer.sockets.add(remote)
 remote.on('close',()=>{peer.sockets.delete(remote);s.destroy()})
 s.once('close',()=>remote.terminate())
 remote.once('open',()=>wss.handleUpgrade(r,s,h,c=>{
 c.on('error',()=>remote.terminate())
 // Remote visitors only receive read-only status notices. Neither side
 // may exchange editor updates or grant changes on this channel.
 c.on('message',(b,binary)=>fileOnly?remote.terminate():remote.send(b,{binary}))
 remote.on('message',(b,binary)=>{
  if(fileOnly&&(binary||!['limited','files'].includes(b.toString())))return remote.terminate()
  if(c.readyState===1)c.send(b,{binary})
 })
 }))
}
 
const {selectFolder,cancelPicker}=require('./folder-picker')
function start(path){
 store=openStore(configDir,path,channel.updated)
 root=path
}
function visibleName(s){
 return !!s&&!s.startsWith('.')&&!/[<>:"/\\|?*\x00-\x1f]|[ .]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)
}
function part(s){
 check(visibleName(s),'名称无效，隐藏文件不可访问');return s
}
function resolvePath(q,root){
 let a=root
 for(const s of q?q.split('/'):[]){
  a=p.join(a,part(s))
  const entry=fs.lstatSync(a)
  check((entry.isDirectory()||entry.isFile()&&entry.nlink===1)&&fs.realpathSync(a).startsWith(root+p.sep),'不可访问链接或特殊文件')
 }
 return a
}
function filesChanged(id,dir){
 directoryReader.invalidate(dir)
 for(const c of clients)if(c.readyState===1&&access(c.user,id)!=='-')c.send('files')
}
const origin=r=>backs.has(r)?'https://lanpad.invalid':(r.socket.encrypted?'https://':'http://')+r.headers.host
async function handler(r,res){
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Cross-Origin-Resource-Policy','same-origin')
 const reply=(val,status=200,type='application/json')=>{res.writeHead(status,{'Content-Type':type+'; charset=utf-8'});res.end(type==='application/json'?JSON.stringify(val):val)}
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-src blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
 try{
 if(!backs.has(r)&&!trusted(r))return reply('拒绝访问',403)
 if(locked&&!local(r))return reply('共享已锁定',423)
 const u=new URL(r.url,origin(r)),api=u.pathname,get=k=>u.searchParams.get(k)||'',post=r.method==='POST'
 if(api==='/favicon.ico')return reply('',204,'text/plain')
 if(!post&&Object.hasOwn(assets,api))return reply(...assets[api])
 if(post&&!backs.has(r))check(r.headers.origin===origin(r)&&r.headers['x-lanpad']==='1')
 const host=local(r)&&r.headers['x-admin']===admin
 if(host&&post&&api==='/bluetooth'){
 const win=process.platform==='win32'
 const program=win?p.join(process.env.SystemRoot||'C:/Windows','System32','fsquirt.exe'):'/usr/bin/open'
 const args=win?[]:['/System/Applications/Utilities/Bluetooth File Exchange.app']
 check(fs.existsSync(win?program:args[0]),'未找到系统蓝牙工具')
 await new Promise((ok,no)=>{
 const tool=cp.spawn(program,args,{stdio:'ignore',detached:true})
 tool.once('error',no);tool.once('spawn',()=>{tool.unref();ok()})
 })
 return reply(true)
 }
 if(post&&host&&api==='/stop'){await stop();return reply(true)}
 if(post&&stopping)return reply('同桌正在保存并退出，请稍后重试',503)
 if(host&&post&&api==='/discover'){
  check(!locked,'请先解除紧急锁定')
  const found=await discover(get('early')==='1')
  return reply(found.map(row=>row.nearby&&nearbyConnected(row.fp)?{...row,connected:true}:row))
 }
 if(host&&post&&api==='/nearby'){
  check(!locked,'请先解除紧急锁定')
  const row=discover.target?.(get('fp'),get('addr'))
  check(row,'附近的设备已变化，请刷新列表后重试。')
  // Granting local folders to a newly discovered endpoint requires a separate
  // decision after connection. Never consume a draft from the code form.
  check(!nearbyConnected(row.fp),'这两台设备已经连接，请在共享文件中查看。')
  check(!askingNearby.has(row.fp),'已经在等待这台设备确认。')
  check(![...pending.values()].some(q=>q.nearbyPeer===row.fp),'对方也在连接，请在本机确认对方的申请。')
  askingNearby.add(row.fp)
  try{
   return await nearby.connect(res,notify=>row.type==='Android'
    ?phones.start({row,port,device:platform+' '+fingerprint,alias:config.alias,res,notify})
    :pair(row.addr+'#'+row.fp,{},res,'{}',null,notify))
  }
  finally{askingNearby.delete(row.fp)}
 }
 if(host&&post&&api==='/home-access')return reply(await homeAccess.control(get,r,res))
 if(host&&post&&api==='/cross'){
  const op=get('op')
  if(op==='connect'){
   const link=cross.target()
   return reply(await pair(link.addr,{},res,get('rights'),link))
  }
  return reply(cross.control(op,get('addr'),r.headers['x-cross-code']))
 }
 if(host&&post&&api==='/pair')return reply(await pair(get('addr'),r.headers,res,get('rights')))
 if(host&&post&&api==='/disconnect'){
 const id=get('id'),peer=peers.get(id)
 if(peer)disconnectPeer(id,peer,'管理员断开')
 return reply(true)
 }
 const prox=/^\/peer\/([a-f0-9]{48})(\/(?:info|list|download|preview|mkdir|rename|delete|upload|chunks|attach|asset))$/.exec(api)
 if(prox&&local(r)&&getSession(r)===owner){const peer=peers.get(prox[1]);if(!peer&&prox[2]==='/info')return reply({host:false,ok:false,folders:[]});check(peer,'请重新连接设备');return relay(r,res,peer,prox[2]+u.search)}
 if(host&&post&&api==='/sink'){
 fs.mkdirSync(downloadDir,{recursive:true,mode:0o700})
 const dir=fs.realpathSync(downloadDir)
 check(![...folders.values()].some(root=>contains(root,dir)),'下载目录位于共享空间，请先取消共享该目录')
 return await receiveChunks({r,res,s:owner,id:'sink',dir,get,reply,localSave:true})
 }
 if(host&&post&&api==='/create')return reply(await addFolder(get('old'),res))
 if(host&&post&&api==='/remove'){detachFolder(get('fid'));sendAll('folders');return reply(true)}
 if(host&&post&&api==='/codes')return reply(await setCodes(r,get))
 if(host&&api==='/security')return reply(post?control(get):summary())
 const login=post&&(api==='/login'||api==='/nearby-request'||api==='/nearby-confirm')
 const s=host?owner:login?await admit(r,res,api!=='/login',api==='/nearby-confirm'):getSession(r)
 if(api==='/info'||login){
 const ok=!!s&&(!!root||backs.has(r)||s.method==='nearby')
 if(login&&ok){res.setHeader('X-LanPad-Duplex','1');res.setHeader('X-LanPad-Name',encodeURIComponent(s.localLabel||os.hostname()))}
 if(host||ok&&login)res.setHeader('Set-Cookie','lp'+port+'='+s.token+'; HttpOnly; Path=/; SameSite=Strict'+(r.socket.encrypted?'; Secure':''))
 return reply({host,ok,reverse:backs.has(r),...(s?.localLabel?{nearbyLink:true}:{}),filesOnlySync:true,docs:!!s?.docs,device:(host||ok)?(s.localLabel||os.hostname()):'',folders:ok?[...folders].filter(([id])=>access(s,id)!=='-').map(([id,dir])=>({id,name:p.basename(dir),write:access(s,id)==='w',...(host?{path:dir}:{})})):[],room:ok?room:'',...(host?{locked,codes:codeStatus(),pin,fingerprint,platform,visible,alias:config.alias,nearby:offeringNearby(),approval:config.approval,urls:endpoints(),virtualOnly:!interfaces().some(x=>!x.virtual),path:root}:{})})
 }
 if(s&&post&&api==='/logout'){revoke(s,'主动退出');return reply(true)}
 if(!s||!root)return reply('请重新连接',401)
 if(!['/list','/download','/preview','/mkdir','/rename','/delete','/upload','/chunks','/asset','/attach','/logout'].includes(api))return reply('拒绝访问',403)
 if(!budget(s,'requests',1800))return reply('已断开',429)
 const id=get('fid'),level=access(s,id),attachment=api==='/attach'||api==='/asset'
 if((attachment&&!s.docs)||((!attachment||id)&&(level==='-'||(!attachment&&post&&level!=='w')))){
 denied(s);return reply('没有此操作权限',403)
 }
 if(!s.owner&&post&&['/upload','/attach'].includes(api)&&(!r.headers['content-length']||+r.headers['content-length']>config.limit*1048576))return reply('单个上传文件超出主机限制',413)
 track(s,res,id,attachment,post&&!attachment)
 if(api==='/attach'||api==='/asset'){
 const dir=store.file+'.assets',name=part(get('name'))
 if(post&&api==='/attach'){
 let source,sourceSize
 if(get('fid')){
 const base=folders.get(get('fid'))
 check(base&&fs.realpathSync(base)===base,'目录已变更')
 source=resolvePath(get('path'),base)
 const stat=fs.statSync(source)
 check(stat.isFile()&&p.basename(source)===name,'请选择有效文件')
 if(!s.owner&&stat.size>config.limit*MiB)return reply('附件超出主机的单文件上限',413)
 sourceSize=stat.size
 }
 fs.mkdirSync(dir,{recursive:true})
 const id=random(),out=p.join(dir,id)
 const abort=new AbortController()
 const cancel=()=>abort.abort()
 res.once('close',cancel)
 try{
  const input=source?fs.createReadStream(source):r
  const target=fs.createWriteStream(out,{flags:'wx',mode:0o600,flush:true})
  await pipeline(input,target,{signal:abort.signal})
  check(!res.destroyed&&!stopping&&(s.owner||getSession(r)===s&&s.docs&&target.bytesWritten<=config.limit*MiB),'附件保存已中止')
  if(source)check(access(s,get('fid'))!=='-'&&target.bytesWritten===sourceSize,'原文件或授权已变更')
  fs.writeFileSync(out+'.name',name,{flag:'wx',mode:0o600})
 }catch(e){
  fs.rmSync(out,{force:true})
  throw e
 }finally{res.off('close',cancel)}
 return reply({id,name})
 }
 const id=get('id');check(/^[a-f0-9]{48}$/.test(id));const out=p.join(dir,id)
 check(name===fs.readFileSync(out+'.name','utf8'))
 return await stream(r,res,out,name,get('preview')==='1')
 }
 const folder=folders.get(get('fid'));check(folder&&fs.realpathSync(folder)===folder,'共享目录已变更')
 const path=resolvePath(get('path'),folder)
 if(api==='/chunks'){
 check(post&&fs.statSync(path).isDirectory())
 return await receiveChunks({r,res,s,id,dir:path,get,reply})
 }
 if(api==='/list'){
 check(fs.statSync(path).isDirectory())
 const rows=await directoryReader.list(path,visibleName,res)
 if(res.destroyed)return
 check((s.owner||getSession(r)===s)&&access(s,id)!=='-'&&folders.get(id)===folder&&fs.realpathSync(folder)===folder&&resolvePath(get('path'),folder)===path,'目录或授权已变更')
 return reply(rows)
 }
 if(api==='/download'||api==='/preview')return await stream(r,res,path,p.basename(path),api==='/preview')
 check(post)
 if(api==='/delete'||api==='/rename')check(![...stages.values()].some(t=>!t.done&&(t.dir===path||t.dir.startsWith(path+p.sep))),'目录内有未完成传输')
 if(api==='/delete'){
 check(path!==folder)
 const trash=p.join(folder,'.lanpad-trash')
 fs.mkdirSync(trash,{recursive:true});check(!fs.lstatSync(trash).isSymbolicLink())
 const box=p.join(trash,Date.now()+'-'+random().slice(0,5));fs.mkdirSync(box);fs.renameSync(path,p.join(box,p.basename(path)))
 }else{
 const target=p.join(api==='/rename'?p.dirname(path):path,part(get('name')))
 check(!fs.lstatSync(target,{throwIfNoEntry:false}),'已有同名文件，请换个名称')
 if(api==='/upload'){
 const tmp=p.join(path,'.lanpad-'+random())
 try{
  const output=fs.createWriteStream(tmp,{flags:'wx',mode:0o600,flush:true})
  await pipeline(r,output)
  check(!res.destroyed&&!stopping&&(s.owner||getSession(r)===s&&output.bytesWritten<=config.limit*MiB)&&access(s,id)==='w'&&folders.get(id)===folder&&resolvePath(get('path'),folder)===path,'目录或授权已变更')
  publish(tmp,target)
 }finally{fs.rmSync(tmp,{force:true})}
 }else if(api==='/mkdir')fs.mkdirSync(target)
 else if(api==='/rename'&&path!==folder)fs.renameSync(path,target)
 else throw Error('操作无效')
 }
 filesChanged(id,api==='/delete'||api==='/rename'?p.dirname(path):path);reply(true)
 }catch(e){
  if(res.destroyed||res.writableEnded)return
  if(res.headersSent)return res.destroy()
  const reasons={
   EEXIST:'已有同名文件，请先重命名',
   ENOENT:'文件或目录已变更，请刷新后重试',
   ENOSPC:'磁盘空间不足，请清理后重试',
   EACCES:'无法访问文件，请检查系统读写权限',
   EPERM:'系统暂时无法读写该文件，请检查文件占用和权限',
   EBUSY:'文件正在使用中，请关闭后重试',
   ENAMETOOLONG:'文件名或路径过长，请缩短名称后重试'
  }
  reply(e.code?reasons[e.code]||'操作失败，请检查文件名、磁盘空间和读写权限':e.message,400)
 }
}
const wss=new WebSocketServer({noServer:true,maxPayload:32*1024*1024})
function upgrade(r,s,h){
 if(stopping||locked&&!local(r))return s.destroy()
 const user=getSession(r)
 const prox=/^\/peer\/([a-f0-9]{48})(\/sync\/[a-f0-9]{64}\.yjs(?:\?files=1)?)$/.exec(r.url)
 if(r.url==='/cross-presence'&&trusted(r)&&r.socket.encrypted)return cross.accept(r,s,h)
 if(r.url==='/return-files'&&trusted(r)&&r.socket.encrypted&&user&&!user.owner&&!user.cut&&r.headers.origin===origin(r))return wss.handleUpgrade(r,s,h,ws=>acceptReturn(user,ws))
 if(prox&&local(r)&&user===owner&&peers.has(prox[1])&&!peers.get(prox[1]).reverse&&r.headers.origin===origin(r))return bridge(r,s,h,peers.get(prox[1]),prox[2])
 // A new installation has no document store yet. The local window can
 // still receive approval notifications and show a request immediately.
 if(r.url==='/request-notices'&&local(r)&&user===owner&&r.headers.origin===origin(r)){
  return wss.handleUpgrade(r,s,h,c=>{
   waitingPanels.add(c);c.on('close',()=>waitingPanels.delete(c))
   c.on('message',()=>c.terminate());c.on('error',()=>c.terminate())
   if(pending.size)c.send('requests')
  })
 }
 const filesOnly=r.url==='/sync/'+room+'?files=1'
 if((!filesOnly&&r.url!=='/sync/'+room)||!trusted(r)||!user||r.headers.origin!==origin(r))return s.destroy()
 if(!root&&(user.method!=='nearby'||user.docs))return s.destroy()
 wss.handleUpgrade(r,s,h,c=>channel.join(c,user,filesOnly,store))
}
let saving=false,retryAt=0
setInterval(async()=>{
 if(!store||saving||stopping||Date.now()<retryAt)return
 saving=true
 try{acknowledge(await store.save())}
 catch{retryAt=Date.now()+2000;channel.saveError()}
 finally{saving=false}
},350)
setInterval(channel.heartbeat,15000)
function stop(){
 if(stopping)return stopping
 cancelPicker()
 stopping=(async()=>{
  try{acknowledge(await store?.flush())}
  catch{
   stopping=null
   channel.saveError()
   throw Error('协作文档未能保存。请检查磁盘空间和写入权限，或先导出文档。')
  }
  homeAccess.shutdown()
  setTimeout(()=>process.exit(0),200)
 })()
 return stopping
}
function requestShutdown(){
 stop().catch(error=>{
  if(process.parentPort)process.parentPort.postMessage({type:'shutdown-error',message:error.message})
  else console.error(error.message)
 })
}
process.on('SIGINT',requestShutdown);process.on('SIGTERM',requestShutdown)
if(process.parentPort&&process.env.LANPAD_DESKTOP==='1')process.parentPort.on('message',event=>{
 if(event.data?.type==='shutdown')requestShutdown()
 if(event.data?.type==='force-shutdown')process.exit(0)
})
async function createCert(ips){
 return require('selfsigned').generate([{name:'commonName',value:'LanPad'}],{keyType:'ec',curve:'P-256',algorithm:'sha256',extensions:[{name:'subjectAltName',altNames:[...new Set(['127.0.0.1',...ips])].map(ip=>({type:7,ip}))}]})
 }
async function launch(){
 certified=preferred()
 const cert=await createCert(certified)
 fingerprint=new crypto.X509Certificate(cert.cert).fingerprint256.replaceAll(':','')
 renew()
 const secure=https.createServer({key:cert.private,cert:cert.cert,minVersion:'TLSv1.2',handshakeTimeout:8000},handler)
 // Sign newly assigned addresses before offering them for pairing.
 setInterval(async()=>{
  if(networkBusy)return
  networkBusy=true
  try{
   const ips=preferred()
   if(!ips.some(ip=>!certified.includes(ip)))return
   const next=await createCert(ips)
   if(ips.join()!==preferred().join())return
   const fp=new crypto.X509Certificate(next.cert).fingerprint256.replaceAll(':','')
   secure.setSecureContext({key:next.private,cert:next.cert,minVersion:'TLSv1.2'})
   certified=ips;fingerprint=fp;clearNearby();renew()
   for(const q of pending.values())q.finish(false)
   log('网络地址已变化，已更新连接地址、证书及限时码')
  }catch{log('无法更新网络地址，请重启同桌')}finally{networkBusy=false}
 },2000).unref()
 const desktop=http.createServer(handler)
 for(const srv of [secure,desktop]){
 srv.on('upgrade',upgrade);srv.headersTimeout=15000;srv.requestTimeout=1800000;srv.maxConnections=200
 }
 secure.on('error',e=>{if(e.code==='EADDRINUSE'&&port<17699)secure.listen(++port,bindAddress);else throw e})
 secure.once('listening',async()=>{
 localPort=await require('./window-listener')(desktop)
 const testDiscovery=loopbackOnly&&process.env.LANPAD_TEST_DISCOVERY==='1'
 const status=()=>({visible:visible&&!locked,fp:fingerprint,port,type:platform,alias:config.alias,ready:!!root&&!!(codes.auto||codes.verifier),nearby:offeringNearby()})
 discover=loopbackOnly&&!testDiscovery?async()=>[]:require('./discovery')(status,testDiscovery?{peer:Number(process.env.LANPAD_TEST_PEER_PORT)}:null)
 const url='http://127.0.0.1:'+localPort+'/?launch='+random().slice(0,8)+'#'+admin
 if(process.parentPort&&process.env.LANPAD_DESKTOP==='1'){
  process.parentPort.postMessage({type:'ready',url})
  return
 }
 if(process.env.LANPAD_TEST){if(process.env.LANPAD_TEST!=='empty'){start(sharedFolder(process.env.LANPAD_TEST));folders.set(random().slice(0,16),root)}console.log(url,pin,'127.0.0.1:'+port);return}
 if(process.env.LANPAD_PORTABLE)console.log('同桌 · 共享期间请保留此窗口，按 Control+C 退出。')
 else{console.log('LanPad',url);console.log('Keep this window open while sharing. Press Ctrl+C to stop.')}
 if(process.platform==='win32'&&!process.env.LANPAD_DESKTOP)cp.execFile('rundll32.exe',['url.dll,FileProtocolHandler',url])
 else if(!process.env.LANPAD_DESKTOP)cp.execFile('/usr/bin/open',[url])
 })
 secure.listen(port,bindAddress)
}
launch()
