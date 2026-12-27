'use strict'
const fs=require('node:fs'),p=require('node:path'),hash=require('node:crypto'),{PNG}=require('pngjs')
const join=(...f)=>p.resolve(...f)
const dist=join(process.argv[2]||'../pack-desktop')
const {version,lanpadBuild}=require('./package.json')
const shortVersion=version.split('-')[0]
if(!/^\d+\.\d+\.\d+$/.test(shortVersion)||!Number.isInteger(lanpadBuild)||lanpadBuild<1)throw Error('Invalid app version')
const ev=require('./node_modules/electron/package.json').version
const target=process.argv[3]||'win32',arch=process.argv[4]||'x64'
if(!['win32','darwin'].includes(target)||!['x64','arm64'].includes(arch))throw Error('unsupported target')
// Always regenerate before copying so a previous build cannot be packaged silently.
require('./build.cjs')()
const output=join(dist,'dist-'+Date.now()),source=join(dist,'shell')
fs.mkdirSync(source,{recursive:true})
function icon(n){
 const img=new PNG({width:n,height:n})
 const box=(x,y,l,t,r,b,f)=>x>=l&&x<=r&&y>=t&&y<=b&&!(x>l+f&&x<r-f&&y>t+f&&y<b-f)
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  let R=0,G=0,B=0,k=0
  for(let a=0;a<4;a++)for(let b=0;b<4;b++){
   const x=(i+(a+.5)/4)*40/n,y=(j+(b+.5)/4)*40/n
   if(Math.hypot(Math.max(0,Math.abs(x-20)-10),Math.max(0,Math.abs(y-20)-10))>9.8)continue
   let col=[12,112-20*y/40,92-16*y/40]
   if(box(x,y,7.4,9.8,24.6,27.1,3.25))col=[204,249,153]
   if(box(x,y,15.4,13.9,32.6,31.1,3.25))col=[255,255,255]
   R+=col[0];G+=col[1];B+=col[2];k++
  }
  const q=4*(j*n+i);img.data.set([R/k||0,G/k||0,B/k||0,k/16*255],q)
 }
 return PNG.sync.write(img)
}
const sizes=[16,24,32,48,64,128,256,512,1024],icons=new Map(sizes.map(x=>[x,icon(x)]))
const icoSizes=sizes.slice(0,7),head=Buffer.alloc(6+icoSizes.length*16)
head.writeUInt16LE(1,2);head.writeUInt16LE(icoSizes.length,4)
let offset=head.length
icoSizes.forEach((size,i)=>{
 const data=icons.get(size),at=6+i*16
 head[at]=head[at+1]=size%256;head.writeUInt16LE(1,at+4);head.writeUInt16LE(32,at+6);head.writeUInt32LE(data.length,at+8);head.writeUInt32LE(offset,at+12);offset+=data.length
})
fs.writeFileSync(join(dist,'lanpad.ico'),Buffer.concat([head,...icoSizes.map(x=>icons.get(x))]))
const chunk=(type,data)=>{const h=Buffer.alloc(8);h.write(type);h.writeUInt32BE(data.length+8,4);return Buffer.concat([h,data])}
fs.writeFileSync(join(dist,'lanpad.icns'),chunk('icns',Buffer.concat(Object.entries({icp4:16,icp5:32,icp6:64,ic07:128,ic08:256,ic09:512,ic10:1024,ic11:32,ic12:64,ic13:256,ic14:512}).map(([t,s])=>chunk(t,icons.get(s))))))
fs.writeFileSync(join(source,'icon.png'),icons.get(256))
for(const f of ['shell.cjs','main.cjs'])fs.copyFileSync(f,join(source,f))
fs.writeFileSync(join(source,'package.json'),JSON.stringify({name:'lanpad-desktop',main:'shell.cjs',productName:'同桌',version,description:'同桌 · 局域网文件和文档协作',author:'LanPad'}))
let notices=fs.readFileSync('Node-LICENSE','utf8')
for(const f of Object.keys(require('./package-lock.json').packages)){
 if(!f||!fs.existsSync(f))continue
 for(const fn of fs.readdirSync(f).filter(k=>/^licen[sc]e(?:\.|$)/i.test(k)))if(fs.statSync(join(f,fn)).isFile())notices+='\n\n'+f+'\n'+fs.readFileSync(join(f,fn),'utf8')
}
fs.writeFileSync(join(dist,'第三方许可.txt'),notices)
const bin='electron-v'+ev+'-'+target+'-'+arch+'.zip',file=join(dist,bin)
async function main(){
 const local=fs.existsSync(file)
 if(local&&hash.createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==require('./node_modules/electron/checksums.json')[bin])throw Error('runtime checksum mismatch')
 const {packager}=await import('@electron/packager')
 const [path]=await packager({dir:source,out:output,platform:target,arch,icon:join(dist,target==='win32'?'lanpad.ico':'lanpad.icns'),name:'同桌',executableName:'同桌',electronVersion:ev,...(local?{electronZipDir:dist}:{}),asar:true,prune:false,appVersion:shortVersion,buildVersion:target==='darwin'?String(lanpadBuild):shortVersion+'.'+lanpadBuild,appBundleId:'cn.lanpad.desktop',appCategoryType:'public.app-category.productivity',extendInfo:{NSLocalNetworkUsageDescription:'与您选择的电脑和手机在局域网内共享文件、协作文档。'},win32metadata:{ProductName:'同桌 LanPad',CompanyName:'LanPad',FileDescription:'同桌 · LanPad'},extraResource:[join(dist,'第三方许可.txt')]})
 if(!path)throw Error('No output produced')
 fs.writeFileSync(join(dist,'current-'+target+'-'+arch+'.txt'),path)
 console.log(path)
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
