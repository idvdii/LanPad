'use strict'
// Home access has a separate listener and invitation. Do not widen the
// ordinary LAN discovery, address picker, clipboard ticket or login policy.
const {isIPv4}=require('node:net')
const os=require('node:os')
const port=17752
const lifetime=30*86400000
const hex=(value,length)=>typeof value==='string'&&value.length===length&&/^[0-9a-f]+$/.test(value)
const fp=value=>typeof value==='string'&&value.length===64&&/^[A-F0-9]+$/.test(value)

function range(ip){
 if(typeof ip!=='string'||!isIPv4(ip))return ''
 if(['10.0.0.0','10.255.255.255','172.16.0.0','172.31.255.255','192.168.0.0','192.168.255.255',
     '100.64.0.0','100.127.255.255','100.100.100.100'].includes(ip))return ''
 const [a,b]=ip.split('.').map(Number)
 if(a===100&&b>=64&&b<=127)return 'shared'
 if(a===10||a===172&&b>=16&&b<=31||a===192&&b===168)return 'private'
 return ''
}

function options(interfaces=os.networkInterfaces()){
 const result=new Map()
 for(const [adapter,items] of Object.entries(interfaces)){
  for(const {family,internal,address:ip} of items||[]){
   if(internal||family!=='IPv4')continue
   const network=range(ip)
   // Carrier NAT numbers alone do not identify a private tunnel. Windows
   // labels Tailscale explicitly, macOS names packet tunnels utunN.
   if(!network||network==='shared'&&!/^(?:tailscale(?:$|[ \d_-])|utun\d+$|tun\d+$|wg\d+$|wireguard(?:$|[ \d_-]))/i.test(adapter))continue
   if(/^(?:docker|vEthernet|vbox|vmnet|VMware Network Adapter|bridge)/i.test(adapter))continue
   const kind=/^tailscale(?:$|[ \d_-])/i.test(adapter)?'tailscale':'private'
   if(!result.has(ip)||kind==='tailscale')result.set(ip,{ip,adapter,kind})
  }
 }
 return [...result.values()].sort((a,b)=>Number(b.kind==='tailscale')-Number(a.kind==='tailscale')||a.ip.localeCompare(b.ip))
}

function invitation(value,localTest=false){
 if(typeof value!=='string'||value.length>170)return
 const [tag,addr,pin,secret,...extra]=value.split('|')
 if(tag!=='LPH1'||extra.length||!fp(pin)||!hex(secret,48))return
 const [ip,num,...rest]=addr.split(':')
 if(rest.length||num!==String(port)||!(localTest?ip==='127.0.0.1':range(ip)))return
 return {addr,ip,fp:pin,secret}
}
function deviceLabel(text){
 return String(text||'').normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim().slice(0,64)||'未命名的设备'
}

// Keep a small, fixed shape between the remote service and the local UI.
// A refresh may update the display name, never the room or the read grant.
function scope(value,previous){
 const label=s=>typeof s==='string'&&s.length<=255&&!!s.trim()&&!/[\p{Cc}\u2028-\u202e\u2066-\u2069]/u.test(s)
 const folder=value?.folders?.[0]
 if(value?.ok!==true||value.remote!==true||value.host!==false||value.docs!==false||
    value.filesOnlySync!==true||Object.hasOwn(value,'trusted')||
    ['reverse','phone','nearbyLink'].some(key=>Object.hasOwn(value,key)&&value[key]!==false)||
    !label(value.device)||typeof value.room!=='string'||!/^[a-f0-9]{64}\.yjs$/.test(value.room)||
    !Array.isArray(value.folders)||value.folders.length!==1||
    !hex(folder?.id,16)||folder.write!==false||!label(folder.name)||Object.hasOwn(folder,'path'))return
 if(previous&&(value.room!==previous.room||folder.id!==previous.folders[0].id||folder.name!==previous.folders[0].name))return
 return {ok:true,remote:true,host:false,docs:false,reverse:false,phone:false,filesOnlySync:true,
  device:value.device,room:value.room,folders:[{id:folder.id,name:folder.name,write:false}]}
}
function permits(method,route,info){
 if(!['GET','HEAD'].includes(method)||!info||typeof route!=='string')return false
 if(route==='/info')return true
 const split=route.indexOf('?')
 if(split<1||!['/list','/download','/preview'].includes(route.slice(0,split)))return false
 const q=new URLSearchParams(route.slice(split+1))
 return q.getAll('fid').length===1&&q.get('fid')===info.folders[0].id&&q.getAll('path').length<=1&&
  [...q.keys()].every(k=>['fid','path','t'].includes(k))
}

module.exports={port,lifetime,scope,permits,hex,fp,range,options,invitation,deviceLabel}
