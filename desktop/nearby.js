'use strict'

// A short visual comparison for this exact TLS connection. It is never sent
// across the LAN, accepted as a credential, or used as session key material.
function comparison(socket){
 const bytes=socket.exportKeyingMaterial(4,'EXPORTER-LanPad-Nearby-Comparison-v1',Buffer.alloc(0))
 return String(bytes.readUInt32BE(0)%1000000).padStart(6,'0')
}

// Bound unsolicited prompts independently of failed code attempts. Keep a
// small window, with no permanent IP records. Count only eligible requests.
function promptBudget(now=Date.now){
 let recent=[]
 return ip=>{
  const t=now()
  recent=recent.filter(item=>item.at>t-60000)
  if(recent.length>=12||recent.filter(item=>item.ip===ip).length>=3)return false
  recent.push({ip,at:t})
  return true
 }
}

// A two-line stream is sent only to the initiating local administrator. The
// comparison is available during review. No cookie is returned to the UI.
async function connect(res,start){
 const write=data=>{if(!res.destroyed)res.write(JSON.stringify(data)+'\n')}
 res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8'})
 try{const result=await start(mark=>write({mark}));write({result})}
 catch(error){write({error:error.code?'连接中断，请刷新附近的设备后重试。':error.message})}
 finally{if(!res.destroyed)res.end()}
}

module.exports={comparison,promptBudget,connect}
