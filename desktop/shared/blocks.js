// A Quill block stores only the table id. Rows, columns and cell text have
// independent Yjs identities, so two editors can change different cells at once.
import * as Y from 'yjs'
import Quill from 'quill'
import gridStyle from './grid.skin'
const BlockEmbed=Quill.import('blots/block/embed')
const Block=Quill.import('blots/block')
const make=(tag,cls='',text)=>{const n=document.createElement(tag);n.className=cls;if(text!=null)n.textContent=text;return n}
const add=(root,tag,cls,text)=>{const n=make(tag,cls,text);root.appendChild(n);return n}
const btn=(root,label,title,run)=>{
 const b=add(root,'button','',label);b.type='button';b.title=title;b.setAttribute('aria-label',title)
 b.onmousedown=e=>e.preventDefault();b.onclick=e=>{e.preventDefault();run(b)}
 return b
}
const key=()=>Array.from(crypto.getRandomValues(new Uint32Array(3)),n=>n.toString(36)).join('-')
const valid=id=>typeof id==='string'&&/^[a-z0-9-]{3,38}$/.test(id)
const cap=(v,low,high)=>Math.max(low,Math.min(high,Math.trunc(Number(v))||0))
const MAX_R=120,MAX_C=24
const tones=['mint','blue','amber','red']
class TableBlock extends BlockEmbed{
 static create(id){const n=super.create();n.dataset.grid=valid(id)?id:'';n.contentEditable='false';return n}
 static value(n){return n.dataset.grid}
 html(){return this.domNode._tableHTML?.()||'<p>[表格]</p>'}
}
TableBlock.blotName='grid';TableBlock.tagName='DIV';TableBlock.className='lp-grid'
class Divider extends BlockEmbed{
 static create(){const n=super.create();n.contentEditable='false';return n}
 static value(){return true}
}
Divider.blotName='divider';Divider.tagName='HR';Divider.className='lp-divider'
class Callout extends Block{
 static create(v){const n=super.create();n.dataset.tone=tones.includes(v)?v:'mint';return n}
 static formats(n){return tones.includes(n.dataset.tone)?n.dataset.tone:'mint'}
 format(name,value){
  if(name==='callout'&&value){this.domNode.dataset.tone=tones.includes(value)?value:'mint';return}
  super.format(name,value)
 }
}
Callout.blotName='callout';Callout.tagName='DIV';Callout.className='lp-callout'
Quill.register(TableBlock);Quill.register(Divider);Quill.register(Callout)
export const blockFormats=['grid','divider','callout']
// Read plain tabular clipboard content only. No markup, formulas or links are executed.
function readCells(data){
 if(!data||!data.includes('\t')||data.length>240000)return null
 const matrix=[]
 let row=[],value='',quoted=false
 const text=data.replace(/\r\n?/g,'\n').replace(/\n$/,'')
 for(let i=0;i<text.length;i++){
  const ch=text[i]
  if(quoted&&ch==='"'){
   if(text[i+1]==='"'){value+='"';i++}else quoted=false
  }else if(ch==='"'&&!value.length)quoted=true
  else if(!quoted&&(ch==='\n'||ch==='\t')){
   row.push(value);value=''
   if(ch==='\n'){matrix.push(row);row=[]}
  }else value+=ch
  if(row.length>MAX_C||matrix.length>MAX_R||value.length>8192)return null
 }
 if(quoted)return null
 row.push(value);matrix.push(row)
 if(matrix.length>MAX_R||matrix.some(c=>c.length>MAX_C))return null
 return matrix
}
function clipValue(text){return /[\t\n"]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text}
async function copyGrid(value){
 try{
  await navigator.clipboard.writeText(value);return true
 }catch{
  const input=add(document.body,'textarea')
  input.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0'
  input.readOnly=true;input.value=value
  try{input.focus();input.select();return document.execCommand('copy')}
  catch{return false}
  finally{input.remove()}
 }
}
function createTable(doc,r,c,heading,values){
 const model=new Y.Map(),rows=new Y.Array(),cols=new Y.Array(),cells=new Y.Map()
 const rid=Array.from({length:r},key),cid=Array.from({length:c},key)
 rows.insert(0,rid);cols.insert(0,cid)
 for(let y=0;y<r;y++)for(let x=0;x<c;x++)cells.set(rid[y]+'/'+cid[x],new Y.Text(values?.[y]?.[x]||''))
 model.set('rows',rows);model.set('cols',cols);model.set('cells',cells)
 model.set('style',new Y.Map());model.set('head',heading)
 const id=key();doc.getMap('lp-tables').set(id,model)
 return id
}
function writeText(y,text){
 const old=y.toString()
 if(old===text)return
 let a=0,b=0
 while(a<old.length&&a<text.length&&old[a]===text[a])a++
 while(b<old.length-a&&b<text.length-a&&old[old.length-1-b]===text[text.length-1-b])b++
 // Avoid separating UTF-16 surrogate pairs when replacing emoji in a cell.
 if(a&&/[\ud800-\udbff]/.test(old[a-1]))a--
 if(b&&/[\udc00-\udfff]/.test(old[old.length-b]))b--
 if(old.length>a+b)y.delete(a,old.length-a-b)
 if(text.length>a+b)y.insert(a,text.slice(a,text.length-b))
}
const visible=(m,k,max)=>{const a=m.get(k);return a instanceof Y.Array?a.toArray().filter(valid).slice(0,max):[]}
const colors=['','#def4ec','#ffefc2','#e3edff','#fce1e1','#f1e6fc']
const alignments=['left','center','right']
function mount(host,model,ed,stamp){
 const root=host.shadowRoot||host.attachShadow({mode:'open'})
 root.textContent=''
 add(root,'style','',gridStyle)
 const shell=add(root,'div','table-shell')
 const bar=add(shell,'div','tablebar')
 const location=add(bar,'span','pos','A1')
 const more=add(shell,'div','more');more.hidden=true
 const scroller=add(shell,'div','scroller'),table=add(scroller,'table','grid')
 const after=add(shell,'div','after')
 const cols=model.get('cols'),rows=model.get('rows'),cells=model.get('cells'),style=model.get('style')
 const doc=model.doc,token={},undo=new Y.UndoManager(model,{trackedOrigins:new Set([token]),captureTimeout:750})
 let y=0,x=0,ys=[],xs=[],inputs=[],alive=true,shape='',queued=false,pending=null,lastKey='',pressed=false,activeId=null
 let cleanTimer,stopDrag=null
 const id=(r=y,c=x)=>ys[r]+'/'+xs[c],editable=()=>ed.isEnabled()&&alive
 const transact=fn=>{if(!editable())return;doc.transact(fn,token);stamp?.()}
 const act=fn=>{undo.stopCapturing();transact(fn);undo.stopCapturing();more.hidden=true}
 const text=idx=>{const v=cells.get(idx);return v instanceof Y.Text?v:null}
 function write(idx,value){let v=text(idx);if(!v){v=new Y.Text();cells.set(idx,v)}writeText(v,value.slice(0,8192))}
 function change(dir,before){
  const list=dir?cols:rows,at=dir?x:y
  if(list.length>=(dir?MAX_C:MAX_R)){hint('已达到行列上限');return}
  const position=at+(before?0:1)
  act(()=>{const k=key();list.insert(position,[k])
   for(const other of (dir?ys:xs))cells.set(dir?other+'/'+k:k+'/'+other,new Y.Text())
   pending=dir?[y,position]:[position,x]
  })
 }
 function hint(s){after.textContent=s;clearTimeout(cleanTimer);cleanTimer=setTimeout(()=>after.textContent='',2600)}
 function ask(msg,fn){
  const q=make('div','question')
  add(q,'span','',msg);btn(q,'取消','取消',()=>q.remove());btn(q,'确定','确定',()=>{q.remove();fn()})
  shell.querySelector('.question')?.remove();bar.after(q);more.hidden=true
 }
 function del(dir){
  const list=dir?cols:rows
  if(list.length<=1)return hint('请至少保留一行一列')
  const target=dir?xs[x]:ys[y]
  ask(dir?'删除当前列？':'删除当前行？',()=>act(()=>{
   const at=list.toArray().indexOf(target)
   if(at>=0&&list.length>1)list.delete(at,1)
  }))
 }
 const keyOf=(k,r=y,c=x)=>k+':'+id(r,c)
 function setStyle(k,v){act(()=>style.set(keyOf(k),v))}
 const plusRow=btn(bar,'＋ 行','在下方插入行',()=>change(false,false))
 btn(bar,'＋ 列','在右侧插入列',()=>change(true,false))
 const header=btn(bar,'标题行','切换标题行',()=>act(()=>model.set('head',!model.get('head'))))
 const extra=btn(bar,'更多 ▾','更多表格操作',()=>{more.hidden=!more.hidden;extra.classList.toggle('pressed',!more.hidden)})
 btn(bar,'↶','撤销表格操作',()=>{if(editable()){undo.undo();stamp?.()}})
 btn(bar,'↷','重做表格操作',()=>{if(editable()){undo.redo();stamp?.()}})
 const row1=add(more,'div','actions')
 btn(row1,'上方加行','在上方插入行',()=>change(false,true))
 btn(row1,'左侧加列','在左侧插入列',()=>change(true,true))
 btn(row1,'标题列','切换标题列',()=>act(()=>model.set('lead',!model.get('lead'))))
 btn(row1,'列宽 −','缩小当前列',()=>sizeColumn(-28));btn(row1,'列宽 ＋','放大当前列',()=>sizeColumn(28))
 btn(row1,'均分列宽','均分列宽',()=>act(()=>xs.forEach(c=>style.delete('w:'+c))))
 const small=window.matchMedia('(max-width:640px)')
 // A compact default is local to the phone. Only explicit widths are shared.
 function width(c){return !style.has('w:'+c)&&small.matches?88:cap(style.get('w:'+c)||154,96,600)}
 function sizeColumn(dx){act(()=>style.set('w:'+xs[x],cap(width(xs[x])+dx,96,600)))}
 const row2=add(more,'div','actions')
 const bold=btn(row2,'加粗','单元格加粗',()=>setStyle('bold',!style.get(keyOf('bold'))))
 ;['左对齐','居中','右对齐'].forEach((s,i)=>btn(row2,s,s,()=>setStyle('align',i)))
 colors.forEach((v,i)=>{const b=btn(row2,i?'':'×','底色'+(['清除','绿','黄','蓝','红','紫'][i]),()=>setStyle('bg',i));b.className='dot';b.style.backgroundColor=v||'#fff'})
 function paragraph(below){
  if(!editable())return
  const block=Quill.find(host)
  if(!block)return
  more.hidden=true;extra.classList.remove('pressed')
  const at=ed.getIndex(block)+(below?1:0)
  ed.history.cutoff();ed.insertText(at,'\n','user');ed.history.cutoff()
  ed.focus();ed.setSelection(at,0,'user');ed.scrollSelectionIntoView()
 }
 const row3=add(more,'div','actions')
 btn(row3,'表前加段落','在表格前插入段落',()=>paragraph(false))
 btn(row3,'表后加段落','在表格后插入段落',()=>paragraph(true))
 btn(row3,'复制表格','复制表格内容',async()=>{
  const data=ys.map((_,r)=>xs.map((_,c)=>clipValue(text(id(r,c))?.toString()||'')).join('\t')).join('\n')
  const ok=await copyGrid(data)
  if(alive){more.hidden=true;extra.classList.remove('pressed');hint(ok?'已复制，可粘贴到电子表格':'系统未允许复制，请检查剪贴板权限')}
 })
 btn(row3,'向右合并','向右合并',()=>merge(false))
 btn(row3,'向下合并','向下合并',()=>merge(true))
 btn(row3,'拆分','拆分单元格',()=>act(()=>style.delete(keyOf('merge'))))
 btn(row3,'删除行','删除当前行',()=>del(false)).className='warn'
 btn(row3,'删除列','删除当前列',()=>del(true)).className='warn'
 btn(row3,'删除表格','删除表格',()=>ask('移除这张表格？',()=>{
  const blot=Quill.find(host)
  if(blot&&editable()){const at=ed.getIndex(blot);ed.deleteText(at,1,'user');ed.setSelection(at,0)}
 })).className='warn'
 const layout=()=>{
  const used=new Set(),merges=new Map()
  for(let r=0;r<ys.length;r++)for(let c=0;c<xs.length;c++){
   const m=style.get(keyOf('merge',r,c))
   if(!m||!Array.isArray(m.r)||!Array.isArray(m.c))continue
   const rs=m.r.length,cs=m.c.length
   if(!rs||!cs||rs>ys.length||cs>xs.length||m.r.some((v,i)=>v!==ys[r+i])||m.c.some((v,i)=>v!==xs[c+i]))continue
   const keys=[];for(const i of m.r)for(const j of m.c)keys.push(i+'/'+j)
   if(keys.some(z=>used.has(z)))continue
   if(keys.slice(1).some(k=>text(k)?.length))continue
   merges.set(id(r,c),[rs,cs]);keys.forEach(z=>used.add(z))
  }
  return {merges,used}
 }
 function merge(down){
  const {merges,used}=layout()
  const [rs,cs]=merges.get(id())||[1,1],height=rs+(down?1:0),width=cs+(down?0:1)
  if(y+height>ys.length||x+width>xs.length)return hint('没有相邻的单元格')
  for(let r=y;r<y+height;r++)for(let c=x;c<x+width;c++){
   if(r<y+rs&&c<x+cs)continue
   if(text(id(r,c))?.length||used.has(id(r,c)))return hint('请选择相邻的空白单元格，避免覆盖内容')
  }
  act(()=>style.set(keyOf('merge'),{r:ys.slice(y,y+height),c:xs.slice(x,x+width)}))
 }
 function resize(input){
  input.style.height='auto'
  input.style.height=Math.max(42,input.scrollHeight+1)+'px'
 }
 function choose(r,c,focus=false){
  const field=inputs[r]?.[c]
  if(!field)return
  const idx=id(r,c)
  if(idx!==lastKey){undo.stopCapturing();more.hidden=true;lastKey=idx}
  table.querySelector('.chosen')?.classList.remove('chosen')
  field.parentNode.classList.add('chosen')
  y=r;x=c;activeId=idx;location.textContent=String.fromCharCode(65+c)+(r+1)
  if(focus&&editable()){field.focus();field.setSelectionRange(field.value.length,field.value.length)}
 }
 function navigate(step){
  for(let n=y*xs.length+x+step;n>=0&&n<xs.length*ys.length;n+=step){
   const r=Math.floor(n/xs.length),c=n%xs.length
   if(inputs[r]?.[c])return choose(r,c,true)
  }
  if(step>0){x=0;change(false,false)}
 }
 function beginDrag(e,c,th){
  if(!editable())return
  e.preventDefault();e.stopPropagation()
  const initial=e.clientX,base=width(xs[c]),cid=xs[c],col=table.querySelectorAll('col')[c]
  let now=base
  const move=e=>{now=cap(base+e.clientX-initial,96,600);if(col)col.style.width=now+'px'}
  const stop=()=>{stopDrag?.();act(()=>style.set('w:'+cid,now));shape='';schedule()}
  stopDrag?.()
  stopDrag=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',stop);window.removeEventListener('pointercancel',stop);stopDrag=null}
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',stop)
 }
 function paste(e,r,c){
  const data=e.clipboardData?.getData('text/plain')||''
  if(!data.includes('\t')||!editable())return
  e.preventDefault()
  const matrix=readCells(data)
  if(!matrix||matrix.length+r>MAX_R||matrix.some(row=>row.length+c>MAX_C))return hint('粘贴范围过大或格式不完整，请分成几次粘贴')
  const h=matrix.length,w=Math.max(...matrix.map(row=>row.length))
  if(style.size&&layout().merges.size)return hint('请先拆分合并的单元格，再粘贴多列')
  act(()=>{
   while(rows.length<r+h)rows.push([key()])
   while(cols.length<c+w)cols.push([key()])
   const ry=rows.toArray(),cx=cols.toArray()
   matrix.forEach((row,i)=>row.forEach((v,j)=>write(ry[r+i]+'/'+cx[c+j],v)))
   pending=[r,c]
  })
 }

 function initInput(input,r,c,idx){
  input.rows=1;input.maxLength=8192;input.spellcheck=false;input.setAttribute('aria-label','单元格 '+String.fromCharCode(65+c)+(r+1))
  input.onfocus=()=>choose(r,c)
  input.onpaste=e=>paste(e,r,c)
  input.onkeydown=e=>{
   if(e.isComposing||input.composing||!editable())return
   if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){
    e.preventDefault();if(e.shiftKey||e.key.toLowerCase()==='y')undo.redo();else undo.undo();stamp?.();return
   }
   if(e.key==='Tab'){e.preventDefault();navigate(e.shiftKey?-1:1)}
   if(e.key==='Enter'&&!e.shiftKey){
    e.preventDefault()
    let row=r+1;while(row<ys.length&&!inputs[row]?.[c])row++
    if(row<ys.length)choose(row,c,true);else if(r===ys.length-1)change(false,false)
   }
   if(e.key==='Escape'){more.hidden=true;input.blur()}
  }
  const edit=()=>{
   if(!editable()||input.composing)return
   transact(()=>write(idx,input.value));resize(input)
  }
  input.addEventListener('compositionstart',()=>{input.composing=true})
  input.addEventListener('compositionend',()=>{input.composing=false;edit()})
  input.oninput=edit
 }
 function styleCell(td,r,c){
  const bg=cap(style.get(keyOf('bg',r,c)),0,colors.length-1)
  const bold=(r===0&&model.get('head'))||(c===0&&model.get('lead'))
  td.style.background=colors[bg]||(bold?'#f1f6f7':'#fff')
  td.style.fontWeight=bold||style.get(keyOf('bold',r,c))?'650':'400'
  td.style.textAlign=alignments[cap(style.get(keyOf('align',r,c)),0,2)]
 }
 function paint(){
  queued=false;if(!alive)return
  const focus=root.activeElement
  ys=visible(model,'rows',MAX_R);xs=visible(model,'cols',MAX_C)
  const {merges,used}=layout()
  const signature=JSON.stringify([ys,xs,Array.from(merges),xs.map(width)])
  const changed=signature!==shape
  const prev=activeId,anchor=focus?.selectionStart
  if(changed){
   shape=signature;table.textContent='';inputs=[]
   const cg=add(table,'colgroup')
   let total=0
   xs.forEach(c=>{const w=width(c);total+=w;add(cg,'col').style.width=w+'px'})
   table.style.width=total+'px'
   for(let r=0;r<ys.length;r++){
    const row=table.insertRow();inputs[r]=[]
    for(let c=0;c<xs.length;c++){
     const idx=id(r,c),m=merges.get(idx)
     if(used.has(idx)&&!m)continue
     const td=row.insertCell();if(m){td.rowSpan=m[0];td.colSpan=m[1]}
     const input=add(td,'textarea','value');inputs[r][c]=input;initInput(input,r,c,idx)
     td.onmousedown=e=>{if(e.target===td){e.preventDefault();choose(r,c,true)}}
     if(r===0){
      const handle=add(td,'span','handle')
      handle.title='拖动调整列宽';handle.onpointerdown=e=>beginDrag(e,c+td.colSpan-1,td)
     }
    }
   }
  }
  table.classList.toggle('freeze',!!model.get('head'))
  header.classList.toggle('pressed',!!model.get('head'))
  extra.classList.toggle('pressed',!more.hidden)
  shell.classList.toggle('read',!ed.isEnabled())
  const resized=[]
  for(let r=0;r<ys.length;r++)for(let c=0;c<xs.length;c++){
   const input=inputs[r]?.[c];if(!input)continue
   const value=text(id(r,c))?.toString()||''
   input.readOnly=!ed.isEnabled()
   styleCell(input.parentNode,r,c)
   if(input.value!==value&&!input.composing){
    const begin=input.selectionStart,end=input.selectionEnd,offset=value.length-input.value.length
    input.value=value
    if(input===focus)input.setSelectionRange(Math.max(0,begin+offset),Math.max(0,end+offset))
    resized.push(input)
   }
  }
  if(resized.length){
   resized.forEach(n=>n.style.height='auto')
   const sizes=resized.map(n=>Math.max(42,n.scrollHeight+1))
   resized.forEach((n,i)=>n.style.height=sizes[i]+'px')
  }
  if(pending){const a=pending;pending=null;choose(...a,true)}
  else if(changed&&xs.length&&ys.length){
   const [rr,cc]=(prev||'').split('/')
   const r=ys.includes(rr)?ys.indexOf(rr):Math.min(y,ys.length-1),c=xs.includes(cc)?xs.indexOf(cc):Math.min(x,xs.length-1)
   const active=focus?.tagName==='TEXTAREA'
   if(inputs[r]?.[c])choose(r,c,active);else choose(0,0,false)
   if(active&&anchor!=null)root.activeElement?.setSelectionRange?.(anchor,anchor)
  }
 }
 function schedule(){if(!queued){queued=true;queueMicrotask(paint)}}
 for(const ev of ['click','keydown','keyup','beforeinput','compositionstart','compositionend','input','paste','copy','cut','dragstart','drop','mousedown','pointerdown','touchstart'])shell.addEventListener(ev,e=>e.stopPropagation())
 small.addListener(schedule)
 model.observeDeep(schedule)
 host._tableHTML=()=>{
  const html=table.cloneNode(true)
  const values=table.querySelectorAll('textarea')
  html.querySelectorAll('textarea').forEach((td,i)=>{td.parentNode.textContent=values[i].value})
  html.style.borderCollapse='collapse';html.style.maxWidth='100%'
  for(const cell of html.querySelectorAll('td')){cell.style.padding='8px';cell.style.border='1px solid #ccd9dd';cell.style.whiteSpace='pre-wrap'}
  return html.outerHTML
 }
 paint()
 return {refresh:schedule,focus:()=>choose(0,0,true),dispose:()=>{
  alive=false;small.removeListener(schedule);stopDrag?.();clearTimeout(cleanTimer);model.unobserveDeep(schedule);undo.destroy();delete host._tableHTML
 }}
}
export function mountTables(ed,doc,stamp){
 const tables=doc.getMap('lp-tables'),nodes=new Map()
 let focusId='',alive=true
 function update(){
  if(!alive)return
  for(const [host,view] of nodes){if(!ed.root.contains(host)||view.model!==tables.get(host.dataset.grid)){view.dispose();nodes.delete(host)}}
  for(const host of ed.root.querySelectorAll('.lp-grid')){
   if(nodes.has(host)){nodes.get(host).refresh();continue}
   const id=host.dataset.grid,model=tables.get(id)
   if(!valid(id)||!(model instanceof Y.Map)||!(model.get('cols') instanceof Y.Array)||!(model.get('rows') instanceof Y.Array)||!(model.get('cells') instanceof Y.Map)||!(model.get('style') instanceof Y.Map)){
    if(!host.shadowRoot){const sh=host.attachShadow({mode:'open'});add(sh,'span','','等待表格同步…')}
    continue
   }
   const view=mount(host,model,ed,stamp);view.model=model;nodes.set(host,view)
   if(focusId===id){focusId='';requestAnimationFrame(()=>{if(alive&&ed.root.contains(host))view.focus()})}
  }
 }
 const watch=new MutationObserver(records=>{
  if(records.some(r=>r.type==='attributes'||[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&(n.classList.contains('lp-grid')||n.querySelector('.lp-grid')))))update()
 })
 watch.observe(ed.root,{subtree:true,childList:true,attributes:true,attributeFilter:['contenteditable']})
 tables.observe(update);update()
 let cancelPicker
 function insert(index,r,c,heading=true,values){
  if(!ed.isEnabled()||!alive)return
  const id=createTable(doc,cap(r,1,MAX_R),cap(c,1,MAX_C),heading,values)
  focusId=id
  ed.history.cutoff()
  ed.insertEmbed(Math.min(index,ed.getLength()-1),'grid',id,'user')
  ed.history.cutoff()
  stamp?.();update()
 }
 function pasteGrid(e){
  if(!ed.isEnabled()||!alive||e.defaultPrevented||!e.clipboardData||e.clipboardData.files.length)return
  const input=e.composedPath?.()[0]||e.target
  if(input.tagName==='TEXTAREA'||input.closest?.('.lp-grid'))return
  const range=ed.getSelection()
  if(!range||range.length||ed.getFormat(range)['code-block'])return
  const data=readCells(e.clipboardData.getData('text/plain'))
  if(!data||data.length<2||data[0].length<2||data.some(row=>row.length!==data[0].length))return
  e.preventDefault();e.stopImmediatePropagation()
  insert(range.index,data.length,data[0].length,true,data)
 }
 ed.root.addEventListener('paste',pasteGrid,true)
 function picker(index){
  if(!ed.isEnabled()||!alive)return
  const point=Y.createRelativePositionFromTypeIndex(doc.getText(ed._lpId),index)
  cancelPicker?.()
  cancelPicker=tablePicker((r,c,head)=>{
   if(!alive)return
   const at=Y.createAbsolutePositionFromRelativePosition(point,doc)?.index
   insert(at??index,r,c,head)
  })
 }
 return {insert,picker,refresh:update,destroy(){alive=false;ed.root.removeEventListener('paste',pasteGrid,true);cancelPicker?.();watch.disconnect();tables.unobserve(update);for(const view of nodes.values())view.dispose();nodes.clear()}}
}
function tablePicker(done){
 const cover=add(document.body,'div','lp-pick-cover'),card=add(cover,'div','lp-pick-card')
 card.setAttribute('role','dialog');card.setAttribute('aria-label','插入表格')
 const header=add(card,'div','lp-pick-title')
 add(header,'strong','','插入表格')
 const hint=add(header,'span','','3 行 × 3 列')
 const grid=add(card,'div','lp-pick-grid'),sizes=add(card,'div','lp-pick-sizes')
 let rows=3,cols=3
 const field=(label,max)=>{
  const row=add(sizes,'label','',label),input=add(row,'input')
  input.type='number';input.min='1';input.max=String(max);input.value='3';input.setAttribute('aria-label',label)
  return input
 }
 const r=field('行数',MAX_R),c=field('列数',MAX_C)
 function set(a,b,sync=true){
  rows=cap(a,1,MAX_R);cols=cap(b,1,MAX_C)
  if(sync){r.value=rows;c.value=cols}
  hint.textContent=rows+' 行 × '+cols+' 列'
  Array.from(grid.children).forEach((n,i)=>n.classList.toggle('picked',i%8<cols&&Math.floor(i/8)<rows))
 }
 r.oninput=c.oninput=()=>set(r.value,c.value,false)
 const option=add(card,'label','lp-pick-head'),box=add(option,'input');box.type='checkbox';box.checked=true
 add(option,'span','','首行设为标题行')
 const cancel=()=>{document.removeEventListener('keydown',onKey,true);cover.remove()}
 const apply=()=>{cancel();done(rows,cols,box.checked)}
 function onKey(e){if(e.key==='Escape'){cancel();e.preventDefault()}else if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();apply()}}
 document.addEventListener('keydown',onKey,true)
 for(let i=0;i<48;i++){
  const a=Math.floor(i/8)+1,b=i%8+1,cell=btn(grid,'',a+' 行 '+b+' 列',()=>set(a,b))
  cell.onpointerenter=e=>{if(e.pointerType==='mouse')set(a,b)}
 }
 set(3,3)
 const controls=add(card,'div','lp-pick-controls')
 btn(controls,'取消','取消',cancel);btn(controls,'插入表格','插入表格',apply).className='lp-primary'
 cover.onclick=e=>{if(e.target===cover)cancel()}
 return cancel
}
