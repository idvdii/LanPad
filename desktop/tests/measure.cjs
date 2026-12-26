const fs=require('node:fs'),p=require('node:path'),https=require('node:https')
const create=https.createServer
https.createServer=function(...args){
 const s=create.apply(this,args)
 s.prependListener('request',(req,res)=>{
  const u=new URL(req.url,'https://lanpad.invalid/')
  if(!['/asset','/attach','/download','/preview'].includes(u.pathname))return
  res.once('finish',()=>{
   const f=u.searchParams.get('name')||u.searchParams.get('path')||''
   fs.appendFileSync(p.join(__dirname,'network.ndjson'),JSON.stringify({time:Date.now(),ext:p.extname(f),url:u.pathname,range:req.headers.range||'none',status:res.statusCode,bytes:Number(res.getHeader('content-length'))||Number(res.getHeader('Content-Length'))||Number((res._header||'').match(/Content-Length:\s*(\d+)/i)?.[1])||0})+'\n')
  })
 })
 return s
}
