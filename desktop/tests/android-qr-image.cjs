'use strict'
// Display output captured in a disposable profile. The test images are
// private invitations and must never become tutorial screenshots.
const {app,device,waitFor,find,text,tap,press}=require('./android-device.cjs')
const path=require('node:path')
const screens=[app,'com.android.permissioncontroller','com.google.android.permissioncontroller','com.android.documentsui','com.google.android.documentsui']
const denyCamera=n=>n.package.endsWith('.permissioncontroller')&&n['resource-id']?.includes('permission_deny')
const activity=app+'/cn.lanpad.mobile.MainActivity'
async function readQR(png,launch='扫一扫',confirmation='确认连接'){
 const file=path.basename(png)
 const onPhone='/sdcard/Pictures/'+file
 device('push',png,onPhone)
 device('shell','am','broadcast','-a','android.intent.action.MEDIA_SCANNER_SCAN_FILE','-d','file://'+onPhone)
 await press(launch)
 const first=await waitFor(nodes=>nodes.find(denyCamera)||find(nodes,'从相册识别'),'scanner or camera permission prompt',20000,screens)
 if(first.package!==app)tap(first)
 await press('从相册识别')
 const exactImage=nodes=>nodes.find(n=>n.package.endsWith('.documentsui')&&
  [n.text,n['content-desc']].some(v=>v?.startsWith(file)||v===file.slice(0,-4)))
 const picker=(test,name)=>waitFor(test,name,16000,screens)
 const current=await picker(nodes=>exactImage(nodes)||find(nodes,'Show roots')||find(nodes,'显示根目录'),'the Android document picker')
 if(exactImage([current]))tap(current)
 else{
  // AOSP sometimes shows an empty Recent list even for indexed media.
  tap(current)
  tap(await picker(nodes=>nodes.find(n=>['Images','图片'].includes(n.text)&&n['resource-id']?.endsWith('title'))||nodes.filter(n=>['Images','图片'].includes(n.text)).at(-1),'Images location'))
  tap(await picker(nodes=>find(nodes,'Pictures'),'Pictures location'))
  tap(await picker(exactImage,'the exact test QR'))
 }
 await text(confirmation)
}
module.exports={screens,denyCamera,activity,readQR}
