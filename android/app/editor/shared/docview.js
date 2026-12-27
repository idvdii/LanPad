import {category,suffix,limit,decode} from './formats.js'
import {office,el} from './office.js'
import {binary} from './binary.js'
import {marked} from 'marked'
import DOMPurify from 'dompurify'
const btn=(s,fn)=>{const b=el('button','',s);b.type='button';b.onclick=fn;return b}
const tag=(label,wrap)=>{const n=el('span','pv-muted',label);wrap.appendChild(n);return n}
const alphabet=n=>n<26?String.fromCharCode(65+n):alphabet(Math.floor(n/26)-1)+alphabet(n%26)
function splitCSV(text,sep){
 const rows=[];let part='',row=[],quote=false,count=0,started=false
 for(let i=0;i<text.length;i++){
  const ch=text[i]
  if(ch==='"'&&(quote||!started)){
   if(quote&&text[i+1]==='"'){part+='"';i++}else quote=!quote
   started=true
  }else if(!quote&&(ch===sep||ch==='\n'||ch==='\r')){
   row.push(part);part='';started=false;count++
   if(ch!==sep){rows.push(row);row=[];if(ch==='\r'&&text[i+1]==='\n')i++}
   if((rows.length>=5000||count>=60000)&&i+1<text.length){
    if(row.length)rows.push(row)
    return {rows,truncated:true}
   }
  }else{part+=ch;started=true}
 }
 if(quote)throw Error('表格引号未闭合')
 if(started||row.length){row.push(part);rows.push(row)}
 return {rows}
}
function richText(b){
 const src=decode(b,'windows-1252')
 const chars=[]
 let skip=false,levels=[],uc=1
 const token=/\\([a-zA-Z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\(.)|([{}])|([^\\{}]+)/gi
 let t
 while((t=token.exec(src))){
  const [,key,value,hex,literal,brace,plain]=t
  if(brace==='{'){levels.push([skip,uc]);continue}
  if(brace==='}'){[skip,uc]=levels.pop()||[false,1];continue}
  if(literal==='*'||/^(fonttbl|colortbl|stylesheet|info|pict|object|filetbl|fldinst|header|footer)$/.test(key))skip=true
  if(skip)continue
  if(key==='uc')uc=Math.max(0,Math.min(8,+value||0))
  if(key==='u'){chars.push(String.fromCharCode(Number(value)&65535));token.lastIndex+=uc}
  if(key==='par'||key==='line')chars.push('\n')
  if(key==='tab'||key==='cell')chars.push('\t')
  if(plain)chars.push(plain.replace(/[\r\n]/g,''))
  if(literal)chars.push(literal)
  if(hex)chars.push(String.fromCharCode(parseInt(hex,16)))
 }
 return chars.join('')
}
function markdown(text){
 if(text.length>1500000)throw Error('大文件请使用原文模式查看')
 const renderer=new marked.Renderer()
 renderer.html=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
 renderer.image=(_src,_title,alt)=>'['+(alt||'图片')+']'
 const safe=DOMPurify.sanitize(marked.parse(text,{renderer,gfm:true,breaks:true}),{
  ALLOWED_TAGS:['h1','h2','h3','h4','h5','h6','blockquote','pre','code','p','em','strong','del','ul','ol','li','hr','br','table','thead','tbody','tr','th','td','a','input','s'],
  ALLOWED_ATTR:['checked','disabled','type','align','start'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,RETURN_DOM_FRAGMENT:true})
 for(const input of safe.querySelectorAll('input')){input.type='checkbox';input.disabled=true}
 for(const table of safe.querySelectorAll('table')){
  const wrap=el('div','pv-tablewrap');table.parentNode.insertBefore(wrap,table);wrap.appendChild(table)
 }
 return safe
}
export function renderDocument(container,name,bytes){
 const type=category(name),ext=suffix(name)
 if(bytes.byteLength>limit(name))throw Error('文件超出预览大小，可下载原件查看')
 const shell=el('div','pv-root'),tools=el('div','pv-tools'),pager=el('div','pv-tools pv-pager'),viewport=el('div','pv-viewport')
 pager.hidden=true
 container.textContent='';shell.append(tools,pager,viewport);container.appendChild(shell)
 let off=()=>{},released=false
 const cleanup=()=>{released=true;off();shell.remove()}
 const write=node=>{
  pager.hidden=true;pager.textContent=''
  viewport.textContent='';viewport.scrollTop=viewport.scrollLeft=0;viewport.appendChild(node)
 }
 const message=s=>write(el('p','pv-message',s))
 const chooser=(list,change,label)=>{
  const select=el('select')
  for(const label of list)select.appendChild(el('option','',label))
  select.setAttribute('aria-label',label)
  select.onchange=()=>change(select.selectedIndex);tools.appendChild(select);return select
 }
 // A 5,000-row worksheet can cost tens of thousands of DOM nodes. Keep the
 // parsed values for page changes but only lay out a bounded window of rows.
 function pagination(pages,render,label){
  let current=0
  const show=page=>{
   if(released||page<0||page>=pages)return
   current=page
   prev.disabled=page===0;next.disabled=page+1===pages
   range.selectedIndex=page
   render(page);viewport.scrollTop=viewport.scrollLeft=0
  }
  const prev=btn('上一页',()=>show(current-1)),next=btn('下一页',()=>show(current+1))
  const range=el('select')
  range.setAttribute('aria-label','跳转到指定页')
  for(let i=0;i<pages;i++)range.appendChild(el('option','',label(i)))
  range.onchange=()=>show(range.selectedIndex)
  pager.append(prev,range,next);pager.hidden=false;show(0)
 }
 function displayTable(tab){
  const table=el('table','pv-grid')
  const rows=tab.rows
  let width=0;for(const row of rows)width=Math.max(width,row?.length||0)
  const truncated=tab.truncated||width>128
  width=Math.min(width,128)
  if(!rows.length||!width)return message(truncated?'内容超过预览范围，请查看原文件。':'（空表格）')
  const head=table.createTHead().insertRow()
  head.appendChild(el('th'))
  for(let j=0;j<width;j++)head.appendChild(el('th','',alphabet(j)))
  const body=table.createTBody()
  const holder=el('div','pv-grid-scroll')
  if(truncated)holder.appendChild(el('div','pv-limit','部分内容超过预览范围，请查看原文件。'))
  holder.appendChild(table);write(holder)
  const size=Math.min(250,Math.floor(2048/width)),pages=Math.ceil(rows.length/size)
  const end=page=>Math.min(rows.length,(page+1)*size)
  const draw=page=>{
   const fragment=document.createDocumentFragment()
   for(let i=page*size;i<end(page);i++){
    const row=el('tr');row.appendChild(el('th','',i+1))
    for(let j=0;j<width;j++)row.insertCell().textContent=rows[i]?.[j]??''
    fragment.appendChild(row)
   }
   body.textContent='';body.appendChild(fragment)
  }
  if(pages===1)draw(0)
  else pagination(pages,draw,page=>(page*size+1)+'–'+end(page)+' / '+rows.length+' 行')
 }
 function plainText(text){
  const pre=el('pre','pv-plain')
  write(pre)
  if(text.length<=120000){pre.textContent=text||'（空文件）';return}
  // Split adjacent to a line ending where possible. Avoid cutting an emoji
  // or a CRLF pair when the document is a single very long line.
  const boundaries=[0]
  let start=0
  while(start+100000<text.length){
   let stop=start+100000
   const newline=text.lastIndexOf('\n',stop)
   if(newline>=stop-10000)stop=newline+1
   else if(/[\uD800-\uDBFF\r]/.test(text[stop-1]))stop++
   boundaries.push(stop);start=stop
  }
  if(start!==text.length)boundaries.push(text.length)
  const pages=boundaries.length-1
  pagination(pages,i=>{pre.textContent=text.slice(boundaries[i],boundaries[i+1])},i=>
   '第 '+(i+1)+' / '+pages+' 段')
 }
 function asText(){
  const markdownFile=type==='markdown',csv=ext==='csv'||ext==='tsv'
  let text='',raw=!markdownFile&&!csv
  const view=()=>{
   try{
    if(!raw&&csv)return displayTable(splitCSV(text,ext==='tsv'?'\t':','))
    if(!raw&&markdownFile){const paper=el('article','pv-paper');paper.appendChild(markdown(text));write(paper)}
    else plainText(text)
   }catch(e){message('暂时无法排版这份文档，可切换至原文查看。')}
  }
  const enc=['auto','utf-8','gb18030','utf-16le','utf-16be','big5','windows-1252']
  const read=i=>{text=decode(bytes,enc[i]);view()}
  if(markdownFile||csv){
   const toggle=btn('查看原文',()=>{raw=!raw;toggle.textContent=raw?'排版预览':'查看原文';view()})
   tools.appendChild(toggle)
  }
  chooser(['自动编码','UTF-8','GBK / GB18030','UTF-16 LE','UTF-16 BE','Big5','西欧'],read,'文本编码')
  const wrap=btn('换行',()=>{viewport.classList.toggle('pv-no-wrap');wrap.textContent=viewport.classList.contains('pv-no-wrap')?'自动换行':'不换行'})
  wrap.textContent='不换行';if(!markdownFile&&!csv)tools.appendChild(wrap)
  read(0)
 }
 function slides(data){
  const n=data.count||data.pages?.length
  if(!n)throw Error('演示文稿中没有可显示的内容')
  let i=0,surface,holder,zoom=1
  const fit=()=>{
   if(!surface||released)return
   const r=Math.max(.2,Math.min(1.55,(viewport.clientWidth-24)/1000,(viewport.clientHeight-34)/parseFloat(surface.style.height)))*zoom
   surface.style.transform='scale('+r+')';holder.style.width=1000*r+'px';holder.style.height=parseFloat(surface.style.height)*r+'px'
  }
  const show=j=>{
   if(j<0||j>=n||released)return
   i=j;number.textContent=(i+1)+' / '+n;prev.disabled=i===0;next.disabled=i===n-1
   if(data.slide){
    try{
     surface=data.slide(i);holder=el('div','pv-slide-box');holder.appendChild(surface)
     const center=el('div','pv-stage');center.appendChild(holder)
     write(center);fit();requestAnimationFrame(fit)
    }catch{message('此页含不支持的内容，可以继续翻页')}
   }else write(el('article','pv-paper pv-raw',data.pages[i]))
  }
  const prev=btn('上一页',()=>show(i-1)),next=btn('下一页',()=>show(i+1)),number=el('span','pv-number')
  tools.append(prev,number,next)
  if(data.slide){
   const enlarge=btn('放大',()=>{zoom=zoom===1?1.75:zoom===1.75?2.5:1;enlarge.textContent=zoom===2.5?'适应':'放大';fit()})
   tools.appendChild(enlarge)
  }
  let sx,sy
  viewport.addEventListener('touchstart',e=>{if(e.touches.length===1){sx=e.touches[0].clientX;sy=e.touches[0].clientY}else sx=null},{passive:true})
  viewport.addEventListener('touchend',e=>{if(sx==null||zoom!==1)return;const x=e.changedTouches[0].clientX-sx,y=e.changedTouches[0].clientY-sy;if(Math.abs(x)>64&&Math.abs(y)<38)show(i+(x>0?-1:1));sx=null},{passive:true})
  const onKey=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();show(i+(e.key==='ArrowLeft'?-1:1))}}
  document.addEventListener('keydown',onKey,true);window.addEventListener('resize',fit)
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(fit):null;observer?.observe(viewport)
  off=()=>{window.removeEventListener('resize',fit);document.removeEventListener('keydown',onKey,true);observer?.disconnect();data.dispose?.()}
  show(0)
 }
 try{
  if(type==='markdown'||type==='text'||['csv','tsv'].includes(ext))asText()
  else if(ext==='rtf'||(type==='word'&&bytes[0]===123&&bytes[1]===92)){
   tag('RTF · 文字预览',tools);write(el('article','pv-paper pv-raw',richText(bytes)))
  }else{
   const zip=bytes[0]===80&&bytes[1]===75
   const data=zip?office(bytes,type):binary(bytes,type)
   off=()=>data.dispose?.()
   if(data.slide||data.pages){slides(data);if(!data.slide)tag('文字预览',tools)}
   else if(data.sheets){
    const show=i=>displayTable({...data.sheets[i],truncated:data.truncated||data.sheets[i].truncated})
    chooser(data.sheets.map(s=>s.name),show,'工作表');tag('显示 '+data.sheets.length+' 张表',tools);show(0)
   }else{
    tag(zip?'文档预览':'文字预览',tools)
    let size=100
    const resize=dir=>{size=Math.max(75,Math.min(size+dir,200));viewport.style.fontSize=size+'%'}
    tools.append(btn('A−',()=>resize(-15)),btn('A＋',()=>resize(15)))
    write(data.root||el('article','pv-paper pv-raw',data.plain))
   }
  }
 }catch(e){message(/[\u4e00-\u9fff]/.test(e.message)?e.message:'文件格式不支持或内容损坏，请下载原件查看。')}
 return cleanup
}
