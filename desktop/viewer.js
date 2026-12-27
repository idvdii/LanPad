import {category,types,limit} from './shared/formats.js'
import {renderDocument} from './shared/docview.js'
import {readPreview} from './shared/preview-bytes.js'
const $=id=>document.getElementById(id)
const make=(tag,text,cls)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node}
const control=(title,fn)=>{const b=make('button',title);b.type='button';b.onclick=fn;return b}
export function nameDialog(title,initial=''){
 return new Promise(resolve=>{
  const panel=make('dialog',null,'lp-entry-dialog'),form=make('form'),label=make('h3',title),field=make('input'),row=make('div',null,'row')
  form.method='dialog';field.value=initial;field.placeholder=title;field.setAttribute('aria-label',title);field.required=true
  const submit=make('button','确定','primary');submit.type='submit'
  row.append(control('取消',()=>panel.close()),submit);form.append(label,field,row)
  field.oninput=()=>field.setCustomValidity('')
  form.onsubmit=e=>{
   e.preventDefault()
   if(!field.value.trim()){
    field.setCustomValidity('请输入内容，不能只填空格。');field.reportValidity();return
   }
   panel.close('ok')
  }
  panel.setAttribute('aria-label',title)
  panel.appendChild(form);document.body.appendChild(panel)
  panel.onclose=()=>{resolve(panel.returnValue==='ok'?field.value:null);panel.remove()}
  panel.showModal();field.focus();field.select()
 })
}
export function previewer(save){
 const dialog=$('viewer'),screen=$('screen'),tools=make('div',null,'pv-actions')
 const label=make('span','','pv-format')
 dialog.setAttribute('aria-labelledby','filename')
 tools.setAttribute('role','group');tools.setAttribute('aria-label','图片缩放')
 $('filename').after(label,tools)
 let gallery=[],index=0,release=()=>{},controller=null,epoch=0,zoom=null
 function clear(){
  epoch++;controller?.abort();controller=null;zoom=null
  release();release=()=>{};tools.textContent='';screen.textContent=''
 }
 function info(text){
  const message=make('div',text,'pv-feedback');message.setAttribute('role','status')
  screen.replaceChildren(message)
 }
 function photo(f){
  const img=make('img',null,'pv-photo')
  let scale=1,x=0,y=0,start
  function draw(){
   if(!img.naturalWidth||!img.naturalHeight)return
   const fit=Math.min(screen.clientWidth/img.naturalWidth,screen.clientHeight/img.naturalHeight)
   const maxX=Math.max(0,(img.naturalWidth*fit*scale-screen.clientWidth)/2)
   const maxY=Math.max(0,(img.naturalHeight*fit*scale-screen.clientHeight)/2)
   x=Math.min(maxX,Math.max(-maxX,x));y=Math.min(maxY,Math.max(-maxY,y))
   img.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')'
   img.style.cursor=scale>1?'grab':'zoom-in'
   reset.textContent=Math.round(scale*100)+'%'
  }
  zoom=(v,cx=0,cy=0)=>{
   const next=Math.min(12,Math.max(1,scale*v))
   x=cx-(cx-x)*next/scale;y=cy-(cy-y)*next/scale;scale=next;draw()
  }
  const reset=control('100%',()=>zoom(1/scale)),smaller=control('−',()=>zoom(1/1.35)),larger=control('＋',()=>zoom(1.35))
  for(const [button,title] of [[reset,'恢复适应窗口'],[smaller,'缩小图片'],[larger,'放大图片']]){
   button.setAttribute('aria-label',title);button.title=title
  }
  tools.append(smaller,reset,larger)
  const observer=new ResizeObserver(draw)
  observer.observe(screen)
  img.onload=draw;img.onerror=()=>{tools.textContent='';zoom=null;info('当前图片无法解码，请下载原件查看')}
  img.ondblclick=e=>{const r=screen.getBoundingClientRect();zoom(scale>1?1/scale:2.5,e.clientX-r.x-r.width/2,e.clientY-r.y-r.height/2)}
  img.onwheel=e=>{e.preventDefault();const r=screen.getBoundingClientRect();zoom(e.deltaY<0?1.18:1/1.18,e.clientX-r.x-r.width/2,e.clientY-r.y-r.height/2)}
  img.draggable=false;img.alt=f.name
  img.onpointerdown=e=>{if(scale===1)return;img.setPointerCapture(e.pointerId);start={x:e.clientX-x,y:e.clientY-y}}
  img.onpointermove=e=>{if(start){x=e.clientX-start.x;y=e.clientY-start.y;draw()}}
  img.onpointerup=img.onpointercancel=()=>{start=null}
  img.src=f.src;screen.appendChild(img);release=()=>{observer.disconnect();img.onload=img.onerror=null;img.removeAttribute('src')}
 }
 async function doc(f,type,seq){
  const max=limit(f.name)
  if(f.size>max)return info('文件超过 '+(max/1048576)+' MiB 的预览上限，请下载原件。')
  info('正在读取文件…')
  const request=controller=new AbortController()
  try{
   const response=await fetch(f.download,{signal:request.signal})
   if(seq!==epoch)return
   const bytes=await readPreview(response,f.name,f.size)
   if(seq!==epoch)return
   if(type==='pdf'){
    if(!new TextDecoder().decode(bytes.subarray(0,1024)).includes('%PDF-'))throw Error('该文件不是有效 PDF')
    const blob=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}))
    const frame=make('iframe');frame.title=f.name;frame.src=blob
    screen.replaceChildren(frame);release=()=>{frame.remove();URL.revokeObjectURL(blob)}
   }else release=renderDocument(screen,f.name,bytes)
  }catch(e){
   if(seq===epoch)info(/[\u4e00-\u9fff]/.test(e.message)?e.message:'文件读取中断，请检查设备连接后重试。')
  }finally{if(request===controller)controller=null}
 }
 function open(files,i){
  if(!files.length)return
  clear();gallery=files;index=(i+files.length)%files.length
  const f=files[index],type=category(f.name)
  $('filename').title=$('filename').textContent=f.name;label.textContent=types[type]||'文件'
  $('saveFile').onclick=()=>{dialog.close();save(f)}
  const media=['img','audio','video'].includes(type)
  dialog.classList.toggle('file-view',!media)
  $('arrows').hidden=files.length<=1;$('counter').textContent=(index+1)+' / '+files.length
  if(!dialog.open)dialog.showModal()
  if(type==='img')photo(f)
  else if(type==='video'||type==='audio'){
   const player=make(type);player.controls=true;player.playsInline=true;player.autoplay=true
   player.onerror=()=>info('系统不支持这段音视频的编码，可下载原件后打开。')
   player.src=f.src;screen.appendChild(player)
   release=()=>{player.onerror=null;player.pause();player.removeAttribute('src');player.load()}
  }else doc(f,type,epoch)
 }
 $('prev').onclick=()=>open(gallery,index-1);$('next').onclick=()=>open(gallery,index+1)
 $('dismiss').onclick=()=>dialog.close()
 dialog.onclose=()=>{
  if(dialog.open)return
  clear();gallery=[];$('saveFile').onclick=null
 }
 dialog.onkeydown=e=>{
  if(['VIDEO','AUDIO','SELECT','INPUT'].includes(e.target.tagName))return
  if(gallery.length>1&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();open(gallery,index+(e.key==='ArrowLeft'?-1:1))}
  else if(zoom&&['+','=','-'].includes(e.key)){e.preventDefault();zoom(e.key==='-'?1/1.25:1.25)}
 }
 return open
}
