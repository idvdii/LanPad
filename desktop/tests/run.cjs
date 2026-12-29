'use strict'
// Run in a deterministic order. No dependencies are fetched and no system
// chooser, private user directory or LAN discovery is used.
const {spawnSync}=require('node:child_process')
const path=require('node:path')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const project=path.resolve(__dirname,'..')
const root=path.dirname(project)
const {version,lanpadBuild}=require('../package.json')
const read=file=>fs.readFileSync(path.resolve(root,file),'utf8')
const ui=process.argv.includes('--ui')
function run(script,cwd=__dirname,...args){
 const result=spawnSync(process.execPath,[path.resolve(cwd,script),...args],{cwd,stdio:'inherit',windowsHide:true})
 if(result.error)throw result.error
 if(result.status!==0)throw Error(script+' failed (exit '+result.status+')')
}
function versions(name){
 const lock=JSON.parse(read(name+'/package-lock.json'))
 assert.equal(lock.version,version)
 assert.equal(lock.packages[''].version,version)
 assert.equal(JSON.parse(read(name+'/package.json')).version,version)
}
versions('desktop')
if(fs.existsSync(path.resolve(root,'android/app/editor/package.json'))){
 versions('android/app/editor')
 assert(read('android/app/AndroidManifest.xml').includes('android:versionCode="'+lanpadBuild+'"'))
 assert(read('android/app/AndroidManifest.xml').includes('android:versionName="'+version+'"'))
 run('sync-shared.cjs',path.join(root,'android/app/editor'))
}
console.log('PASS version sources and npm lockfiles',version)
run('editor-sync.cjs')
run('server-regression.cjs')
run('nearby-regression.cjs')
run('phone-nearby.cjs')
run('home-access.cjs')
if(ui){
 const phone=path.join(root,'android/app/editor')
 if(!process.env.LANPAD_PHONE_ASSETS&&fs.existsSync(path.join(phone,'bundle.cjs'))){
  const modules=fs.existsSync(path.join(phone,'node_modules/esbuild'))?path.join(phone,'node_modules'):path.join(project,'node_modules')
  run('bundle.cjs',phone,'--check',modules)
 }
 const samples=path.join(__dirname,'samples')
 for(const name of ['工作周报.docx','电影片段.mp4','宽幅图片.png','归档.pdf']){
  assert(fs.existsSync(path.join(samples,name)),'Generate sample files first. See desktop/tests/README.md.')
 }
 run('build.cjs',project)
 for(const suite of ['files','workspace','onboarding','nearby-ui','home-ui','transfers','preview','grid','cross-ui','editor-preview','editor-phone']){
  console.log('Running '+suite)
  run(suite+'.cjs')
 }
}
console.log('PASS '+(ui?'core and UI':'core')+' suites')
