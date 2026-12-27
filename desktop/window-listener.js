'use strict'
const {randomInt}=require('node:crypto')
const {once}=require('node:events')

// On systems with a low ephemeral range, listen(0) can hand the renderer a
// blocked HTTP port such as 3659. Bind the final loopback socket directly.
module.exports=async function listenWindow(server) {
 for(let attempt=1;;attempt++){
  try{
   server.listen(randomInt(49152,65536),'127.0.0.1')
   await once(server,'listening')
   return server.address().port
  }catch(error){
   if(attempt>=16||!['EADDRINUSE','EACCES'].includes(error.code))throw error
  }
 }
}
