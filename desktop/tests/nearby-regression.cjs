'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {fixture,call,until}=require('./server-harness.cjs')
const {nets,parseReply,sightings}=require('../discovery')
const {promptBudget}=require('../nearby')

const post=(host,path,query={})=>call(host.local,path,query,{post:true})
const secure=async host=>(await call(host.local,'/security')).json
const change=(host,op,query={})=>post(host,'/security',{op,...query})
const readLines=response=>response.data.toString().trim().split('\n').map(line=>JSON.parse(line))
const discover=async join=>(await post(join,'/discover',{early:1})).json
const waiting=async host=>until(async()=>(await secure(host)).pending[0])
const connect=(join,target,options={})=>post(join,'/nearby',{fp:target.fp,addr:target.addr,...options})
const control=async(host,id,rights={},docs=0)=>change(host,'approve',{id,rights:JSON.stringify(rights),docs})
const endpoint=(join,id)=>({base:join.local.base,headers:{Cookie:join.cookie},prefix:'/peer/'+id})
const getInfo=async (join,id)=>{
 const ep=endpoint(join,id)
 return (await call(ep,ep.prefix+'/info')).json
}
async function setup(t,empty=false){
 const a=fixture(),b=fixture()
 t.after(async()=>{await b.dispose();await a.dispose()})
 const host=await a.start(empty?'empty':a.share,[a.share],false,0)
 const join=await b.start(empty?'empty':b.share,[b.share],false,Number(new URL(host.guest.base).port))
 return {a,b,host,join}
}

test('discovery keeps legacy replies and separates same-subnet desktop capability',()=>{
 const ip=(address,netmask='255.255.255.0')=>({address,netmask,family:'IPv4',internal:false})
 const rows=nets({Ethernet:[ip('192.168.7.25')],WiFi:[ip('10.50.7.3','255.255.252.0')],vEthernet:[ip('192.168.9.4')],VPN:[ip('10.5.1.1')],other:[ip('203.0.113.23'),ip('10.2.0.1','255.255.255.255')]})
 assert.equal(rows.length,2)
 assert(rows[0].contains('192.168.7.24')&&!rows[0].contains('192.168.8.24'))
 assert(rows[1].contains('10.50.4.2')&&!rows[1].contains('10.50.8.2'))
 assert(!rows[0].contains('192.168.7.255')&&!rows[0].contains('192.168.7.0'))
 const nonce='a'.repeat(32),fp='A'.repeat(64)
 const parse=(v,end,me='B'.repeat(64))=>parseReply(Buffer.from('LPD'+v+'!|'+nonce+'|'+fp+'|17652|Windows|'+end),nonce,{fp:me},'192.168.7.24')
 assert.equal(parse(2,'1').nearby,undefined)
 assert.equal(parse(3,'0|1').nearby,true)
 assert.equal(parse(3,'1|0').nearby,false)
 assert.equal(parse(3,'0|1').addr,'192.168.7.24:17652')
 assert.equal(parse(3,'0|1',fp),undefined)
 assert.equal(parse(3,'1'),undefined)
 assert.equal(parse(3,'0|1|other'),undefined)
})

test('a discovery observation expires and prompt budgets have bounded windows',()=>{
 let t=100
 const seen=sightings(()=>t),accept=promptBudget(()=>t)
 seen.observe('a');assert(seen.recent('a'));assert(!seen.recent('b'))
 t+=25000;assert(!seen.recent('a'))
 seen.observe('b');seen.clear();assert(!seen.recent('b'))
 for(let i=0;i<3;i++)assert(accept('a'))
 assert(!accept('a'))
 for(let i=0;i<9;i++)assert(accept('b'+i))
 assert(!accept('c'))
 t+=60000;assert(accept('a'))
})

test('two real loopback services discover over UDP, match the TLS comparison and share only after approval',async t=>{
 const {host,join}=await setup(t)
 const id=host.info.folders[0].id
 await change(host,'default',{id,value:'w'})
 await change(host,'config',{approval:0,minutes:120,limit:50})
 const [target]=await discover(join)
 assert(target.nearby&&target.ready)
 assert.equal(target.fp,host.info.fingerprint)
 assert.deepEqual(Object.keys(target).sort(),['addr','fp','nearby','ready','type'])
 const pending=connect(join,target,{rights:JSON.stringify({[join.info.folders[0].id]:'w'})})
 const q=await waiting(host)
 assert.equal(q.method,'nearby')
 assert.match(q.mark,/^\d{6}$/)
 assert.equal(q.docs,false);assert.deepEqual(q.rights,{})
 assert.equal((await secure(host)).users.length,0)
 await change(host,'config',{approval:1,minutes:120,limit:50})
 assert.equal((await secure(host)).pending[0].id,q.id)
 assert.equal((await control(host,q.id,{[id]:'r'})).status,200)
 const [first,last]=readLines(await pending)
 assert.equal(first.mark,q.mark);assert(last.result?.id)
 const info=await getInfo(join,last.result.id)
 assert(info.ok&&!info.docs&&info.folders.length===1&&!info.folders[0].write)
 const active=(await secure(host)).users[0]
 assert.equal(active.mark,undefined)
 assert.equal(active.method,'nearby')
 const reverse=(await secure(join)).users.find(x=>x.method==='duplex')
 assert.deepEqual(reverse.rights,{})
 assert.equal(reverse.docs,false)
 await post(join,'/disconnect',{id:last.result.id})
 await until(async()=>(await secure(host)).users.length===0)
})

test('two empty desktops can explicitly connect, then grant a new folder without reconnecting',async t=>{
 const {host,join}=await setup(t,true)
 const [target]=await discover(join)
 assert(target.nearby&&!target.ready)
 const future=connect(join,target)
 const q=await waiting(host)
 assert.notEqual((await control(host,q.id,{},1)).status,200)
 assert.equal((await control(host,q.id)).status,200)
 const [,last]=readLines(await future)
 const id=last.result.id
 const info=await getInfo(join,id)
 assert(info.ok&&!info.docs);assert.deepEqual(info.folders,[])
 const folder=(await post(host,'/create')).json
 assert.equal((await getInfo(join,id)).folders.length,0)
 await change(host,'folder',{id:q.id,fid:folder,value:'r'})
 assert.equal((await getInfo(join,id)).folders[0].id,folder)
 await change(host,'revoke',{id:q.id})
 await until(async()=>!(await getInfo(join,id)).ok)
})

test('rejection, hiding the host and turning off nearby do not leave an approval or a connected device',async t=>{
 const {host,join}=await setup(t)
 const [target]=await discover(join)
 const denied=connect(join,target)
 const q=await waiting(host)
 await change(host,'deny',{id:q.id})
 assert.match(readLines(await denied).at(-1).error,/拒绝/)
 const hidden=connect(join,target)
 await waiting(host)
 await change(host,'visibility',{enabled:0})
 assert(readLines(await hidden).at(-1).error)
 assert.equal((await secure(host)).pending.length,0)
 assert.equal((await secure(host)).users.length,0)
 await change(host,'visibility',{enabled:1})
 await change(host,'config',{approval:0,minutes:120,limit:50,nearby:0})
 const current=(await post(join,'/discover')).json[0]
 await until(async()=>{const row=(await discover(join))[0];return row?.nearby===false&&row.ready},4500)
 assert.equal((await connect(join,target)).status,400)
 assert.equal((await secure(host)).pending.length,0)
 assert(current)
})

test('both computers see each other, simultaneous clicks produce one review and no repeated connection',async t=>{
 const a=fixture(),b=fixture()
 t.after(async()=>{await b.dispose();await a.dispose()})
 // Reserve the first test server's port while the second picks its own.
 // Restart once with the learned port. The tests never contact a LAN.
 const port=h=>Number(new URL(h.guest.base).port)
 const first=await a.start('empty',[],false,0)
 const two=await b.start('empty',[],false,port(first))
 await first.stop()
 const one=await a.start('empty',[],false,port(two))
 assert.equal(port(first),port(one))
 assert.equal((await change(one,'alias',{alias:'会议室电脑'})).status,200)
 assert.equal((await change(two,'alias',{alias:'小组 2'})).status,200)
 const [[second],[initial]]=await Promise.all([discover(one),discover(two)])
 assert.equal(second.alias,'小组 2');assert.equal(initial.alias,'会议室电脑')
 assert(second.nearby&&initial.nearby)
 const future=Promise.all([connect(one,second),connect(two,initial)])
 const getStates=()=>Promise.all([secure(one),secure(two)])
 await until(async()=>(await getStates()).some(s=>s.pending.length))
 const states=await getStates()
 assert.equal(states.reduce((sum,s)=>sum+s.pending.length,0),1)
 const left=!!states[0].pending.length
 const host=left?one:two,join=left?two:one
 const q=states[left?0:1].pending[0]
 assert.equal(q.name,(left?second:initial).alias+' · '+join.info.fingerprint.slice(0,4))
 await control(host,q.id)
 const outcomes=await future
 const decode=r=>r.status===200?readLines(r).at(-1):{error:r.json}
 assert.equal(outcomes.filter(r=>decode(r).result?.id).length,1)
 const id=decode(outcomes[left?1:0]).result.id
 assert.equal((await getInfo(join,id)).device,(left?initial:second).alias+' · '+host.info.fingerprint.slice(0,4))
 for(const state of await getStates()){assert.equal(state.users.length,1);assert.equal(state.pending.length,0)}
 assert((await discover(one))[0].connected&&(await discover(two))[0].connected)
 assert.match((await connect(join,left?initial:second)).json,/已经连接/)
 await post(join,'/disconnect',{id})
 await until(async()=>(await getStates()).every(s=>!s.users.length))
})

test('old code discovery is still available and a quit peer can no longer be selected',async t=>{
 const {host,join}=await setup(t)
 const dgram=require('node:dgram'),{once}=require('node:events')
 const s=dgram.createSocket('udp4')
 try{
  s.bind(0,'127.0.0.1');await once(s,'listening')
  const nonce='1'.repeat(32)
  const result=once(s,'message',{signal:AbortSignal.timeout(3000)})
  s.send('LPD2?'+nonce,Number(new URL(host.guest.base).port),'127.0.0.1')
  const [reply]=await result
  const fields=reply.toString().split('|')
  assert.equal(fields.length,6)
  assert.equal(fields[0],'LPD2!');assert.equal(fields[1],nonce);assert.equal(fields[2],host.info.fingerprint)
  assert.equal(fields[5],'1')
 }finally{s.close()}
 const [target]=await discover(join)
 await host.stop()
 assert.match(readLines(await connect(join,target)).at(-1).error,/离线|刷新/)
 await until(async()=>!(await post(join,'/discover')).json.length,6500)
 assert.equal((await connect(join,target)).status,400)
})

test('a saved display name and the user’s request preference survive restart',async t=>{
 const a=fixture()
 t.after(()=>a.dispose())
 const one=await a.start('empty',[],false,0)
 assert.equal((await change(one,'alias',{alias:'小组投影 2'})).status,200)
 await change(one,'config',{approval:1,minutes:120,limit:50,nearby:0})
 await one.stop()
 const after=await a.start('empty',[],false,0)
 assert.equal(after.info.alias,'小组投影 2')
 assert.equal(after.info.nearby,false)
 assert.equal((await change(after,'alias',{alias:''})).status,200)
 assert.equal((await secure(after)).config.alias,'')
})

test('existing installations that disabled automatic codes keep nearby requests off until explicitly enabled',async t=>{
 const fs=require('node:fs'),path=require('node:path')
 const a=fixture()
 t.after(()=>a.dispose())
 const dir=path.join(a.dir,'.lanpad')
 fs.mkdirSync(dir)
 fs.writeFileSync(path.join(dir,'codes.json'),JSON.stringify({auto:false,ttl:15,verifier:null}))
 fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({approval:false,minutes:60,limit:250}))
 const one=await a.start('empty',[],false,0)
 assert.equal(one.info.nearby,false)
 assert.equal((await secure(one)).config.minutes,60)
 await change(one,'config',{approval:0,minutes:60,limit:250,nearby:1})
 await one.stop()
 const next=await a.start('empty',[],false,0)
 assert.equal(next.info.nearby,true)
 assert.equal(next.info.codes.auto,false)
 assert.equal(next.info.approval,false)
 await change(next,'visibility',{enabled:0})
 await next.stop()
 const hidden=await a.start('empty',[],false,0)
 assert.equal(hidden.info.visible,false)
 assert.equal(hidden.info.nearby,false)
})

test('DNS-SD can carry a chosen name and capability without altering legacy TXT fields',t=>{
 const udp=require('node:dgram'),dns=require('dns-packet'),{EventEmitter}=require('node:events')
 const sockets=[]
 t.mock.method(udp,'createSocket',()=>{
  const s=new EventEmitter()
  s.addMembership=s.setMulticastInterface=s.setMulticastTTL=s.setMulticastLoopback=s.close=()=>{}
  s.bind=(port,addr,done)=>done()
  s.send=data=>{s.sent=data}
  sockets.push(s)
  return s
 })
 const mdns=require('../mdns')
 const peer={visible:true,type:'Windows',port:17652,fp:'B'.repeat(64),ready:false,nearby:true,alias:'会议室电脑'}
 const me={...peer,fp:'A'.repeat(64),alias:''}
 const net=ip=>({ip,contains:x=>x.startsWith('192.168.7.')})
 const localIP='192.168.7.32',remoteIP='192.168.7.41'
 const observed=[]
 const server=mdns(()=>peer,ip=>observed.push(ip)),client=mdns(()=>me)
 server.sync([net(remoteIP)]);client.sync([net(localIP)])
 const found=new Map()
 client.ask(found)
 sockets[0].emit('message',sockets[1].sent,{address:localIP,port:5353})
 const response=sockets[0].sent
 assert(Buffer.isBuffer(response),'Missing mDNS response')
 const data=dns.decode(response)
 assert.deepEqual(data.additionals.find(r=>r.type==='TXT').data.map(b=>b.toString()),['fp='+peer.fp,'type=Windows','ready=0'])
 sockets[1].emit('message',response,{address:remoteIP,port:5353})
 const row=found.get(peer.fp)
 assert(row.nearby&&row.alias===peer.alias&&row.addr===remoteIP+':17652')
 assert.deepEqual(observed,[localIP])
 server.sync([]);client.sync([])
})

// Opt-in wall-clock check. No accelerated deadlines or fixture HTTP timeout.
if(process.env.LANPAD_NEARBY_TIMEOUT_TEST==='1')test('an unattended request expires without granting either side access',async t=>{
 const {host,join}=await setup(t,true)
 const [target]=await discover(join)
 const u=new URL('/nearby',join.local.base)
 assert.equal(u.hostname,'127.0.0.1')
 u.search=new URLSearchParams({fp:target.fp,addr:target.addr})
 const start=Date.now()
 const result=fetch(u,{method:'POST',signal:AbortSignal.timeout(105000),
  headers:{...join.local.headers,Origin:join.local.base,'X-LanPad':'1'}}).then(async r=>{
   assert.equal(r.status,200)
   return (await r.text()).trim().split('\n').map(v=>JSON.parse(v))
  })
 const q=await waiting(host)
 assert.equal((await secure(host)).users.length,0)
 const [mark,end]=await result
 assert.equal(mark.mark,q.mark)
 assert.match(end.error,/未及时审批/)
 assert(Date.now()-start>=89500&&Date.now()>=q.expire)
 assert.equal((await secure(host)).pending.length,0)
 assert.equal((await secure(host)).users.length+(await secure(join)).users.length,0)
 assert.equal((await control(host,q.id)).status,400)
 const [fresh]=await discover(join)
 const retry=connect(join,fresh)
 const other=await waiting(host)
 assert.notEqual(other.id,q.id)
 await control(host,other.id)
 assert(readLines(await retry).at(-1).result.id)
})

// Exercise the normal listener, directed broadcast, multicast and DNS-SD
// paths on two simulated network cards. Only the datagram transport and
// interface enumeration are replaced. Nothing goes to a physical adapter.
for(const transport of ['directed','multicast-retry','mdns'])test('desktop discovery using '+transport+' transport on a simulated LAN',async t=>{
 const udp=require('node:dgram'),os=require('node:os'),{EventEmitter}=require('node:events')
 const start=require('../discovery')
 const a='192.168.7.32',b='192.168.7.41',sockets=new Set(),events=[]
 let card=a,ephemeral=42000,probes=0
 t.mock.method(os,'networkInterfaces',()=>({WiFi:[{family:'IPv4',address:card,netmask:'255.255.255.0',internal:false}]}))
 t.mock.method(udp,'createSocket',()=>{
  const socket=new EventEmitter(),source=card
  sockets.add(socket)
  socket.addMembership=socket.setMulticastInterface=socket.setMulticastTTL=socket.setMulticastLoopback=socket.setBroadcast=()=>{}
  socket.bind=(port,ip,ready)=>{socket.port=port||ephemeral++;socket.source=source;ready()}
  socket.close=()=>sockets.delete(socket)
  socket.send=(data,port,ip,done)=>{
   const bytes=Buffer.from(data)
   const tag=bytes.subarray(0,5).toString()
   if(tag==='LPD3?'&&ip==='239.255.176.51')probes++
   events.push({source,ip,port,tag})
   const route=transport==='mdns'?port===5353&&ip==='224.0.0.251':
    port>=42000?ip===a:
    port===17651&&(transport==='directed'?ip==='192.168.7.255':
     ip==='239.255.176.51'&&(tag==='LPD2?'||probes>=2))
   if(route)for(const peer of sockets){
    if(peer.source!==source&&peer.port===port)queueMicrotask(()=>peer.emit('message',bytes,{address:source,port:socket.port}))
   }
   done()
  }
  return socket
 })
 const interval=t.mock.method(global,'setInterval',()=>({unref(){}}))
 const device=(address,fp)=>{
  card=address
  return start(()=>({visible:true,type:'Windows',port:17652,fp:fp.repeat(64),ready:true,nearby:true,alias:'会议室'}))
 }
 const source=device(a,'A'),target=device(b,'B')
 interval.mock.restore()
 card=a
 const first=source(true),full=source()
 const early=await first,[row]=await full
 assert.equal(row.fp,'B'.repeat(64))
 assert.equal(row.addr,b+':17652')
 assert.equal(row.alias,'会议室')
 assert.equal(row.nearby,true)
 assert.equal(row.via==='mDNS',transport==='mdns')
 if(transport==='multicast-retry'){
  assert.equal(probes,2)
  assert.equal(early[0]?.nearby,undefined)
 }else assert.equal(early[0].nearby,true)
 assert.equal(events.filter(x=>x.ip==='192.168.7.255'&&x.tag==='LPD3?').length,2)
 assert(events.some(x=>x.ip==='255.255.255.255'&&x.tag==='LPD2?'))
 assert.deepEqual(source.target(row.fp,row.addr),row)
 card=b
 assert(target.canAsk(a,b))
 target.clear()
 assert(!target.canAsk(a,b))
})
