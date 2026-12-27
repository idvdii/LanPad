'use strict'
const {run}=require('./harness.cjs')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const temp=fs.mkdtempSync(path.join(__dirname,'stage-transfers-'))
const share=path.join(temp,'共享')
fs.mkdirSync(share)
const chunk=8*1024*1024
const write=(dir,name,bytes)=>{
 const file=path.join(dir,name)
 fs.writeFileSync(file,bytes)
 return file
}
const small='会议.txt',empty='空文件.txt',large='分块.bin'
const plain=Buffer.from('读取与保存同一份文件。')
write(share,small,plain)
write(share,empty,'')
const contents=Buffer.concat([Buffer.alloc(chunk,23),Buffer.from('最后一块')])
const original=write(temp,large,contents)

run(async(pg,_,h)=>{
 const row=name=>pg.locator('#list .grid').filter({hasText:name})
 const job=name=>pg.locator('.job').filter({hasText:name}).first()
 const cmd=(box,title)=>box.locator('button[title="'+title+'"]')
 const download=name=>cmd(row(name),'下载').click()
 const uploaded=name=>path.join(share,name)
 const saved=async(name,action)=>{
  const got=pg.waitForEvent('download')
  await action()
  const file=await got
  assert.equal(file.suggestedFilename(),name)
  return fs.readFileSync(await file.path())
 }
 const clean=()=>cmd(pg,'清除已结束').click()
 pg.on('dialog',d=>d.type()==='beforeunload'?d.accept():d.dismiss())
 await pg.locator('#transfers').click()
 await row(empty).waitFor()
 await pg.evaluate(()=>{
  window.transferWrites=0
  const put=Storage.prototype.setItem
  Storage.prototype.setItem=function(name,value){
   if(this===sessionStorage&&name==='lanJobs')window.transferWrites++
   return put.call(this,name,value)
  }
 })
 // Simulate an empty file growing after the directory was displayed.
 let checks=0,downloads=0
 pg.on('download',()=>downloads++)
 await pg.route('**/download?*',async r=>{
  checks++
  assert.equal(r.request().method(),'HEAD')
  await r.fulfill({status:200,headers:{'content-length':'3',etag:'"new"'}})
 })
 await download(empty)
 await job(empty).getByText(/已暂停|已完成/).waitFor()
 assert.equal(checks,1,'An empty file still needs a server-side existence and size check')
 assert.equal(downloads,0,'Changed files must not be saved as empty files')
 assert.match(await job(empty).innerText(),/变更|变化/)
 await cmd(job(empty),'取消传输').click()
 await pg.unroute('**/download?*')
 await clean()
 assert.equal((await saved(empty,()=>download(empty))).length,0)
 assert.deepEqual(await saved(small,()=>download(small)),plain)
 assert.equal(await pg.evaluate(()=>window.transferWrites),0)
 await clean()
 console.log('PASS checked empty files, changed sources and exact small downloads')

 // Hold the second append to exercise pause, page reload and server-held offsets.
 const appends=[]
 let hold=true,release
 const gate=new Promise(ok=>{release=ok})
 await pg.route('**/chunks?*',async route=>{
  const q=new URL(route.request().url()).searchParams
  if(q.get('op')==='append'){
   appends.push(Number(q.get('offset')))
   if(hold&&appends.length===2){
    await gate
    return route.abort().catch(()=>{})
   }
  }
  await route.fallback()
 })
 const second=pg.waitForRequest(r=>r.url().includes('/chunks?op=append&offset='+chunk))
 await pg.locator('#pick').setInputFiles(original)
 await second
 await cmd(job(large),'暂停').click()
 hold=false;release()
 await cmd(job(large),'继续').waitFor()
 assert(!fs.existsSync(uploaded(large)))
 assert((await pg.evaluate(()=>window.transferWrites))>0)
 assert.deepEqual(await pg.evaluate(()=>JSON.parse(sessionStorage.lanJobs).map(t=>t.done)),[chunk])
 await pg.reload()
 await cmd(job(large),'继续').click()
 await pg.locator('#resumeFile').setInputFiles({name:large,mimeType:'application/octet-stream',buffer:plain})
 await pg.getByRole('button',{name:'继续传输',exact:true}).click()
 await pg.getByText(/文件信息不匹配/).waitFor()
 await pg.locator('#resumeFile').setInputFiles(original)
 await pg.getByRole('button',{name:'继续传输',exact:true}).click()
 await job(large).getByText('已完成',{exact:true}).waitFor()
 assert.deepEqual(fs.readFileSync(uploaded(large)),contents)
 assert.deepEqual(appends,[0,chunk,chunk])
 assert.deepEqual(await pg.evaluate(()=>JSON.parse(sessionStorage.lanJobs)),[])
 await pg.unroute('**/chunks?*')
 await clean()
 console.log('PASS pause, reload, reject wrong source, resume from acknowledged offset')

 // Receiving a changed second range must never produce a mixed-version file.
 let versionChecks=0
 const before=downloads
 await pg.route('**/download?*',async route=>{
  const headers=route.request().headers()
  if(!headers.range?.startsWith('bytes='+chunk+'-'))return route.fallback()
  assert(headers['if-match'],'A second range requires the first ETag')
  versionChecks++
  await route.fulfill({status:412})
 })
 await download(large)
 await job(large).getByText('已暂停').waitFor()
 assert.equal(versionChecks,1)
 assert.equal(downloads,before)
 assert.match(await job(large).innerText(),/变更/)
 await cmd(job(large),'取消传输').click()
 await pg.unroute('**/download?*')
 await clean()
 assert.deepEqual(await saved(large,()=>download(large)),contents)
 await clean()
 console.log('PASS cross-chunk source change stops download, untouched source round trips')

 // Two active jobs, one queued. Hold real staged uploads before their appends.
 const active=['甲.txt','乙.txt'],queued='丙.txt'
 const blockGate=Promise.withResolvers()
 let sent=0,starts=0
 await pg.evaluate(()=>{
  window.progressElements=0
  const create=document.createElement.bind(document)
  document.createElement=(tag,...rest)=>{
   if(tag==='progress')window.progressElements++
   return create(tag,...rest)
  }
 })
 await pg.route('**/chunks?*',async route=>{
  const op=new URL(route.request().url()).searchParams.get('op')
  if(op==='start')starts++
  if(op==='append'){
   sent++
   await blockGate.promise
   return route.abort().catch(()=>{})
  }
  return route.fallback()
 })
 await pg.locator('#pick').setInputFiles([...active,queued].map(name=>({name,mimeType:'text/plain',buffer:plain})))
 await job(queued).getByText('排队中',{exact:true}).waitFor()
 for(const name of active)await job(name).getByText('传输中',{exact:true}).waitFor()
 const stop=Date.now()+9000
 while(sent<2&&Date.now()<stop)await new Promise(ok=>setTimeout(ok,20))
 assert.equal(starts,2)
 assert.equal(sent,2)
 const created=await pg.evaluate(()=>{
  const before=window.progressElements,button=document.getElementById('transfers')
  for(let i=0;i<10;i++){button.click();button.click()}
  return window.progressElements-before
 })
 assert.equal(created,0,'Reopening the queue should reuse every progress element')
 await cmd(job(queued),'取消传输').click()
 for(const name of active){
  const canceled=pg.waitForResponse(r=>r.url().includes('/chunks?op=cancel')&&r.ok())
  await cmd(job(name),'取消传输').click()
  await canceled
 }
 blockGate.resolve()
 await pg.unroute('**/chunks?*')
 for(const name of [...active,queued]){
  await job(name).getByText('已取消').waitFor()
  assert(!fs.existsSync(uploaded(name)))
 }
 assert.equal(fs.readdirSync(share).filter(f=>f.startsWith('.lanpad-part-')).length,0)
 assert.equal(await pg.evaluate(()=>window.progressElements),3)
 await clean()
 console.log('PASS two active slots, queued and active cancellation, staging cleanup, stable progress nodes')

 // A duplicate must remain untouched. A temporary outage should retry only
 // the failed operation, then keep a single final file.
 await pg.locator('#pick').setInputFiles({name:small,mimeType:'text/plain',buffer:Buffer.from('duplicate')})
 await job(small).getByText('已暂停').waitFor()
 assert.match(await job(small).innerText(),/同名/)
 assert.deepEqual(fs.readFileSync(uploaded(small)),plain)
 await cmd(job(small),'取消传输').click()
 await clean()
 const retry='网络恢复.txt'
 let failures=0
 await pg.route('**/chunks?*',async route=>{
  if(new URL(route.request().url()).searchParams.get('op')==='append'&&failures++===0)return route.abort('failed')
  return route.fallback()
 })
 await pg.locator('#pick').setInputFiles({name:retry,mimeType:'text/plain',buffer:plain})
 await job(retry).getByText('等待重连').waitFor()
 await job(retry).getByText('已完成').waitFor()
 await pg.unroute('**/chunks?*')
 assert.equal(failures,2)
 assert.deepEqual(fs.readFileSync(uploaded(retry)),plain)
 await clean()
 console.log('PASS no overwrite and automatic retry after one dropped request')

 // Use the real file tool end-to-end. Never use personal keys or local files.
 const sample='测试样本.txt',pass='fixture-only-1234'
 await pg.locator('#vault').click()
 await pg.locator('#cryptFile').setInputFiles({name:sample,mimeType:'text/plain',buffer:plain})
 await pg.locator('#fileKey').fill(pass)
 await pg.locator('#fileConfirm').fill(pass)
 await pg.getByRole('button',{name:'加密后上传',exact:true}).click()
 await job(sample).getByText('已完成').waitFor()
 const encrypted=fs.readdirSync(share).find(f=>f.endsWith('.lpad'))
 assert(encrypted)
 assert(!fs.existsSync(uploaded(sample)))
 await row(encrypted).locator('button.name').click()
 await pg.locator('#fileKey').fill(pass)
 const result=await saved(sample,()=>pg.getByRole('button',{name:'解密并保存到本机',exact:true}).click())
 assert.deepEqual(result,plain)
 assert(!(await pg.evaluate(()=>sessionStorage.lanJobs)).includes(pass))
 await clean()
 console.log('PASS encrypted upload and browser-side local download round trip')

 // Use the application's disk sink under the harness's disposable profile.
 // Simulate a dropped response only after the server has published the file.
 const disk='大于32MiB.bin',out=path.join(h.dir,'Downloads','LanPad')
 const source=write(share,disk,'开头')
 fs.truncateSync(source,4*chunk)
 fs.appendFileSync(source,'结尾')
 await pg.locator('#refresh').click()
 await row(disk).waitFor()
 let commits=0,lookups=0,validator=''
 await pg.route('**/sink?*',async route=>{
  const q=new URL(route.request().url()).searchParams
  if(q.get('op')==='append'&&q.get('offset')==='0'){
   validator=await pg.evaluate(()=>JSON.parse(sessionStorage.lanJobs)[0].etag)
  }
  if(q.get('op')==='finish'){
   commits++
   const result=await route.fetch()
   assert(result.ok())
   assert((await result.json()).done)
   await result.dispose()
   return route.abort('failed')
  }
  if(q.get('op')==='status')lookups++
  return route.fallback()
 })
 await download(disk)
 await job(disk).getByText('已完成').waitFor({timeout:30000})
 assert(validator)
 assert.equal(commits,1)
 assert.equal(lookups,1)
 assert.deepEqual(fs.readdirSync(out),[disk])
 assert.deepEqual(fs.readFileSync(path.join(out,disk)),fs.readFileSync(source))
 await pg.unroute('**/sink?*')
 await clean()
 console.log('PASS staged download over 32 MiB, source tag before first write, lost final response recovered exactly once')

 await pg.evaluate(()=>sessionStorage.lanJobs='{')
 await pg.reload()
 await row(small).waitFor()
 assert(await pg.locator('#upload').isEnabled())
 console.log('PASS damaged transfer metadata does not block workspace startup')

 // One inaccessible source must not silently discard the rest of a batch.
 const bad='读取失败.txt',good='仍应上传.txt'
 await pg.evaluate(name=>{
  const slice=File.prototype.slice
  File.prototype.slice=function(...args){
   if(this.name===name)throw Error('读取样本失败')
   return slice.apply(this,args)
  }
 },bad)
 await pg.locator('#pick').setInputFiles([bad,good].map(name=>({name,mimeType:'text/plain',buffer:plain})))
 await row(good).waitFor()
 assert(!fs.existsSync(uploaded(bad)))
 assert.deepEqual(fs.readFileSync(uploaded(good)),plain)
 await job(bad).getByText('未加入').waitFor()
 assert.match(await job(bad).innerText(),/读取样本失败/)
 await clean()
 console.log('PASS unreadable source is isolated from subsequent batch items')

 // Remove this disposable share while a source is still being prepared.
 // A stale preparation must not enqueue an upload after the grant disappears.
 const detached='已取消共享.txt'
 let stale=0
 pg.on('request',r=>{if(r.url().includes('/chunks?op=start'))stale++})
 await pg.evaluate(name=>{
  const slice=File.prototype.slice
  window.preparing=false
  const held=new Promise(ok=>{window.releaseSource=ok})
  File.prototype.slice=function(...args){
   const part=slice.apply(this,args)
   if(this.name!==name)return part
   window.preparing=true
   return {arrayBuffer:async()=>{await held;return part.arrayBuffer()}}
  }
 },detached)
 await pg.locator('#pick').setInputFiles({name:detached,mimeType:'text/plain',buffer:plain})
 await pg.waitForFunction(()=>window.preparing)
 await pg.locator('#roots button[title^="管理 "]').first().click()
 await pg.getByRole('button',{name:'取消共享',exact:true}).click()
 await pg.locator('#upload').waitFor({state:'hidden'})
 await pg.evaluate(()=>window.releaseSource())
 await pg.locator('#toast').filter({hasText:'未加入传输'}).waitFor()
 assert.equal(stale,0)
 assert(!fs.existsSync(uploaded(detached)))
 console.log('PASS detached destination blocks delayed upload before it enters the queue')
},share).catch(err=>{console.error(err);process.exitCode=1}).finally(()=>{
 if(path.dirname(temp)===__dirname&&path.basename(temp).startsWith('stage-transfers-'))fs.rmSync(temp,{recursive:true,force:true,maxRetries:4})
})
