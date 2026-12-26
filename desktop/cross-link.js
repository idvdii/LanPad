const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net')
const {WebSocket,WebSocketServer}=require('ws')
const hex=()=>crypto.randomBytes(32).toString('hex')
const valid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const same=(a,b)=>valid(a)&&valid(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b))
const mac=(key,msg)=>crypto.createHmac('sha256',Buffer.from(key,'hex')).update(msg).digest('hex')
const type=process.platform==='win32'?'Windows':'Mac'
const addressOK=s=>{
 const [ip,n,...extra]=String(s).split(':')
 return !extra.length&&net.isIPv4(ip)&&/^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(ip)&&/^176(5[2-9]|[6-9]\d)$/.test(n)
}
// One explicitly paired peer. No network search, forwarding or file requests here.
module.exports=function create(dir,status,cut){
 const file=path.join(dir,'cross-v1.json'),wss=new WebSocketServer({noServer:true,maxPayload:512,perMessageDeflate:false})
 let cfg=null,live=null,dial=null,next=0,notice='',invite=0,asked=0,tries=0
 try{
  const c=JSON.parse(fs.readFileSync(file,'utf8'))
  if(['host','guest'].includes(c.role)&&valid(c.key)&&addressOK(c.addr)&&c.bound===true)cfg=c
 }catch{}
 function save(c){
  fs.mkdirSync(dir,{mode:0o700,recursive:true})
  const tmp=file+'.'+hex().slice(0,12)
  fs.writeFileSync(tmp,JSON.stringify(c),{mode:0o600,flag:'wx',flush:true})
  fs.renameSync(tmp,file)
 }
 function enabled(){
  if(!cfg||!status().enabled||(!cfg.bound&&Date.now()>=cfg.expires))return false
  return cfg.role==='guest'||status().urls.includes(cfg.addr)
 }
 function reset(){
  const old=live,connecting=dial
  live=dial=null;next=invite=asked=0;notice=''
  old?.ws.terminate();connecting?.terminate()
 }
 function forget(){
  reset();cfg=null;cut()
  fs.rmSync(file,{force:true})
 }
 function state(){
  const changed=cfg?.role==='host'&&!status().urls.includes(cfg.addr)
  const text=!cfg?'未配对':!status().enabled?'已暂停，请开启局域网发现':changed?'本机地址或端口已变，请重新配对':live?'已发现 '+live.type:
   !cfg.bound&&Date.now()>=cfg.expires?'配对码已过期，请重新配对':notice||(cfg.role==='host'?'等待另一台电脑上线':'正在联系对方…')
  return {role:cfg?.role||'',online:!!live,peer:live?.type||'',text,bound:!!cfg?.bound,invited:!!live&&invite>Date.now(),asked:!!live&&asked>Date.now(),ready:live?.ready||false}
 }
 function control(op,addr,code){
  if(op==='forget'){forget();return state()}
  if(!status().enabled)throw Error('请先解除锁定并开启局域网发现')
  if(op==='ask'){
   if(!live||cfg.role!=='host'||!enabled()||!status().ready)throw Error('请先共享文件夹并确认对方在线')
   if(asked>Date.now())throw Error('请求已发出，请在对方电脑上确认')
   live.ws.send('ask');asked=Date.now()+90000;return state()
  }
  if(op==='dismiss'){invite=0;return state()}
  if(cfg)throw Error('请先解除原配对')
  if(op==='create'){
   if(!addressOK(addr)||!status().urls.includes(addr))throw Error('请选择当前的局域网地址')
   cfg={role:'host',key:hex(),addr,expires:Date.now()+600000}
   return {code:'LP54|'+addr+'|'+cfg.key}
  }
  if(op==='join'){
   const [tag,a,k,...rest]=String(code||'').split('|')
   if(tag!=='LP54'||rest.length||!valid(k)||!addressOK(a)||status().urls.includes(a))throw Error('请粘贴另一台电脑生成的跨网段配对码')
   cfg={role:'guest',key:k,addr:a,expires:Date.now()+600000}
   tick();return state()
  }
  throw Error('未知操作')
 }
 function attach(ws,socket,c,isHost){
  if(!enabled()||cfg!==c||live){ws.terminate();return}
  // Prove possession of the shared random key in both directions on this
  // specific TLS channel. A relay terminating TLS cannot replay either proof.
  const binding=socket.exportKeyingMaterial(32,'EXPORTER-LanPad-cross-v1').toString('hex')
  const tag=mac(c.key,'channel:'+binding)
  const fp=isHost?status().fp:socket.getPeerCertificate().fingerprint256.replaceAll(':','')
  if(!isHost&&!new crypto.X509Certificate(socket.getPeerCertificate().raw).checkIP(c.addr.split(':')[0])){ws.terminate();return}
  const proof=(role,t)=>mac(tag,role+':'+t+':'+fp)
  const hello=role=>[type,proof(role,type)].join('|')
  let peer=null
  const timer=setTimeout(()=>ws.terminate(),6000)
  ws.once('close',()=>{
   clearTimeout(timer)
   if(live&&live.ws===ws){live=null;invite=asked=0}
  })
  ws.on('pong',()=>{if(peer)peer.seen=Date.now()})
  ws.on('message',(data,binary)=>{
   try{
    if(binary||!enabled()||cfg!==c||live&&live.ws!==ws)return ws.terminate()
    const msg=data.toString()
    if(!peer){
     const [t,sig,...extra]=msg.split('|')
     if(extra.length||!['Mac','Windows'].includes(t)||!same(sig,proof(isHost?'guest':'host',t)))return ws.terminate()
     if(!c.bound){
      const bound={role:c.role,addr:c.addr,key:mac(tag,'remember'),bound:true}
      save(bound);cfg=c=bound
     }
     clearTimeout(timer);notice=''
     peer=live={ws,fp,type:t,tag,ip:socket.remoteAddress,seen:Date.now(),ready:false,used:new Set()}
     if(isHost){ws.send(hello('host'));ws.send(status().ready?'ready':'idle')}
     return
    }
    if(isHost)return ws.terminate()
    if(msg==='ready'||msg==='idle')peer.ready=msg==='ready'
    else if(msg==='ask')invite=Date.now()+90000
    else if(msg==='clear')invite=0
    else ws.terminate()
   }catch{notice='配对失败，请检查本机配置目录或重新配对';ws.terminate()}
  })
  if(!isHost)ws.send(hello('guest'))
 }
 function accept(r,s,h){
  if(!enabled()||cfg.role!=='host'||r.headers.host!==cfg.addr||live||tries>=6){s.destroy();return}
  const c=cfg
  tries++
  wss.handleUpgrade(r,s,h,ws=>{
   ws.on('error',()=>ws.terminate())
   ws.once('close',()=>tries--)
   try{attach(ws,s,c,true)}catch{ws.terminate()}
  })
 }
 function tick(){
  if(!enabled()){if(live||dial)reset();return}
  const now=Date.now()
  if(live){
   if(live.fp!==status().fp&&cfg.role==='host'||now-live.seen>24000)return reset()
   if(!live.ping||now-live.ping>=8000){
    live.ping=now;live.ws.ping()
    if(cfg.role==='host')live.ws.send(status().ready?'ready':'idle')
   }
   return
  }
  if(cfg.role!=='guest'||dial||now<next)return
  const c=cfg
  // Discovery uses a fresh self-signed cert after restart. Only the HMAC
  // handshake runs before trust. Actual login separately pins the exact cert.
  const ws=dial=new WebSocket('wss://'+c.addr+'/cross-presence',{rejectUnauthorized:false,minVersion:'TLSv1.3',handshakeTimeout:5000,maxPayload:512,perMessageDeflate:false})
  let socket
  ws.once('upgrade',r=>socket=r.socket)
  ws.on('error',()=>ws.terminate())
  ws.once('close',()=>{if(dial===ws){dial=null;next=Date.now()+4000;notice='对方离线或配对失效，正在重试'}})
  ws.once('open',()=>{try{attach(ws,socket,c,false)}catch{ws.terminate()}})
 }
 setInterval(tick,1500).unref()
 function target(){
  if(!live||!enabled()||cfg.role!=='guest'||!live.ready)throw Error('对方未就绪，请确认已共享目录')
  invite=0
  const nonce=hex()
  return {addr:'https://'+cfg.addr+'#'+live.fp,ticket:nonce+':'+mac(live.tag,'login:'+nonce),version:live}
 }
 function verify(r){
  if(!live||!enabled()||cfg.role!=='host'||live.ip!==r.socket.remoteAddress||live.used.size>=64)return
  const [n,sig,...extra]=String(r.headers['x-cross-ticket']).split(':')
  if(!valid(n)||extra.length||live.used.has(n)||!same(sig,mac(live.tag,'login:'+n)))return
  live.used.add(n);asked=0;live.ws.send('clear')
  return {method:'cross',version:live}
 }
 return {state,control,accept,reset,forget,target,verify,current:v=>v===live&&enabled()}
}
