// Secondary, link-local DNS-SD discovery for LanPad. Only consider replies
// to a recent search and derive the endpoint from the sender, never TXT.
const udp=require('node:dgram'),dns=require('dns-packet')
const service='_lanpad._tcp.local',group='224.0.0.251',port=5353
const question=dns.encode({type:'query',questions:[{name:service,type:'PTR'}]})
module.exports=function create(status){
 const sockets=new Map()
 let active=null,deadline=0
 function open(n){
  const s=udp.createSocket({type:'udp4',reuseAddr:true})
  sockets.set(n.ip,s)
  let sent=0,valid=false
  function close(){if(sockets.get(n.ip)===s)sockets.delete(n.ip);try{s.close()}catch{}}
  s.on('error',close)
  function emit(b){if(valid)try{s.send(b,port,group,()=>{})}catch{}}
  s.ask=()=>emit(question)
  s.on('message',(data,from)=>{
   if(!valid||!n.contains(from.address)||from.port!==port||data.length<12||data.length>1400)return
   const now=Date.now(),answer=!!(data[2]&128)
   if(answer?(!active||now>deadline):now-sent<250)return
   if(data.readUInt16BE(4)+data.readUInt16BE(6)+data.readUInt16BE(8)+data.readUInt16BE(10)>32)return
   try{
    if(!data.includes('_lanpad'))return
    const packet=dns.decode(data),me=status()
    if(!answer){
     if(!me.visible||!packet.questions.some(q=>q.type==='PTR'&&q.name===service))return
     sent=now
     const name='LanPad-'+me.fp.slice(0,12)+'.'+service,target='lanpad-'+me.fp.slice(0,12)+'.local'
     emit(dns.encode({type:'response',flags:1024,answers:[{type:'PTR',name:service,data:name,ttl:5}],additionals:[
      {name,type:'SRV',ttl:5,data:{target,port:me.port,weight:0,priority:0}},
      {name,type:'TXT',ttl:5,data:['fp='+me.fp,'type='+me.type,'ready='+(me.ready?'1':'0')]},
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
    active.set(fp,{fp,type,addr:from.address+':'+srv.data.port,ready:ready==='1',via:'mDNS'})
   }catch{}
  })
  s.bind(port,'0.0.0.0',()=>{
   try{s.addMembership(group,n.ip);s.setMulticastInterface(n.ip);s.setMulticastTTL(255);s.setMulticastLoopback(true);valid=true;if(Date.now()<deadline)s.ask()}catch{close()}
  })
 }
 function sync(nets){
  for(const [ip,s] of sockets)if(!nets.some(n=>n.ip===ip)){sockets.delete(ip);try{s.close()}catch{}}
  for(const n of nets)if(!sockets.has(n.ip))open(n)
 }
 return {sync,ask(found){active=found;deadline=Date.now()+1550;for(const s of sockets.values())s.ask()}}
}
