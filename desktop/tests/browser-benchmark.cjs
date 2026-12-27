// Measure only client-side directory search. Network and disk listing are tested separately.
const {host}=require('./harness.cjs')
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const N=2000
const rows=Array.from({length:N},(_,i)=>({
  name:'设计资料-'+String((i*331)%N).padStart(4,'0')+'.txt',
  dir:false,size:i+2000,time:1760000000000+i
}))
const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)]
async function bench(){
 const root=fs.mkdtempSync(path.join(__dirname,'stage-bench-'))
 let browser,h
 try{
  h=await host(root)
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
  const pg=await browser.newPage({viewport:{width:1280,height:820}})
  const errors=[]
  pg.on('pageerror',e=>errors.push(e.message))
  await pg.route('**/list?*',route=>route.fulfill({json:rows}))
  await pg.goto(h.url)
  await pg.locator('#list .name').first().waitFor()
  const result=await pg.evaluate(async()=>{
   const list=document.querySelector('#list'),input=document.querySelector('#search')
   const paint=()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))
   const initial=list.querySelectorAll('.name').length
   async function search(term){
    const start=performance.now()
    input.value=term;input.dispatchEvent(new Event('input',{bubbles:true}))
    await paint()
    if(term&&(!list.querySelector('.name')?.textContent.includes(term) || list.querySelectorAll('.name').length!==1))throw Error('Incorrect search result')
    if(!term&&list.querySelectorAll('.name').length!==initial)throw Error('Incomplete restore')
    return Math.round((performance.now()-start)*10)/10
   }
   await search('1799');await search('')
   const narrow=[],clear=[]
   for(let i=0;i<7;i++){
    narrow.push(await search(String(1200+i)))
    clear.push(await search(''))
   }
   return {initial,nodes:list.getElementsByTagName('*').length,narrow,clear}
  })
  assert.deepEqual(errors,[])
  console.log(JSON.stringify({chrome:browser.version(),files:N,...result,medianNarrow:median(result.narrow),medianClear:median(result.clear)}))
 }finally{
  if(browser)await browser.close()
  await h?.dispose()
  if(path.dirname(root)===__dirname && path.basename(root).startsWith('stage-bench-'))fs.rmSync(root,{recursive:true,force:true})
 }
}
bench().catch(e=>{console.error(e);process.exitCode=1})
