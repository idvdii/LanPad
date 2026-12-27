// Secondary, link-local DNS-SD discovery for LanPad. Only consider replies
// to a recent search and derive the endpoint from the sender, never TXT.
const udp=require('node:dgram'),dns=require('dns-packet')
const {validAlias}=require('./nearby-label')
const service='_lanpad._tcp.local',group='224.0.0.251',port=5353
const question=dns.encode({type:'query',questions:[{name:service,type:'PTR'}]})
module.exports=function create(status,observe=()=>{}){
 const sockets=new Map()
 let active=null,deadline=0,arrived
 function open(n){
  const s=udp.createSocket({type:'udp4',reuseAddr:true})
  sockets.set(n.ip,s);s.broadcast=n.broadcast
  let sent=0,valid=false
  function close(){if(sockets.get(n.ip)===s)sockets.delete(n.ip);try{s.close()}catch{}}
  s.on('error',close)
  function emit(b){if(valid)try{s.send(b,port,group,()=>{})}catch{}}
  s.ask=()=>emit(question)
  s.on('message',(data,from)=>{
   if(!valid||!n.contains(from.address)||from.port!==port||data.length<12||data.length>1400)return
   const now=Date.now(),answer=!!(data[2]&128)
   if(answer&&(!active||now>deadline))return
   if(data.readUInt16BE(4)+data.readUInt16BE(6)+data.readUInt16BE(8)+data.readUInt16BE(10)>32)return
   try{
    if(!data.includes('_lanpad'))return
    const packet=dns.decode(data),me=status()
    if(!answer){
     if(!me.visible||!packet.questions.some(q=>q.type==='PTR'&&q.name===service))return
     if(me.nearby)observe(from.address)
     if(now-sent<250)return
     sent=now
     const name='LanPad-'+me.fp.slice(0,12)+'.'+service,target='lanpad-'+me.fp.slice(0,12)+'.local'
     emit(dns.encode({type:'response',flags:1024,answers:[{type:'PTR',name:service,data:name,ttl:5}],additionals:[
      {name,type:'SRV',ttl:5,data:{target,port:me.port,weight:0,priority:0}},
      {name,type:'TXT',ttl:5,data:['fp='+me.fp,'type='+me.type,'ready='+(me.ready?'1':'0')]},
      // Separate record so existing DNS-SD clients can still parse the
      // original three TXT fields verbatim. No credentials or host names.
      {name:target,type:'TXT',ttl:5,data:['nearby='+(me.nearby?'1':'0'),...(me.alias?['name='+me.alias]:[])]},
      {name:target,type:'A',ttl:5,data:n.ip}
     ]}))
     return
    }
    const ref=packet.answers.find(r=>r.name===service&&r.type==='PTR'&&r.ttl>0)
    if(!ref||active.size>=64)return
    const rr=packet.additionals.filter(r=>r.name===ref.data)
    const srv=rr.find(r=>r.type==='SRV'),txt=rr.find(r=>r.type==='TXT')
    if(!txt||!srv||srv.data.port<17652||srv.data.port>17699)return
    const fields=txt.data.map(v=>v.toString()).join('|').match(/^fp=([A-F0-9]{64})[|]type=(Mac|Windows)[|]ready=([01])$/)
    if(!fields||fields[1]===me.fp||ref.data!=='LanPad-'+fields[1].slice(0,12)+'.'+service)return
    const [,fp,type,ready]=fields
    const target='lanpad-'+fp.slice(0,12)+'.local'
    if(srv.data.target!==target||active.get(fp)?.nearby!==undefined)return
    const cap=packet.additionals.find(r=>r.name===target&&r.type==='TXT'&&r.ttl>0)?.data
    const supported=cap?.length>0&&/^nearby=[01]$/.test(cap[0].toString())
    const field=cap?.[1]?.toString(),alias=field?.startsWith('name=')?field.slice(5):''
    active.set(fp,{fp,type,addr:from.address+':'+srv.data.port,ready:ready==='1',...(supported?{nearby:cap[0].toString()==='nearby=1'}:{}),...(alias&&validAlias(alias)?{alias}:{}),via:'mDNS'})
    if(active.get(fp).nearby)arrived?.()
   }catch{}
  })
  s.bind(port,'0.0.0.0',()=>{
   try{s.addMembership(group,n.ip);s.setMulticastInterface(n.ip);s.setMulticastTTL(255);s.setMulticastLoopback(true);valid=true;if(Date.now()<deadline)s.ask()}catch{close()}
  })
 }
 function sync(nets){
  for(const [ip,s] of sockets)if(!nets.some(n=>n.ip===ip&&s.broadcast===n.broadcast)){sockets.delete(ip);try{s.close()}catch{}}
  for(const n of nets)if(!sockets.has(n.ip))open(n)
 }
 return {sync,ask(found,onFound){active=found;arrived=onFound;deadline=Date.now()+1550;for(const s of sockets.values())s.ask()}}
}
