import {limit} from './formats.js'

// An attachment, or a relay to a phone with an unknown file size, need not
// carry a Content-Length. Enforce the same cap as bytes arrive in that case.
export async function readPreview(response,name,knownSize){
 const max=limit(name)
 // WebView can combine its inferred file size and the bridge header
 // into a comma-separated string. Accept only equal decimal lengths.
 const declared=response.headers.get('Content-Length')
 const lengths=declared==null?[]:declared.split(',').map(value=>value.trim())
 const size=lengths.length?Number(lengths[0]):null
 const tooLarge='文件超过 '+(max/1048576)+' MiB 的预览上限，请下载原件。'
 const changed='文件大小已变化，请刷新目录后再试。'
 const known=Number.isSafeInteger(knownSize)&&knownSize>=0
 const stop=message=>{
  response.body?.cancel?.().catch(()=>{})
  throw Error(message)
 }
 if(!response.ok)return stop('无法读取文件，请检查设备连接和目录权限。')
 if(lengths.some(value=>!/^\d+$/.test(value)||Number(value)!==size))return stop(changed)
 if((known&&knownSize>max)||size>max)return stop(tooLarge)
 if(size!==null&&(!Number.isSafeInteger(size)||size<0||(known&&size!==knownSize)))return stop(changed)
 if(size!==null||!response.body?.getReader){
  const bytes=new Uint8Array(await response.arrayBuffer())
  if(bytes.length>max)throw Error(tooLarge)
  if((known&&knownSize!==bytes.length)||(size!==null&&bytes.length!==size))throw Error(changed)
  return bytes
 }
 const reader=response.body.getReader(),chunks=[]
 let total=0
 try{
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   total+=value.length
   if(total>max||(known&&total>knownSize)){
    reader.cancel().catch(()=>{})
    throw Error(total>max?tooLarge:changed)
   }
   chunks.push(value)
  }
 }finally{reader.releaseLock()}
 if(known&&total!==knownSize)throw Error(changed)
 const bytes=new Uint8Array(total)
 let at=0
 for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}
 return bytes
}
