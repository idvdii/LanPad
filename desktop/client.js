import {mountTables,blockFormats} from './shared/blocks.js'
import {previewer,nameDialog} from './viewer.js'
import {category as kind,types as previewTypes} from './shared/formats.js'
import * as Y from 'yjs'
import Quill from 'quill'
import Cursors from 'quill-cursors'
import {QuillBinding} from 'y-quill'
import {Awareness,applyAwarenessUpdate,encodeAwarenessUpdate} from 'y-protocols/awareness'
import {createIcons,Folder,File,NotebookPen,Plus,Radio,ChevronsUpDown,Users,FolderPlus,Upload,RefreshCw,CloudUpload,Pencil,Copy,Download,Trash2,FileText,LayoutGrid,List,Network,Ellipsis,Pin,Monitor,X,Paperclip,Image,Film,Link,Heading1,Heading2,SquareCheck,Quote,Code,Calendar,Settings,LockKeyhole,Bluetooth,ArrowDownUp,Table2,Minus,Lightbulb,ListTree,Heading3,ListOrdered,IndentIncrease,IndentDecrease} from 'lucide'
Quill.register('modules/cursors',Cursors)
const $=id=>document.getElementById(id),icons=()=>createIcons({icons:{Folder,File,NotebookPen,Plus,Radio,ChevronsUpDown,Users,FolderPlus,Upload,RefreshCw,CloudUpload,Pencil,Copy,Download,Trash2,FileText,LayoutGrid,List,Network,Ellipsis,Pin,Monitor,X,Paperclip,Image,Film,Link,Heading1,Heading2,SquareCheck,Quote,Code,Calendar,Settings,LockKeyhole,Bluetooth,ArrowDownUp,Table2,Minus,Lightbulb,ListTree,Heading3,ListOrdered,IndentIncrease,IndentDecrease}})
for(const el of document.querySelectorAll('header'))el.append($('logo').content.cloneNode(true))
const admin=location.hash.slice(1)||sessionStorage.admin||''
if(location.hash){sessionStorage.admin=admin;history.replaceState(null,'','/')}
let timer,path='',items=[],mode='',binding,editor,seq=0,home,current,fid='',readonly=false
const devices=new Map()
const deviceName=d=>d===home&&home.info.host?'本机':d.info.device||d.addr
const label=d=>deviceName(d)+(d.addr?' · '+d.addr:'')
const folder=()=>current?.info.folders.find(f=>f.id===fid)
function toast(msg){$('toast').hidden=false;$('toast').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3500)}
window.onunhandledrejection=e=>toast(e.reason.message)
function url(d,action,data={}){return (d?.base||'')+'/'+action+'?'+new URLSearchParams(data)}
async function request(d,action,data={},body,extra={},signal){
 const res=await fetch(url(d,action,data),{signal,method:body===undefined?'GET':'POST',body,headers:{'X-LanPad':'1',...(!d?.base?{'X-Admin':admin}:{}),...extra}})
 const v=await res.json();if(res.status===423&&action==='info')return {ok:false,host:false,folders:[]};if(!res.ok)throw Error(v);return v
}
function api(action,data={},body){return request(current,action,{fid,...data},body)}
function el(tag,text,cls=''){const node=document.createElement(tag);node.textContent=text;node.className=cls;return node}
function button(name,icon,fn,label=''){
 const b=el('button','');b.title=name;b.onclick=fn
 if(icon){const i=el('i','');i.dataset.lucide=icon;b.append(i)}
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
const credential=value=>/^[0-9a-f]{26}$/i.test(value.trim())?{'X-Pin':value.trim().toUpperCase()}:{'X-Secret':encodeURIComponent(value.trim())}
function secretInput(placeholder,id){
 const i=el('input','');i.type='password';i.autocomplete='new-password';i.placeholder=placeholder;i.maxLength=128;i.id=id;return i
}
function codeTime(c){
 if(!c.auto)return '限时码已关闭'
 if(c.deadline<=Date.now())return '正在换码…'
 return '有效至 '+new Date(c.deadline).toLocaleString('zh-CN',{hour12:false})+' · 自动更新'
}
function updateCodes(){
 if(!snapshot)return
 const c=snapshot.codes
 if(modal.open)detail.querySelector(".pairCard")?.redraw(c)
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

const who=u=>(u.method==='cross'?'跨网段配对':u.method==='duplex'?'双向文件':u.method==='custom'?'自定义码':'限时码')+' · '+u.name+' · '+u.ip+' · '+u.id.slice(0,6)
function accessRows(user,scope){
 const controls={},rows=[]
 for(const f of home.info.folders){
 if(scope&&scope!==f.id)continue
 const c=choice(rightsOptions,user.rights[f.id]||'-');c.dataset.fid=f.id;controls[f.id]=c
 rows.push(field(f.name,c));rows.at(-1).title=f.path
 }
 const docs=toggle(user.docs);docs.className='allowDocs'
 if(!scope&&user.method!=='duplex')rows.push(field('实时文本、全部文档和附件（读写）',docs))
 return {rows,values:()=>({id:user.id,rights:JSON.stringify({...user.rights,...Object.fromEntries(Object.entries(controls).map(([k,c])=>[k,c.value]))}),docs:docs.checked?1:0})}
}
async function command(op,args={}){
 try{
 snapshot=await request(home,'security',{op,...args},'')
 home.info=await request(home,'info')
 if(panel.open)renderSecurity()
 notifyRequests()
 return true
 }catch(e){alert(e.message);return false}
}
function notifyRequests(){
 const list=snapshot.pending,q=list[0]
 settingsButton.querySelector('span').textContent=snapshot.locked?'设置 · 已锁定':list.length?'设置 · '+list.length+' 个请求':'设置'
 banner.replaceChildren(...list.map(user=>button('审核','users',()=>review(user),'审核请求 · '+who(user))))
 if(alertBox.open&&!list.some(x=>x.id===alertBox.dataset.id))alertBox.close()
 if(q&&!alertBox.open&&!panel.open&&muted!==q.id)review(q)
}
function review(q){
 const rights=accessRows(q)
 alertBox.dataset.id=q.id
 const decide=async yes=>{
 muted=q.id;alertBox.close()
 await command(yes?'approve':'deny',yes?rights.values():{id:q.id})
 }
 alertBox.replaceChildren(el('h2','共享授权请求'),el('strong',who(q)),el('p','请核对来源。名称由对方提供，请勿仅凭名称信任设备。90 秒未处理将自动拒绝。'),...rights.rows,
 el('p','未授权的目录对该连接不可见。文档权限包含已插入的独立附件副本。'),
 primary('同意加入',()=>decide(true)),button('拒绝',null,()=>decide(false),'拒绝'))
 alertBox.oncancel=()=>{muted=q.id}
 alertBox.showModal()
}
let syncingIncoming=false
async function receiveDevices(incoming){
 for(const d of [...devices.values()])if(d.info.reverse&&!incoming.some(x=>'/peer/'+x.id===d.base))clearDevice(d)
 for(const row of incoming){
  const base='/peer/'+row.id
  try{
   let d=devices.get(base)
   if(d&&!d.info.reverse)continue
   const info=await request({base},'info')
   if(!info.ok||!info.reverse||!snapshot?.incoming?.some(x=>x.id===row.id))continue
   if(!d){
    d=makeDevice(info,base,row.addr);d.grant=row.grant;sidebar()
    if(modal.open&&$('crossAsk'))modal.close()
    toast(info.device+' 已双向连接')
   }else if(devices.get(base)===d&&JSON.stringify(info.folders)!==JSON.stringify(d.info.folders)){
    await reloadFolders(d);sidebar()
   }
  }catch{}
 }
}
async function pollSecurity(){
 if(!home?.info.host||polling)return
 polling=true
 try{
 const data=await request(home,'security')
 const changed=JSON.stringify(snapshot?.users)!==JSON.stringify(data.users)
 snapshot=data;updateCodes();crossUpdate()
 if(data.incoming&&!syncingIncoming){syncingIncoming=true;receiveDevices(data.incoming).catch(()=>{}).finally(()=>syncingIncoming=false)}
 if(!isMobileBuild&&modal.open&&detail.dataset.share==='yes'&&data.fingerprint&&(home.info.fingerprint!==data.fingerprint||JSON.stringify(data.urls)!==JSON.stringify(home.info.urls)||data.locked!==home.info.locked)){
  home.info=await request(home,'info')
  if(modal.open&&detail.dataset.share==='yes')share()
 }
 if(panel.open&&changed&&screenKey!=='user'&&screenKey!=='codes')renderSecurity()
 notifyRequests()
 }catch{}finally{polling=false}
}
async function showSecurity(view='settings',id=''){
 screenKey=view;selectedId=id
 home.info=await request(home,'info');snapshot=await request(home,'security')
 renderSecurity();if(!panel.open)panel.showModal();notifyRequests()
}
async function emergencyAction(){
 const locked=snapshot.locked
 if(!confirm(locked?'恢复共享并生成新限时码？':'断开全部连接，解除跨网段配对，停止传输，清除自定义码并锁定新连接？'))return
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
 const approval=toggle(config.approval),minutes=choice([15,30,60,120,480].map(x=>[x,x+' 分钟']),config.minutes),limit=choice([50,250,1024,5120,16384,65536,131072].map(x=>[x,x>=1024?x/1024+' GiB':x+' MiB']),config.limit)
 approval.id='approval';minutes.id='minutes';limit.id='limit'
 const save=async()=>{
 if(approval.checked!==config.approval&&!confirm(approval.checked?'开启后，未经审批的连接将断开。继续吗？':'关闭后，持码者将直接加入，按各目录的默认权限访问。继续吗？'))return renderSecurity()
 await command('config',{approval:approval.checked?1:0,minutes:minutes.value,limit:limit.value})
 }
 approval.onchange=minutes.onchange=limit.onchange=save
 body.append(button('紧急锁定','lock-keyhole',emergencyAction,snapshot.locked?'解除锁定并生成新码':'紧急锁定 · 断开全部设备'))
 if(snapshot.locked){body.append(el('p','外部访问已关闭。解锁时会生成新限时码，请检查授权设置后再分享。'));return}
 const visible=toggle(snapshot.visible!==false);visible.id='visibleLAN'
 visible.onchange=()=>command('visibility',{enabled:visible.checked?1:0})
 body.append(field('允许局域网中的同桌发现本机',visible),el('p','仅回应同桌发现请求。关闭后仍可扫码或手动连接。'))
 body.append(button('连接码管理','settings',()=>showSecurity('codes'),'连接码管理 · '+(snapshot.codes.auto?'限时码':'')+(snapshot.codes.custom?' 自定义码':'')+(!snapshot.codes.auto&&!snapshot.codes.custom?'已停用':'')),field('连接后需要我批准',approval),el('p',config.approval?'连接码验证后还需本机批准。请保持本机管理页打开。':'仅凭连接码即可加入。新连接按目录默认权限访问，文档需单独授权。'),
 field('授权有效期',minutes),field('访客单文件上传上限',limit),el('h3','已授权设备 · '+users.length))
 if(!users.length)body.append(el('p','暂无已授权设备'))
 for(const u of users)body.append(button('管理授权','monitor',()=>showSecurity('user',u.id),who(u)))
 body.append(el('h3','文件夹权限'))
 for(const f of home.info.folders)body.append(button(f.path,'folder',()=>showSecurity('folder',f.id),f.name))
 body.append(button('重置连接码',null,async()=>{if(confirm('立即断开全部访客、解除跨网段配对、移除自定义码并生成新限时码？')&&await command('rotate')){panel.close();share()}},'重置连接码、解除跨网段配对并断开访客'))
 body.append(el('h3','安全记录 · 本次运行'))
 for(const a of audit.slice(0,30))body.append(el('div',[new Date(a.time).toLocaleTimeString(),a.event,a.ip,a.id].filter(Boolean).join('  '),'logline'))
 }
 icons()
}
function clearDevice(d){
 forgetDevice(d)
 d.closed=true;d.ws?.close();d.pending=false
 if(viewer.open)viewer.close()
 if(current===d){detach();$('sheet').replaceChildren();$('title').value='';$('docs').replaceChildren();modal.close()}
 devices.delete(d.base);d.doc.destroy()
 if(d===home){location.reload();return}
 remember();if(current===d)selectDevice(home);else sidebar()
 toast('授权已失效，请重新连接')
}
function fileButtons(){
 $('autoCrypt').hidden=!fid
 $('autoCrypt').textContent=secrets.has(autoScope())?'自动加密 · 开':sessionStorage.getItem('locked.'+autoScope())?'自动加密 · 待解锁':'自动加密 · 关'
 $('autoCrypt').classList.toggle('active',secrets.has(autoScope()))

 for(const id of ['mkdir','upload','drop'])$(id).hidden=!folder()?.write
 $('folderName').textContent=(folder()?.name||'共享文件')+(fid&&!folder()?.write?' · 只读':'')
}

function makeDevice(info,base='',addr=''){
 const doc=new Y.Doc(),aw=new Awareness(doc),d={info,base,addr,doc,aw,titles:doc.getMap('titles'),stats:doc.getMap('stats'),state:'正在连接',count:'',pending:false,ready:false}
 devices.set(base,d)
 aw.setLocalStateField('user',{name:(navigator.platform.includes('Mac')?'Mac':'设备')+' '+doc.clientID%1000,color:['#ab5acf','#238b67','#df8052','#3d72d3'][doc.clientID%4]})
 d.titles.observe(()=>{if(current===d)renderDocs()})
 d.stats.observe(()=>{if(current===d)byline()})
 aw.on('update',(_,origin)=>{if(origin!=='remote'&&d.ready&&d.info.docs)packet(d,2,encodeAwarenessUpdate(aw,[doc.clientID]))})
 doc.on('update',(b,o)=>{if(o!=='remote'){d.pending=true;state(d,d.ready?'正在保存…':'等待重连');if(d.ready)packet(d,1,b)}})
 if(info.reverse){d.ready=true;d.state='双向文件'}else if(info.ok)connect(d)
 return d
}
function state(d,msg){if(d===current){$('secure').textContent=d===home&&home.info.host?'本机':'TLS 加密';$('secure').title='跨设备数据使用 HTTPS 和 WSS 加密传输；本机管理页仅连接本机服务。'}if(msg)d.state=msg;if(d===current){$('state').textContent=d.state;$('count').textContent=d.count||'连接中'}}
function packet(d,n,b){if(n===1)d.sent++;let a=new Uint8Array(b.length+1);a[0]=n;a.set(b,1);d.ws.send(a)}
function connect(d){
 if(d.closed)return
 const ws=d.ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+d.base+'/sync/'+d.info.room);ws.binaryType='arraybuffer'
 ws.onclose=()=>{
 if(d.closed)return
 d.ready=false;d.count='已断开';state(d,'正在检查授权…')
 setTimeout(async()=>{
 if(d.closed)return
 try{
 const next=await request(d,'info')
 if(!next.ok||next.room!==d.info.room)return clearDevice(d)
 if(next.docs!==d.info.docs){
 d.closed=true;d.pending=false;d.doc.destroy()
 const fresh=makeDevice(next,d.base,d.addr);fresh.grant=d.grant
 if(home===d)home=fresh
 if(current===d){if(viewer.open)viewer.close();modal.close();$('sheet').replaceChildren();$('title').value='';selectDevice(fresh)}else sidebar()
 return
 }
 d.info=next;sidebar()
 }catch{}
 connect(d)
 },900)
 }
 ws.onmessage=({data})=>{
 if(typeof data==='string'){
 if(data==='limited'){d.ready=true;state(d,'已连接');if(current===d&&mode==='files'){fileButtons();refresh(true)}}
 if(data==='files'&&current===d&&mode==='files')refresh()
 if(data==='folders')reloadFolders(d)
 if(data.startsWith('count')){d.count=data.slice(5)+' 人在线';state(d)}
 if(data.startsWith('saved')&&Number(data.slice(5))===d.sent){d.pending=false;state(d,'已同步')}
 if(data==='error')state(d,'保存失败，请导出')
 return
 }
 const buf=new Uint8Array(data),b=buf.subarray(1)
 if(buf[0]===2)return applyAwarenessUpdate(d.aw,b,'remote')
 Y.applyUpdate(d.doc,b,'remote')
 if(buf[0]===0){d.ready=true;d.sent=0;packet(d,1,Y.encodeStateAsUpdate(d.doc));packet(d,2,encodeAwarenessUpdate(d.aw,[d.doc.clientID]));if(current===d){renderDocs();if(mode==='files'){if(!folder())selectDevice(d);else {fileButtons();refresh(true)}}}}
 }
}
window.onbeforeunload=e=>{if(jobs.some(t=>!ended(t))||[...devices.values()].some(d=>d.pending)){e.preventDefault();e.returnValue=''}}
const modal=$('modal'),detail=$('detail')
function dialog(title,...nodes){detail.dataset.share=title==='连接信息'?'yes':'no';detail.replaceChildren(el('h2',title),...nodes);modal.showModal();icons()}
$('close').onclick=()=>modal.close()
import QRCode from 'qrcode'
const isMobileBuild=false
function pairingCard(info){
 const card=el('section','','pairCard'),picker=el('select',''),canvas=el('canvas',''),caption=el('p','')
 canvas.id='pairQR';canvas.setAttribute('aria-label','同桌限时配对二维码')
 for(const a of info.urls)picker.add(new Option(a,a))
 picker.hidden=info.urls.length===1;picker.title='选择直连码和二维码使用的局域网地址'
 let previous=''
 function draw(c){
  const pin=c?.pin||'',addr=picker.value
  const value=!snapshot?.locked&&c?.auto&&pin.length===26&&c.deadline>Date.now()&&pin.startsWith(info.fingerprint.slice(0,16))?
   'LANPAD1|'+addr+'|'+info.fingerprint+'|'+pin:''
  if(previous===value&&value)return
  previous=value;canvas.hidden=true
  if(!value){caption.textContent='限时码不可用，请刷新连接信息或开启限时码';return}
  QRCode.toCanvas(canvas,value,{width:246,margin:4,errorCorrectionLevel:'M',color:{dark:'#112b32',light:'#ffffff'}},err=>{
   if(value!==previous)return
   if(err){caption.textContent='生成失败，请使用手动连接';return}
   canvas.hidden=false;caption.textContent='有效至 '+new Date(c.deadline).toLocaleTimeString()+' · 请勿转发'
  })
 }
 picker.onchange=()=>draw(snapshot?.codes||info.codes)
 card.redraw=draw
 if(!picker.hidden)card.append(el('strong','直连码和二维码使用的地址'))
 card.append(picker,el('strong','安卓扫码连接'),canvas,caption,el('small','手机打开同桌 → 扫码连接。原有审批与权限仍然生效。'))
 draw(info.codes)
 return card
}
modal.addEventListener('close',()=>{if(!modal.open)detail.querySelector('.pairCard')?.remove()})

function share(){
 const d=home.info.host?home:current,info=d.info,nodes=[]
 if(info.host){
 if(info.locked){dialog('已紧急锁定',el('p','外部访问已停止'),button('设置','settings',()=>{modal.close();showSecurity()},'设置'));return}
 nodes.push(el('strong','本机设备标识 · '+info.fingerprint.slice(0,12)))
 if(snapshot?.visible===false)nodes.push(el('p','已关闭局域网发现，可在设置中开启。'))
 if(info.ok){
 if(!isMobileBuild&&info.codes.auto&&info.urls.length){
  const copy=primary('复制直连码',async()=>{
   const data=await request(home,'info')
   const a=detail.querySelector('.pairCard select')?.value||data.urls[0]
   if(data.locked||!data.pin||!data.urls.includes(a))return toast('连接信息已变化，请重新打开')
   try{await navigator.clipboard.writeText(['LP53',a,data.fingerprint,data.pin].join('|'));copy.textContent='已复制直连码';setTimeout(()=>copy.textContent='复制直连码',2000)}catch{toast('无法复制，请允许剪贴板访问')}
  })
  nodes.push(copy,el('p','搜不到设备时，对方在新版电脑端的连接码框粘贴即可。直连码含限时凭证，请勿公开。'))
 }
 if(!isMobileBuild&&info.virtualOnly&&info.urls.length)nodes.push(el('p','仅检测到虚拟网络地址，请先连接 Wi-Fi 或网线。'))
 if(!isMobileBuild&&info.urls.length&&info.codes.auto)nodes.push(pairingCard(info))
 if(!isMobileBuild&&info.urls.length&&!info.codes.auto)nodes.push(el('p','开启限时连接码后可显示安卓配对二维码。'))
 nodes.push(el('p','跨设备传输使用 HTTPS / WSS。若怀疑连接码泄露，打开设置点「紧急锁定」。'),el('p','在另一台设备上点「连接其他设备」，选择上方标识对应的设备并输入连接码。'))
 for(const a of info.urls)nodes.push(button('复制地址','copy',async()=>{await navigator.clipboard.writeText('https://'+a+'#'+info.fingerprint);cert.querySelector('summary').textContent='已复制含指纹的地址 · 查看指纹'},'https://'+a))
 const cert=el('details','');cert.append(el('summary','查看本次 TLS 证书 SHA-256 指纹'),el('p',info.fingerprint));nodes.push(cert)
 if(info.path)nodes.push(el('p','协作空间绑定的初始目录 · '+info.path))
 if(!info.urls.length)nodes.push(el('p','请检查 Wi-Fi 连接后重试'))
 if(info.codes.auto)nodes.push(el('p','限时连接码'),el('b',info.pin,'livepin'),el('p',codeTime(info.codes),'pintime'),button('复制限时码','copy',copyPin,'复制限时码'))
 nodes.push(el('p',info.codes.custom?'自定义码已启用，连接时请核对本机标识。':'自定义码未启用'),button('连接码管理','settings',()=>{modal.close();showSecurity('codes')},'管理连接码'),button('打开设置','settings',()=>{modal.close();showSecurity()},'设置与授权'),el('p',info.approval?'已开启人工审批。新目录默认不可见。':'仅验证连接码，目录按默认授权开放。'))
 }else nodes.push(el('p','还没有开启本机共享。'))
 nodes.push(button('蓝牙传输','bluetooth',bluetooth,'蓝牙传输'),button('添加','folder-plus',()=>{modal.close();addRoot()},'共享本机文件夹'),button('连接','network',pair,'连接其他设备'),button('停止',null,async()=>{if(confirm('退出同桌并断开所有设备？')){window.onbeforeunload=null;await request(home,'stop',{},'');document.body.replaceChildren(el('article','已停止共享，可以关闭此页面。'))}},'停止共享并退出'))
 }else nodes.push(el('b',location.host),el('p','请在本机启动同桌 App 以添加本机目录或连接更多设备。'))
 dialog('连接信息',...nodes)
}
$('settings').onclick=$('share').onclick=async()=>{home.info=await request(home,'info');share()}
async function reloadFolders(d){
 d.info=await request(d,'info')
 for(const t of jobs)if(t.d===d&&!ended(t)&&t.fid&&!d.info.folders.some(f=>f.id===t.fid&&(t.source!=='upload'||f.write)))cancel(t)
 sidebar()
 if(current===d&&mode==='files'){if(viewer.open)viewer.close();if(!folder())selectDevice(d);else{fileButtons();renderList();refresh(true)}}
}
async function addRoot(old=''){
 if(home.picking)return
 home.picking=true
 const wait=el('dialog','','pickerWait'),cancel=button('取消选择',null,()=>wait.close(),'取消选择')
 const controller=new AbortController()
 wait.id='pickerWait'
 wait.append(el('h2','正在选择共享文件夹'),el('p','请在系统弹窗中选择文件夹。若窗口被遮挡，按 Alt + Tab 切换到「同桌」。'),cancel)
 document.body.append(wait)
 wait.onclose=()=>controller.abort()
 try{
  wait.showModal()
  const init=!home.info.ok
  const id=await request(home,'create',{old},'',{},controller.signal)
  wait.onclose=null;wait.close()
  home.info=await request(home,'info')
  if(init)connect(home)
  showMain();selectDevice(home,id);if(init)share()
 }catch(e){
  if(e.name!=='AbortError'&&e.message!=='已取消选择'){
   wait.close()
   dialog('未能共享文件夹',el('p',e.message||'请重试'))
  }
 }finally{
  wait.onclose=null;wait.close();wait.remove();home.picking=false
 }
}
function manage(f){
 dialog('管理共享文件夹',el('p',f.path),el('p','更换或取消共享不会删除文件。文档与实时文本保持在原协作空间。'),
 button('共享权限','settings',()=>{modal.close();showSecurity('folder',f.id)},'共享权限'),button('重选','folder',()=>{modal.close();addRoot(f.id)},'重新选择文件夹'),
 button('取消','x',async()=>{modal.close();await request(home,'remove',{fid:f.id},'');await reloadFolders(home)},'取消共享'))
}
function remember(){sessionStorage.peers=JSON.stringify([...devices.values()].filter(d=>d.base&&!d.info.reverse).map(d=>[d.base,d.addr,d.grant]))}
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
   content.append(el('p','仅首次需要。只绑定一台电脑，之后自动发现。配对码 10 分钟有效，请私下传递。'),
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
    content.append(el('p',!x.ready?'等待对方共享文件夹。':(x.invited?'对方请求连接。':'')+'先在下方「同时共享给对方」选择目录权限，再点此处连接。无需输入连接码。'),b)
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

function pair(){
 const form=el('form','','connectForm')
 form.innerHTML='<details class="byAddress"><summary>手动连接或连接旧版</summary><input id="addr" autocomplete="off" placeholder="粘贴对方复制的完整地址"></details><label for="code">连接码</label><input required id="code" autocomplete="off" maxlength="180" type="password" placeholder="输入连接码，或直接粘贴直连码"><p id="problem" role="status"></p><button class="primary">连接设备</button>'
 const list=el('div','','nearby'),area=el('section','','nearWrap'),top=el('div','','nearTop'),refresh=button('重新搜索','refresh-cw',()=>scan(),'刷新'),count=el('strong','正在搜索附近设备…')
 const address=form.querySelector('#addr'),code=form.querySelector('#code'),manual=form.querySelector('details'),msg=form.querySelector('#problem')
 let choice=null,busy=false,waiting=false,timer,misses=0
 top.append(count,refresh);area.append(top,list)
 function select(item){
  if(waiting)return
  if(choice?.fp!==item.fp)code.value=''
  choice=item;misses=0;manual.open=false;address.value='';msg.textContent=''
  for(const b of list.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.fp===item.fp))
  code.focus()
 }
 async function scan(){
  if(busy||waiting||!modal.open||!form.isConnected)return
  clearTimeout(timer);busy=true;refresh.disabled=true
  try{
   const rows=await request(home,'discover',{},'')
   if(!form.isConnected||!modal.open||waiting)return
   const active=rows.find(x=>x.fp===choice?.fp&&x.ready)
   if(active){choice=active;misses=0}
   else if(choice&&++misses>=2&&!code.value.trim().startsWith('LP53|')){choice=null;code.value='';msg.textContent='所选设备已离线或已换网，请重新选择'}
   rows.sort((a,b)=>Number(b.ready)-Number(a.ready)||a.type.localeCompare(b.type)||a.fp.localeCompare(b.fp))
   count.textContent=rows.length?'附近设备 · '+rows.length:'暂未发现其他设备'
   const items=rows.map(x=>{
    const b=button(x.type+' · '+x.fp.slice(0,12),'monitor',()=>select(x))
    b.className='nearDevice';b.disabled=!x.ready;b.dataset.fp=x.fp;b.setAttribute('aria-pressed',String(choice?.fp===x.fp))
    const name=el('span','');name.append(el('strong',x.type+' · '+x.fp.slice(0,8)),el('small',x.addr))
    b.append(name,el('small',x.ready?'可连接':'等待共享'));return b
   })
   if(!items.length)items.push(el('p','请确认两端都已开启同桌和局域网发现。也可从对方「连接信息」复制直连码，直接粘贴到下方。'))
   list.replaceChildren(...items);icons()
  }catch(e){count.textContent=e.message||'搜索失败'}
  finally{busy=false;refresh.disabled=false;if(form.isConnected&&modal.open&&!waiting)timer=setTimeout(scan,2900)}
 }
 manual.ontoggle=()=>{if(manual.open){choice=null;for(const b of list.querySelectorAll('button'))b.setAttribute('aria-pressed','false')}}
 const grants=el('div','','offer')
 if(!isMobileBuild){
  grants.append(el('strong','同时共享给对方'),el('p',home.info.folders.length?'仅开放你选中的本机目录，连接后可随时修改。':'连接后可添加本机文件夹，再点设备旁的设置授权。'))
  for(const f of home.info.folders){
   const level=el('select','')
   for(const [v,text] of rightsOptions)level.add(new Option(text,v))
   level.dataset.fid=f.id;grants.append(field(f.name,level))
  }
  form.insertBefore(grants,form.querySelector('label'))
 }
 dialog('连接其他设备',...(!isMobileBuild&&home.info.host?[crossBox(()=>submitPair(true))]:[]),area,form)
 icons();scan()
 form.onsubmit=e=>{e.preventDefault();submitPair(false)}
 async function submitPair(cross){
 if(waiting)return
 let target,credentials
 if(!cross){
 let supplied=code.value.trim(),directTarget=''
 if(supplied.startsWith('LP54|')){
  const box=$('crossBox'),input=$('crossInput')
  if(box)box.open=true
  if(input){input.value=supplied;code.value='';input.focus()}
  return msg.textContent=input?'配对码已移到上方，请点「保存配对」。':'请在上方管理跨网段配对。'
 }
 if(supplied.startsWith('LP53|')){
  const a=supplied.split('|')
  if(a.length!==4||!/^([0-9]{1,3}[.]){3}[0-9]{1,3}:176[5-9][0-9]$/.test(a[1])||!/^[0-9A-F]{64}$/.test(a[2])||!/^[0-9A-F]{26}$/.test(a[3])||!a[2].startsWith(a[3].slice(0,16)))return msg.textContent='直连码不完整，请重新复制'
  if(choice&&choice.fp!==a[2])return msg.textContent='直连码与所选设备不符'
  directTarget='https://'+a[1]+'#'+a[2];supplied=a[3]
 }
 credentials=credential(supplied)
 if(!supplied)return msg.textContent='请输入连接码'
 if(!directTarget&&!choice&&!address.value.trim())return msg.textContent='请先选择一台可连接的设备'
 if(choice&&credentials['X-Pin']&&!choice.fp.startsWith(credentials['X-Pin'].slice(0,16)))return msg.textContent='连接码与设备不匹配，请确认选择了正确的设备'
 if(choice&&credentials['X-Secret']&&!confirm('请核对对方「连接信息」中的设备标识为 '+choice.fp.slice(0,12)+'。一致才可继续发送自定义码。'))return
 target=directTarget||(choice?'https://'+choice.addr+'#'+choice.fp:address.value.trim())
 }
 const submit=form.querySelector('button');waiting=true;clearTimeout(timer);submit.disabled=true;code.disabled=address.disabled=true;msg.textContent='正在连接，请等待对方批准…'
 try{
 const rights=Object.fromEntries([...grants.querySelectorAll('select')].map(s=>[s.dataset.fid,s.value]))
 const {id,addr,grant}=cross?await request(home,'cross',{op:'connect',rights:JSON.stringify(rights)},''):await request(home,'pair',{addr:target,rights:JSON.stringify(rights)},'',credentials)
 if(!modal.open||!form.isConnected){await request(home,'disconnect',{id},'');return}
 const base='/peer/'+id
 const info=await request({base},'info')
 const existing=[...devices.values()].find(x=>x.addr===addr)
 if(existing){await dropDevice(existing);if(!existing.closed){await request(home,'disconnect',{id},'');return}}
 const d=makeDevice(info,base,addr);d.grant=grant;remember();modal.close();showMain();selectDevice(d)
 if(grant)toast('双向连接已建立，点设备旁的设置可修改权限')
 else if(Object.values(rights).some(v=>v!=='-'))toast('对方未建立双向通道，本机目录未开放。请更新两端同桌。')
 }catch(err){msg.textContent=err.message||'无法连接设备';if(cross)throw err}finally{waiting=false;submit.disabled=code.disabled=address.disabled=false;if(modal.open&&form.isConnected)scan()}
 }
}
$('pair').onclick=pair;$('add').onclick=()=>addRoot()
function sidebar(){
 $('controls').hidden=!home.info.host
 $('space').textContent=home.info.host?'连接与共享':home.info.device
 $('roots').replaceChildren();$('device').replaceChildren()
 for(const d of devices.values()){
 const group=el('div','','group'),line=el('div','','line')
 line.append(button(label(d),'monitor',()=>selectDevice(d),deviceName(d)))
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
 $('device').value=current?.base||''
 $('new').disabled=$('note').disabled=!current?.info.ok||!current.info.docs
 icons()
}
$('device').onchange=()=>{selectDevice(devices.get($('device').value));openMode('note')}
let gridControl=null
function detach(){
 gridControl?.destroy();gridControl=null
 binding?.destroy();binding=null;current?.aw.setLocalStateField('cursor',null);$('menu').hidden=true;editor=null
}
function selectDevice(d,id){
 detach();current=d;fid=id||d.info.folders[0]?.id||'';path='';seq++;mode='';items=[];$('search').value='';$('finddoc').value=''
 state(d);openMode('files')
}
function showMain(){$('gate').hidden=true;document.querySelector('main').hidden=false}
async function init(){
 const info=await request(null,'info')
 home=makeDevice(info)
 if(info.host){
 settingsButton.hidden=false;pollSecurity();setInterval(pollSecurity,1800)
 for(const [base,addr,grant] of JSON.parse(sessionStorage.peers||'[]'))try{const data=await request({base},'info');if(data.ok)makeDevice(data,base,addr).grant=grant}catch{}
 remember()
 }
 if(!info.ok&&devices.size===1){
 $('entry').innerHTML=info.host?'<h1>一起工作，随时同步</h1><p>选择一个文件夹，或连接同一网络下的设备。</p><button class="primary" id="create">共享本机文件夹</button><button id="join">连接其他设备</button><button id="setup">设置</button>':'<h1>加入共享空间</h1><form><input id="pin" maxlength="128" type="password" placeholder="输入连接码" required><button class="primary">连接</button></form>'
 if(info.host){restoreJobs();const tool=button('加解密','lock-keyhole',()=>vault(),'本机文件加解密');$('entry').append(tool,button('传输管理','arrow-down-up',()=>{jobsPane.hidden=false;paintJobs()},'传输管理'),button('蓝牙传输','bluetooth',bluetooth,'蓝牙传输'));icons();$('setup').onclick=()=>showSecurity();$('create').onclick=()=>addRoot();$('join').onclick=pair}
 else $('entry').querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;b.textContent='等待主机审核…';try{await request(home,'login',{},'',{'X-Device':encodeURIComponent(navigator.platform+' 浏览器'),...credential($('pin').value)});location.reload()}catch(err){toast(err.message)}finally{b.disabled=false;b.textContent='连接'}}
 return
 }
 showMain();selectDevice([...devices.values()].find(d=>d.info.ok));restoreJobs()
}
const join=name=>[path,name].filter(Boolean).join('/')
function go(dir){path=dir;$('search').value='';items=[];renderList();refresh()}
let signature='',tiles=localStorage.layout!=='rows'
async function refresh(force=false){
 const n=++seq
 if(!fid){if(current.info.reverse)$('list').replaceChildren(el('p','对方尚未开放文件夹，请对方在设备旁的设置中授权。'));return}
 try{
 const data=await api('list',{path});if(n!==seq||mode!=='files')return
 const sig=fid+path+JSON.stringify(data)
 if(force||signature!==sig){signature=sig;items=data;renderList()}
 }catch(e){if(n!==seq)return;if(path)return go('');$('list').replaceChildren(el('p','暂时无法读取此目录，请检查设备连接。'));signature='';if(force)throw e}
}
function size(n){let i=0;while(n>=1024&&i<4){n/=1024;i++}return n.toFixed(i?1:0)+' '+['B','KB','MB','GB','TB'][i]}
function download(href,name){const a=el('a','');a.href=href;a.download=name;a.click()}
const view=previewer(managedDownload)
const lazy=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){e.target.src=e.target.dataset.src;lazy.unobserve(e.target)}},{rootMargin:'180px'})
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
jhead.append(el('strong','传输管理'),button('清除已结束',null,()=>{for(let i=jobs.length-1;i>=0;i--)if(ended(jobs[i]))jobs.splice(i,1);paintJobs()},'清除已结束'),button('收起','x',()=>jobsPane.hidden=true))
jobsPane.append(jhead,jobList);document.body.append(jobsPane)
const ended=t=>['已完成','已取消'].includes(t.status)
function eta(sec){
 if(!isFinite(sec)||sec<=0)return '—'
 return sec>=3600?Math.floor(sec/3600)+' 小时 '+Math.ceil(sec%3600/60)+' 分钟':sec>=60?Math.floor(sec/60)+' 分 '+Math.ceil(sec%60)+' 秒':Math.ceil(sec)+' 秒'
}
function paintJobs(){
 const count=jobs.filter(t=>!ended(t)).length
 jobsBtn.querySelector('span').textContent='传输管理'+(count?' · '+count:'')
 if(jobsPane.hidden)return
 if(!jobs.length){jobList.replaceChildren(el('p','还没有传输任务','empty'));return}
 const cards=[]
 for(const t of jobs){
 const card=el('div','','job'),line=el('div','','jobhead'),bar=el('progress','')
 const name=el('strong',t.label);name.title=t.label;line.append(name,el('span',t.status))
 const ratio=t.status==='已完成'?1:t.done/Math.max(1,t.total)
 bar.max=1;bar.value=ratio
 const rate=t.status==='传输中'&&performance.now()-t.tick<5000?t.rate:0
 const detail=el('small',t.action+' · '+(ratio*100).toFixed(1)+'% · '+size(t.done)+' / '+size(t.total))
 const controls=el('div','','jobhead')
 controls.append(el('small',rate?size(rate)+'/s · 剩余 '+eta((t.total-t.done)/rate):t.location||'速度 — · 剩余 —'))
 if(!ended(t)&&!t.finishing){
 if(t.status==='传输中'||t.status==='排队中')controls.append(button('暂停',null,()=>pause(t),'暂停'))
 else if(!t.busy)controls.append(button('继续',null,()=>resume(t),'继续'))
 controls.append(button('取消传输',null,()=>cancel(t),'取消'))
 }
 card.append(line,bar,detail,controls)
 if(t.error)card.append(el('p',t.error,'joberror'))
 const stamp=[t.status,t.finishing,t.busy,t.error].join('|')
 if(t.card&&t.stamp===stamp){
 t.card.querySelector('progress').value=ratio
 t.card.querySelector('small').textContent=detail.textContent
 t.card.querySelector('.jobhead small').textContent=controls.firstChild.textContent
 }else{t.card=card;t.stamp=stamp}
 cards.push(t.card)
 }
 if(jobList.childNodes.length!==cards.length||cards.some((c,i)=>jobList.childNodes[i]!==c))jobList.replaceChildren(...cards)
}
let redraw=0
function repaint(){if(!redraw)redraw=setTimeout(()=>{redraw=0;paintJobs()},280)}
setInterval(()=>{if(!jobsPane.hidden&&jobs.some(t=>t.busy))repaint()},1200)
function checkpoint(){
 const saved=jobs.filter(t=>!ended(t)&&t.sink&&!t.browser).map(t=>{
 const {id,base,fid,dir,source,kind,name,label,total,wire,action,done,remote,sample,etag,started}=t
 return {id,base,fid,dir,source,kind,name,label,total,wire,action,done,remote,sample,etag,started,header:t.head?btoa(String.fromCharCode(...t.head)):''}
 })
 try{sessionStorage.lanJobs=JSON.stringify(saved)}catch{}
}
function restoreJobs(){
 for(const item of JSON.parse(sessionStorage.lanJobs||'[]')){
 const d=devices.get(item.base)
 if(!d||item.fid&&!d.info.folders.some(f=>f.id===item.fid))continue
 const t={...item,d,sink:true,status:'已暂停',restored:true,head:item.header?Uint8Array.from(atob(item.header),x=>x.charCodeAt(0)):null}
 jobs.push(t)
 }
 if(jobs.length){jobsPane.hidden=false;paintJobs()}
}
async function sampleFile(f){
 const span=131072
 return hash(joinBytes(encoder.encode(JSON.stringify([f.name,f.size,f.lastModified])),await f.slice(0,span).arrayBuffer(),await f.slice(-span).arrayBuffer()))
}
function pause(t){if(t.finishing||ended(t))return;t.status='已暂停';t.ctrl?.abort();paintJobs();checkpoint()}
function cancel(t){
 if(ended(t)||t.finishing)return
 t.status='已取消';t.error='';t.ctrl?.abort()
 if(t.sink)stage(t,'cancel').catch(()=>{t.error='未能确认对端清理，断点将在失效后清理';paintJobs()})
 t.writer?.abort().catch(()=>{});release(t);checkpoint();paintJobs()
}
function release(t){t.key=null;t.file=null;t.parts=null;t.writer=null}
function wake(t){t.status='排队中';t.error='';t.retries=0;paintJobs();pump()}
function resume(t){
 if(t.busy||ended(t))return
 if(!t.restored)return wake(t)
 const box=el('div','','lockform'),pick=el('input',''),pass=secretInput('原文件口令','resumePass'),msg=el('p','','feedback')
 pick.type='file';pick.id='resumeFile'
 if(!t.remote)box.append(el('p','重新选择原文件，程序会核对文件信息。'),pick)
 if(t.head)box.append(pass)
 box.append(msg,primary('继续传输',async()=>{
 try{
 if(!t.remote){
 const file=pick.files[0]
 if(!file||await sampleFile(file)!==t.sample)throw Error('文件信息不匹配，请选择原文件')
 t.file=file
 }
 if(t.head)t.key=(await decodeHead(t.head,pass.value)).key
 t.restored=false;modal.close();wake(t)
 }catch(e){msg.textContent=e.message}
 }))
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
 const v=await res.json()
 if(!res.ok)throw Error(v)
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
 if(res.status===412)throw Error('源文件已变更，请取消并重新下载')
 if(res.status!==206||res.headers.get('content-range')!=='bytes '+start+'-'+(end-1)+'/'+t.remote.size)throw Error('读取中断，请确认权限和文件状态')
 const tag=res.headers.get('etag')
 if(!tag||t.etag&&tag!==t.etag)throw Error('源文件已变化')
 t.etag=tag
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
 if(t.sink){
 const v=await stage(t,t.started?'status':'start')
 if(v.done){t.location=t.source==='upload'?'已保存到共享目录':'下载/LanPad/'+v.name;return}
 t.started=true;t.offset=v.offset
 }
 const encrypt=t.kind==='encrypt',decrypt=t.kind==='decrypt'
 if(encrypt&&t.offset===0)await emitBlock(t,t.head)
 let n=encrypt?Math.ceil((t.offset-HEAD)/(CHUNK+28)):Math.ceil(t.offset/CHUNK)
 t.done=Math.min(t.total,n*CHUNK)
 if((encrypt?HEAD+t.done+n*28:t.done)!==t.offset)throw Error('断点与文件不匹配')
 checkpoint()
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
 checkpoint();repaint()
 }
 assertActive(t)
 t.finishing=true
 if(t.sink){
 const v=await stage(t,'finish')
 t.location=t.source==='upload'?'已保存到共享目录':'下载/LanPad/'+v.name
 }else if(t.writer){await t.writer.close();t.location='已保存到指定位置'}
 else{storeLocal(new globalThis.File(t.parts,t.name,{type:'application/octet-stream'}));t.location='已交给浏览器保存'}
}
function pump(){
 let slots=2-jobs.filter(t=>t.busy).length
 for(const t of [...jobs].reverse()){
 if(t.status!=='排队中'||t.busy||slots<=0)continue
 slots--;t.busy=true;t.status='传输中';t.error=''
 runJob(t).then(()=>{
 t.status='已完成';t.done=t.total;release(t)
 if(t.source==='upload'&&current===t.d&&mode==='files')refresh(true)
 toast(t.location)
 }).catch(e=>{
 if(ended(t)||t.status==='已暂停')return
 t.error=e.message||'网络中断'
 if((t.retries||0)<3&&/fetch|网络|中断|尚在写入|连接|load failed/i.test(t.error)){
 t.retries=(t.retries||0)+1;t.status='等待重连'
 setTimeout(()=>{if(t.status==='等待重连'){t.status='排队中';pump()}},1500*t.retries)
 }else{t.status='已暂停';jobsPane.hidden=false}
 }).finally(()=>{t.busy=false;t.finishing=false;checkpoint();paintJobs();pump()})
 }
 repaint()
}
async function queueTransfer({d=current,folderId=fid,directory=path,file,remote,pass,save=false,handle=null}){
 const source=save?'save':'upload',id=hex(randomBytes(24)),label=remote?.name||file.name
 const t={id,d,base:d?.base||'',fid:folderId,dir:directory,file,remote,source,label,status:'排队中',offset:0,total:remote?.size??file.size,name:label,kind:'plain',done:0,parts:[]}
 if(t.total>MAX)throw Error('单文件最大 128 GiB')
 if(pass&&save&&label.toLowerCase().endsWith('.lpad')){
 const first=await readRange(t,0,Math.min(HEAD,t.total))
 if(magic.every((x,i)=>first[i]===x)){
 if(t.total>maxSealed+4096)throw Error('旧版密文超出上限')
 const blob=remote?new Blob([await readRange(t,0,t.total)]):file
 storeLocal(await openFile(blob,pass));return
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
 jobs.unshift(t);checkpoint();paintJobs();pump()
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
 for(const file of files)await queueTransfer({file,d,folderId,directory,pass:/\.lpad$/i.test(file.name)?null:pass})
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
 const d=current,id=fid,dir=path,writable=!!folder()?.write&&mode==='files'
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

function renderList(){
 const trail=$('trail'),list=$('list');lazy.disconnect();trail.replaceChildren(button('根目录',null,()=>go(''),'全部文件'));list.replaceChildren()
 if(path)path.split('/').forEach((s,i,a)=>trail.append('›',button(s,null,()=>go(a.slice(0,i+1).join('/')),s)))
 $('rows').classList.toggle('active',!tiles);$('tiles').classList.toggle('active',tiles)
 list.classList.toggle('tiles',tiles);document.querySelector('.head').hidden=tiles||!fid
 if(!fid){list.append(el('div','暂无可访问的文件夹，请联系主机授权','empty'));return}
 const media=[]
 for(const f of items.slice().sort((a,b)=>b.dir-a.dir||a.name.localeCompare(b.name,'zh'))){
 if(!f.name.toLowerCase().includes($('search').value.toLowerCase()))continue
 const row=el('div','','grid'),actions=el('div',''),full=join(f.name),q={fid,path:full},type=!f.dir&&kind(f.name)
 const obj={name:f.name,size:f.size,src:url(current,'preview',{...q,t:f.time}),download:url(current,'download',q)},save=()=>managedDownload(obj)
 const isMedia=['img','video','audio'].includes(type),pos=isMedia?media.push(obj)-1:-1
 const encrypted=!f.dir&&/\.lpad$/i.test(f.name)
 const name=button(f.name,f.dir?'folder':encrypted?'lock-keyhole':type==='video'?'film':type==='img'?'image':type?'file-text':'file',f.dir?()=>go(full):encrypted?()=>{const pass=secrets.get(autoScope());if(pass)queueTransfer({remote:obj,save:true,pass}).catch(()=>vault(obj));else vault(obj)}:type?()=>isMedia?view(media,pos):view([obj],0):save,f.name);name.className='name'+(f.dir?' dir':'')
 if(tiles&&type&&!isMedia){const mark=el('div','','lp-file-stamp '+type);mark.append(el('strong',type==='word'?'W':type==='slides'?'P':type==='sheet'?'X':type==='pdf'?'PDF':type==='markdown'?'MD':'TXT'),el('small',previewTypes[type]));name.prepend(mark)}
 if(tiles&&(type==='img'||type==='video')){
 const thumb=el(type,'','thumb');thumb.dataset.src=obj.src+(type==='video'?'#t=0.1':'')
 if(type==='video'){thumb.muted=true;thumb.playsInline=true;thumb.preload='metadata';name.append(el('small','▶','play'))}
 thumb.onerror=()=>thumb.remove();name.prepend(thumb);lazy.observe(thumb)
 }
 if(!f.dir)actions.append(button('下载','download',save))
 if(folder()?.write)actions.append(button('重命名','pencil',async()=>{const name=(await nameDialog('重命名',f.name))?.trim();if(name&&name!==f.name)await api('rename',{path:full,name},'')}),button('移到回收目录','trash-2',async()=>{if(confirm('将「'+f.name+'」'+(f.dir?'及其全部内容':'')+'移到主机的 .lanpad-trash？'))await api('delete',{path:full},'')}))
 row.append(name,el('span',f.dir?'文件夹':size(f.size)),el('span',new Date(f.time).toLocaleString('zh-CN',{hour12:false})),actions);list.append(row)
 }
 if(!list.children.length)list.append(el('div',$('search').value?'没有匹配的文件':'文件夹还是空的','empty'))
 icons()
}
for(const id of ['tiles','rows'])$(id).onclick=()=>{localStorage.layout=id;tiles=id==='tiles';renderList()}
$('refresh').onclick=()=>refresh(true);$('search').oninput=renderList
$('mkdir').onclick=async()=>{const name=(await nameDialog('新建文件夹'))?.trim();if(name)await api('mkdir',{path,name},'')}
$('upload').onclick=$('drop').onclick=()=>$('pick').click()
$('pick').onchange=e=>{upload([...e.target.files]);e.target.value=''}
async function upload(files){
 if(!folder()?.write)return
 const pass=secrets.get(autoScope())
 if(!pass&&sessionStorage.getItem('locked.'+autoScope()))return autoDialog(files)
 return enqueueFiles(files,current,fid,path,pass)
}
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')}
$('drop').ondragleave=()=>$('drop').classList.remove('over')
$('drop').ondrop=e=>{e.preventDefault();$('drop').ondragleave();upload([...e.dataTransfer.files])}
setInterval(()=>{if(current?.ready&&mode==='files'&&!document.hidden)refresh()},5000)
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
 $('docs').replaceChildren()
 for(const [id,title] of [...current.titles].sort(([a],[b])=>pinned(b)-pinned(a)||b.localeCompare(a))){
 const name=title||'未命名文档'
 if(!name.toLowerCase().includes($('finddoc').value.toLowerCase()))continue
 const btn=button(name,pinned(id)?'pin':'file-text',()=>openMode(id),name);if(mode===id)btn.className='active';$('docs').append(btn)
 }
 if(isDoc()){
 const name=current.titles.get(mode)||''
 if(document.activeElement!==$('title'))$('title').value=name
 $('crumb').textContent=deviceName(current)+'   /   协作文档   /   '+(name||'未命名文档')
 $('pinDoc').classList.toggle('active',!!pinned(mode));$('pinDoc').title=pinned(mode)?'取消置顶':'置顶'
 }
 icons()
}
function byline(){
 if(!isDoc())return
 const stats=current.stats.get(mode),user=stats?.author||current.info.device
 $('byline').replaceChildren(el('span',user.slice(0,1)),el('small',user),el('small',stats?new Date(stats.time).toLocaleString('zh-CN',{hour12:false})+' 修改':'共享文档'))
}
function stamp(){if(isDoc())current.stats.set(mode,{author:current.stats.get(mode)?.author||current.aw.getLocalState().user.name,time:Date.now()})}
$('pinDoc').onclick=()=>{localStorage.setItem(pinKey(mode),pinned(mode)?0:Date.now());renderDocs()}
$('finddoc').oninput=renderDocs
$('title').oninput=()=>{if(isDoc()){current.titles.set(mode,$('title').value);stamp()}}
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
 $('folderName').textContent=folder()?.name||'共享文件'
 for(const k of ['mkdir','upload','drop','search','refresh','views'])$(k).hidden=!fid
 fileButtons();signature='';renderList();return refresh()
 }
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
 $('read').textContent=readonly?'只读 · 切换编辑':'编辑中 ▾'
 $('insert').hidden=readonly||!isDoc()
 $('writing').classList.toggle('readonly',readonly);$('menu').hidden=true;words()
}
$('read').onclick=()=>{readonly=!readonly;reading()}
function words(){
 $('words').textContent=(editor.getLength()-1)+' 字符 · 自动保存至 '+deviceName(current)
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
 const v=await request(d,'attach',{fid:root.id,path,name:item.name},'')
 if(editor===ed&&!readonly)addEmbed(d,ed,point,v)
 },item.name))
 }
 }catch(e){list.append(el('p',e.message))}
 }
 icons()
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
 const v=await request(d,'attach',{name:f.name},f)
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
icons();init()
