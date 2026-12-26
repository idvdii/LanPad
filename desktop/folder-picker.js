const cp=require('node:child_process')
const win=process.platform==='win32'
// A browser cannot own the native chooser in this separate process. Give it
// an owner in the same GUI thread so Windows places it above the browser.
const windowsPicker=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
[Windows.Forms.Application]::EnableVisualStyles()
$owner=[Windows.Forms.Form]::new()
$dialog=[Windows.Forms.FolderBrowserDialog]::new()
try {
 $owner.Text='同桌 · 选择共享文件夹'
 $owner.StartPosition='CenterScreen'
 $owner.ShowInTaskbar=$true
 $owner.TopMost=$true
 $owner.Opacity=0
 $owner.Show()
 $owner.Activate()
 $dialog.Description='同桌 · 选择要共享的本机文件夹'
 if($dialog.ShowDialog($owner) -eq [Windows.Forms.DialogResult]::OK){
  [Console]::WriteLine($dialog.SelectedPath)
 }
} finally {
 $dialog.Dispose()
 $owner.Dispose()
}
`
let active=null
function cancelPicker(){active?.cancel()}
let serial=0
function nativePicker(res){
 const port=process.parentPort,id=++serial
 return new Promise((ok,fail)=>{
  const complete=message=>{
   if(active!==state)return
   active=null;port.off('message',onResult);res.off('close',state.cancel)
   if(!message.path||res.destroyed)return fail(Error(message.error||'已取消选择'))
   ok(message.path)
  }
  const state={cancel:()=>complete({})}
  function onResult(e){if(e.data?.type==='picked'&&e.data.id===id)complete(e.data)}
  active=state;port.on('message',onResult);res.once('close',state.cancel)
  if(res.destroyed)return state.cancel()
  port.postMessage({type:'folder',id})
 })
}
function selectFolder(res){
 if(active)throw Error('已有文件夹选择窗口，请先在该窗口确认或取消。')
 if(process.parentPort&&process.env.LANPAD_DESKTOP==='1')return nativePicker(res)
 return new Promise((resolve,reject)=>{
  const args=win?['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',windowsPicker]:
   ['-e','POSIX path of (choose folder with prompt "选择要共享的文件夹")']
  const state={cancel(){
   if(active!==state)return
   state.canceled=true
   child.kill()
  }}
  const child=cp.execFile(win?'powershell.exe':'/usr/bin/osascript',args,
   {windowsHide:true,encoding:'utf8',timeout:180000},(err,out)=>{
    if(active===state)active=null
    res.off('close',state.cancel)
    if(state.canceled||res.destroyed)return reject(Error('已取消选择'))
    if(err?.killed)return reject(Error('选择已超时，请重试。'))
    if(err)return reject(Error('无法打开系统文件夹选择窗口，请检查系统权限后重试。'))
    if(!out.trim())return reject(Error('已取消选择'))
    resolve(out.replace(/[\r\n]+$/,''))
   })
  active=state
  res.once('close',state.cancel)
  if(res.destroyed)state.cancel()
 })
}
process.once('exit',cancelPicker)
module.exports={selectFolder,cancelPicker}
