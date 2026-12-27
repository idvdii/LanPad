'use strict'
// Compare the first usable discovery response with completion of the same
// search, without storing any addresses, device identifiers or credentials.
const {fixture,call}=require('./server-harness.cjs')
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
const {performance}=require('node:perf_hooks')
function stats(ms){
 const sorted=[...ms].sort((a,b)=>a-b)
 return {median:sorted[Math.floor(sorted.length/2)],min:sorted[0],max:sorted.at(-1),ms}
}
async function measure(){
 const a=fixture(),b=fixture()
 try{
  const target=await a.start('empty',[],false,0)
  const join=await b.start('empty',[],false,Number(new URL(target.guest.base).port))
  const first=[],complete=[]
  for(let i=0;i<9;i++){
   if(i)await delay(1000)
   const start=performance.now()
   const search=async(query,out)=>{
    const r=await call(join.local,'/discover',query,{post:true})
    out.push(Math.round(performance.now()-start))
    assert.equal(r.status,200)
    assert.equal(r.json.length,1)
    assert(r.json[0].nearby&&r.json[0].fp===target.info.fingerprint)
   }
   await search({early:1},first)
   await search({},complete)
  }
  console.log('First usable response, ms',JSON.stringify(stats(first)))
  console.log('Same search completed, ms',JSON.stringify(stats(complete)))
  console.log('Local UDP, two processes, no LAN or UI',process.platform,process.version)
 }finally{await b.dispose();await a.dispose()}
}
measure().catch(err=>{console.error(err.message);process.exitCode=1})
