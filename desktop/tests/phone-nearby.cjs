'use strict'
// A protocol peer, not an Android UI test. No host interfaces are enumerated.
// All packets are confined to ephemeral test processes on IPv4 loopback.
const assert=require('node:assert/strict')
const {test}=require('node:test')
const {once}=require('node:events')
const {setTimeout:delay}=require('node:timers/promises')
const {randomBytes,X509Certificate}=require('node:crypto')
const udp=require('node:dgram'),https=require('node:https'),http2=require('node:http2')
const {WebSocket,createWebSocketStream}=require('ws')
const {fixture,call,until}=require('./server-harness.cjs')
const {comparison}=require('../nearby')
const {parseReply}=require('../discovery')
const ip='127.0.0.1'
const post=(host,path,query={},signal)=>call(host.local,path,query,{post:true,signal})
const state=async host=>(await call(host.local,'/security')).json
const control=(host,op,query)=>post(host,'/security',{op,...query})
const lines=r=>r.data.toString().trim().split('\n').map(x=>JSON.parse(x))
const markOnly=()=>randomBytes(24).toString('hex')

test('only v4 can advertise an Android invitation, with no implicit ready-to-share flag',()=>{
 const fp='C'.repeat(64),nonce='7'.repeat(32)
 const parse=(version,tail)=>parseReply(Buffer.from('LPD'+version+'!|'+nonce+'|'+fp+'|17652|Android|'+tail),nonce,{fp:'D'.repeat(64)},ip)
 assert.equal(parse(4,'0|1|name=测试手机').alias,'测试手机')
 for(const item of [[2,'0'],[3,'0|1'],[4,'1|1'],[4,'0|0'],[4,'0|1|name=bad/alias'],[4,'0|1|name=👋']])assert.equal(parse(...item),undefined)
})

async function setup(t){
 const files=fixture(),port=17694
 const socket=udp.createSocket('udp4'),clients=new Set(),requests=[]
 const cert=await require('selfsigned').generate([{name:'commonName',value:'LanPad QA'}],{
  keyType:'ec',curve:'P-256',algorithm:'sha256',
  extensions:[{name:'subjectAltName',altNames:[{type:7,ip}]}]})
 const fp=new X509Certificate(cert.cert).fingerprint256.replaceAll(':','')
 const name='茶杯'
 const phone=https.createServer({key:cert.private,cert:cert.cert},(req,res)=>{
  const h=req.headers
  if(req.url!=='/nearby-request'||req.method!=='POST'||h['x-nearby-host']!==fp||h['x-lanpad']!=='1'||
    h.origin!=='https://'+ip+':'+port||h['x-pin']||h['x-secret'])return res.writeHead(400).end()
  requests.push({req,res,mark:comparison(req.socket),ticket:h['x-nearby-return']})
 })
 t.after(async()=>{
  for(const ws of clients)ws.terminate()
  phone.closeAllConnections();phone.close()
  try{socket.close()}catch{}
  await files.dispose()
 })
 phone.listen(port,ip);await once(phone,'listening')
 socket.on('message',(packet,from)=>{
  if(from.address!==ip||!/^LPD4\?[a-f0-9]{32}$/.test(packet))return
  socket.send(['LPD4!',packet.toString().slice(5),fp,port,'Android',0,1,'name='+name].join('|'),from.port,ip)
 })
 socket.bind(port,ip);await once(socket,'listening')
 const host=await files.start(files.share,[],false,port)
 const pcPort=Number(new URL(host.guest.base).port)
 const discover=async()=>{
  const found=(await post(host,'/discover',{early:1})).json
  const row=found.find(x=>x.fp===fp)
  assert(row?.type==='Android'&&row.alias===name&&!row.ready&&row.nearby)
  return row
 }
 async function invite(signal){
  const row=await discover()
  const promise=post(host,'/nearby',{fp,addr:row.addr},signal)
  promise.catch(()=>{})
  const q=await until(()=>requests.shift())
  assert.match(q.ticket,/^[0-9a-f]{48}$/)
  assert.equal(q.req.headers['x-nearby-port'],String(pcPort))
  assert(q.req.headers['x-nearby-device'].endsWith(' '+host.info.fingerprint))
  return {...q,promise}
 }
 async function observe(){
  const nonce=randomBytes(16).toString('hex')
  const reply=new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('no discovery response')),2500)
   const onMessage=(b,r)=>{
    if(r.address!==ip||r.port!==pcPort||!b.toString().startsWith('LPD4!|'+nonce+'|'))return
    clearTimeout(timer);socket.off('message',onMessage);resolve(b.toString())
   }
   socket.on('message',onMessage)
  })
  socket.send('LPD4?'+nonce,pcPort,ip)
  assert((await reply).includes('|'+host.info.fingerprint+'|'))
 }
 const headers={'X-Nearby-Host':host.info.fingerprint,'X-Nearby-Device':'Android '+fp,'X-Nearby-Alias':encodeURIComponent(name)}
 const confirm=ticket=>call(host.guest,'/nearby-confirm',{},{post:true,headers:{...headers,'X-Nearby-Return':ticket}})
 const ask=()=>call(host.guest,'/nearby-request',{},{post:true,headers})
 async function open(login){
  assert.equal(login.status,200)
  assert(login.json.nearbyLink&&!login.json.docs&&login.json.ok)
  assert.deepEqual(login.json.folders,[])
  const cookie=login.headers['set-cookie'][0].split(';')[0]
  const ws=new WebSocket(host.guest.base.replace('https:','wss:')+'/return-files',{
   headers:{Origin:host.guest.base,Cookie:cookie},rejectUnauthorized:false,perMessageDeflate:false})
  clients.add(ws);await once(ws,'open')
  ws.on('error',()=>{})
  const duplex=createWebSocketStream(ws);duplex.on('error',()=>ws.terminate())
  const h2=http2.performServerHandshake(duplex)
  h2.on('error',()=>ws.terminate())
  h2.on('stream',(s,h)=>{
   s.on('error',()=>{})
   if(h[':path']!=='/info')return s.respond({':status':403}),s.end()
   s.respond({':status':200,'content-type':'application/json'})
   s.end(JSON.stringify({ok:true,reverse:true,phone:true,nearbyLink:true,docs:false,device:name,folders:[]}))
  })
  return {ws,session:{...host.guest,headers:{Cookie:cookie}}}
 }
 return {host,invite,observe,confirm,ask,open,discover,fp}
}

test('desktop initiator requires both the signed-in return and pinned approval, in either order',async t=>{
 const {host,invite,confirm,open,discover}=await setup(t)
 for(const early of [true,false]){
  const q=await invite()
  assert.notEqual((await confirm(markOnly())).status,200)
  const login=await confirm(q.ticket)
  assert.equal(login.status,200)
  assert.notEqual((await confirm(q.ticket)).status,200)
  const approve=()=>q.res.end('{"ok":true}')
  if(!early)approve()
  const channel=early?await open(login):null
  await delay(130)
  const pending=await state(host)
  assert.equal(pending.users.length+pending.incoming.length+pending.pending.length,0)
  if(early)approve()
  const {session}=channel||await open(login)
  const [first,last]=lines(await q.promise)
  assert.equal(first.mark,q.mark)
  const {id,grant}=last.result
  const linked=await state(host)
  assert.equal(linked.users.length,1)
  assert.equal(linked.incoming.length,1)
  assert(linked.incoming[0].phone&&linked.users[0].phone)
  assert.equal(linked.incoming[0].id,id)
  assert.equal(linked.users[0].id,grant)
  assert((await discover()).connected)
  const remote=await call({base:host.local.base,headers:{Cookie:host.cookie}},'/peer/'+id+'/info')
  assert(remote.json.phone&&remote.json.reverse&&!remote.json.folders.length)
  const fid=host.info.folders[0].id
  await control(host,'folder',{id:grant,fid,value:'r'})
  const info=(await call(session,'/info')).json
  assert(info.ok&&!info.docs&&info.folders.length===1&&!info.folders[0].write)
  await post(host,'/disconnect',{id})
  assert(!(await call(session,'/info')).json.ok)
  assert.notEqual((await confirm(q.ticket)).status,200)
 }
 await host.stop()
})

test('phone initiator needs manual approval even with automatic code access and writable defaults',async t=>{
 const {host,observe,ask,open,fp}=await setup(t)
 await control(host,'default',{id:host.info.folders[0].id,value:'w'})
 await control(host,'config',{approval:0,minutes:120,limit:50})
 assert.notEqual((await ask()).status,200)
 await observe()
 const first=ask()
 const waiting=async()=>(await state(host)).pending[0]
 const rejected=await until(waiting)
 assert.equal(rejected.name,'茶杯 · '+fp.slice(0,4));assert(rejected.phone)
 assert.match(rejected.mark,/^\d{6}$/)
 assert.deepEqual(rejected.rights,{})
 await control(host,'deny',{id:rejected.id})
 assert.notEqual((await first).status,200)
 const second=ask()
 const q=await until(waiting)
 await control(host,'approve',{id:q.id,rights:'{}',docs:0})
 const login=await second
 assert.equal((await state(host)).users.length,0)
 const {ws}=await open(login)
 await until(async()=>(await state(host)).incoming[0])
 assert.notEqual((await ask()).status,200)
 ws.terminate()
 await until(async()=>!(await state(host)).users.length)
 await host.stop()
})

test('a rejected, incomplete, withdrawn or disabled phone invitation never publishes an orphan grant',async t=>{
 const {host,invite,confirm}=await setup(t)
 const declined=await invite()
 declined.res.writeHead(400).end(JSON.stringify('主机拒绝或请求超时'))
 assert.match(lines(await declined.promise).at(-1).error,/拒绝/)
 const empty=await invite()
 empty.res.end('{"ok":true}')
 assert(lines(await empty.promise).at(-1).error)
 assert.notEqual((await confirm(empty.ticket)).status,200)
 const controller=new AbortController(),closed=await invite(controller.signal)
 const gone=once(closed.res,'close')
 controller.abort()
 await assert.rejects(closed.promise)
 await gone
 assert.notEqual((await confirm(closed.ticket)).status,200)
 const locked=await invite()
 const login=await confirm(locked.ticket)
 assert.equal(login.status,200)
 await control(host,'lock')
 assert(lines(await locked.promise).at(-1).error)
 assert.equal((await state(host)).users.length,0)
 assert.equal((await state(host)).incoming.length,0)
 await host.stop()
})
