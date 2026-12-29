import {mountTables,blockFormats} from './shared/blocks.js'
import {deviceMark,localLabel,landingNearby,requestNearby} from './nearby-ui.js'
import {approvalView,directTicket,joinForm,sharingView,codeTimeLabel as codeTime} from './connection-ui.js'
import {homeAccessView,homeApproval} from './home-ui.js'
import {fileBrowser} from './file-browser.js'
import {reconnectUpdate} from './shared/sync.js'
import {previewer,nameDialog} from './viewer.js'
import {category as kind} from './shared/formats.js'
import * as Y from 'yjs'
import Quill from 'quill'
import Cursors from 'quill-cursors'
import {QuillBinding} from 'y-quill'
import {Awareness,applyAwarenessUpdate,encodeAwarenessUpdate} from 'y-protocols/awareness'
import {createElement,House,ChevronRight,Search,ArrowRight,Wifi,ShieldCheck,Folder,File,NotebookPen,Plus,Radio,ChevronsUpDown,Users,FolderPlus,Upload,RefreshCw,CloudUpload,Pencil,Copy,Download,Trash2,FileText,LayoutGrid,List,Network,Ellipsis,Pin,Smartphone,Monitor,X,Paperclip,Image,Film,Link,Heading1,Heading2,SquareCheck,Quote,Code,Calendar,Settings,LockKeyhole,Bluetooth,ArrowDownUp,Table2,Minus,Lightbulb,ListTree,Heading3,ListOrdered,IndentIncrease,IndentDecrease} from 'lucide'
Quill.register('modules/cursors',Cursors)
const $=id=>document.getElementById(id)
const glyphs={House,ChevronRight,Search,ArrowRight,Wifi,ShieldCheck,Folder,File,NotebookPen,Plus,Radio,ChevronsUpDown,Users,FolderPlus,Upload,RefreshCw,CloudUpload,Pencil,Copy,Download,Trash2,FileText,LayoutGrid,List,Network,Ellipsis,Pin,Smartphone,Monitor,X,Paperclip,Image,Film,Link,Heading1,Heading2,SquareCheck,Quote,Code,Calendar,Settings,LockKeyhole,Bluetooth,ArrowDownUp,Table2,Minus,Lightbulb,ListTree,Heading3,ListOrdered,IndentIncrease,IndentDecrease}
const glyphCache=new Map()
function icon(name){
  if(!glyphCache.has(name)){
    const key=name.replace(/(^|-)(\w)/g,(_,dash,ch)=>ch.toUpperCase())
    const svg=createElement(glyphs[key]||File,{class:'lucide lucide-'+name,'aria-hidden':'true'})
    glyphCache.set(name,svg)
  }
  return glyphCache.get(name).cloneNode(true)
}
// Replace only new placeholders. Already-rendered icons stay in the DOM,
// including controls under the pointer or keyboard focus.
function icons(root=document){
  for(const node of root.querySelectorAll('i[data-lucide]')){
    const control=node.closest('button')
    if(control?.title&&!control.textContent.trim()&&!control.hasAttribute('aria-label'))control.setAttribute('aria-label',control.title)
    node.replaceWith(icon(node.dataset.lucide))
  }
}
for(const el of document.querySelectorAll('header'))el.append($('logo').content.cloneNode(true))
const admin=location.hash.slice(1)||sessionStorage.admin||''
if(location.hash){sessionStorage.admin=admin;history.replaceState(null,'','/')}
let timer,path='',mode='',binding,editor,home,current,fid='',readonly=false
const devices=new Map()
const deviceName=d=>d===home&&home.info.host?'本机':d.info.device||d.addr
const label=d=>deviceName(d)+(d.addr?' · '+d.addr:'')
const folder=()=>current?.info.folders.find(f=>f.id===fid)
function toast(msg){$('toast').hidden=false;$('toast').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3500)}
window.onunhandledrejection=e=>toast(e.reason?.message||'操作未完成，请重试')
function url(d,action,data={}){return (d?.base||'')+'/'+action+'?'+new URLSearchParams(data)}
async function request(d,action,data={},body,extra={},signal){
 const res=await fetch(url(d,action,data),{signal,method:body===undefined?'GET':'POST',body,headers:{'X-LanPad':'1',...(!d?.base?{'X-Admin':admin}:{}),...extra}})
 const v=await res.json();if(res.status===423&&action==='info')return {ok:false,host:false,folders:[]};if(!res.ok)throw Error(v);return v
}
function el(tag,text,cls=''){const node=document.createElement(tag);node.textContent=text;node.className=cls;return node}
function button(name,glyph,fn,label=''){
 const b=el('button','');b.title=name;b.onclick=fn
 if(glyph)b.append(icon(glyph))
 if(!label)b.setAttribute('aria-label',name)
 if(label)b.append(el('span',label))
 return b
}
const panel=el('dialog','','security'),securityBody=el('div',''),bar=el('div','','secbar'),banner=el('div','','requests')
panel.id='security';bar.append(el('strong','设置'),button('关闭','x',()=>panel.close()))
panel.append(bar,banner,securityBody);document.body.append(panel)
const alertBox=el('dialog','','approval');document.body.append(alertBox)
const settingsButton=button('设置','settings',()=>showSecurity(),'设置')
settingsButton.id='prefs';settingsButton.hidden=true;$('settings').before(settingsButton)
let snapshot,screenKey='settings',selectedId='',muted='',polling=false
const rightsOptions=[['-','不可见'],['r','只读 · 浏览和下载'],['w','读写 · 增删改和下载']]
function field(name,node){const row=el('label','','secrow');row.append(el('span',name),node);return row}
function choice(opts,value){
 const select=el('select','')
 for(const [key,name] of opts)select.add(new Option(name,key))
 select.value=String(value);return select
}
function toggle(value){const c=el('input','');c.type='checkbox';c.checked=value;return c}
function primary(name,fn){const b=button(name,null,fn,name);b.className='primary';return b}
const connectionUI={el,button,primary,icon}
const credential=value=>/^[0-9a-f]{26}$/i.test(value.trim())?{'X-Pin':value.trim().toUpperCase()}:{'X-Secret':encodeURIComponent(value.trim())}
function secretInput(placeholder,id){
 const i=el('input','');i.type='password';i.autocomplete='new-password';i.placeholder=placeholder;i.maxLength=128;i.id=id;return i
}
function updateCodes(){
 if(!snapshot)return
 const c=snapshot.codes
 if(modal.open)detail.querySelector('.shareGuide')?.refresh?.(snapshot.locked?null:c)
 for(const n of document.querySelectorAll('.livepin'))n.textContent=c.auto&&c.deadline>Date.now()?c.pin:''
 for(const n of document.querySelectorAll('.pintime'))n.textContent=codeTime(c)
}
async function copyPin(e){
 const b=e.currentTarget
 const info=await request(home,'info')
 if(!info.pin){b.textContent='限时码已关闭';return}
 await navigator.clipboard.writeText(info.pin)
 b.textContent='已复制';setTimeout(()=>b.textContent='复制限时码',1600)
}
async function changeCodes(op,data={},extra={}){
 snapshot=await request(home,'codes',{op,...data},'',extra)
 home.info=await request(home,'info')
 renderSecurity();notifyRequests()
}
function codesPage(body,back){
 const c=snapshot.codes,enabled=toggle(c.auto),ttl=choice([[5,'5 分钟'],[15,'15 分钟'],[30,'30 分钟'],[60,'1 小时'],[1440,'24 小时']],c.ttl)
 enabled.id='autoEnabled';ttl.id='autoTTL';ttl.disabled=!c.auto
 const change=async()=>{
 if(!enabled.checked&&!confirm('停用限时码并断开通过限时码加入的访客？'))return renderSecurity()
 try{await changeCodes('auto',{enabled:enabled.checked?1:0,ttl:ttl.value})}catch(e){alert(e.message);renderSecurity()}
 }
 enabled.onchange=ttl.onchange=change
 const box=el('section','','codebox')
 box.append(field('自动生成限时码',enabled),field('每次有效期',ttl))
 if(c.auto)box.append(el('b',c.pin,'livepin'),el('p',codeTime(c),'pintime'),button('复制限时码','copy',copyPin,'复制限时码'),button('刷新限时码','refresh-cw',change,'立即换码'))
 const one=secretInput('12–64 个字符，区分大小写','customPin'),two=secretInput('再次输入自定义码','confirmPin'),feedback=el('p','','feedback')
 const save=primary(c.custom?'更换自定义码':'启用自定义码',async()=>{
 if(one.value!==two.value||!one.value)return feedback.textContent='请输入两次相同的自定义码'
 if(c.custom&&!confirm('更换后将断开使用旧自定义码的访客，继续吗？'))return
 save.disabled=true
 try{await changeCodes('custom',{},{'X-Secret':encodeURIComponent(one.value)})}catch(e){feedback.textContent=e.message}finally{save.disabled=false}
 })
 save.id='saveCustom'
 body.append(box,el('p','到期或立即换码后，原码不能再加入。已连接设备按各自授权期限退出。'),el('h3','自定义码 · '+(c.custom?'已启用':'未启用')),el('p','与限时码独立，重启后保留。请使用独立的长口令。使用自定义码时请复制包含指纹的地址。'),one,two,feedback,save)
 if(c.custom)body.append(button('停用自定义码',null,()=>{if(confirm('删除自定义码并断开对应设备？'))changeCodes('clear')},'停用自定义码'))
 body.append(back)
}

const who=u=>(u.method==='home'?'远程访问':u.method==='nearby'?'附近连接':u.method==='cross'?'跨网段配对':u.method==='duplex'?'双向文件':u.method==='custom'?'自定义码':'限时码')+' · '+u.name+' · '+u.ip+' · '+u.id.slice(0,6)
function accessRows(user,scope){
 const controls={},rows=[]
 for(const f of home.info.folders){
 if(scope&&scope!==f.id)continue
 const c=choice(rightsOptions,user.rights[f.id]||'-');c.dataset.fid=f.id;controls[f.id]=c
 rows.push(field(f.name,c));rows.at(-1).title=f.path
 }
 const docs=toggle(user.docs);docs.className='allowDocs'
 if(!scope&&home.info.ok&&user.method!=='duplex')rows.push(field('实时文本、全部文档和附件（读写）',docs))
 const selection=()=>({
  levels:Object.fromEntries(Object.entries(controls).map(([id,control])=>[id,control.value])),
  docs:docs.checked?1:0
 })
 return {rows,selection,values:()=>{
  const {levels,docs}=selection()
  return {id:user.id,rights:JSON.stringify({...user.rights,...levels}),docs}
 }}
}
async function command(op,args={}){
 try{
 snapshot=await request(home,'security',{op,...args},'')
 home.info=await request(home,'info')
 updateIdentity()
 if(['visibility','config','lock','unlock'].includes(op))landing?.update()
 if(panel.open)renderSecurity()
 notifyRequests()
 return true
 }catch(e){alert(e.message);return false}
}
function notifyRequests(){
 updateRemoteEntry()
 const list=snapshot.pending,q=list.find(item=>item.id!==muted)
 const waiting=$('waitingApproval')
 if(waiting){
  waiting.hidden=!list.length
  waiting.onclick=()=>{if(list.length)review(list[0])}
 }
 settingsButton.querySelector('span').textContent=snapshot.locked?'设置 · 已锁定':list.length?'设置 · '+list.length+' 个请求':'设置'
 banner.replaceChildren(...list.map(user=>button('审核','users',()=>review(user),'审核请求 · '+who(user))))
 const resume=detail.querySelector('.resumeApproval')
 const deferred=list.find(item=>item.id===muted)
 if(resume){
  resume.hidden=!deferred
  resume.onclick=()=>{if(deferred)review(deferred)}
 }
 if(alertBox.open&&!list.some(x=>x.id===alertBox.dataset.id)){
  alertBox.close()
  toast('请求已取消、过期或在其他窗口处理')
 }
 if(q&&!alertBox.open&&!panel.open&&muted!==q.id)review(q)
 if(alertBox.open){
  const active=list.find(item=>item.id===alertBox.dataset.id)
  if(active)alertBox.updateTime(approvalDeadline(active))
 }
}
function approvalDeadline(q){
 return q.method==='auto'?Math.min(q.expire,snapshot.codes.deadline):q.expire
}
function review(q,notice=''){
 const original=detail.querySelector('.shareGuide')
 alertBox.dataset.id=q.id
 alertBox.classList.toggle('homeApproval',q.method==='home')
 alertBox.oncancel=()=>{
  muted=q.id
  const resume=detail.querySelector('.resumeApproval')
  if(resume){resume.hidden=false;resume.onclick=()=>review(q)}
 }
 const decide=async values=>{
  if(!alertBox.open||alertBox.dataset.id!==q.id)return
  muted=q.id;alertBox.close()
  const ok=await command(values?'approve':'deny',values||{id:q.id})
  if(!ok){
   muted=''
   await reloadFolders(home).catch(()=>{})
   pollSecurity()
   return
  }
  if(q.method==='home'){
   detail.querySelector('.homeAccess')?.refresh()
   if(values&&!modal.open)toast(values.remember?'已允许这台设备在 30 天内免确认访问':'已允许本次只读访问')
   return
  }
  if(values){
   if(modal.open&&(original?.isConnected||q.method==='nearby'&&modal.dataset.view==='join'&&!pairBusy))modal.close()
   toast(q.method==='nearby'&&!Number(values.docs)&&!Object.values(JSON.parse(values.rights)).some(v=>v!=='-')?'已连接，尚未共享文件。':'已批准连接，可在「设置 → 已授权设备」修改权限')
  }
 }
 if(q.method==='home')return homeApproval(connectionUI,alertBox,q,snapshot.config.minutes,decide)
 approvalView(connectionUI,alertBox,{...q,expire:approvalDeadline(q)},home.info.folders,accessRows(q),snapshot.config.minutes,decide,notice)
}
let syncingIncoming=false,checkRequestsAgain=false
async function receiveDevices(incoming){
 for(const d of [...devices.values()])if(d.info.reverse&&!incoming.some(x=>'/peer/'+x.id===d.base))clearDevice(d)
 for(const row of incoming){
  const base='/peer/'+row.id
  try{
   let d=devices.get(base)
   if(d&&!d.info.reverse)continue
   const info=await request({base},'info')
   if(!info.ok||!info.reverse||!snapshot?.incoming?.some(x=>x.id===row.id))continue
   d=devices.get(base) // the invite may have finished while /info was in flight
   if(!d){
    d=makeDevice(info,base,row.addr);d.grant=row.grant
    if(!home.info.ok&&!$('gate').hidden&&info.nearbyLink){
     showMain();selectDevice(d)
    }else sidebar()
    if(modal.open&&$('crossAsk'))modal.close()
    if(info.folders.length)toast(info.device+' 也向你共享了文件夹')
   }else if(devices.get(base)===d&&JSON.stringify(info.folders)!==JSON.stringify(d.info.folders)){
    await reloadFolders(d);sidebar()
   }
  }catch{}
 }
}
async function pollSecurity(){
 if(!home?.info.host)return
 if(polling){checkRequestsAgain=true;return}
 polling=true
 try{
 const before=snapshot
 const data=await request(home,'security')
 if(before!==snapshot){checkRequestsAgain=true;return}
 const changed=JSON.stringify(snapshot?.users)!==JSON.stringify(data.users)
 snapshot=data;updateCodes();crossUpdate()
 if(modal.open)detail.querySelector('.homeAccess')?.refresh()
 if(data.incoming&&!syncingIncoming){syncingIncoming=true;receiveDevices(data.incoming).catch(()=>{}).finally(()=>syncingIncoming=false)}
 const connectionChanged=data.fingerprint!==home.info.fingerprint||data.locked!==home.info.locked||
  data.codes.auto!==home.info.codes?.auto||data.codes.custom!==home.info.codes?.custom||
  data.config.approval!==home.info.approval||JSON.stringify(data.urls)!==JSON.stringify(home.info.urls)||
  (before&&(before.visible!==data.visible||before.config.nearby!==data.config.nearby||before.config.alias!==data.config.alias))
 if(data.fingerprint&&connectionChanged&&(!home.info.ok||modal.open&&detail.dataset.share==='yes')){
  home.info=await request(home,'info')
  updateIdentity();landing?.update()
  if(modal.open&&detail.dataset.share==='yes')share(detail.querySelector('.shareGuide')?.dataset.mode)
 }
 if(panel.open&&changed&&screenKey!=='user'&&screenKey!=='codes')renderSecurity()
 notifyRequests()
 }catch{}finally{
  polling=false
  if(checkRequestsAgain){checkRequestsAgain=false;pollSecurity()}
 }
}
async function showSecurity(view='settings',id=''){
 screenKey=view;selectedId=id
 home.info=await request(home,'info');snapshot=await request(home,'security')
 renderSecurity();if(!panel.open)panel.showModal();notifyRequests()
}
async function emergencyAction(){
 const locked=snapshot.locked
 if(!confirm(locked?'恢复共享并生成新限时码？':'断开全部连接，解除跨网段配对，停止远程访问并撤销授予其他设备的信任，停止传输，清除自定义码并锁定新连接？'))return
 if(await command(locked?'unlock':'lock')){
 if(!locked){
 for(const d of [...devices.values()])if(d.base)clearDevice(d)
 for(const t of jobs)if(!ended(t))cancel(t)
 secrets.clear();if(current)fileButtons()
 }
 settingsButton.querySelector('span').textContent=locked?'设置':'设置 · 已锁定'
 }
}
function renderSecurity(){
 const body=securityBody,{config,users,audit,defaults}=snapshot
 body.replaceChildren()
 bar.firstChild.textContent=screenKey==='settings'?'设置':screenKey==='folder'?'共享权限':'设备授权'
 const back=button('返回',null,()=>showSecurity(),'‹ 返回设置')
 if(screenKey==='codes'){bar.firstChild.textContent='连接码管理';codesPage(body,back)}else if(screenKey==='user'){
 const u=users.find(x=>x.id===selectedId)
 if(!u)return body.append(el('p','该设备已断开'),back)
 const rights=accessRows(u)
 body.append(el('h3',who(u)),el('p','授权到期时间 '+new Date(u.expire).toLocaleString()),...rights.rows,
 primary('保存权限',async()=>{if(await command('grant',rights.values()))showSecurity()}),button('断开',null,async()=>{if(await command('revoke',{id:u.id}))showSecurity()},'立即断开'),back)
 }else if(screenKey==='folder'){
 const f=home.info.folders.find(x=>x.id===selectedId)
 if(!f)return body.append(el('p','目录已取消共享'),back)
 const def=choice(rightsOptions,defaults[f.id]||'-')
 def.onchange=()=>command('default',{id:f.id,value:def.value})
 body.append(el('h3',f.name),el('p',f.path),field('新连接的默认权限',def),el('p','仅影响后续连接。仅指定设备可见时，请保持默认不可见。'),el('h3','当前设备'))
 if(!users.length)body.append(el('p','暂无设备。对方发起请求后，可在审批时指定权限。'))
 for(const u of users){
 const rights=accessRows(u,f.id),row=rights.rows[0]
 row.firstChild.textContent=who(u);row.lastChild.onchange=()=>command('folder',{id:u.id,fid:f.id,value:row.lastChild.value});body.append(row)
 }
 body.append(el('p','修改立即生效。已下载的内容和文档中的附件副本无法收回。'),back)
 }else{
 const allowNearby=toggle(config.nearby),approval=toggle(config.approval),minutes=choice([15,30,60,120,480].map(x=>[x,x+' 分钟']),config.minutes),limit=choice([50,250,1024,5120,16384,65536,131072].map(x=>[x,x>=1024?x/1024+' GiB':x+' MiB']),config.limit)
 allowNearby.id='allowNearby';allowNearby.disabled=!snapshot.visible
 approval.id='approval';minutes.id='minutes';limit.id='limit'
 const save=async()=>{
 if(approval.checked!==config.approval&&!confirm(approval.checked?'开启后，未经审批的连接将断开。继续吗？':'关闭后，持码者将直接加入，按各目录的默认权限访问。继续吗？'))return renderSecurity()
 if(!await command('config',{approval:approval.checked?1:0,nearby:allowNearby.checked?1:0,minutes:minutes.value,limit:limit.value}))renderSecurity()
 }
 allowNearby.onchange=approval.onchange=minutes.onchange=limit.onchange=save
 body.append(button('紧急锁定','lock-keyhole',emergencyAction,snapshot.locked?'解除锁定并生成新码':'紧急锁定 · 断开全部设备'))
 if(snapshot.locked){body.append(el('p','外部访问已关闭。解锁时会生成新限时码，请检查授权设置后再分享。'));return}
 const visible=toggle(snapshot.visible!==false);visible.id='visibleLAN'
 visible.onchange=()=>command('visibility',{enabled:visible.checked?1:0})
 body.append(field('允许局域网中的同桌发现本机',visible),el('p',snapshot.visible?'本机在附近显示为 '+localLabel(home.info)+'。关闭后仍可扫码或手动连接。':'本机已隐藏，不接收附近连接请求。仍可扫码或手动连接。'),
  field('接收附近设备的连接请求',allowNearby),el('p','附近连接每次都需要你确认，不沿用默认文件夹权限。关闭后不会断开已批准的设备。'))
 const alias=el('input',''),saveAlias=button('保存显示名称',null,async()=>{
  saveAlias.disabled=true
  try{if(await command('alias',{alias:alias.value}))toast('已更新附近显示名称，其他设备刷新列表后可见。')}
  finally{saveAlias.disabled=false}
 },'保存')
 alias.id='nearbyAlias';alias.maxLength=16;alias.placeholder=home.info.platform+' 电脑'
 alias.value=config.alias||'';alias.autocomplete='off'
 alias.setAttribute('aria-label','附近显示名称')
 alias.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();saveAlias.click()}}
 const nameRow=el('div','','aliasInput')
 nameRow.append(alias,saveAlias)
 const aliasBox=el('details','','aliasBox')
 aliasBox.append(el('summary','设置附近显示名称'),el('p','选填，最多 16 个字。附近的人可以看到这个名称，留空使用系统类型。'),nameRow)
 body.append(aliasBox,button('管理远程访问','house',()=>{panel.close();remoteAccess()},'远程访问 · 管理文件夹和信任设备'))
 body.append(button('连接码管理','settings',()=>showSecurity('codes'),'连接码管理 · '+(snapshot.codes.auto?'限时码':'')+(snapshot.codes.custom?' 自定义码':'')+(!snapshot.codes.auto&&!snapshot.codes.custom?'已停用':'')),field('持码连接也需要我批准',approval),el('p',config.approval?'连接码验证后还需本机批准。请保持本机管理页打开。':'仅凭连接码即可加入。新连接按目录默认权限访问，文档需单独授权。'),
 field('授权有效期',minutes),field('访客单文件上传上限',limit),el('h3','已授权设备 · '+users.length))
 if(!users.length)body.append(el('p','暂无已授权设备'))
 for(const u of users)body.append(button('管理授权','monitor',()=>showSecurity('user',u.id),who(u)))
 body.append(el('h3','文件夹权限'))
 for(const f of home.info.folders)body.append(button(f.path,'folder',()=>showSecurity('folder',f.id),f.name))
 body.append(button('重置连接码',null,async()=>{if(confirm('立即断开全部访客、解除跨网段配对、停止远程访问并撤销授予其他设备的信任、移除自定义码并生成新限时码？')&&await command('rotate')){panel.close();share()}},'重置连接码、解除跨网段配对并断开访客'))
 body.append(el('h3','安全记录 · 本次运行'))
 for(const a of audit.slice(0,30))body.append(el('div',[new Date(a.time).toLocaleTimeString(),a.event,a.ip,a.id].filter(Boolean).join('  '),'logline'))
 }
 icons()
}
function clearDevice(d){
 if(d.closed||devices.get(d.base)!==d)return
 const unsaved=d.pending
 forgetDevice(d)
 d.closed=true;d.ws?.close();d.pending=false
 if(current===d){if(viewer.open)viewer.close();detach();$('sheet').replaceChildren();$('title').value='';$('docs').replaceChildren();if(modal.dataset.view!=='home')modal.close()}
 devices.delete(d.base);d.doc.destroy()
 if(d===home){location.reload();return}
 remember();if(current===d)selectDevice(home);else sidebar()
 toast(unsaved?'授权已失效，最后的修改可能未保存。请重新连接核对。':'授权已失效，请重新连接')
}
function fileButtons(){
 $('autoCrypt').hidden=!folder()?.write
 $('autoCrypt').textContent=secrets.has(autoScope())?'自动加密 · 开':sessionStorage.getItem('locked.'+autoScope())?'自动加密 · 待解锁':'自动加密 · 关'
 $('autoCrypt').classList.toggle('active',secrets.has(autoScope()))

 for(const id of ['mkdir','upload','drop'])$(id).hidden=!folder()?.write

}

function makeDevice(info,base='',addr=''){
 const d={info,base,addr}
 devices.set(base,d)
 startDocument(d)
 return d
}
function startDocument(d){
 const doc=new Y.Doc(),aw=new Awareness(doc)
 Object.assign(d,{doc,aw,titles:doc.getMap('titles'),stats:doc.getMap('stats'),state:'正在连接',
  count:'',pending:false,ready:false,initialized:false,sent:0,retries:0,oversize:false})
 aw.setLocalStateField('user',{name:(navigator.platform.includes('Mac')?'Mac':'设备')+' '+doc.clientID%1000,color:['#ab5acf','#238b67','#df8052','#3d72d3'][doc.clientID%4]})
 d.titles.observe(()=>{if(current===d)renderDocs()})
 d.stats.observe(()=>{if(current===d)byline()})
 aw.on('update',(_,origin)=>{if(origin!=='remote'&&d.ready&&d.info.docs)packet(d,2,encodeAwarenessUpdate(aw,[doc.clientID]))})
 doc.on('update',(b,o)=>{if(o!=='remote'){d.pending=true;if(d.oversize)return;state(d,d.ready?'正在保存…':'等待重连');if(d.ready)packet(d,1,b)}})
 if(d.info.reverse){d.ready=true;d.state=d.info.phone?'安卓手机':d.info.nearbyLink?'附近的电脑':'反向共享';d.count='已连接'}else if(d.info.ok)connect(d)
}
// A change to document access replaces only the Yjs subscription. File
// transfers keep the same peer identity and re-check their own folder grant.
function updateGrants(d,next){
 const old=d.info
 const docsChanged=next.docs!==old.docs
 const foldersChanged=JSON.stringify(next.folders)!==JSON.stringify(old.folders)
 d.info=next
 if(d===home&&foldersChanged&&alertBox.open){
  const pending=snapshot?.pending.find(q=>q.id===alertBox.dataset.id)
  if(pending&&pending.method!=='home')review(pending,'共享文件夹已变化，请重新选择要开放的内容。')
 }
 if(foldersChanged)for(const t of jobs){
  if(t.d===d&&!ended(t)&&!hasTransferAccess(t))cancel(t)
 }
 if(docsChanged){
  const unsaved=d.pending
  d.ready=false
  const socket=d.ws
  d.ws=null
  socket?.close()
  if(current===d){
   detach();$('sheet').replaceChildren();$('title').value='';$('docs').replaceChildren()
   if(viewer.open)viewer.close()
   modal.close()
  }
  d.doc.destroy()
  startDocument(d)
  if(unsaved)toast('文档授权已变化，最后的修改可能未保存。请与共享方核对。')
 }
 if(current===d&&((docsChanged&&mode!=='files')||(mode==='files'&&!folder())))selectDevice(d)
 else{
  sidebar()
  if(current===d&&mode==='files'){
   if(foldersChanged){
    if(viewer.open)viewer.close()
    fileButtons();browser.open(d,folder(),path)
   }else if(!docsChanged)refresh(true)
  }
 }
 return docsChanged
}
function state(d,msg){
 if(msg)d.state=msg
 if(d!==current)return
 $('secure').textContent=d===home&&home.info.host?'本机':'TLS 加密'
 $('secure').title='跨设备数据使用 HTTPS 和 WSS 加密传输。本机管理页只访问本机服务。'
 $('state').textContent=d.state
 $('state').dataset.tone=/失败|重连|异常|过大|断开/.test(d.state)?'warning':''
 $('count').textContent=d.count||(d.info.ok?'连接中':'未共享')
 $('count').classList.toggle('offline',!d.ready)
}
function packet(d,n,b){
 if(d.closed||!d.ready||d.ws?.readyState!==WebSocket.OPEN||d.oversize)return
 const a=new Uint8Array(b.length+1)
 a[0]=n;a.set(b,1)
 if(a.length>32*1024*1024){
  if(n!==1)return
  d.oversize=true
  state(d,'更新过大，请先导出')
  return
 }
 try{
  d.ws.send(a)
  if(n===1)d.sent++
 }catch{
  d.ready=false
  state(d,'等待重连')
  d.ws.close()
 }
}
function connect(d){
 if(d.closed||devices.get(d.base)!==d)return
 const ws=d.ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+d.base+'/sync/'+d.info.room+(d.info.remote?'?files=1':''));ws.binaryType='arraybuffer'
 ws.onclose=()=>{
 if(d.closed||d.ws!==ws)return
 d.reload=(d.reload||0)+1
 d.ready=false;d.count='已断开';state(d,'正在检查授权…')
 setTimeout(async()=>{
 if(d.closed)return
 try{
 const next=await request(d,'info',{},undefined,{},AbortSignal.timeout(10000))
 if(d.closed||d.ws!==ws||devices.get(d.base)!==d)return
 if(!next.ok||next.room!==d.info.room)return clearDevice(d)
 if(updateGrants(d,next))return
 }catch{}
 if(!d.closed&&d.ws===ws)connect(d)
 },Math.min(900*2**Math.min(4,d.retries||0),12000))
 d.retries=(d.retries||0)+1
 }
 ws.onmessage=({data})=>{
 if(d.closed||d.ws!==ws||devices.get(d.base)!==d)return
 d.retries=0
 if(typeof data==='string'){
 if(data==='limited'){
  d.ready=true
  // Remote file-only sessions never receive a collaboration headcount.
  if(d.info.remote)d.count='远程访问'
  state(d,'已连接');if(current===d&&mode==='files')fileButtons()
 }
 if(data==='files'&&current===d&&mode==='files')refresh(true)
 if(data==='folders')reloadFolders(d)
 if(data==='requests'&&d===home&&d.info.host)pollSecurity()
 if(data.startsWith('count')){d.count=data.slice(5)+' 个连接';state(d)}
 if(data.startsWith('saved')&&!d.oversize&&d.sent>0&&Number(data.slice(5))===d.sent){d.pending=false;state(d,'已同步')}
 if(data==='error')state(d,'保存失败，请导出')
 return
 }
 const buf=new Uint8Array(data),b=buf.subarray(1)
 if(buf[0]===2)return applyAwarenessUpdate(d.aw,b,'remote')
 Y.applyUpdate(d.doc,b,'remote')
 if(buf[0]===0){
   const delta=reconnectUpdate(d.doc,b,!d.initialized&&!d.pending)
   d.initialized=true;d.ready=true;d.sent=0;d.oversize=false
   packet(d,1,delta)
   packet(d,2,encodeAwarenessUpdate(d.aw,[d.doc.clientID]))
   if(current===d){renderDocs();if(mode==='files')fileButtons()}
 }
 }
}
let pendingAttachments=0,preparingTransfers=0,closing=false
function pendingWork(){
 return {jobs:pendingAttachments+preparingTransfers+jobs.filter(t=>!ended(t)).length,
  edits:[...devices.values()].filter(d=>d.pending).length}
}
window.lanPadClosing=async value=>{
 closing=value
 document.body.inert=value
 const until=performance.now()+1250
 while(closing&&pendingWork().edits&&performance.now()<until)await new Promise(ok=>setTimeout(ok,50))
 return pendingWork()
}
window.onbeforeunload=e=>{
 const work=pendingWork()
 if(!closing&&(work.jobs||work.edits)){e.preventDefault();e.returnValue=''}
}
const modal=$('modal'),detail=$('detail')
function dialog(title,...nodes){
 $('close').textContent='关闭'
 modal.dataset.view=title==='连接信息'?'share':title==='连接其他设备'?'join':title==='远程访问'?'home':''
 detail.dataset.share=title==='连接信息'?'yes':'no'
 const heading=el('h2',title)
 heading.id='modalTitle'
 detail.replaceChildren(heading,...nodes)
 modal.showModal()
 modal.scrollTop=0
 icons(detail)
}
$('close').onclick=()=>modal.close()
modal.addEventListener('close',()=>{
 if(!modal.open&&['share','join','home'].includes(modal.dataset.view))detail.replaceChildren()
})
function share(mode='phone'){
 const d=home.info.host?home:current,info=d.info,nodes=[]
 if(info.host){
 if(info.locked){dialog('已紧急锁定',el('p','外部访问已停止'),button('设置','settings',()=>{modal.close();showSecurity()},'设置'));return}
 if(info.ok){
  const manage=()=>{modal.close();showSecurity('codes')}
  const deferred=snapshot?.pending.find(item=>item.id===muted)
  const resume=button('查看未处理的连接请求','users',()=>{if(deferred)review(deferred)},'查看未处理的连接请求')
  resume.hidden=!deferred;resume.className='resumeApproval'
  nodes.push(resume,sharingView(connectionUI,info,{readInfo:()=>request(home,'info'),manage,visible:snapshot?.visible,mode}))
  const manual=el('details','','manualInfo')
  manual.append(el('summary','手动连接 · 地址、限时码与设备标识'))
  for(const a of info.urls){
   const address=button('复制含指纹的地址','copy',async()=>{
    try{
     await navigator.clipboard.writeText('https://'+a+'#'+info.fingerprint)
     address.querySelector('span').textContent='已复制含指纹的地址'
     setTimeout(()=>address.querySelector('span').textContent='https://'+a,1800)
    }catch{address.title='复制失败，请手动输入地址'}
   },'https://'+a)
   manual.append(address)
  }
  if(info.codes.auto)manual.append(el('b',info.pin,'livepin'),el('p',codeTime(info.codes),'pintime'),button('复制限时码','copy',copyPin,'复制限时码'))
  manual.append(el('p','证书 SHA-256 指纹 · '+info.fingerprint),el('p',info.codes.custom?'已启用自定义码，请核对指纹。':'未启用自定义码。'))
  if(info.path)manual.append(el('p','协作空间绑定的初始目录 · '+info.path))
  nodes.push(manual)
  const tools=el('div','','connectionTools')
  tools.append(button('连接码管理','settings',manage,'管理连接码'),button('打开设置','shield-check',()=>{modal.close();showSecurity()},'设置与授权'))
  manual.append(tools)
 }else nodes.push(el('p','要让手机扫码，请先在这台电脑选择一个文件夹。'),
  primary('共享本机文件夹',()=>{modal.close();addRoot()}),
  button('连接其他设备','network',pair,'连接其他设备'))
 const other=el('details','','otherTools')
 other.append(el('summary','更多操作'),button('蓝牙传输','bluetooth',bluetooth,'蓝牙传输'),
 ...(info.ok?[button('添加','folder-plus',()=>{modal.close();addRoot()},'共享本机文件夹'),button('连接','network',pair,'连接其他设备')]:[]),button('停止',null,async()=>{if(!confirm('退出同桌并断开所有设备？'))return
 if(navigator.userAgent.includes('Electron/')){window.close();return}
 const pending=await window.lanPadClosing(true)
 if((pending.edits||pending.jobs)&&!confirm('仍有修改未保存或传输未完成，继续退出可能丢失数据。仍要退出吗？'))return window.lanPadClosing(false)
 try{
  await request(home,'stop',{},'')
  document.body.replaceChildren(el('article','已停止共享，可以关闭此页面。'))
 }catch(error){await window.lanPadClosing(false);modal.close();toast(error.message)}},'停止共享并退出'))
 nodes.push(other)
 }else nodes.push(el('b',location.host),el('p','请在本机启动同桌 App 以添加本机目录或连接更多设备。'))
 dialog('连接信息',...nodes)
}
$('settings').onclick=$('share').onclick=async()=>{home.info=await request(home,'info');share()}
async function reloadFolders(d){
 const generation=d.reload=(d.reload||0)+1
 const info=await request(d,'info')
 if(d.closed||devices.get(d.base)!==d||generation!==d.reload)return
 if(!info.ok||info.room!==d.info.room)return clearDevice(d)
 updateGrants(d,info)
}
async function addRoot(old='',recipient=null){
 if(home.picking)return
 home.picking=true
 const wait=el('dialog','','pickerWait'),cancel=button('取消选择',null,()=>wait.close(),'取消选择')
 const controller=new AbortController()
 wait.id='pickerWait'
 wait.append(el('h2','正在选择共享文件夹'),el('p','请在系统窗口中选择文件夹。若窗口被遮挡，按 '+(navigator.platform.startsWith('Mac')?'⌘ + Tab':'Alt + Tab')+' 切回「同桌」。'),cancel)
 document.body.append(wait)
 wait.onclose=()=>controller.abort()
 try{
  wait.showModal()
  const init=!home.info.ok
  const id=await request(home,'create',{old},'',{},controller.signal)
  wait.onclose=null;wait.close()
  home.info=await request(home,'info')
  if(init){notices?.close();connect(home)}
  showMain();selectDevice(home,id)
  if(recipient){
   if(!recipient.grant||devices.get(recipient.base)!==recipient)return toast('对方已离线，本次没有向对方分享文件。')
   if(await command('folder',{id:recipient.grant,fid:id,value:'r'}))toast('已向 '+deviceName(recipient)+' 只读共享这个文件夹')
  }else if(init)share()
 }catch(e){
  if(e.name!=='AbortError'&&e.message!=='已取消选择'){
   wait.close()
   dialog('未能共享文件夹',el('p',e.message||'请重试'))
  }
 }finally{
  wait.onclose=null;wait.close();wait.remove();home.picking=false
 }
}
function shareWith(d){
 if(!d.grant||devices.get(d.base)!==d)return toast('设备已断开')
 if(home.info.folders.length)return showSecurity('user',d.grant)
 dialog(d.info.phone?'向这台手机共享文件夹':'向这台电脑共享文件夹',el('strong',label(d)),el('p','对方可以查看和下载所选文件夹中的文件，不能上传、改名或删除。'),
  primary('选择文件夹并只读共享',()=>{modal.close();addRoot('',d)}))
}
function manage(f){
 dialog('管理共享文件夹',el('p',f.path),el('p','更换或取消共享不会删除文件。文档与实时文本保持在原协作空间。'),
 button('共享权限','settings',()=>{modal.close();showSecurity('folder',f.id)},'共享权限'),button('重选','folder',()=>{modal.close();addRoot(f.id)},'重新选择文件夹'),
 button('取消','x',async()=>{modal.close();await request(home,'remove',{fid:f.id},'');await reloadFolders(home)},'取消共享'))
}
function remember(){
 try{sessionStorage.peers=JSON.stringify([...devices.values()].filter(d=>d.base&&!d.info.reverse&&!d.info.remote).map(d=>[d.base,d.addr,d.grant]))}
 catch{toast('无法保存设备记录，刷新后请重新连接')}
}
function rememberedPeers(){
 try{
  const saved=JSON.parse(sessionStorage.peers||'[]')
  if(Array.isArray(saved))return saved.filter(item=>Array.isArray(item)&&typeof item[0]==='string'&&
   /^\/peer\/[a-f0-9]{48}$/.test(item[0])&&typeof item[1]==='string'&&(item[2]==null||typeof item[2]==='string'))
 }catch{}
 return []
}
async function dropDevice(d){
 if(d.pending&&!confirm('存在未同步内容，仍要断开？'))return
 forgetDevice(d);d.closed=true;d.ws?.close();devices.delete(d.base);remember()
 if(current===d)selectDevice([...devices.values()].find(x=>x.info.ok)||home)
 d.doc.destroy();sidebar()
 await request(home,'disconnect',{id:d.base.split('/').pop()},'')
}
const crossBanner=button('查看跨网段请求','network',()=>pair(),'对方请求连接 · 查看')
crossBanner.id='crossBanner';crossBanner.hidden=true
document.body.append(crossBanner)
function crossUpdate(){
 const x=snapshot?.cross
 crossBanner.hidden=!x?.invited
 if(!x)return
 const area=$('crossBox')
 if(area)area.update(x)
}
function crossBox(connect){
 const box=el('details','','crossBox'),top=el('summary','跨网段配对'),content=el('div','')
 box.id='crossBox';box.append(top,content)
 let prev='',busy=false,localCode=''
 const run=async fn=>{
  if(busy)return
  busy=true
  try{await fn();snapshot=await request(home,'security');crossUpdate()}
  catch(e){toast(e.message);const error=box.querySelector('.crossError');if(error)error.textContent=e.message}
  finally{busy=false}
 }
 const action=(id,title,fn)=>{
  const b=button(title,null,()=>run(fn),title);b.id=id;return b
 }
 const api=(op,data={},headers={})=>request(home,'cross',{op,...data},'',headers)
 box.update=x=>{
  const next=JSON.stringify([x,!!snapshot.visible,!!snapshot.locked,snapshot.urls,!!home.info.ok])
  if(next===prev)return
  prev=next;content.replaceChildren()
  top.textContent='跨网段'+(x.role?' · '+x.text:'配对 · 光猫与路由器')
  if(x.role)box.open=true
  const error=el('p','','crossError')
  if(x.bound)localCode=''
  if(!snapshot.visible||snapshot.locked)content.append(el('p','请先在设置中开启局域网发现，解除紧急锁定。'))
  else if(!x.role){
   const picker=el('select','')
   for(const a of snapshot.urls)picker.add(new Option(a,a))
   picker.hidden=picker.options.length<2
   const create=action('crossCreate','生成并复制配对码',async()=>{
    const data=await api('create',{addr:picker.value})
    localCode=data.code
    try{await navigator.clipboard.writeText(localCode);toast('配对码已复制，请在另一台电脑上粘贴')}catch{}
   })
   create.disabled=!snapshot.urls.length
   const input=el('input','')
   input.id='crossInput';input.type='password';input.autocomplete='off';input.maxLength=110;input.placeholder='粘贴对方的跨网段配对码'
   content.append(el('p','仅适用于本来就能互访的两个内网。外出访问请用「远程访问」。可绑定一台电脑，配对码 10 分钟有效，请私下传递。'),
    el('strong','接光猫的电脑'),picker,create,
    el('strong','接路由器的电脑'),input,action('crossJoin','保存配对',async()=>{
     await api('join',{}, {'X-Cross-Code':input.value.trim()});input.value=''
    }))
  }else if(x.online){
   if(x.role==='host'){
    const b=action('crossAsk',x.asked?'已发送，等待对方确认':'请求对方连接',async()=>{await api('ask');modal.close();toast('请求已发送，请在另一台电脑选择目录并确认，再回到这里审批')})
    b.disabled=!!x.asked||!home.info.ok
    content.append(el('p',home.info.ok?'对方确认后，本机还需审批。':'请先共享一个本机文件夹。'),b)
   }else{
    const b=action('crossConnect',x.invited?'同意并发起双向连接':'连接已配对电脑',async()=>{
     b.disabled=true
     try{await connect()}finally{b.disabled=false}
    })
    b.disabled=!x.ready
    content.append(el('p',!x.ready?'等待对方共享文件夹。':(x.invited?'对方请求连接。':'')+'如需双向共享，请先在「同时共享给对方」选择目录权限。无需输入连接码。'),b)
    if(x.invited)content.append(action('crossDismiss','忽略本次请求',()=>api('dismiss')))
   }
  }else{
   content.append(el('p',x.text+'。请确保两台电脑使用新版，地址或端口变化后请在两端解除配对再重新生成。'))
   if(localCode&&!x.bound){
    const copy=action('crossCopy','重新复制配对码',async()=>{await navigator.clipboard.writeText(localCode);copy.textContent='已复制'})
    const manual=el('input','');manual.readOnly=true;manual.type='password';manual.value=localCode;manual.onclick=()=>manual.select()
    content.append(el('p','将配对码粘贴到另一台电脑的「跨网段配对」。也可点下框全选后手动复制。'),manual,copy)
   }
  }
  if(x.role)content.append(action('crossForget','解除配对',async()=>{
   if(!confirm('解除本机配对，并断开对应的跨网段文件连接？'))return
   await api('forget');localCode=''
  }))
  content.append(error)
 }
 if(snapshot?.cross)box.update(snapshot.cross)
 return box
}

const discoverNearby=early=>request(home,'discover',early?{early:1}:{},'')
let pairBusy=false,landing,notices
function updateIdentity(){
 const target=$('localIdentity')
 if(!target||!home?.info.host)return
 const info=home.info
 target.hidden=false
 target.textContent=info.locked?'已暂停共享':!info.visible?'本机已隐藏':'本机　'+localLabel(info)+(info.nearby?'':' · 仅凭码连接')
}
// A fresh install has no shared folder or collaboration socket. The local
// owner can still review requests right away. The normal poll is retained.
function watchNotices(){
 if(home.info.ok)return
 const ws=notices=new WebSocket('ws://'+location.host+'/request-notices')
 ws.onmessage=event=>{if(event.data==='requests')pollSecurity()}
 ws.onclose=()=>{if(ws===notices&&!home.info.ok)setTimeout(watchNotices,3500)}
}
function updateRemoteEntry(){
 const remote=snapshot?.homeAccess
 for(const entry of document.querySelectorAll('.remoteEntry')){
  const status=remote?.enabled?(!remote.online?'已暂停':remote.count?remote.count+' 台':'已开启'):''
  entry.dataset.status=status
  entry.title=status?'远程访问 · '+status:'通过私人网络访问家里电脑'
  entry.setAttribute('aria-label','远程访问')
  entry.setAttribute('aria-description',entry.title)
 }
}
// The local service owns the credentials. Do not put remote peers in the
// normal resume list or leave a live session after a browser refresh.
window.addEventListener('pagehide',()=>{
 for(const d of devices.values())if(d.info.remote&&d.base){
  fetch(url(home,'disconnect',{id:d.base.split('/').pop()}),{
   method:'POST',headers:{'X-LanPad':'1','X-Admin':admin},keepalive:true
  }).catch(()=>{})
 }
})
async function attachRemote({id,addr,saved},active,signal){
 const base='/peer/'+id
 let claimed=false
 try{
  if(!active())return
  const info=await request({base},'info',{},undefined,{},signal)
  if(!info.ok||!info.remote||info.reverse||info.docs||info.folders?.length!==1||info.folders[0]?.write!==false)
   throw Error('无法确认远程文件夹的只读权限，请重新连接。')
  if(!active())return
  const existing=[...devices.values()].find(d=>d.info.remote&&d.addr===addr&&d.base!==base)
  if(existing)await dropDevice(existing)
  if(!active())return
  const d=devices.get(base)||makeDevice(info,base,addr)
  claimed=true
  modal.close();showMain();selectDevice(d)
  toast(saved?'已连接，下次可在「远程访问」直接进入。':'已连接，仅能查看和下载对方指定的文件夹。')
 }finally{
  if(!claimed)await request(home,'disconnect',{id},'').catch(()=>{})
 }
}
function remoteAccess(ticket=''){
 if(pairBusy||!home.info.host)return
 const api=(op,data,headers,signal)=>request(home,'home-access',{op,...data},'',headers,signal)
 const content=homeAccessView(connectionUI,{modal,close:$('close'),api,attachRemote,ticket,
  changed:pollSecurity,localName:home.info.device})
 dialog('远程访问',content)
 content.start()
 if(snapshot)notifyRequests()
}
$('remoteAccess').onclick=()=>remoteAccess()
function pair(preset){
 if(pairBusy)return
 let waiting=false
 const ui=joinForm(connectionUI,{folders:home.info.folders,localName:home.info.device,levels:rightsOptions,field,
  discover:discoverNearby,submit:nearby=>submitPair(false,nearby),modal})
 const {form,area,code,address,grants,msg}=ui
 const crossArea=home.info.host?crossBox(()=>submitPair(true)):null
 dialog('连接其他设备',area,form,...(crossArea?[crossArea]:[]))
 ui.start(preset)
 if(crossArea?.open)crossArea.scrollIntoView({block:'nearest'})
 async function submitPair(cross,nearby=null){
 if(waiting)return
 let target,credentials
 if(!cross&&!nearby){
 const choice=ui.selected()
 let supplied=code.value.trim(),directTarget=''
 if(supplied.includes('LPH1|')||address.value.includes('LPH1|')){
  const remote=supplied.includes('LPH1|')?supplied:address.value.trim()
  code.value=address.value=''
  return remoteAccess(remote)
 }
 if(supplied.startsWith('LP54|')){
  const box=$('crossBox'),input=$('crossInput')
  if(box)box.open=true
  if(input){input.value=supplied;code.value='';code.dispatchEvent(new Event('input'));input.focus()}
  return msg.textContent=input?'配对码已移至「跨网段配对」，请点「保存配对」。':'请在「跨网段配对」中管理已绑定的设备。'
 }
 if(supplied.startsWith('LP53|')){
  const ticket=directTicket(supplied)
  if(!ticket)return msg.textContent='直连码不完整，请重新复制'
  if(choice&&choice.fp!==ticket.fp)return msg.textContent='直连码与所选设备不符'
  directTarget='https://'+ticket.addr+'#'+ticket.fp;supplied=ticket.pin
 }
 credentials=credential(supplied)
 if(!supplied)return msg.textContent='请输入连接码'
 if(!directTarget&&ui.offline())return msg.textContent='所选电脑已离线，请重新选择或粘贴直连码。'
 if(!directTarget&&!choice&&!address.value.trim())return msg.textContent='请在上方选择电脑，或粘贴完整的直连码。'
 if(choice&&credentials['X-Pin']&&!choice.fp.startsWith(credentials['X-Pin'].slice(0,16)))return msg.textContent='连接码与设备不匹配，请确认选择了正确的设备'
 if(choice&&credentials['X-Secret']&&!confirm('请核对对方「连接信息」中的设备标识为 '+deviceMark(choice.fp)+'。一致才可继续发送自定义码。'))return
 target=directTarget||(choice?'https://'+choice.addr+'#'+choice.fp:address.value.trim())
 }
 const controller=new AbortController()
 const cancel=()=>{if(!modal.open||!form.isConnected)controller.abort()}
 modal.addEventListener('close',cancel)
 let unclaimed
 pairBusy=waiting=true;ui.setWaiting(true,nearby)
 if(crossArea)crossArea.hidden=true
 $('close').textContent='取消连接'
 $('close').scrollIntoView({block:'nearest'})
 try{
 const rights=nearby?{}:Object.fromEntries([...grants.querySelectorAll('select')].map(s=>[s.dataset.fid,s.value]))
 const {id,addr,grant}=nearby?await requestNearby(nearby,admin,ui.mark,controller.signal):cross?
  await request(home,'cross',{op:'connect',rights:JSON.stringify(rights)},'',{},controller.signal):
  await request(home,'pair',{addr:target,rights:JSON.stringify(rights)},'',credentials,controller.signal)
 unclaimed=id
 if(!modal.open||!form.isConnected)return
 const base='/peer/'+id
 const info=await request({base},'info',{},undefined,{},controller.signal)
 if(!info.ok)throw Error('对方已离线，请重新连接')
 if(!modal.open||!form.isConnected)return
 const existing=[...devices.values()].find(x=>x.addr===addr&&x.base!==base&&!x.info.reverse)
 if(existing){await dropDevice(existing);if(!existing.closed)return}
 if(!modal.open||!form.isConnected)return
 // A phone opens a return channel on the desktop. Polling may already
 // have created its device. Reuse it without disconnecting the live grant.
 const d=devices.get(base)||makeDevice(info,base,addr)
 d.grant=grant;unclaimed=null;remember();modal.close();showMain();selectDevice(d)
 const offered=Object.values(rights).some(v=>v!=='-')
 if(offered)toast(grant?'已连接，点设备旁的设置可修改共享权限':'对方未建立双向通道，本机目录未开放。请更新两端同桌。')
 else toast('已连接。本机文件夹未向对方开放。')
 }catch(err){
  if(nearby&&err.message.startsWith('对方也在连接')){
   if(modal.open&&form.isConnected)modal.close()
   pollSecurity()
  }else if(err.name!=='AbortError'){msg.textContent=err.message||'无法连接设备';if(cross)throw err}
 }finally{
  modal.removeEventListener('close',cancel)
  if(unclaimed)await request(home,'disconnect',{id:unclaimed},'').catch(()=>{})
  pairBusy=waiting=false;ui.setWaiting(false)
  if(crossArea)crossArea.hidden=false
  if(modal.open&&form.isConnected){
   $('close').textContent='关闭'
   msg.scrollIntoView({block:'nearest'})
  }
 }
 }
}
$('pair').onclick=pair;$('add').onclick=()=>addRoot()
function sidebar(){
 $('controls').hidden=$('pair').hidden=$('remoteAccess').hidden=!home.info.host
 $('space').textContent=home.info.host?'连接与共享':home.info.device
 $('roots').replaceChildren();$('device').replaceChildren()
 for(const d of devices.values()){
 const group=el('div','','group'),line=el('div','','line')
 const name=deviceName(d)
 const mark=d.info.nearbyLink&&name.match(/ · ([A-F0-9]{4})$/)?.[1]
 const pick=button(label(d),d.info.phone?'smartphone':'monitor',()=>selectDevice(d),name)
 if(mark){
  // Keep the distinguishing digits readable even with a long nickname.
  pick.querySelector('span').textContent=name.slice(0,-7)
  pick.append(el('small',mark,'identitySuffix'))
  pick.setAttribute('aria-label',name)
 }
 line.append(pick)
 if(d.grant)line.append(button('设置我共享给对方的目录','settings',()=>showSecurity('user',d.grant)))
 if(d.base)line.append(button('断开连接 · '+d.addr,'x',()=>dropDevice(d)))
 group.append(line)
 if(d.info.ok&&d.info.docs)$('device').add(new Option(label(d),d.base))
 for(const f of d.info.folders){
 const box=el('div','','line'),b=button(f.path||f.name,'folder',()=>selectDevice(d,f.id),f.name)
 if(current===d&&fid===f.id&&mode==='files')b.className='active'
 box.append(b);if(d.info.host)box.append(button('管理 '+f.name,'ellipsis',()=>manage(f)))
 group.append(box)
 }
 if(d===home&&d.info.host&&!d.info.folders.length)group.append(button('共享本机文件夹','folder-plus',()=>addRoot(),'共享文件夹'))
 $('roots').append(group)
 }
 const picker=$('device'),canEdit=!!(current?.info.ok&&current.info.docs)
 picker.hidden=!picker.options.length||(picker.options.length===1&&canEdit&&devices.size===1)
 if(canEdit)picker.value=current.base
 else if(!picker.hidden){
  // A file-only device has no matching workspace. Leave an explicit choice,
  // even when the only available workspace is the one on this computer.
  const prompt=new Option('选择协作设备','choose',false,true)
  prompt.disabled=true
  picker.add(prompt,0)
  picker.selectedIndex=0
 }
 $('finddoc').hidden=!canEdit
 $('new').disabled=$('note').disabled=!canEdit
 icons()
}
$('device').onchange=()=>{
 const device=devices.get($('device').value)
 if(!device?.info.ok||!device.info.docs)return
 selectDevice(device);openMode('note')
}
let gridControl=null
function detach(){
 gridControl?.destroy();gridControl=null
 binding?.destroy();binding=null;current?.aw.setLocalStateField('cursor',null);$('menu').hidden=true;editor=null
}
function selectDevice(d,id){
 detach();current=d;fid=id||d.info.folders[0]?.id||'';path='';mode='';$('search').value='';$('finddoc').value=''
 state(d);openMode(!fid&&d.info.docs&&!d.info.host?'note':'files')
}
function showMain(){
 landing?.stop();landing=null
 $('gate').hidden=true;document.querySelector('main').hidden=false
}
async function init(){
 const info=await request(null,'info')
 home=makeDevice(info)
 if(info.host){
 settingsButton.hidden=false;pollSecurity();setInterval(pollSecurity,1800)
 for(const [base,addr,grant] of rememberedPeers())try{
  const data=await request({base},'info',{},undefined,{},AbortSignal.timeout(6000))
  if(data.ok&&!data.remote&&!devices.has(base))makeDevice(data,base,addr).grant=grant
 }catch{}
 remember()
 }
 if(!info.ok&&devices.size===1){
 const entry=$('entry')
 if(info.host){
  restoreJobs()
  entry.replaceChildren($('start').content.cloneNode(true))
  entry.querySelector('.entryTools').append(
   button('本机文件加密与解密','lock-keyhole',()=>vault(),'文件加解密'),
   button('传输管理','arrow-down-up',()=>{jobsPane.hidden=false;paintJobs()},'传输管理'),
   button('蓝牙传输','bluetooth',bluetooth,'蓝牙传输')
  )
  icons(entry)
  $('setup').onclick=()=>showSecurity()
  $('homeAccess').onclick=()=>remoteAccess()
  $('create').onclick=()=>addRoot()
  $('join').onclick=()=>pair()
  const waiting=button('查看未处理的连接请求','users',null,'查看未处理的连接请求')
  waiting.id='waitingApproval';waiting.hidden=true
  $('create').before(waiting)
  if(snapshot)notifyRequests()
  updateIdentity();watchNotices()
  landing=landingNearby(connectionUI,{container:$('homeNearby'),discover:discoverNearby,connect:pair,more:()=>pair(),
   enabled:()=>home.info.visible&&!home.info.locked,visible:()=>!modal.open&&!panel.open&&!alertBox.open&&!home.picking})
 }else{
  entry.innerHTML='<h2>加入共享空间</h2><form><label for="pin">输入电脑上的连接码</label><input id="pin" maxlength="128" type="password" autocomplete="off" placeholder="连接码" required><button class="primary">连接</button><p role="alert"></p></form>'
  entry.querySelector('form').onsubmit=async e=>{
   e.preventDefault()
   const b=e.target.querySelector('button')
   b.disabled=true;b.textContent='等待主机审核…'
   try{
    await request(home,'login',{},'',{'X-Device':encodeURIComponent(navigator.platform+' 浏览器'),...credential($('pin').value)})
    location.reload()
   }catch(err){entry.querySelector('[role=alert]').textContent=err.message}
   finally{b.disabled=false;b.textContent='连接'}
  }
 }
 return
 }
 showMain();selectDevice([...devices.values()].find(d=>d.info.ok));restoreJobs()
}
function go(dir){
 if(dir===path)return refresh(true)
 path=dir
 document.querySelector('.workspace').scrollTop=0
 return browser.open(current,folder(),dir)
}
function refresh(force=false){return browser.refresh(force)}
function size(n){
 if(!Number.isFinite(n)||n<0)return '大小未知'
 let i=0
 while(n>=1024&&i<4){n/=1024;i++}
 return n.toFixed(i&&n<100?1:0)+' '+['B','KiB','MiB','GiB','TiB'][i]
}
function download(href,name){const a=el('a','');a.href=href;a.download=name;a.click()}
const view=previewer(managedDownload)
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true})
const maxSealed=128*1024*1024,magic=encoder.encode('LANPAD01')
async function fileKey(pass,salt){
 const raw=await crypto.subtle.importKey('raw',encoder.encode(pass.normalize('NFC')),'PBKDF2',false,['deriveKey'])
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
async function openFile(file,pass){
 if(file.size>maxSealed+4096)throw Error('文件超出工具大小上限')
 const bytes=new Uint8Array(await file.arrayBuffer())
 if(bytes.length<55||!magic.every((x,i)=>x===bytes[i]))throw Error('不是有效的同桌加密文件')
 const key=await fileKey(pass,bytes.slice(8,24))
 try{
 const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(24,36),additionalData:bytes.slice(0,36)},key,bytes.subarray(36))
 const len=new DataView(clear).getUint16(0)
 if(len<1||len>clear.byteLength-2)throw Error()
 const name=decoder.decode(new Uint8Array(clear,2,len)).replace(/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'_')
 return new globalThis.File([new Uint8Array(clear,2+len)],name,{type:'application/octet-stream'})
 }catch{throw Error('口令不正确或文件已经损坏，未导出任何内容')}
}
function storeLocal(file){
 const link=URL.createObjectURL(file)
 download(link,file.name);setTimeout(()=>URL.revokeObjectURL(link),60000)
}
// LANPAD02: encrypted fixed length metadata, then individually authenticated frames.
const CHUNK=8*1024*1024,HEAD=4148,MAX=128*1024**3
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')
const randomBytes=n=>crypto.getRandomValues(new Uint8Array(n))
const hash=async data=>hex(await crypto.subtle.digest('SHA-256',data))
const joinBytes=(...parts)=>{const a=new Uint8Array(parts.reduce((n,p)=>n+p.byteLength,0));let i=0;for(const p of parts){a.set(p instanceof Uint8Array?p:new Uint8Array(p),i);i+=p.byteLength}return a}
const encSize=n=>HEAD+n+Math.ceil(n/CHUNK)*28
const v2=encoder.encode('LANPAD02')
async function encodeHead(file,pass){
 const salt=randomBytes(16),iv=randomBytes(12),prefix=joinBytes(v2,salt,iv),key=await fileKey(pass,salt)
 const meta=new Uint8Array(4096)
 meta.set(encoder.encode(JSON.stringify([file.name,file.size])))
 const head=joinBytes(prefix,await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:prefix},key,meta))
 return {key,head}
}
async function decodeHead(head,pass){
 const key=await fileKey(pass,head.slice(8,24))
 try{
 if(head.length!==HEAD||!v2.every((n,i)=>n===head[i]))throw Error()
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:head.slice(24,36),additionalData:head.slice(0,36)},key,head.slice(36))
 const [name,total]=JSON.parse(decoder.decode(raw).replace(/\0+$/,''))
 if(typeof name!=='string'||!name||!Number.isSafeInteger(total)||total<0||total>MAX)throw Error()
 return {key,name:name.replace(/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'_'),total}
 }catch{throw Error('口令不正确或文件已经损坏，未导出任何内容')}
}
async function cryptFrame(t,n,bytes){
 const iv=t.kind==='encrypt'?randomBytes(12):bytes.slice(0,12)
 const index=new Uint8Array(4);new DataView(index.buffer).setUint32(0,n)
 const opt={name:'AES-GCM',iv,additionalData:joinBytes(t.head,index)}
 if(t.kind==='encrypt')return joinBytes(iv,await crypto.subtle.encrypt(opt,t.key,bytes))
 try{return new Uint8Array(await crypto.subtle.decrypt(opt,t.key,bytes.subarray(12)))}catch{throw Error('密文分块验证失败，已停止写入')}
}
const jobs=[],secrets=new Map(),autoScope=()=>current.base+'|'+fid
const jobsPane=el('section','','transferPanel'),jobList=el('div','','jobList')
jobsPane.hidden=true
const jobsBtn=button('传输管理','arrow-down-up',()=>{jobsPane.hidden=!jobsPane.hidden;paintJobs()},'传输管理')
jobsBtn.id='transfers';settingsButton.before(jobsBtn)
const jhead=el('div','','jobhead')
jhead.append(el('strong','传输管理'),button('清除已结束',null,()=>{
 for(let i=jobs.length-1;i>=0;i--)if(ended(jobs[i])){
  jobs[i].ui?.card.remove()
  jobs.splice(i,1)
 }
 paintJobs()
},'清除已结束'),button('收起','x',()=>jobsPane.hidden=true))
jobsPane.append(jhead,jobList);document.body.append(jobsPane)
const ended=t=>t.status==='已完成'||t.status==='已取消'||t.status==='未加入'
function eta(sec){
 if(!isFinite(sec)||sec<=0)return '—'
 const seconds=Math.ceil(sec),minutes=Math.ceil(sec/60)
 return seconds>=3600?Math.floor(minutes/60)+' 小时 '+minutes%60+' 分钟':seconds>=60?Math.floor(seconds/60)+' 分 '+seconds%60+' 秒':seconds+' 秒'
}
function jobCard(t){
 const card=el('div','','job'),line=el('div','','jobhead'),bar=el('progress','')
 const name=el('strong',t.label),status=el('span',''),detail=el('small','')
 const controls=el('div','','jobhead'),speed=el('small',''),error=el('p','','joberror')
 name.title=t.label;line.append(name,status)
 bar.max=1;bar.setAttribute('aria-label',t.label+' 传输进度')
 controls.append(speed);card.append(line,bar,detail,controls)
 return {card,status,bar,detail,controls,speed,error}
}
function paintJobs(){
 const count=jobs.filter(t=>!ended(t)).length
 const badge=jobsBtn.querySelector('span'),label='传输管理'+(count?' · '+count:'')
 if(badge.textContent!==label)badge.textContent=label
 if(jobsPane.hidden)return
 if(!jobs.length){jobList.replaceChildren(el('p','还没有传输任务','empty'));return}
 if(jobList.firstChild?.classList.contains('empty'))jobList.replaceChildren()
 const now=performance.now()
 let next=jobList.firstChild
 for(const t of jobs){
  const ui=(t.ui??=jobCard(t))
  // Jobs are prepended in batches. Keep existing controls mounted and focused.
  if(next!==ui.card)jobList.insertBefore(ui.card,next)
  else next=next.nextSibling
  const rate=t.status==='传输中'&&!t.finishing&&now-t.tick<5000?t.rate:0
  const status=t.finishing?'正在保存':t.status
  if(ui.state===status&&ui.busy===t.busy&&ui.done===t.done&&ui.rate===rate&&ui.message===t.error)continue
  if(ui.state!==status||ui.busy!==t.busy){
   ui.status.textContent=status
   ui.controls.replaceChildren(ui.speed)
   if(!ended(t)&&!t.finishing){
    if(t.status==='传输中'||t.status==='排队中')ui.controls.append(button('暂停',null,()=>pause(t),'暂停'))
    else if(!t.busy)ui.controls.append(button('继续',null,()=>resume(t),'继续'))
    ui.controls.append(button('取消传输',null,()=>cancel(t),'取消'))
   }
  }
  const ratio=t.status==='已完成'?1:t.done/Math.max(1,t.total)
  ui.bar.value=ratio
  ui.detail.textContent=t.action+' · '+(ratio*100).toFixed(1)+'% · '+size(t.done)+' / '+size(t.total)
  ui.speed.textContent=rate?size(rate)+'/s · 剩余 '+eta((t.total-t.done)/rate):t.location||'速度 — · 剩余 —'
  if(t.error){ui.error.textContent=t.error;ui.card.append(ui.error)}
  else ui.error.remove()
  Object.assign(ui,{state:status,busy:t.busy,done:t.done,rate,message:t.error})
 }
}
let redraw=0
function repaint(){if(!redraw)redraw=setTimeout(()=>{redraw=0;paintJobs()},280)}
setInterval(()=>{if(!jobsPane.hidden&&jobs.some(t=>t.busy))repaint()},1200)
// The receiver owns the byte offset. Coalesce cosmetic progress changes,
// but persist a new task, its first source validator and a pause immediately.
let progressTimer=0,storageWarning=false
function saveProgress(){
 if(!progressTimer)progressTimer=setTimeout(checkpoint,1000)
}
window.addEventListener('pagehide',()=>{if(progressTimer)checkpoint()})
function checkpoint(){
 clearTimeout(progressTimer);progressTimer=0
 const saved=jobs.filter(t=>!ended(t)&&t.sink&&!t.browser&&!t.d?.info.remote).map(t=>{
 const {id,base,fid,dir,source,kind,name,label,total,wire,action,done,remote,sample,etag,started}=t
 const header=t.head?(t.header??=btoa(String.fromCharCode(...t.head))):''
 return {id,base,fid,dir,source,kind,name,label,total,wire,action,done,remote,sample,etag,started,header}
 })
 try{sessionStorage.setItem('lanJobs',JSON.stringify(saved));storageWarning=false}
 catch{
  if(!storageWarning)toast('无法保存传输记录。请保持页面打开，刷新后可能无法恢复。')
  storageWarning=true
 }
}
function hasTransferAccess(t){
 if(t.source==='save'&&!t.remote)return true
 if(!t.d||t.d.closed||devices.get(t.base)!==t.d)return false
 if(t.remote){
  if(typeof t.remote.download!=='string'||!t.remote.download.startsWith(t.base+'/download?'))return false
  if(new URL(t.remote.download,location.href).searchParams.get('fid')!==t.fid)return false
 }
 return t.d.info.folders.some(f=>f.id===t.fid&&(t.source!=='upload'||f.write))
}
function restoreJobs(){
 let items
 try{items=JSON.parse(sessionStorage.lanJobs||'[]')}
 catch{return toast('上次的传输记录无法读取，请检查未完成的文件。')}
 if(!Array.isArray(items))return
 for(const item of items){
  if(!item||!['save','upload'].includes(item.source)||!['plain','encrypt','decrypt'].includes(item.kind))continue
  // Read only the fields written by checkpoint(). Ignore stale runtime state.
  const {id,base,fid,dir,source,kind,name,label,total,wire,action,done,remote,sample,etag,started,header}=item
  const d=devices.get(base)
  if(!d||typeof id!=='string'||!/^[0-9a-f]{48}$/.test(id)||!Number.isSafeInteger(total)||total<0||total>MAX)continue
  if(!Number.isSafeInteger(done)||done<0||done>total||wire!==(kind==='encrypt'?encSize(total):total)||wire>MAX)continue
  if(remote&&(source!=='save'||remote.size!==(kind==='decrypt'?encSize(total):total)))continue
  if(!remote&&typeof sample!=='string')continue
  const t={id,base,fid,dir,source,kind,name,label,total,wire,action,done,remote,sample,etag,started,header,
   d,sink:true,status:'已暂停',restored:true}
  if(!hasTransferAccess(t))continue
  try{t.head=header?Uint8Array.from(atob(header),x=>x.charCodeAt(0)):null}catch{continue}
  if(kind==='plain'?t.head:t.head?.length!==HEAD)continue
  jobs.push(t)
 }
 if(jobs.length){jobsPane.hidden=false;paintJobs()}
}
async function sampleFile(f){
 const span=131072
 return hash(joinBytes(encoder.encode(JSON.stringify([f.name,f.size,f.lastModified])),await f.slice(0,span).arrayBuffer(),await f.slice(-span).arrayBuffer()))
}
function pause(t){
 if(t.finishing||ended(t))return
 clearTimeout(t.retryTimer);t.status='已暂停';t.ctrl?.abort()
 if(t.sink)checkpoint()
 paintJobs()
}
function cancel(t){
 if(ended(t)||t.finishing)return
 clearTimeout(t.retryTimer);t.status='已取消';t.error='';t.ctrl?.abort()
 if(t.sink&&(t.started||t.ctrl||t.restored))stage(t,'cancel').catch(()=>{t.error='未能确认对端清理，断点将在失效后清理';paintJobs()})
 t.writer?.abort().catch(()=>{});release(t)
 if(t.sink)checkpoint()
 paintJobs()
}
function release(t){t.key=null;t.file=null;t.parts=null;t.writer=null;t.head=null;t.header=null}
function wake(t){
 if(t.busy||ended(t))return
 clearTimeout(t.retryTimer)
 if(!hasTransferAccess(t))return cancel(t)
 t.status='排队中';t.error='';t.retries=0;paintJobs();pump()
}
function resume(t){
 if(t.busy||ended(t))return
 if(!t.restored||t.remote&&!t.head){t.restored=false;return wake(t)}
 const box=el('div','','lockform'),pick=el('input',''),pass=secretInput('原文件口令','resumePass'),msg=el('p','','feedback')
 pick.type='file';pick.id='resumeFile'
 if(!t.remote)box.append(el('p','重新选择原文件，程序会核对文件信息。'),pick)
 if(t.head)box.append(pass)
 const proceed=primary('继续传输',async()=>{
 proceed.disabled=true
 try{
 const file=pick.files[0]
 if(!t.remote){
 if(!file||await sampleFile(file)!==t.sample)throw Error('文件信息不匹配，请选择原文件')
 }
 const key=t.head?(await decodeHead(t.head,pass.value)).key:null
 if(!modal.open||!box.isConnected||ended(t)||t.busy||!t.restored)return
 t.file=file;t.key=key
 t.restored=false;modal.close();wake(t)
 }catch(e){msg.textContent=e.message}finally{proceed.disabled=false}
 })
 box.append(msg,proceed)
 dialog('恢复传输',box)
}
function stageURL(t,op){
 const args={op}
 if(op==='start'||op==='status')Object.assign(args,{name:t.name,total:t.wire})
 if(op==='append')args.offset=t.offset
 if(t.source==='upload')Object.assign(args,{path:t.dir,fid:t.fid})
 return url(t.source==='upload'?t.d:home,t.source==='upload'?'chunks':'sink',args)
}
async function stage(t,op,data){
 const headers={'X-LanPad':'1','X-Transfer':t.id}
 if(t.source!=='upload'||!t.d.base)headers['X-Admin']=admin
 if(data)headers['X-Digest']=await hash(data)
 const res=await fetch(stageURL(t,op),{method:'POST',body:data||'',headers,signal:op==='cancel'?undefined:t.ctrl.signal})
 let v
 try{v=await res.json()}catch{throw Error('传输响应中断，请稍后重试')}
 if(!res.ok)throw Object.assign(Error(v),{retryable:res.status>=500||/尚在写入|接收中断/.test(v)})
 if(op!=='cancel'&&(!Number.isSafeInteger(v?.offset)||v.offset<0||v.offset>t.wire||
  (op==='finish'||v.done)&&(v.done!==true||v.offset!==t.wire)))throw Error('传输进度未确认，请稍后继续')
 return v
}
async function readRange(t,start,end){
 if(!t.remote){
 const block=new Uint8Array(await t.file.slice(start,end).arrayBuffer())
 if(block.byteLength!==end-start)throw Error('源文件读取不完整，请检查原文件')
 return block
 }
 const headers={Range:'bytes='+start+'-'+(end-1)}
 if(t.etag)headers['If-Match']=t.etag
 const res=await fetch(t.remote.download,{headers,signal:t.ctrl?.signal})
 const tag=res.headers.get('etag')
 if(res.status!==206||res.headers.get('content-range')!=='bytes '+start+'-'+(end-1)+'/'+t.remote.size||!tag||t.etag&&tag!==t.etag){
  res.body?.cancel().catch(()=>{})
  if(res.status===401||res.status===403)throw Error('没有下载权限，请核对授权')
  if([206,400,404,412,416].includes(res.status))throw Error('源文件已变更或不可用，请取消并重新下载')
  throw Error('读取中断，请确认权限和文件状态')
 }
 const first=!t.etag
 t.etag=tag
 // Store the source validator BEFORE appending any remote bytes. If the
 // response is lost, a reload must not splice a new version onto that prefix.
 if(first&&t.sink)checkpoint()
 const data=new Uint8Array(await res.arrayBuffer())
 if(data.length!==end-start)throw Error('分块不完整')
 return data
}
function assertActive(t){if(t.status!=='传输中'||t.ctrl.signal.aborted)throw Error('已停止')}
async function emitBlock(t,block){
 assertActive(t)
 if(t.sink){const v=await stage(t,'append',block);if(v.offset!==t.offset+block.length)throw Error('分块位置异常')}
 else if(t.writer)await t.writer.write(block)
 else t.parts.push(block)
 t.offset+=block.length
}
async function runJob(t){
 t.ctrl=new AbortController();t.tick=performance.now();t.rate=0
 if(t.remote?.size===0){
  // No byte range will be fetched, so verify the file still exists and is empty.
  const res=await fetch(t.remote.download,{method:'HEAD',signal:t.ctrl.signal,cache:'no-store'})
  if(res.status!==200||res.headers.get('content-length')!=='0'||!res.headers.get('etag'))throw Error('源文件已变更或无法访问，请刷新目录')
 }
 if(t.sink){
 const v=await stage(t,t.started?'status':'start')
 assertActive(t)
 if(v.done){t.location=t.source==='upload'?'已保存到共享目录':'下载/LanPad/'+v.name;return}
 t.started=true;t.offset=v.offset
 if(t.remote&&t.offset&&!t.etag)throw Error('缺少源文件版本，请取消并重新下载')
 }
 const encrypt=t.kind==='encrypt',decrypt=t.kind==='decrypt'
 if(encrypt&&t.offset===0)await emitBlock(t,t.head)
 let n=encrypt?Math.ceil((t.offset-HEAD)/(CHUNK+28)):Math.ceil(t.offset/CHUNK)
 t.done=Math.min(t.total,n*CHUNK)
 if((encrypt?HEAD+t.done+n*28:t.done)!==t.offset)throw Error('断点与文件不匹配')
 if(t.sink)saveProgress()
 while(t.done<t.total){
 assertActive(t)
 const bytes=Math.min(t.total-t.done,CHUNK)
 const begin=decrypt?HEAD+n*(CHUNK+28):t.done
 let data=await readRange(t,begin,begin+bytes+(decrypt?28:0))
 assertActive(t)
 if(t.head)data=await cryptFrame(t,n,data)
 await emitBlock(t,data)
 const now=performance.now(),rate=bytes*1000/Math.max(1,now-t.tick)
 t.rate=t.rate?t.rate*.7+rate*.3:rate;t.tick=now
 n++;t.done+=bytes;t.retries=0
 if(t.sink)saveProgress()
 repaint()
 }
 assertActive(t)
 t.finishing=true;repaint()
 if(t.sink){
 const v=await stage(t,'finish')
 t.location=t.source==='upload'?'已保存到共享目录':'下载/LanPad/'+v.name
 }else if(t.writer){await t.writer.close();t.location='已保存到指定位置'}
 else{storeLocal(new globalThis.File(t.parts,t.name,{type:'application/octet-stream'}));t.location='已交给浏览器保存'}
}
function pump(){
 let slots=2-jobs.filter(t=>t.busy).length
 for(let i=jobs.length-1;i>=0&&slots>0;i--){
 const t=jobs[i]
 if(t.status!=='排队中'||t.busy)continue
 slots--;t.busy=true;t.status='传输中';t.error=''
 runJob(t).then(()=>{
 if(t.status!=='传输中')return
 t.status='已完成';t.done=t.total;release(t)
 if(t.source==='upload'&&current===t.d&&mode==='files'&&t.fid===fid&&t.dir===path)refresh(true)
 toast(t.location)
 }).catch(e=>{
 if(ended(t)||t.status==='已暂停')return
 const reason=e.message||'网络中断'
 const transient=e.retryable??/fetch|网络|中断|尚在写入|连接|load failed|networkerror/i.test(reason)
 t.error=/failed to fetch|load failed|networkerror/i.test(reason)?'传输中断，请检查设备连接。':reason
 if((t.retries||0)<3&&transient){
 t.retries=(t.retries||0)+1;t.status='等待重连'
 t.retryTimer=setTimeout(()=>{if(t.status==='等待重连'){t.status='排队中';pump()}},1500*t.retries)
 }else{t.status='已暂停';jobsPane.hidden=false}
 }).finally(()=>{
  t.busy=false;t.finishing=false
  if(t.sink)checkpoint()
  paintJobs();pump()
 })
 }
 repaint()
}
async function queueTransfer(options){
 preparingTransfers++
 try{return await prepareTransfer(options)}
 finally{preparingTransfers--}
}
async function prepareTransfer({d=current,folderId=fid,directory=path,file,remote,pass,save=false,handle=null}){
 // A local conversion belongs to this machine even when a peer is selected.
 if(save&&!remote){d=home;folderId='';directory=''}
 const source=save?'save':'upload',id=hex(randomBytes(24)),label=remote?.name||file.name
 const t={id,d,base:d?.base||'',fid:folderId,dir:directory,file,remote,source,label,status:'排队中',offset:0,total:remote?.size??file.size,name:label,kind:'plain',done:0,parts:[]}
 if(!hasTransferAccess(t))throw Error('共享目录或权限已变化，请刷新后重试')
 if(t.total>MAX)throw Error('单文件最大 128 GiB')
 if(pass&&save&&label.toLowerCase().endsWith('.lpad')){
 const first=await readRange(t,0,Math.min(HEAD,t.total))
 if(magic.every((x,i)=>first[i]===x)){
 if(t.total>maxSealed+4096)throw Error('旧版密文超出上限')
 const blob=remote?new Blob([await readRange(t,0,t.total)]):file
 const opened=await openFile(blob,pass)
 if(!hasTransferAccess(t))throw Error('共享目录或权限已变化，请刷新后重试')
 storeLocal(opened);return
 }
 const {key,name,total}=await decodeHead(first,pass)
 if(encSize(total)!==t.total)throw Error('密文长度不完整')
 Object.assign(t,{head:first,key,name,total,kind:'decrypt',label:name})
 }else if(pass){
 Object.assign(t,await encodeHead(file,pass),{name:hex(randomBytes(12))+'.lpad',kind:'encrypt'})
 }
 t.wire=t.kind==='encrypt'?encSize(t.total):t.total
 t.action=(save?remote?'下载':'本机处理':'上传')+(t.head?t.kind==='encrypt'?' · 加密':' · 解密':'')
 t.sink=!save||t.wire>32*1024*1024&&home.info.host
 if(t.wire>MAX)throw Error('加密后的文件超过 128 GiB 上限')
 if(save&&!t.sink&&t.wire>32*1024*1024){
 if(!window.showSaveFilePicker)throw Error('大文件请使用同桌 App 或支持文件写入的 Chrome / Edge')
 const target=handle||await window.showSaveFilePicker({suggestedName:t.name})
 t.writer=await target.createWritable();t.browser=true
 }
 if(file&&t.sink)t.sample=await sampleFile(file)
 if(!hasTransferAccess(t)){
  await t.writer?.abort().catch(()=>{})
  throw Error('共享目录或权限已变化，请刷新后重试')
 }
 jobs.unshift(t)
 if(t.sink)checkpoint()
 paintJobs();pump()
 if(t.total>CHUNK)toast('任务已加入传输管理')
}
function managedDownload(obj){
 if(obj.size===undefined)return download(obj.download,obj.name)
 queueTransfer({remote:obj,save:true}).catch(e=>toast(e.message))
}
function autoDialog(files){
 const scope=autoScope(),d=current,folderId=fid,directory=path
 const pass=secretInput('文件口令，至少 12 个字符','autoPass'),again=secretInput('再次输入','autoConfirm'),hint=el('p','','feedback')
 dialog('共享目录自动加密',el('p','只影响本页向「'+folder().name+'」新增的上传。普通上传和拖放都会加密，点密文名称自动解密下载。已存在文件和其他设备不变。'),pass,again,hint,primary('开启自动加密',async()=>{
 if(pass.value!==again.value||[...pass.value].length<12)return hint.textContent='请两次输入相同的长口令'
 secrets.set(scope,pass.value);sessionStorage.setItem('locked.'+scope,'1');modal.close();fileButtons()
 if(files)await enqueueFiles(files,d,folderId,directory,pass.value)
 }))
}
$('autoCrypt').onclick=()=>{
 if(secrets.has(autoScope())){secrets.delete(autoScope());sessionStorage.removeItem('locked.'+autoScope());fileButtons();toast('已忘记本页的目录口令')}
 else if(sessionStorage.getItem('locked.'+autoScope())&&confirm('关闭此目录的自动加密？点“取消”可重新输入口令。')){
 sessionStorage.removeItem('locked.'+autoScope());fileButtons()
 }else autoDialog()
}
async function enqueueFiles(files,d,folderId,directory,pass){
 let failed=0,first=''
 for(const file of files){
  try{await queueTransfer({file,d,folderId,directory,pass:/\.lpad$/i.test(file.name)?null:pass})}
  catch(e){
   const error=e.message||'请检查原文件'
   // An unrelated success can overwrite the toast. Keep each failure visible
   // in the panel without retaining its source or counting it as pending.
   jobs.unshift({label:file.name,action:'上传',status:'未加入',done:0,total:file.size,error})
   failed++
   if(!first)first=file.name+' · '+error
  }
 }
 if(failed){
  jobsPane.hidden=false;paintJobs()
  toast(failed+' 个文件未加入传输。'+first)
 }
}

function forgetDevice(d){
 for(const t of jobs)if(t.d===d&&!ended(t))cancel(t)
 for(const k of secrets.keys())if(k.startsWith(d.base+'|'))secrets.delete(k)
}
function bluetooth(){
 const hint=el('p','请先在系统设置中配对。发送时选已保存的 .lpad 文件，接收方保存后再打开同桌解密。')
 const open=primary('打开系统蓝牙传输工具',async()=>{
 try{await request(home,'bluetooth',{},'');hint.textContent='请在系统窗口内选择文件或接收操作。'}catch{hint.textContent='无法启动系统工具，请检查蓝牙支持和系统设置。'}
 })
 dialog('蓝牙文件传输',hint,el('p','Mac 可使用“蓝牙文件交换”，接收时在系统设置的共享中查看“蓝牙共享”。Windows 请先在接收端选择“接收文件”。'),el('p','系统蓝牙传输独立于同桌的设备审批和目录权限。建议只发送加密副本，并通过另一渠道告知口令。'),open,button('加解密','lock-keyhole',()=>vault(),'本机文件加解密'))
}
function vault(remote=null){
 const d=current,id=fid,dir=path,writable=browser.writable()&&mode==='files'
 const pick=el('input',''),pass=secretInput('独立文件口令（至少 12 个字符）','fileKey'),again=secretInput('再次输入文件口令','fileConfirm')
 const msg=el('p','','feedback'),hint=el('p',''),form=el('div','','lockform')
 const actions=el('div','')
 pick.type='file';pick.id='cryptFile'
 function render(){
 const decrypt=!!remote||/\.lpad$/i.test(pick.files[0]?.name||'')
 again.hidden=decrypt;msg.textContent=''
 hint.textContent=decrypt?'解密只在本机进行。保存的明文文件不再受口令保护。':'文件名与内容分块加密。App 大文件保存在下载目录的 LanPad 文件夹。请另行告知接收方口令，忘记后无法找回。'
 async function perform(upload){
 const local=pick.files[0],password=pass.value
 if(!remote&&!local)return msg.textContent='请先选择文件'
 if(!crypto.subtle)return msg.textContent='请在本机同桌应用中使用加密工具'
 if(!decrypt&&([...password].length<12||password!==again.value))return msg.textContent='请输入两次相同的口令，至少 12 个字符'
 if(!password)return msg.textContent='请输入文件口令'
 const controls=form.querySelectorAll('button,input')
 for(const c of controls)c.disabled=true
 msg.textContent=decrypt?'正在验证并解密…':'正在本机加密…'
 try{
 await queueTransfer({d,folderId:id,directory:dir,file:local,remote,pass:password,save:!upload})
 pass.value=again.value=''
 if(form.isConnected)modal.close()
 if(!document.querySelector('main').hidden)repaint();else {jobsPane.hidden=false;paintJobs()}
 }catch(e){msg.textContent=e.message}finally{for(const c of controls)c.disabled=false}
 }
 actions.replaceChildren()
 if(writable&&!decrypt)actions.append(primary('加密后上传',()=>perform(true)))
 actions.append(button('保存到本机','download',()=>perform(false),decrypt?'解密并保存到本机':'加密并保存到本机'))
 icons()
 }
 if(remote)form.append(el('strong',remote.name))
 else form.append(pick)
 form.append(hint,pass,again,msg,actions,el('p','蓝牙发送可先保存 .lpad，再用系统蓝牙传送。收到后在本工具中选择该文件解密。'))
 pick.onchange=render
 if(home?.info.host)form.append(button('蓝牙传输','bluetooth',bluetooth,'蓝牙传输'))
 dialog(remote?'解密下载':'文件加密与解密',form);render()
}
$('vault').onclick=()=>vault()

const browser=fileBrowser({
 el,button,icon,url,size,request,preview:view,download:managedDownload,navigate:go,toast,shareWith,
 unlock(obj){
  const pass=secrets.get(autoScope())
  if(!pass)return vault(obj)
  const d=current
  queueTransfer({remote:obj,save:true,pass}).catch(()=>{if(d===current)vault(obj)})
 }
})
$('upload').onclick=$('drop').onclick=()=>$('pick').click()
$('pick').onchange=e=>{upload([...e.target.files]);e.target.value=''}
async function upload(files){
 if(!browser.writable())return toast("请等待目录读取完成，或检查写入权限")
 const pass=secrets.get(autoScope())
 if(!pass&&sessionStorage.getItem('locked.'+autoScope()))return autoDialog(files)
 return enqueueFiles(files,current,fid,path,pass)
}
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')}
$('drop').ondragleave=()=>$('drop').classList.remove('over')
$('drop').ondrop=e=>{e.preventDefault();$('drop').ondragleave();upload([...e.dataTransfer.files])}
function pollFiles(){
 if(current?.ready&&mode==='files'&&!document.hidden)void refresh()
}
setInterval(pollFiles,5000)
document.addEventListener('visibilitychange',pollFiles)
function asset(d,v){
 const q={id:v.id,name:v.name}
 return {name:v.name,src:url(d,'asset',{...q,preview:1}),download:url(d,'asset',q)}
}
class Attachment extends Quill.import('blots/embed'){
 static blotName='attachment'
 static tagName='SPAN'
 static className='attachment'
 static create(v){
 const node=super.create(),item=asset(current,v),type=kind(v.name)
 node.dataset.value=JSON.stringify(v)
 if(type==='img'){const img=el('img','');img.alt=v.name;img.src=item.src;img.loading='lazy';node.append(img)}
 else node.append(el('span',(type==='video'||type==='audio'?'▶  ':'📎  ')+v.name+(type?'   查看':'   ↓')))
 node.title=v.name;node.onclick=e=>{e.preventDefault();type?view([item],0):download(item.download,v.name)}
 return node
 }
 static value(node){return JSON.parse(node.dataset.value)}
}
Quill.register(Attachment)
const isDoc=()=>mode!=='files'&&mode!=='note'&&!!mode
function pinKey(id){return 'pin.'+current.info.room+id}
function pinned(id){return Number(localStorage.getItem(pinKey(id))||0)}
function renderDocs(){
 const list=document.createDocumentFragment(),query=$('finddoc').value.toLowerCase()
 const entries=Array.from(current.titles,([id,title])=>({id,title,pin:pinned(id)}))
 entries.sort((a,b)=>b.pin-a.pin||b.id.localeCompare(a.id))
 for(const {id,title,pin} of entries){
 if(!/^(?:first|d[0-9]+-[0-9]+)$/.test(id))continue
 const name=String(title||'未命名文档')
 if(!name.toLowerCase().includes(query))continue
 const btn=button(name,pin?'pin':'file-text',()=>openMode(id),name)
 if(mode===id)btn.className='active'
 list.append(btn)
 }
 if(query&&!list.childElementCount)list.append(el('p','没有匹配的文档','docEmpty'))
 $('docs').replaceChildren(list)
 if(isDoc()){
 const name=String(current.titles.get(mode)||'')
 if(document.activeElement!==$('title'))$('title').value=name
 $('crumb').textContent=deviceName(current)+'   /   协作文档   /   '+(name||'未命名文档')
 $('pinDoc').classList.toggle('active',!!pinned(mode));$('pinDoc').title=pinned(mode)?'取消置顶':'置顶'
 $('pinDoc').setAttribute('aria-label',$('pinDoc').title)
 }
 icons()
}
function byline(){
 if(!isDoc())return
 const stats=current.stats.get(mode),user=String(stats?.author||current.info.device||'设备')
 $('byline').replaceChildren(el('span',user.slice(0,1)),el('small',user),el('small',stats?new Date(stats.time).toLocaleString('zh-CN',{hour12:false})+' 修改':'共享文档'))
}
function stamp(){if(isDoc())current.stats.set(mode,{author:current.stats.get(mode)?.author||current.aw.getLocalState().user.name,time:Date.now()})}
$('pinDoc').onclick=()=>{localStorage.setItem(pinKey(mode),pinned(mode)?0:Date.now());renderDocs()}
$('finddoc').oninput=renderDocs
$('title').oninput=()=>{if(isDoc()&&!readonly)current.doc.transact(()=>{current.titles.set(mode,$('title').value);stamp()})}
$('title').onblur=()=>{if(isDoc())$('title').value=current.titles.get(mode)||''}
$('title').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();editor.setSelection(0)}}
$('new').onclick=()=>{if(!current.ready)return toast('请等待连接');const id='d'+Date.now()+'-'+current.doc.clientID;$('finddoc').value='';current.titles.set(id,'');openMode(id);stamp();$('title').focus()}
$('note').onclick=()=>openMode('note')
function openMode(id){
 if(mode===id||id!=='files'&&!current.info.docs)return
 detach();mode=id;readonly=false
 const files=id==='files',note=id==='note'
 $('note').classList.toggle('active',note);$('browser').hidden=!files;$('writing').hidden=files
 $('crumb').textContent=deviceName(current)+'  /  '+(files?folder()?.name||'共享空间':'实时文本')
 sidebar();renderDocs();document.querySelector('.workspace').scrollTop=0
 if(files){
 fileButtons();return browser.open(current,folder(),path)
 }
 browser.close()
 $('title').value=note?'实时文本':current.titles.get(mode)||''
 $('byline').hidden=$('pinDoc').hidden=$('insert').hidden=note;byline()
 $('sheet').replaceChildren(el('div',''))
 editor=new Quill($('sheet').firstChild,{theme:'snow',placeholder:note?'在这里输入，另一台设备会实时看到…':'输入 “/” 快速插入内容',formats:note?[]:['header','bold','italic','underline','strike','color','background','list','blockquote','align','code','code-block','link','indent','script','attachment',...blockFormats],modules:{cursors:true,history:{userOnly:true},toolbar:note?false:[[{header:[1,2,3,4,5,6,false]}],['bold','italic','underline','strike'],[{color:[]},{background:[]}],[{list:'ordered'},{list:'bullet'},{list:'check'}],['blockquote','code','code-block','link'],[{align:[]},{indent:'-1'},{indent:'+1'}],['clean']]}})
 binding=new QuillBinding(current.doc.getText(id),editor,current.aw);editor.history.clear()
 const ed=editor
 ed._lpId=id
 $('blocktools').hidden=note
 if(!note)gridControl=mountTables(ed,current.doc,stamp)
 ed.on('text-change',(delta,old,source)=>{
 if(ed!==editor)return
 words()
 if(source==='user'&&!note){
 stamp()
 if(delta.ops.some(o=>o.insert==='/'))setTimeout(()=>{if(editor===ed&&ed.getText((ed.getSelection()?.index||0)-1,1)==='/')menu(true)},0)
 else $('menu').hidden=true
 }
 })
 ed.on('selection-change',r=>{if(ed===editor&&r)position(r.index)})
 if(!note){
 const track=()=>{if(editor===ed){const r=ed.getSelection();if(r)position(r.index)}}
 ed.root.addEventListener('load',track,true)
 ed.root.addEventListener('paste',e=>{if(e.clipboardData.files.length){e.preventDefault();e.stopImmediatePropagation();insertFiles([...e.clipboardData.files])}},true)
 ed.root.addEventListener('dragover',e=>e.preventDefault())
 ed.root.addEventListener('drop',e=>{if(e.dataTransfer.files.length){e.preventDefault();e.stopImmediatePropagation();insertFiles([...e.dataTransfer.files])}},true)
 }
 $('filter').value='';templates();reading();position(0)
}
function reading(){
 editor.enable(!readonly);gridControl?.refresh();$('tableTool').hidden=$('calloutTool').hidden=readonly;$('title').readOnly=readonly||!isDoc()
 $('read').textContent=readonly?'恢复编辑':'切换阅读'
 $('read').title='仅切换本机编辑状态，不改变对方的权限'
 $('read').setAttribute('aria-pressed',String(readonly))
 $('insert').hidden=readonly||!isDoc()
 $('writing').classList.toggle('readonly',readonly);$('menu').hidden=true;words()
}
$('read').onclick=()=>{readonly=!readonly;reading()}
function words(){
 $('words').textContent='正文 '+(editor.getLength()-1)+' 字符（嵌入块各计 1） · 自动保存至 '+deviceName(current)
 $('templates').hidden=!isDoc()||readonly||editor.getLength()>1
}
function position(index){
 const r=editor.getBounds(index)
 if(!r)return
 const y=r.top+editor.container.offsetTop
 $('insert').style.top=y+'px';$('menu').style.top=(y+30)+'px'
}
let at=0,slash=false,selected=0,uploadAnchor
const commands=[
 ['表格','table-2',()=>gridControl?.picker(at)],
 ['高亮块','lightbulb',()=>editor.formatLine(at,1,'callout',editor.getFormat(at).callout?false:'mint','user')],
 ['分割线','minus',()=>{editor.insertEmbed(at,'divider',true,'user');editor.setSelection(Math.min(editor.getLength()-1,at+1),0)}],
 ['一级标题','heading-1',()=>editor.formatLine(at,1,'header',1,'user')],
 ['二级标题','heading-2',()=>editor.formatLine(at,1,'header',2,'user')],
 ['三级标题','heading-3',()=>editor.formatLine(at,1,'header',3,'user')],
 ['有序列表','list-ordered',()=>editor.formatLine(at,1,'list','ordered','user')],
 ['待办清单','square-check',()=>editor.formatLine(at,1,'list','unchecked','user')],
 ['无序列表','list',()=>editor.formatLine(at,1,'list','bullet','user')],
 ['引用','quote',()=>editor.formatLine(at,1,'blockquote',true,'user')],
 ['代码块','code',()=>editor.formatLine(at,1,'code-block',true,'user')],
 ['日期','calendar',()=>editor.insertText(at,new Date().toLocaleDateString('zh-CN'),'user')],
 ['图片或视频','image',()=>choose('image/*,video/*')],
 ['文件附件','paperclip',()=>choose('')],
 ['共享目录中的文件','folder',()=>browseShared(current,editor,anchor())],
 ['链接','link',async()=>{const ed=editor,idx=at,v=await nameDialog('链接地址','https://');if(ed===editor&&v&&/^https?:\/\//i.test(v))ed.insertText(idx,v,{link:v},'user')}]
]
function cursor(){return editor.getSelection()?.index??editor.selection?.savedRange?.index??Math.max(0,editor.getLength()-1)}
for(const id of ['tableTool','calloutTool'])$(id).onmousedown=e=>e.preventDefault()
$('tableTool').onclick=()=>{if(!readonly&&isDoc())gridControl.picker(cursor())}
$('calloutTool').onclick=()=>{
 if(readonly||!isDoc())return
 const i=cursor();editor.formatLine(i,1,'callout',editor.getFormat(i).callout?false:'mint','user')
 editor.setSelection(i,0)
}
$('outline').onclick=()=>{
 if(!isDoc())return
 const entries=el('div','','doc-outline')
 for(const node of editor.root.querySelectorAll('h1,h2,h3,h4,h5,h6')){
  const text=node.textContent.trim()||'未命名小节'
  const item=button(text,null,()=>{modal.close();node.scrollIntoView({block:'center',behavior:'smooth'})},text)
  item.style.paddingLeft=(12+(Number(node.tagName.slice(1))-1)*16)+'px'
  entries.append(item)
 }
 if(!entries.children.length)entries.append(el('p','把段落设为标题后，就能从这里跳转到对应章节。'))
 dialog('文档目录',entries)
}
function runCommand(i){
 $('menu').hidden=true
 if(slash&&editor.getText(at,1)==='/')editor.deleteText(at,1,'user')
 editor.setSelection(at,0);commands[i][2]()
}
function menu(typed){
 const m=$('menu');slash=typed;selected=0
 at=Math.max(0,(editor.getSelection(true)?.index||0)-(typed?1:0));position(at)
 m.replaceChildren(...commands.map(([name,icon],i)=>button(name,icon,()=>runCommand(i),name)))
 m.firstChild.className='active';m.hidden=false;icons();m.scrollIntoView({block:'nearest'})
}
$('insert').onmousedown=e=>e.preventDefault()
$('insert').onclick=()=>$('menu').hidden?menu(false):$('menu').hidden=true
document.addEventListener('mousedown',e=>{if(!e.target.closest('#menu,#insert'))$('menu').hidden=true})
document.addEventListener('keydown',e=>{
 if($('menu').hidden||e.isComposing)return
 if(e.key==='Escape')return $('menu').hidden=true
 if(!['Enter','ArrowUp','ArrowDown'].includes(e.key))return
 e.preventDefault();e.stopImmediatePropagation()
 if(e.key==='Enter')return runCommand(selected)
 selected=(selected+(e.key==='ArrowDown'?1:-1)+commands.length)%commands.length
 for(const [i,b] of [...$('menu').children].entries())b.classList.toggle('active',i===selected)
 $('menu').children[selected].scrollIntoView({block:'nearest'})
},true)
function choose(accept){uploadAnchor=anchor();$('attachment').accept=accept;$('attachment').click()}
function anchor(){return Y.createRelativePositionFromTypeIndex(current.doc.getText(mode),editor.getSelection()?.index??editor.getLength()-1)}
$('attachment').onchange=e=>{insertFiles([...e.target.files],uploadAnchor);e.target.value=''}
async function browseShared(d,ed,point,root,dir=''){
 const list=el('div','','pickShared')
 const again=(f,path)=>browseShared(d,ed,point,f,path)
 dialog('插入共享文件',el('p','从 '+deviceName(d)+' 选择文件。文档会保存独立副本，所有获准协作的人都能读取，即使他们无权访问原目录。'),list)
 if(!root){
 for(const f of d.info.folders)list.append(button(f.name,'folder',()=>again(f,''),f.name))
 if(!list.children.length)list.append(el('p','当前设备没有共享目录'))
 }else{
 list.append(button('上一级','folder',()=>again(dir?root:null,dir.split('/').slice(0,-1).join('/')),'‹  '+[root.name,dir].filter(Boolean).join(' / ')))
 try{
 const data=await request(d,'list',{fid:root.id,path:dir})
 for(const item of data.sort((a,b)=>b.dir-a.dir||a.name.localeCompare(b.name,'zh'))){
 const path=[dir,item.name].filter(Boolean).join('/')
 list.append(button(item.name,item.dir?'folder':'file',async()=>{
 if(item.dir)return again(root,path)
 modal.close();toast('正在插入 '+item.name)
 const v=await attach(d,{fid:root.id,path,name:item.name},'')
 if(editor===ed&&!readonly)addEmbed(d,ed,point,v)
 },item.name))
 }
 }catch(e){list.append(el('p',e.message))}
 }
 icons()
}
async function attach(d,data,body){
 pendingAttachments++
 try{return await request(d,'attach',data,body)}
 finally{pendingAttachments--}
}
function addEmbed(d,ed,point,v){
 const loc=Y.createAbsolutePositionFromRelativePosition(point,d.doc)
 if(!loc)return
 ed.insertEmbed(loc.index,'attachment',v,'user');ed.setSelection(loc.index+1);toast('附件已插入')
}
async function insertFiles(files,point=anchor()){
 if(readonly||!isDoc())return
 const d=current,ed=editor
 for(const f of files){
 toast('正在插入 '+f.name)
 const v=await attach(d,{name:f.name},f)
 if(editor!==ed||readonly)return toast('文档已切换，未插入附件')
 addEmbed(d,ed,point,v);point=anchor()
 }
}
const presets=[
 ['会议记录','议题与结论','会议主题','与会人员：','讨论要点','待跟进事项'],
 ['工作周报','进展与计划','本周完成','关键成果与数据','下周计划','需要支持'],
 ['待办清单','行动与跟进','今天','梳理优先级','本周','确认交付时间'],
 ['项目方案','目标与里程碑','项目背景','目标与范围','关键里程碑','交付物与负责人'],
 ['灵感笔记','想法与参考','核心想法','记录一个新的灵感','参考资料','下一步实验'],
 ['复盘总结','回顾与改进','预期目标','实际结果','经验与教训','后续行动']
]
let expanded=false
function templates(){
 const cards=$('cards'),q=$('filter').value.trim();cards.replaceChildren()
 for(const [i,t] of presets.entries()){
 if(!t.join('').includes(q)||(!expanded&&!q&&i>=4))continue
 const b=button(t[0],null,()=>{
 if(readonly||editor.getLength()>1)return
 if(!$('title').value){current.titles.set(mode,t[0]);$('title').value=t[0]}
 const ops=t.slice(2).flatMap((s,i)=>[{insert:s},{insert:'\n',attributes:i%2?(t[0]==='待办清单'?{list:'unchecked'}:{}):{header:2}}])
 editor.setContents(ops,'user');editor.focus()
 })
 b.append(el('b',t[0]),el('div',t[1],'cover c'+i),el('small',t[2]),el('i',''));cards.append(b)
 }
 if(!q)cards.append(button('更多模板',null,()=>{expanded=!expanded;templates()},expanded?'收起':'更多模板 →'))
 if(!cards.children.length)cards.append(el('p','未找到模板'))
}
$('filter').oninput=templates
$('hideTpl').onclick=()=>{const hidden=$('cards').hidden=!$('cards').hidden;$('filter').hidden=hidden;$('hideTpl').textContent=hidden?'显示模板':'隐藏模板'}
$('copy').onclick=()=>{editor.setSelection(0,editor.getLength());toast(document.execCommand('copy')?'已复制':'请使用系统复制快捷键')}
$('export').onclick=()=>{
 const plain=mode==='note',body=el('div','')
 if(!plain){body.innerHTML=editor.getSemanticHTML();for(const n of body.querySelectorAll('.attachment'))n.replaceWith(el('span','[附件：'+JSON.parse(n.dataset.value).name+']'))}
 const href=URL.createObjectURL(new Blob([plain?editor.getText():'<!DOCTYPE html><meta charset="utf-8"><style>body{max-width:820px;margin:50px auto;font:17px/1.8 system-ui;word-break:break-word}table{border-collapse:collapse}td{padding:8px;border:1px solid #d6e0e6}.lp-callout{background:#eff8f3;padding:14px;border-radius:8px}img{max-width:100%}</style>'+el('h1',$('title').value).outerHTML+body.innerHTML],{type:plain?'text/plain':'text/html'}))
 download(href,($('title').value||'未命名文档')+(plain?'.txt':'.html'));setTimeout(()=>URL.revokeObjectURL(href),3000)
}
icons()
init().catch(e=>{
 const retry=button('重试','refresh-cw',()=>location.reload(),'重新连接')
 $('entry').replaceChildren(el('h2','暂时无法启动工作区'),el('p',e.message||'请检查本机服务是否正在运行。'),retry)
})
