'use strict'
const {app,BrowserWindow,Menu,dialog,session,utilityProcess,nativeImage}=require('electron')
const path=require('node:path')
const mac=process.platform==='darwin'
const title='同桌 · LanPad'
app.setName('同桌')
if(!mac)app.setAppUserModelId('cn.lanpad.desktop')
const profile=path.join(process.platform==='win32'&&process.env.APPDATA||app.getPath('appData'),'LanPad Desktop')
require('node:fs').mkdirSync(profile,{recursive:true})
app.setPath('userData',profile)
app.setPath('sessionData',profile)
let win,service,exiting=false,starting=true,readyURL='',timer,choosing=false
function fail(message){
 if(exiting)return
 dialog.showErrorBox('同桌启动失败',message)
 shutdown()
}
function reveal(){if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.show();win.focus()}}
function shutdown(){
 if(exiting)return
 exiting=true;clearTimeout(timer)
 if(!service){app.quit();return}
 if(win&&!win.isDestroyed())win.hide()
 try{service.postMessage({type:'shutdown'})}catch{}
 setTimeout(()=>{try{service?.kill()}catch{}app.quit()},2800).unref()
}
function menu(){
 const edit={label:'编辑',submenu:[{role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},{role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'}]}
 const view={label:'视图',submenu:[{role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},{role:'zoomOut',label:'缩小'},{role:'togglefullscreen',label:'切换全屏'}]}
 const quit={label:'退出同桌',accelerator:'CmdOrCtrl+Q',click:shutdown}
 const window={label:'窗口',submenu:[{role:'minimize',label:'最小化'},{role:'close',label:'关闭'}]}
 Menu.setApplicationMenu(Menu.buildFromTemplate([mac?{label:'同桌',submenu:[{role:'about',label:'关于同桌'},{type:'separator'},{role:'hide',label:'隐藏同桌'},quit]}:{label:'文件',submenu:[quit]},edit,view,window]))
}
function open(url){
 const parsed=new URL(url)
 if(parsed.protocol!=='http:'||parsed.hostname!=='127.0.0.1'||!parsed.port||!/^#[\da-f]{48}$/.test(parsed.hash))throw Error('无效的本地服务')
 readyURL=parsed.origin
 const ses=session.fromPartition('lanpad-window',{cache:false})
 ses.setPermissionRequestHandler((wc,permission,done)=>{
  done(wc===win?.webContents&&wc.getURL().startsWith(readyURL+'/')&&permission==='clipboard-sanitized-write')
 })
 ses.setPermissionCheckHandler((wc,permission,origin)=>origin===readyURL&&permission==='clipboard-sanitized-write')
 ses.on('will-download',(_,item)=>{
  // Keep the normal Save dialog for exported documents and downloaded attachments.
  item.setSaveDialogOptions({title:'保存到电脑',defaultPath:path.join(app.getPath('downloads'),path.basename(item.getFilename()||'同桌文件'))})
 })
 menu()
 const icon=nativeImage.createFromPath(path.join(__dirname,'icon.png'))
 win=new BrowserWindow({title,width:1310,height:890,minWidth:800,minHeight:550,backgroundColor:'#f5f8f7',show:false,autoHideMenuBar:true,icon,webPreferences:{session:ses,contextIsolation:true,nodeIntegration:false,nodeIntegrationInWorker:false,sandbox:true,webviewTag:false,webSecurity:true,allowRunningInsecureContent:false,spellcheck:false,plugins:true,devTools:!app.isPackaged}})
 win.setMenuBarVisibility(false)
 const wc=win.webContents
 wc.setWindowOpenHandler(()=>({action:'deny'}))
 wc.on('will-attach-webview',e=>e.preventDefault())
 wc.on('will-navigate',(e,to)=>{if(!to.startsWith(readyURL+'/'))e.preventDefault()})
 wc.on('context-menu',(_,info)=>{
  const items=[]
  if(info.isEditable)items.push({role:'cut',label:'剪切',enabled:info.editFlags.canCut})
  if(info.isEditable||info.selectionText)items.push({role:'copy',label:'复制',enabled:info.editFlags.canCopy})
  if(info.isEditable)items.push({role:'paste',label:'粘贴',enabled:info.editFlags.canPaste},{role:'selectAll',label:'全选'})
  if(items.length)Menu.buildFromTemplate(items).popup({window:win})
 })
 wc.on('render-process-gone',()=>{if(!exiting)fail('窗口进程意外停止，请重新打开同桌。')})
 win.on('page-title-updated',e=>e.preventDefault())
 win.on('closed',()=>{win=null;shutdown()})
 win.once('ready-to-show',()=>{starting=false;clearTimeout(timer);reveal()})
 win.loadURL(url).catch(()=>fail('无法连接本机服务，请稍后重试。'))
}
async function handle(msg){
 if(!msg||exiting||!service)return
 if(msg.type==='ready'&&starting&&!win){try{open(msg.url)}catch{fail('无法打开独立窗口。请确认已完整解压并重新启动。')}return}
 if(msg.type!=='folder'||!win||!Number.isInteger(msg.id))return
 const result={type:'picked',id:msg.id}
 if(choosing){result.error='请先完成当前选择';service.postMessage(result);return}
 try{
  choosing=true
  const choice=await dialog.showOpenDialog(win,{title:'选择要共享的本机文件夹',buttonLabel:'共享此文件夹',properties:['openDirectory','createDirectory']})
  if(!choice.canceled&&choice.filePaths.length===1)result.path=choice.filePaths[0]
 }catch{result.error='无法打开文件夹选择器，请检查系统权限。'}
 finally{choosing=false;if(service&&!exiting)service.postMessage(result)}
}
if(!app.requestSingleInstanceLock()){app.quit()}
else{
 app.on('second-instance',reveal)
 app.on('activate',reveal)
 app.on('window-all-closed',shutdown)
 app.on('before-quit',e=>{if(!exiting&&service){e.preventDefault();shutdown()}})
 app.whenReady().then(()=>{
  const env={...process.env,LANPAD_DESKTOP:'1'}
  for(const k of ['LANPAD_TEST','LANPAD_QUEUE','LANPAD_PORTABLE','NODE_OPTIONS','ELECTRON_RUN_AS_NODE'])delete env[k]
  timer=setTimeout(()=>fail('服务启动超时，请确认本机允许同桌访问局域网。'),35000)
  service=utilityProcess.fork(path.join(__dirname,'main.cjs'),[],{env,serviceName:'同桌局域网服务',stdio:'pipe'})
  service.stdout?.resume();service.stderr?.resume()
  service.on('message',handle)
  service.once('exit',code=>{
   service=null
   if(!exiting&&(starting||code!==0)){fail('同桌服务未能正常运行。请关闭其他同桌窗口后重试，避免同时共享同一目录。');return}
   exiting=true;app.quit()
  })
 }).catch(()=>fail('无法启动同桌本机服务。请完整解压应用，再打开同桌。'))
}
