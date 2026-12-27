'use strict'
// Compare the same build with and without its owner-only UI wake-up. Both
// variants still use the real 1.8 s refresh and the same TLS admission path.
const {chromium}=require('playwright')
const {host}=require('./harness.cjs')
const {call}=require('./server-harness.cjs')
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
async function run(){
 const local=await host()
 let browser
 try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
  const pg=await browser.newPage()
  pg.setDefaultTimeout(8000)
  await pg.addInitScript(()=>{
   window.WebSocket=class extends WebSocket{
    constructor(...args){
     super(...args)
     this.addEventListener('message',e=>{
      if(e.data==='requests'&&!window.wake)e.stopImmediatePropagation()
     })
    }
   }
   const schedule=window.setInterval
   window.setInterval=(fn,ms,...args)=>schedule(ms!==1800?fn:(...xs)=>{
    window.nextRefresh?.()
    fn(...xs)
   },ms,...args)
  })
  await pg.goto(local.url)
  await pg.waitForFunction(()=>document.getElementById('state')?.textContent==='已同步')
  const info=await pg.evaluate(async()=>(await fetch('/info',{headers:{'X-Admin':sessionStorage.admin}})).json())
  assert.match(info.urls[0],/^127\.0\.0\.1:176\d\d$/)
  const guest={base:'https://'+info.urls[0],headers:{'X-Pin':info.pin}}
  const results={poll:[],wake:[]}
  // Offset each pair equally from an actual poll. Alternate run order.
  for(let i=0;i<9;i++)for(const condition of (i%2?['wake','poll']:['poll','wake'])){
   await pg.evaluate(wake=>new Promise(resolve=>{
    window.wake=wake
    window.nextRefresh=()=>{window.nextRefresh=null;resolve()}
   }),condition==='wake')
   await delay(100+200*i)
   await pg.evaluate(()=>{
    const start=performance.now()
    window.elapsed=null
    const box=document.querySelector('.approval')
    const observer=new MutationObserver(()=>{
     if(!box.open)return
     observer.disconnect()
     requestAnimationFrame(()=>{window.elapsed=performance.now()-start})
    })
    observer.observe(box,{attributes:true,attributeFilter:['open']})
   })
   const login=call(guest,'/login',{},{post:true})
   await pg.waitForFunction(()=>window.elapsed!==null)
   results[condition].push(Math.round(await pg.evaluate(()=>window.elapsed)))
   await pg.locator('.decisionBar button').first().click()
   assert.equal((await login).status,400)
   await delay(110)
  }
  for(const [key,ms] of Object.entries(results)){
   const sorted=[...ms].sort((a,b)=>a-b)
   console.log(key,JSON.stringify({ms,median:sorted[4],min:sorted[0],max:sorted[8]}))
  }
  console.log('Chromium',browser.version(),'Node',process.version)
 }finally{
  await browser?.close()
  await local.dispose()
 }
}
run().catch(err=>{console.error(err.message);process.exitCode=1})
