import './compat.js'
import {mountTables,blockFormats} from './shared/blocks.js'
import {reconnectUpdate} from './shared/sync.js'
import * as Y from 'yjs'
import Quill from 'quill'
import {QuillBinding} from 'y-quill'
const $=id=>document.getElementById(id)
const doc=new Y.Doc(),titles=doc.getMap('titles'),stats=doc.getMap('stats')
let binding=null,editor=null,active='',ready=false,blocked=false
function send(update){
 const body=new Uint8Array(update.length+1);body[0]=1;body.set(update,1)
 if(typeof body.toBase64==='function'){Pad.send(body.toBase64());return}
 let s=''
 for(let i=0;i<body.length;i+=8192)s+=String.fromCharCode.apply(null,body.subarray(i,i+8192))
 Pad.send(btoa(s))
}
doc.on('update',(b,origin)=>{if(ready&&!blocked&&origin!=='remote')send(b)})
const validAsset=v=>v&&typeof v.name==='string'&&v.name.length<=255&&/^[0-9a-f]{48}$/.test(v.id)&&!/[\\/\x00]/.test(v.name)
class Embed extends Quill.import('blots/embed'){
 static create(v){
  const e=super.create()
  e.dataset.value=JSON.stringify(v||{})
  if(!validAsset(v)){e.textContent='附件信息不完整';return e}
  const picture=/\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(v.name)
  e.setAttribute('role','button');e.tabIndex=0;e.setAttribute('aria-label','查看 '+v.name)
  if(picture){
   e.classList.add('picture')
   const img=document.createElement('img')
   img.alt=v.name;img.loading='lazy';img.decoding='async'
   const help=document.createElement('span');help.textContent='正在载入图片…'
   img.onload=()=>{help.hidden=true}
   img.onerror=()=>{img.hidden=true;help.hidden=false;help.textContent='查看原图 · '+v.name}
   e.append(img,help);img.src='https://lanpad.invalid/asset/'+v.id+'?name='+encodeURIComponent(v.name)
  }else e.textContent='附件  ·  '+v.name+'  ›'
  const show=evt=>{evt.preventDefault();evt.stopPropagation();Pad.openAsset?.(v.id,v.name)}
  e.onclick=show;e.onkeydown=evt=>{if(evt.key==='Enter'||evt.key===' ')show(evt)}
  return e
 }
 static value(e){return JSON.parse(e.dataset.value)}
}
Embed.blotName='attachment';Embed.tagName='SPAN';Embed.className='attachment'
Quill.register(Embed)
function list(){
 if(active){
  if(active!=='note'&&document.activeElement!==$('title'))$('title').value=titles.get(active)||''
  return
 }
 const l=$('documents'),items=document.createDocumentFragment()
 const search=$('search').value.trim().toLowerCase()
 let count=0
 const keys=Array.from(titles.keys()).sort((a,b)=>(stats.get(b)?.time||0)-(stats.get(a)?.time||0))
 for(const id of keys){
  if(!/^(?:first|d[0-9]+-[0-9]+)$/.test(id))continue
  const title=String(titles.get(id)||'未命名文档')
  if(!title.toLowerCase().includes(search))continue
  const b=document.createElement('button'),icon=document.createElement('span'),main=document.createElement('span'),arrow=document.createElement('span')
  icon.className='file';icon.textContent='≡';main.textContent=title;arrow.className='arrow';arrow.textContent='›'
  icon.setAttribute('aria-hidden','true');arrow.setAttribute('aria-hidden','true')
  b.append(icon,main,arrow);b.onclick=()=>openDoc(id);items.appendChild(b);count++
 }
 l.textContent='';l.appendChild(items)
 $('noItems').hidden=count>0||!ready
 $('noItems').textContent=search?'没有匹配的文档':'还没有协作文档'
}
let listFrame
function scheduleList(){
 if(listFrame)return
 listFrame=requestAnimationFrame(()=>{listFrame=null;list()})
}
$('search').oninput=scheduleList
let tables=null,last={index:0,length:0},pending=null,number=0,bookmark=null
function here(){
 const r=editor.getSelection()||last,n=editor.getLength()-1
 const index=Math.max(0,Math.min(r.index,n))
 return {index,length:Math.min(r.length,n-index)}
}
function anchor(range){
 const text=doc.getText(active)
 return [range.index,range.index+range.length].map(index=>Y.createRelativePositionFromTypeIndex(text,index))
}
function restore(pair){
 if(!pair)return here()
 const [lo,hi]=pair.map(pos=>Y.createAbsolutePositionFromRelativePosition(pos,doc)?.index)
 return lo==null?here():{index:lo,length:Math.max(0,(hi??lo)-lo)}
}
function hide(){
 $('panel').hidden=true;bookmark=null
}
function focus(range){
 editor.focus({preventScroll:true});editor.setSelection(range,'silent');last=range
}
function apply(name,value,range){
 if(!editor||!active||blocked)return
 hide()
 if(name==='undo'||name==='redo'){editor.history[name]();return}
 if(name==='table'){document.activeElement?.blur();tables?.picker(range.index);return}
 if(name==='picture'||name==='attachment'){
  if(pending){toast('还有一项附件正在处理中');return}
  if(!Pad.pick){toast('请更新同桌后再插入');return}
  pending={ticket:String(++number),point:anchor(range),id:active}
  document.activeElement?.blur();Pad.pick(pending.ticket,name==='picture');return
 }
 // Block embeds cannot accept paragraph formats. Keep the table intact and
 // create a line beside it when a reopened document starts with a table.
 const [line]=editor.getLine(range.index)
 if(!range.length&&['grid','divider'].includes(line?.statics?.blotName)&&name!=='divider'){
  const after=range.index+1
  if(after>=editor.getLength()||editor.getText(after,1)!=='\n')editor.insertText(after,'\n','user')
  range={index:after,length:0}
 }
 focus(range)
 const format=editor.getFormat(range)
 if(name==='divider'){
  editor.insertEmbed(range.index,'divider',true,'user')
  editor.setSelection(Math.min(editor.getLength()-1,range.index+1),0)
 }else if(name==='clean'){
  if(range.length)editor.removeFormat(range.index,range.length,'user')
  else for(const f of ['bold','italic','underline','strike','link','color','background','code','script','list','blockquote','header','callout','code-block','align','indent'])editor.format(f,false,'user')
 }else if(name==='paragraph'){
  for(const k of ['header','blockquote','code-block','callout','list'])if(format[k])editor.format(k,false,'user')
 }else if(name==='list'&&value==='check'){
  editor.format('list',['checked','unchecked'].includes(format.list)?false:'unchecked','user')
 }else if(name==='indent'){
  editor.format(name,value,'user')
 }else{
  const next=value===undefined?!format[name]:(format[name]===value?false:value)
  editor.format(name,next,'user')
 }
}
let toastTimer
function toast(s){$('hint').textContent=s;$('hint').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('hint').hidden=true},2800)}
window.assetResult=(ticket,value)=>{
 if(pending?.ticket!==ticket)return
 const job=pending;pending=null
 if(blocked||!validAsset(value))return
 if(!titles.has(job.id)){toast('原文档已被移除');return}
 const point=Y.createAbsolutePositionFromRelativePosition(job.point[0],doc)
 if(!point||point.type!==doc.getText(job.id)){toast('原插入位置已变动，请重新插入');return}
 if(editor&&active===job.id){
  editor.insertEmbed(point.index,'attachment',value,'user')
  editor.setSelection(point.index+1,0,'silent');editor.scrollSelectionIntoView()
 }else point.type.insertEmbed(point.index,{attachment:value})
 stamp(job.id);toast('已插入 '+value.name)
}
const tools=[
 ['段落',[['正文','paragraph'],['标题 1','header',1],['标题 2','header',2],['标题 3','header',3],['标题 4','header',4],['标题 5','header',5],['标题 6','header',6],['引用','blockquote']]],
 ['插入',[['表格','table'],['图片','picture'],['文件附件','attachment'],['分割线','divider'],['待办','list','check'],['项目列表','list','bullet'],['数字列表','list','ordered'],['代码块','code-block']]],
 ['文字',[['粗体','bold'],['斜体','italic'],['下划线','underline'],['删除线','strike'],['行内代码','code'],['上标','script','super'],['下标','script','sub'],['链接','url']]],
 ['排版',[['靠左','align',false],['居中','align','center'],['靠右','align','right'],['两端对齐','align','justify'],['减少缩进','indent','-1'],['增加缩进','indent','+1'],['清除格式','clean']]],
 ['高亮块',[['薄荷','callout','mint'],['浅蓝','callout','blue'],['琥珀','callout','amber'],['浅红','callout','red']]],
 ['文字颜色',[['默认','color',false],['绿色','color','#0a8065'],['蓝色','color','#205ad9'],['红色','color','#ce3434']]],
 ['文字底色',[['清除','background',false],['浅绿','background','#ccf4df'],['浅黄','background','#ffed9e'],['粉色','background','#ffdfdf']]]
]
function add(root,tag,text,action){
 const e=document.createElement(tag);e.textContent=text
 if(action){e.type='button';e.onmousedown=ev=>ev.preventDefault();e.onclick=action}
 root.appendChild(e);return e
}
function panel(mode){
 if(!editor||blocked&&mode!=='outline')return
 const range=here(),format=editor.getFormat(range)
 bookmark=anchor(range);document.activeElement?.blur()
 const body=$('actions');body.textContent='';$('panel').hidden=false
 if(mode==='outline'){
  $('sheetTitle').textContent='文档目录'
  for(const heading of editor.root.querySelectorAll('h1,h2,h3,h4,h5,h6')){
   const b=add(body,'button',heading.textContent||'未命名标题',()=>{hide();heading.scrollIntoView({block:'start'})})
   b.className='toc';b.style.paddingLeft=(12+(+heading.tagName[1]-1)*14)+'px'
  }
  if(!body.children.length)add(body,'p','设置标题后，就能在这里跳转到对应段落。')
 }else{
  $('sheetTitle').textContent='格式与插入'
  for(const [title,items] of tools){
   add(body,'h3',title)
   const group=add(body,'div','');group.className='choices'
   for(const [label,name,value] of items){
    const b=add(group,'button',label,()=>{
     if(name==='url'){linkSheet();return}
     apply(name,value,restore(bookmark))
    })
    let pressed=value===undefined?!!format[name]:format[name]===value
    if(name==='list'&&value==='check')pressed=['unchecked','checked'].includes(format.list)
    if(pressed)b.className='selected'
    if(name==='color'&&value)b.style.color=value
    if(name==='background'&&value)b.style.background=value
   }
  }
  add(body,'p','插入的图片和文件会复制到电脑，文档协作者可查看。')
 }
 body.scrollTop=0
}
function linkSheet(){
 const body=$('actions'),range=restore(bookmark)
 body.textContent='';$('sheetTitle').textContent='添加链接'
 const url=add(body,'input','');url.type='url';url.placeholder='https://';url.setAttribute('aria-label','链接地址');url.value=editor.getFormat(range).link||''
 const actions=add(body,'div','');actions.className='linkBtns'
 add(actions,'button','移除链接',()=>{apply('link',false,restore(bookmark))})
 const save=()=>{
  const address=url.value.trim()
  if(!/^https?:\/\/[^\s]+$/i.test(address)){toast('请输入 http 或 https 网址');return}
  const range=restore(bookmark)
  if(!range.length){
   hide();focus(range);editor.insertText(range.index,address,{link:address},'user');editor.setSelection(range.index+address.length,0);return
  }
  hide();focus(range);editor.format('link',address,'user')
 }
 add(actions,'button','完成',save);url.onkeydown=e=>{if(e.key==='Enter')save()};url.focus()
}
$('cancelPanel').onclick=hide
$('panel').onclick=e=>{if(e.target===$('panel'))hide()}
$('outline').onmousedown=e=>e.preventDefault()
$('outline').onclick=()=>panel('outline')
$('tools').onmousedown=e=>e.preventDefault()
$('tools').onclick=e=>{
 const btn=e.target.closest('button');if(!btn||!editor)return
 const name=btn.dataset.name
 if(name==='format'){panel('format');return}
 apply(name,undefined,here())
}

let timer
function openDoc(id){
 if(!ready||active||id!=='note'&&!titles.has(id))return
 active=id
 const note=id==='note'
 $('home').hidden=true;$('detail').hidden=false
 $('backTitle').textContent=note?'实时文本':'协作文档';$('tools').hidden=note||blocked;$('title').hidden=note;$('outline').hidden=note
 $('title').value=note?'':titles.get(id)||''
 $('editor').textContent=''
 editor=new Quill($('editor'),{
  theme:null,
  placeholder:note?'在这里输入，电脑上也能看到…':'开始写作…',
  formats:note?[]:['bold','italic','underline','strike','header','list','blockquote','align','color','background','code-block','link','attachment','code','indent','script',...blockFormats],
  modules:{toolbar:false,history:{userOnly:true}}
 })
 binding=new QuillBinding(doc.getText(id),editor)
 editor.history.clear()
 editor.enable(!blocked)
 editor.root.setAttribute('aria-label',note?'实时文本':'文档正文')
 editor._lpId=id;last={index:0,length:0}
 if(!note)tables=mountTables(editor,doc,()=>stamp(id))
 editor.on('selection-change',range=>{if(range)last=range})
 editor.on('text-change',(a,b,src)=>{
  if(src!=='user'||note||blocked)return
  clearTimeout(timer);timer=setTimeout(()=>{timer=null;if(active===id)stamp(id)},800)
 })
 Pad.inside(true)
}
function stamp(id){if(!blocked)stats.set(id,{time:Date.now(),author:stats.get(id)?.author||'Android'})}
window.toList=()=>{
 const picker=document.querySelector('.lp-pick-cover')
 if(picker){picker.click();return}
 if(!$('panel').hidden){hide();return}
 if(timer){clearTimeout(timer);timer=null;if(active&&active!=='note')stamp(active)}
 tables?.destroy();tables=null
 if(binding)binding.destroy()
 binding=null;active='';editor=null
 document.activeElement?.blur()
 $('editor').textContent='';$('editor').className=''
 $('detail').hidden=true;$('home').hidden=false
 Pad.inside(false);list()
}
$('title').oninput=()=>{
 if(active&&active!=='note'&&!blocked)doc.transact(()=>{titles.set(active,$('title').value);stamp(active)})
}
$('title').onblur=()=>{if(active&&active!=='note')$('title').value=titles.get(active)||''}
$('title').onkeydown=e=>{
 if(e.key==='Enter'&&!e.isComposing&&editor){e.preventDefault();editor.focus();editor.setSelection(0)}
}
$('back').onclick=window.toList
$('note').onclick=()=>openDoc('note')
$('new').onclick=()=>{
 if(!ready||blocked)return
 const id='d'+Date.now()+'-'+doc.clientID
 doc.transact(()=>{titles.set(id,'');stamp(id)})
 $('search').value='';openDoc(id);$('title').focus()
}
titles.observe(scheduleList)
stats.observe(()=>{if(!active)scheduleList()})
function status(s){
 for(const e of document.querySelectorAll('.state')){
  e.textContent=s
  e.classList.toggle('warning',blocked||/异常|失败|重连|断开|无法/.test(s))
 }
}
window.syncState=s=>{if(!blocked)status(s)}
// A skipped update invalidates the local history. Keep the visible text
// available to copy, but do not resume editing until a fresh WebView loads.
window.syncBlocked=message=>{
 if(blocked)return
 blocked=true;pending=null
 Pad.blocked?.()
 clearTimeout(timer);timer=null
 hide();document.querySelector('.lp-pick-cover')?.click()
 $('tools').hidden=true;$('new').disabled=true;$('title').readOnly=true
 editor?.disable();tables?.refresh()
 status('同步暂停')
 for(const banner of document.querySelectorAll('.blocked')){
  banner.textContent=message||'同步暂停。请复制未保存的内容，再重新连接。'
  banner.hidden=false
 }
}
window.rx=s=>{
 if(blocked)return
 try{
  let bytes
  if(typeof Uint8Array.fromBase64==='function')bytes=Uint8Array.fromBase64(s)
  else{
   const b=atob(s)
   bytes=new Uint8Array(b.length)
   for(let i=0;i<b.length;i++)bytes[i]=b.charCodeAt(i)
  }
  const type=bytes[0]
  if(bytes.length<3||type!==0&&type!==1)throw Error('无法读取同步数据')
  const u=bytes.subarray(1)
  Y.applyUpdate(doc,u,'remote')
  if(type===0){
   const delta=reconnectUpdate(doc,u,!ready)
   ready=true
   send(delta)
   $('note').disabled=$('new').disabled=false;scheduleList()
  }
 }catch{window.syncBlocked('同步数据不完整。请复制未保存的内容，再重新连接。')}
}
document.addEventListener('click',e=>{if(e.target.closest('a'))e.preventDefault()},true)
Pad.ready()
