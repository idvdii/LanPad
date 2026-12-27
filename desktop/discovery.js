// Only LanPad discovery packets are exchanged. Derive addresses from the
// datagram source, never a TXT value or a host name supplied by another app.
const udp=require('node:dgram'),os=require('node:os'),crypto=require('node:crypto')
const {isIPv4}=require('node:net')
const {validAlias}=require('./nearby-label')
const group='239.255.176.51',port=17651
const num=ip=>ip.split('.').reduce((v,x)=>v*256+Number(x),0)>>>0
const dotted=n=>[24,16,8,0].map(s=>n>>>s&255).join('.')
const isVirtualAdapter=require('./network-adapter')
function nets(interfaces=os.networkInterfaces()){
 const rows=[]
 for(const [name,list] of Object.entries(interfaces)){
  if(isVirtualAdapter(name))continue
  for(const x of list){
   const ip=x.address
   if(x.internal||x.family!=='IPv4'||!isIPv4(ip)||! /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip))continue
   const mask=num(x.netmask),hostMask=~mask>>>0
   if(mask<0xff000000||mask>0xfffffffc||(hostMask&(hostMask+1))!==0)continue
   const broadcast=dotted(num(ip)|~mask),network=dotted(num(ip)&mask)
   rows.push({ip,broadcast,contains:addr=>isIPv4(addr)&&addr!==network&&addr!==broadcast&&(num(addr)&mask)===(num(ip)&mask)})
  }
 }
 return rows
}
const fpPattern=/^[A-F0-9]{64}$/
const portPattern=/^176(5[2-9]|[6-9]\d)$/
function parseReply(b,nonce,me,from){
 if(b.length>192)return
 const [tag,echo,fp,p,type,ready,flag,alias,...extra]=b.toString().split('|')
 const modern=tag==='LPD3!'||tag==='LPD4!'
 if(alias!==undefined&&(!modern||!alias.startsWith('name=')||!validAlias(alias.slice(5))))return
 if(extra.length||echo!==nonce||fp===me.fp||!fpPattern.test(fp)||!portPattern.test(p)||!/^[01]$/.test(ready))return
 if(!/^(Mac|Windows|Android)$/.test(type))return
 if(modern){
  if(!/^[01]$/.test(flag))return
  if(type==='Android'&&(tag!=='LPD4!'||ready!=='0'||flag!=='1'))return
 }else if(type==='Android'||tag!=='LPD2!'||flag!==undefined)return
 return {fp,addr:from+':'+p,type,ready:ready==='1',...(modern?{nearby:flag==='1'}:{}),...(alias?{alias:alias.slice(5)}:{})}
}

// An observation only authorizes showing a request to the local user. It never
// authenticates a visitor or confers rights. Records expire even on idle LANs.
function sightings(time=Date.now){
 const seen=new Map()
 function observe(ip){
  const now=time()
  if(seen.size>=256)for(const [key,end] of seen)if(now>=end)seen.delete(key)
  if(seen.size<256||seen.has(ip))seen.set(ip,now+25000)
 }
 return {observe,recent:ip=>seen.get(ip)>time(),clear:()=>seen.clear()}
}
function start(status,test){
 // In isolated tests the two servers own explicit loopback UDP ports. No
 // interface enumeration, multicast membership or LAN sends are performed.
 const networks=test?()=>[{ip:'127.0.0.1',broadcast:'127.0.0.1',contains:ip=>ip==='127.0.0.1'}]:nets
 const listenPort=test?status().port:port
 const seen=sightings()
 const mdns=test?null:require('./mdns')(status,seen.observe)
 let listener,joined='',search=null,stamp=0,lastRows=[],admitted=0,slot=0,active=null,revision=0
 function clear(){revision++;seen.clear();lastRows=[];stamp=0;active=null;search=null}
 function listen(){
  const all=networks(),signature=all.map(x=>x.ip+'|'+x.broadcast).join()
  mdns?.sync(all)
  if(listener&&signature===joined)return
  if(signature!==joined){clear();joined=signature}
  if(listener){try{listener.close()}catch{}listener=null}
  if(!all.length)return
  const s=listener=udp.createSocket({type:'udp4',reuseAddr:!test})
  s.on('error',()=>{try{s.close()}catch{}if(s===listener)listener=null})
  s.on('message',(b,r)=>{
   if(b.length!==37||r.port<1024||!all.some(n=>n.contains(r.address)))return
   const q=b.toString()
   if(!/^LPD[234]\?[a-f0-9]{32}$/.test(q))return
   const now=Date.now()
   if(now-slot>1000){slot=now;admitted=0}
   if(++admitted>64)return
   const me=status()
   if(!me.visible)return
   const modern=!q.startsWith('LPD2?')
   const payload=[q.slice(0,4)+'!',q.slice(5),me.fp,me.port,me.type,me.ready?'1':'0']
   if(modern){
    if(me.nearby)seen.observe(r.address)
    payload.push(me.nearby?'1':'0')
    if(me.alias)payload.push('name='+me.alias)
   }
   s.send(payload.join('|'),r.port,r.address,()=>{})
  })
  s.bind(listenPort,test?'127.0.0.1':'0.0.0.0',()=>{
   if(!test)for(const n of all)try{s.addMembership(group,n.ip)}catch{}
  })
 }
 listen();setInterval(listen,4000).unref()
 function discover(fast=false){
  if(search)return fast?search.first:search.done
  if(Date.now()-stamp<900)return Promise.resolve(lastRows)
  const found=new Map(),me=status(),id=revision
  active=found
  // Batch simultaneous answers into the first rendering pass, but don't
  // make a prompt responder wait for the 1.55 s legacy/retry window.
  let earlyTimer,settleTimer,resolveFirst
  const first=new Promise(resolve=>{resolveFirst=resolve})
  function publish(){
   if(!resolveFirst)return
   clearTimeout(earlyTimer);clearTimeout(settleTimer)
   resolveFirst(id===revision?[...found.values()]:[]);resolveFirst=null
  }
  function arrived(){if(resolveFirst&&!settleTimer)settleTimer=setTimeout(publish,40)}
  earlyTimer=setTimeout(publish,260)
  mdns?.ask(found,arrived)
  const jobs=networks().map(n=>new Promise(resolve=>{
   if(test&&!portPattern.test(String(test.peer)))return resolve()
   const s=udp.createSocket('udp4'),nonce=crypto.randomBytes(16).toString('hex')
   let finished=false
   function end(){if(finished)return;finished=true;try{s.close()}catch{}resolve()}
   s.on('error',end)
   s.on('message',(b,r)=>{
    if(r.port!==(test?test.peer:port)||!n.contains(r.address)||found.size>=64)return
    const row=parseReply(b,nonce,me,r.address)
    if(!row||found.get(row.fp)?.nearby!==undefined&&row.nearby===undefined)return
    found.set(row.fp,row)
    if(row.nearby)arrived()
   })
   setTimeout(end,1550)
   s.bind(0,n.ip,()=>{
    function send(tag){
     if(finished||id!==revision)return
     const q=tag+nonce
     if(test)return s.send(q,test.peer,n.ip,()=>{})
     try{s.setBroadcast(true);s.send(q,port,n.broadcast,()=>{});s.send(q,port,'255.255.255.255',()=>{})}catch{}
     try{s.setMulticastInterface(n.ip);s.setMulticastTTL(1);s.setMulticastLoopback(true);s.send(q,port,group,()=>{})}catch{}
    }
    send('LPD4?')
    send('LPD3?')
    setTimeout(()=>send('LPD2?'),180)
    setTimeout(()=>send('LPD4?'),500)
    setTimeout(()=>send('LPD3?'),550)
   })
  }))
  const done=Promise.all(jobs).then(()=>{
   publish()
   if(id!==revision)return []
   lastRows=[...found.values()];stamp=Date.now();active=null;search=null
   return lastRows
  })
  // The first paint needn't wait for the retry window. A second caller can
  // await the complete result without starting another broadcast.
  search={first,done}
  return fast?first:done
 }
 discover.clear=clear
 discover.canAsk=(ip,local)=>seen.recent(ip)&&networks().some(n=>n.ip===local&&n.contains(ip))
 discover.target=(fp,addr)=>{
  const row=active?.get(fp)??(Date.now()-stamp<20000?lastRows.find(x=>x.fp===fp):null)
  if(row?.nearby&&row.addr===addr&&networks().some(n=>n.contains(addr.split(':')[0])))return row
 }
 return discover
}
module.exports=Object.assign(start,{nets,parseReply,sightings})
