// Only LanPad discovery packets are exchanged. The IP comes from UDP, never the payload.
const udp=require('node:dgram'),os=require('node:os'),crypto=require('node:crypto')
const group='239.255.176.51',port=17651
const num=ip=>ip.split('.').reduce((v,x)=>v*256+Number(x),0)>>>0
const dotted=n=>[24,16,8,0].map(s=>n>>>s&255).join('.')
const isVirtualAdapter=require('./network-adapter')
function nets(){
 const rows=[]
 for(const [name,list] of Object.entries(os.networkInterfaces())){
  if(isVirtualAdapter(name))continue
  for(const x of list){
   const ip=x.address
   if(x.internal||x.family!=='IPv4'||! /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip))continue
   const mask=num(x.netmask)
   if(mask<0xff000000||mask>0xfffffffc)continue
   rows.push({ip,broadcast:dotted(num(ip)|~mask),contains:addr=>(num(addr)&mask)===(num(ip)&mask)})
  }
 }
 return rows
}
module.exports=function start(status){
 const mdns=require('./mdns')(status)
 let listener,joined='',search=null,stamp=0,lastRows=[],admitted=0,slot=0
 function listen(){
  const all=nets(),signature=all.map(x=>x.ip).join()
  mdns.sync(all)
  if(listener&&signature===joined)return
  if(listener){try{listener.close()}catch{}listener=null}
  if(!all.length)return
  joined=signature
  const s=listener=udp.createSocket({type:'udp4',reuseAddr:true})
  s.on('error',()=>{try{s.close()}catch{}if(s===listener)listener=null})
  s.on('message',(b,r)=>{
   if(b.length!==37||r.port<1024||!all.some(n=>n.contains(r.address)))return
   const q=b.toString()
   if(!/^LPD2\?[a-f0-9]{32}$/.test(q))return
   const now=Date.now()
   if(now-slot>1000){slot=now;admitted=0}
   if(++admitted>32)return
   const me=status()
   if(!me.visible)return
   const payload=['LPD2!',q.slice(5),me.fp,me.port,me.type,me.ready?'1':'0'].join('|')
   s.send(payload,r.port,r.address,()=>{})
  })
  s.bind(port,'0.0.0.0',()=>{for(const n of all)try{s.addMembership(group,n.ip)}catch{}})
 }
 listen();setInterval(listen,4000).unref()
 return async function discover(){
  if(search)return search
  if(Date.now()-stamp<900)return lastRows
  const found=new Map(),me=status()
  mdns.ask(found)
  const jobs=nets().map(n=>new Promise(resolve=>{
   const s=udp.createSocket('udp4'),nonce=crypto.randomBytes(16).toString('hex'),q='LPD2?'+nonce
   let finished=false
   function end(){if(finished)return;finished=true;try{s.close()}catch{}resolve()}
   s.on('error',end)
   s.on('message',(b,r)=>{
    if(b.length>160||r.port!==port||!n.contains(r.address)||found.size>=64)return
    const [tag,echo,fp,p,type,ready,...extra]=b.toString().split('|')
    if(extra.length||tag!=='LPD2!'||echo!==nonce||fp===me.fp||! /^[A-F0-9]{64}$/.test(fp)||! /^176(5[2-9]|[6-9]\d)$/.test(p)||! /^(Mac|Windows|Android)$/.test(type)||! /^[01]$/.test(ready))return
    found.set(fp,{fp,addr:r.address+':'+p,type,ready:ready==='1'})
   })
   setTimeout(end,1550)
   s.bind(0,n.ip,()=>{
    if(finished)return
    function send(){
    if(finished)return
    try{s.setBroadcast(true);s.send(q,port,n.broadcast,()=>{});s.send(q,port,'255.255.255.255',()=>{})}catch{}
    try{s.setMulticastInterface(n.ip);s.setMulticastTTL(1);s.setMulticastLoopback(true);s.send(q,port,group,()=>{})}catch{}
    }
    send();setTimeout(send,550)
   })
  }))
  search=Promise.all(jobs).then(()=>{lastRows=[...found.values()];stamp=Date.now();search=null;return lastRows})
  return search
 }
}
