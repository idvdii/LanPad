'use strict'
// Documentation only. Use loopback and fabricated values BEFORE displaying any
// pairing UI. The picture in the QR frame is a plain-text sample, never a ticket.
const {chromium}=require('playwright')
const {host}=require('./harness.cjs')
const {toDataURL}=require('qrcode')
const assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs')
const output=path.resolve(__dirname,'../../docs/images')
const fp='48BBA177D495'+'A'.repeat(52),urls=['192.0.2.12:17652']
const pin=fp.slice(0,16)+'B'.repeat(10)
const example={fingerprint:fp,urls,device:'我的电脑',pin,virtualOnly:false,platform:'Windows',alias:'会议室电脑',nearby:true,visible:true}
const mockCodes={auto:true,deadline:Date.now()+900000,pin}
const pageSize={width:1120,height:780}
const image=name=>path.join(output,'devices-'+name+'.png')
async function run(){
 let browser,share,join
 const dir=fs.mkdtempSync(path.join(__dirname,'stage-example-'))
 const folder=path.join(dir,'项目资料')
 fs.mkdirSync(folder)
 try{
  share=await host('empty',false,[folder])
  join=await host('empty')
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
  let showRequest=false,modern=true
  async function open(h){
   const page=await browser.newPage({viewport:pageSize})
   page.setDefaultTimeout(12000)
   await page.route('**/*',async r=>{
    const u=new URL(r.request().url())
    if(u.hostname!=='127.0.0.1')return ['data:','blob:'].includes(u.protocol)?r.continue():r.abort()
    if(u.pathname==='/discover')return r.fulfill({json:h===share?[]:[
     {type:'Windows',addr:urls[0],fp,ready:true,...(modern?{nearby:true,alias:'会议室电脑'}:{})},
     ...(modern?[{type:'Android',addr:'192.0.2.27:17652',fp:'5C1A'+'C'.repeat(60),ready:false,nearby:true,alias:'备用手机'}]:[])
    ]})
    if(!['/info','/security'].includes(u.pathname))return r.continue()
    const response=await r.fetch(),json=await response.json()
    Object.assign(json,example,{codes:mockCodes})
    if(h===join)Object.assign(json,{alias:'',fingerprint:'8DE3'+'C'.repeat(60)})
    if(json.config)json.config.alias=json.alias
    if(showRequest&&h===share&&u.pathname==='/security'){
     json.pending=[{name:'Android · 示例手机',method:'auto',ip:'192.0.2.27',rights:{},docs:false,id:'example',expire:Date.now()+90000}]
    }
    return r.fulfill({response,json})
   })
   await page.goto(h.url)
   return page
  }
  const admin=await open(share)
  await admin.locator('#create').waitFor()
  await admin.locator('.homeSearch').filter({hasText:'暂未发现'}).waitFor()
  await admin.screenshot({path:image('start')})
  await admin.locator('#create').click()
  await admin.locator('#pairQR').waitFor()
  const sample=await toDataURL('LanPad / demonstration only / this QR contains no address, fingerprint or login credential.',{width:320,margin:4,errorCorrectionLevel:'M',color:{dark:'#112b32',light:'#ffffff'}})
  await admin.locator('#pairQR').evaluate(async(canvas,src)=>{
   const qr=new Image()
   qr.src=src;await qr.decode();canvas.getContext('2d').drawImage(qr,0,0,canvas.width,canvas.height)
   canvas.nextElementSibling.textContent='示例二维码 · 不可用于连接'
  },sample)
  assert.equal(await admin.locator('.deviceMark strong').innerText(),'48BB A177 D495')
  await admin.locator('#modal').screenshot({path:image('scan')})
  await admin.getByRole('button',{name:'另一台电脑',exact:true}).click()
  await admin.locator('.directExpiry').evaluate(n=>n.textContent='有效至 15:30:00 · 仅发给信任的人')
  await admin.locator('#modal').screenshot({path:image('computer')})
  await admin.setViewportSize({width:1120,height:965})
  await admin.locator('.pcFallback>summary').click()
  await admin.locator('#modal').screenshot({path:image('code')})
  showRequest=true
  await admin.locator('.approval').waitFor()
  await admin.locator('.approval').screenshot({path:image('approve')})
  await admin.locator('.reviewOptions summary').click()
  await admin.locator('.approval select').selectOption('w')
  await admin.locator('.approval select').blur()
  await admin.locator('.approval').screenshot({path:image('rights')})
  const guest=await open(join)
  await guest.locator('#homeNearby .nearDevice').filter({hasText:'备用手机'}).waitFor()
  await guest.locator('#homeNearby .nearTop button[title="刷新附近的设备"]:enabled').waitFor()
  await guest.screenshot({path:image('home')})
  await guest.locator('#join').click()
  await guest.locator('#modal .quickRequest').filter({hasText:'备用手机'}).waitFor()
  await guest.locator('#modal').screenshot({path:image('join')})
  modern=false
  await guest.locator('.nearTop button[title="重新搜索"]').click()
  await guest.locator('#modal .nearDevice').filter({hasText:'使用连接码'}).waitFor()
  await guest.locator('.byCode>summary').click()
  await guest.locator('#code').waitFor()
  await guest.locator('#modal').screenshot({path:image('manual')})
  console.log('PASS nine documentation screenshots, sample IPs and non-credential QR')
 }finally{
  await browser?.close()
  await Promise.all([share?.dispose(),join?.dispose()])
  if(path.dirname(dir)===__dirname&&path.basename(dir).startsWith('stage-example-'))fs.rmSync(dir,{recursive:true,force:true,maxRetries:4})
 }
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
