import {unzipSync} from 'fflate'
import {decode} from './formats.js'
export const el=(tag,cls='',text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=String(text);return node}
const tags=(n,t)=>n?Array.from(n.getElementsByTagNameNS('*',t)):[]
const one=(n,t)=>n?.getElementsByTagNameNS('*',t)[0]
const kids=(n,t)=>Array.from(n?.children||[]).filter(k=>!t||k.localName===t)
const child=(n,t)=>kids(n,t)[0]
const attr=(node,name)=>node?.getAttribute(name)||node?.getAttribute('w:'+name)||''
const val=(n,t)=>attr(child(n,t),'val')
const yes=(n,t)=>!!child(n,t)&&!['0','false','none','off'].includes(val(n,t))
const clamp=(v,low,high)=>Math.max(low,Math.min(high,Number(v)||0))
const color=h=>/^[0-9a-f]{6}$/i.test(h)?'#'+h:''
const align=s=>({left:'left',right:'right',both:'justify',justify:'justify',center:'center',ctr:'center',r:'right',l:'left',end:'right'})[s]||''
const graphic=(data,src,name)=>{
 if(!data||data.length>16*1048576||!/\.(png|gif|jpe?g|bmp|webp|avif)$/i.test(src))return
 const type=src.split('.').pop().toLowerCase().replace('jpg','jpeg')
 const img=el('img','pv-picture');img.alt=name||'插图';img.src=URL.createObjectURL(new Blob([data],{type:'image/'+type}));return img
}
function archive(bytes){
 let entries=0,total=0
 const files=unzipSync(bytes,{filter:f=>{
  if(++entries>4800)throw Error('文档内文件过多，请在电脑上打开')
  if(!/^(?:word\/|ppt\/|xl\/|Pictures\/|content\.xml)/.test(f.name)||!/\.(?:rels|xml|png|gif|jpe?g|bmp|webp|avif)$/i.test(f.name))return false
  total+=f.originalSize
  if(total>96*1048576||f.originalSize>32*1048576)throw Error('文档解压后超过预览限制')
  return true
 }})
 const xml=path=>{
  if(!files[path])return null
  const value=decode(files[path])
  if(/<!DOCTYPE|<!ENTITY/i.test(value))throw Error('此文档含不支持的嵌入对象')
  const doc=new DOMParser().parseFromString(value,'application/xml')
  if(doc.getElementsByTagName('parsererror').length)throw Error('文档结构不完整，无法预览')
  return doc
 }
 const links=path=>{
  const parts=path.split('/'),name=parts.pop()
  const result=Object.create(null)
  for(const item of tags(xml(parts.concat('_rels',name+'.rels').join('/')),'Relationship')){
   let target=attr(item,'Target')
   if(attr(item,'TargetMode')==='External'||!target||target.includes(':')||target.startsWith('//'))continue
   const list=target.startsWith('/')?[]:parts.slice()
   for(const k of target.split('/')){if(k==='..')list.pop();else if(k&&k!=='.')list.push(k)}
   let link=list.join('/')
   try{link=decodeURIComponent(link)}catch{}
   result[attr(item,'Id')]=link
  }
  return result
 }
 const refs=new Map()
 const image=(path,name)=>{
  if(!path||!Object.hasOwnProperty.call(files,path))return
  if(refs.has(path))return refs.get(path).cloneNode()
  const img=graphic(files[path],path,name)
  if(img)refs.set(path,img)
  return img
 }
 const dispose=()=>{for(const img of refs.values())URL.revokeObjectURL(img.src);refs.clear()}
 return {files,xml,links,image,dispose}
}
function word(book){
 const path='word/document.xml',doc=book.xml(path),body=one(doc,'body')
 if(!body)throw Error('未找到 Word 正文')
 const rel=book.links(path),root=el('article','pv-paper')
 const styles=new Map()
 for(const s of tags(book.xml('word/styles.xml'),'style'))styles.set(attr(s,'styleId'),val(s,'name'))
 let budget=85000
 function paragraph(p){
  const props=child(p,'pPr'),style=val(props,'pStyle')
  const n=String(styles.get(style)||style).match(/^(?:heading|标题)\s*([1-6])/i)
  const b=el(n?'h'+n[1]:/^(title|标题)$/i.test(style)?'h1':'p')
  b.style.textAlign=align(val(props,'jc'))
  const pad=child(props,'ind')
  if(pad)b.style.paddingLeft=clamp(+attr(pad,'left')/18,0,160)+'px'
  if(child(props,'numPr')){b.className='pv-list';b.style.marginLeft=clamp(val(child(props,'numPr'),'ilvl'),0,8)*1.5+'em'}
  for(const r of tags(p,'r')){
   if(--budget<0)throw Error('文档中段落过多')
   const style=child(r,'rPr'),span=el('span')
   if(yes(style,'b'))span.style.fontWeight='bold'
   if(yes(style,'i'))span.style.fontStyle='italic'
   if(yes(style,'u')||yes(style,'strike'))span.style.textDecoration=yes(style,'strike')?'line-through':'underline'
   if(val(style,'sz'))span.style.fontSize=clamp(Number(val(style,'sz'))/2,7,48)+'pt'
   if(val(style,'color'))span.style.color=color(val(style,'color'))
   if(yes(style,'highlight'))span.style.background='#fff1a8'
   for(const c of kids(r)){
    if(c.localName==='t')span.appendChild(document.createTextNode(c.textContent))
    if(c.localName==='tab')span.appendChild(document.createTextNode('\t'))
    if(['br','cr'].includes(c.localName))span.appendChild(el('br'))
    if(['drawing','pict','AlternateContent'].includes(c.localName)){
     const img=book.image(rel[attr(one(c,'blip'),'r:embed')||attr(one(c,'imagedata'),'r:id')],attr(one(c,'docPr'),'descr'))
     if(img){
      const width=+attr(one(c,'extent'),'cx')
      if(width)img.style.width=clamp(width/9525,12,1200)+'px'
      span.appendChild(img)
     }
    }
   }
   if(span.childNodes.length)b.appendChild(span)
  }
  if(!b.childNodes.length)b.appendChild(el('br'))
  return b
 }
 function block(n,root,depth){
  if(depth>8||--budget<0)throw Error('文档内容较复杂，请在电脑上打开')
  if(n.localName==='p')root.appendChild(paragraph(n))
  else if(n.localName==='tbl'){
   const wrap=el('div','pv-tablewrap'),table=el('table'),columns=[]
   for(const tr of kids(n,'tr')){
    const row=table.insertRow()
    let x=0
    for(const td of kids(tr,'tc')){
     const props=child(td,'tcPr')
     const w=clamp(val(props,'gridSpan')||1,1,64)
     if(child(props,'vMerge')&&val(props,'vMerge')!=='restart'&&columns[x]){columns[x].rowSpan++;x+=w;continue}
     const cell=row.insertCell()
     cell.colSpan=w;cell.style.background=color(attr(child(props,'shd'),'fill'))
     columns[x]=cell;x+=w
     for(const c of kids(td))block(c,cell,depth+1)
    }
   }
   wrap.appendChild(table);root.appendChild(wrap)
  }else if(['sdt','sdtContent','customXml','ins'].includes(n.localName))for(const c of kids(n))block(c,root,depth+1)
 }
 for(const c of kids(body))block(c,root,0)
 return {root}
}
const column=name=>{let v=0;for(const c of (name.match(/^[a-z]+/i)?.[0]||'').toUpperCase())v=v*26+c.charCodeAt(0)-64;return v-1}
const dateIDs=new Set([14,15,16,17,22,27,28,29,30,31,36,50,57])
const timeIDs=new Set([18,19,20,21,22])
function timeFormat(id,custom){
 // Match the first display pattern only. Discard quoted literals, escaped
 // characters and locale/color directives before looking for date tokens.
 const pattern=(custom||'').split(';')[0].replace(/"[^"]*"|\\.|\[[^\]]*\]/g,'')
 const date=dateIDs.has(id)||/[yd]/i.test(pattern)
 const time=timeIDs.has(id)||/[hs]/i.test(pattern)&&!/\[[hms]+\]/i.test(custom||'')
 return date||time?{date,time}:null
}
function calendar(text,format,mac){
 const serial=Number(text)
 if(!format||!Number.isFinite(serial)||serial<0||serial>2958465)return text
 let day=Math.floor(serial)+(mac?1462:0)
 const seconds=Math.round((serial%1)*86400)
 if(seconds===86400&&format.time)day++
 if(day>2958465)return text
 // Excel retains a fictitious 1900-02-29 for serial 60.
 const date=day===60?'1900-02-29':new Date((day-25569+(day<60?1:0))*86400000).toISOString().slice(0,10)
 const time=new Date(seconds*1000).toISOString().slice(11,19)
 return [format.date&&date,format.time&&time].filter(Boolean).join(' ')
}
function excel(book){
 const path='xl/workbook.xml',doc=book.xml(path),rel=book.links(path)
 const strings=tags(book.xml('xl/sharedStrings.xml'),'si').map(s=>tags(s,'t').map(t=>t.textContent).join(''))
 const mac=/^(?:1|true)$/i.test(attr(one(doc,'workbookPr'),'date1904'))
 const styleDoc=book.xml('xl/styles.xml')
 const custom=new Map(tags(styleDoc,'numFmt').map(n=>[+attr(n,'numFmtId'),attr(n,'formatCode')]))
 const styles=kids(one(styleDoc,'cellXfs'),'xf').map(n=>{
  const id=+attr(n,'numFmtId')
  return timeFormat(id,custom.get(id))
 })
 const sheets=[];let budget=64000,truncated=false
 for(const tab of tags(doc,'sheet')){
  if(attr(tab,'state')==='veryHidden'||attr(tab,'state')==='hidden')continue
  if(sheets.length>=40||budget<=0){truncated=true;break}
  const rows=[],part=book.xml(rel[attr(tab,'r:id')])
  if(!part)continue
  let idx=0
  for(const tr of tags(part,'row')){
   if(--budget<0){truncated=true;break}
   const y=+attr(tr,'r')-1
   if(y>=5000||idx>=5000){truncated=true;break}
   const row=[]
   let x=0
   for(const cell of kids(tr,'c')){
    if(--budget<0){truncated=true;break}
    const pos=column(attr(cell,'r'));if(pos>=0)x=pos
    if(x>=128){truncated=true;break}
    let text=child(cell,'v')?.textContent||'',kind=attr(cell,'t')
    if(!text&&child(cell,'f'))text='='+child(cell,'f').textContent
    else if(kind==='s')text=text?strings[+text]||'':''
    else if(kind==='inlineStr')text=tags(cell,'t').map(t=>t.textContent).join('')
    else if(kind==='b'&&text)text=text==='1'?'TRUE':'FALSE'
    else if(text&&(!kind||kind==='n'))text=calendar(text,styles[+attr(cell,'s')],mac)
    row[x++]=text
   }
   if(row.length)rows[y>=0?y:idx]=row
   idx=y>=0?y+1:idx+1
  }
  sheets.push({name:attr(tab,'name'),rows})
 }
 if(!sheets.length)throw Error('没有可预览的工作表')
 return {sheets,truncated}
}

function powerpoint(book){
 const path='ppt/presentation.xml',doc=book.xml(path),rel=book.links(path),size=one(doc,'sldSz')
 const W=Number(attr(size,'cx'))||12192000,H=Number(attr(size,'cy'))||6858000
 const pages=tags(doc,'sldId').map(n=>rel[attr(n,'r:id')]).filter(p=>p&&book.files[p])
 if(!pages.length)throw Error('演示文稿没有可预览的页面')
 const scheme=one(book.xml('ppt/theme/theme1.xml'),'clrScheme'),palette={tx1:'#152b42',tx2:'#30455d',bg1:'#fff',bg2:'#eff2f4'}
 for(const entry of kids(scheme))palette[entry.localName]=color(attr(entry.firstElementChild,'val'))||color(attr(entry.firstElementChild,'lastClr'))
 const fill=style=>{
  const solid=child(style,'solidFill')
  if(!solid)return ''
  return color(val(solid,'srgbClr'))||palette[val(solid,'schemeClr')]||''
 }
 const frame=(sp,ph)=>{
  const transform=child(child(sp,'spPr'),'xfrm')||child(sp,'xfrm')||child(child(sp,'grpSpPr'),'xfrm')
  const pos=child(transform,'off'),wh=child(transform,'ext')
  if(!wh)return null
  return {x:+attr(pos,'x'),y:+attr(pos,'y'),w:+attr(wh,'cx'),h:+attr(wh,'cy'),rot:+attr(transform,'rot')/60000}
 }
 function slide(index){
  const path=pages[index],doc=book.xml(path),r=book.links(path)
  const layout=book.xml(Object.values(r).find(k=>k.includes('slideLayouts/')))
  const tree=one(doc,'spTree'),surface=el('div','pv-slide')
  surface.style.width='1000px';surface.style.height=clamp(1000*H/W,200,2400)+'px'
  const bg=one(doc,'bgPr')||one(layout,'bgPr')
  surface.style.backgroundColor=fill(bg)||'#fff'
  const back=book.image(r[attr(one(bg,'blip'),'r:embed')])
  if(back){back.className='pv-back';surface.appendChild(back)}
  const holders=tags(layout,'sp')
  let fallback=0,parts=0
  function draw(sp,tx,ty,sx,sy,depth){
   if(++parts>1500||depth>10||!['sp','pic','graphicFrame','grpSp','cxnSp'].includes(sp.localName))return
   const prop=child(sp,'spPr'),ph=one(sp,'ph'),title=/title/i.test(attr(ph,'type')),type=attr(ph,'type')
   let frameData=frame(sp)
   if(!frameData&&ph){
    const phLayout=holders.find(s=>{const f=one(s,'ph');return f&&(attr(ph,'idx')?attr(ph,'idx')===attr(f,'idx'):attr(f,'type')===type)})
    if(phLayout)frameData=frame(phLayout)
   }
   const source=frameData||{x:.065*W,y:H*(title?.07:.28+(fallback++)*.15),w:W*.87,h:H*(title?.16:.69),rot:0}
   if(sp.localName==='grpSp'){
    const transform=one(child(sp,'grpSpPr'),'xfrm'),off=child(transform,'chOff'),ext=child(transform,'chExt')
    const fx=source.w/(Number(attr(ext,'cx'))||source.w||1),fy=source.h/(Number(attr(ext,'cy'))||source.h||1)
    for(const child of kids(sp))draw(child,tx+sx*(source.x-fx*(+attr(off,'x'))),ty+sy*(source.y-fy*(+attr(off,'y'))),sx*fx,sy*fy,depth+1)
    return
   }
   const area=el('div','pv-shape'),unit=1000/W
   Object.assign(area.style,{left:(tx+sx*source.x)*unit+'px',top:(ty+sy*source.y)*unit+'px',width:Math.max(1,sx*source.w*unit)+'px',height:Math.max(1,sy*source.h*unit)+'px',transform:'rotate('+source.rot+'deg)',backgroundColor:fill(prop)})
   const stroke=fill(child(prop,'ln'))
   if(stroke)area.style.border='1.5px solid '+stroke
   const shape=attr(child(prop,'prstGeom'),'prst')
   if(shape==='ellipse'||shape==='roundRect')area.style.borderRadius=shape==='ellipse'?'50%':'10px'
   const pic=book.image(r[attr(one(sp,'blip'),'r:embed')],attr(one(sp,'cNvPr'),'name'))
   if(pic){pic.className='pv-back';area.appendChild(pic)}
   const t=child(sp,'txBody')
   if(t){
    const box=el('div','pv-slide-text')
    const anchor=attr(child(t,'bodyPr'),'anchor')
    box.style.justifyContent=anchor==='b'?'flex-end':anchor==='ctr'||title?'center':'flex-start'
    const baseColor=fill(prop)
    if(/^#[\da-f]{6}$/i.test(baseColor)&&parseInt(baseColor.slice(1,3),16)*.3+parseInt(baseColor.slice(3,5),16)*.6+parseInt(baseColor.slice(5,7),16)*.1<125)box.style.color='#fff'
    for(const par of kids(t,'p')){
     const p=el('p'),ppr=child(par,'pPr')
     p.style.textAlign=align(attr(ppr,'algn'))||(type==='ctrTitle'||type==='subTitle'?'center':'left')
     const indent=clamp(+attr(ppr,'lvl'),0,8)
     if(indent)p.style.marginLeft=indent*25+'px'
     if(child(ppr,'buChar')||indent)p.appendChild(document.createTextNode('• '))
     for(const rn of kids(par)){
      if(rn.localName==='br'){p.appendChild(el('br'));continue}
      const text=child(rn,'t')?.textContent
      if(!text)continue
      const run=child(rn,'rPr')||child(ppr,'defRPr'),span=el('span','',text)
      const sz=Number(attr(run,'sz'))/100||(title?34:type==='subTitle'?22:18)
      span.style.fontSize=clamp(sz*12700*unit*sy,8,165)+'px'
      if(title||attr(run,'b')==='1')span.style.fontWeight='bold'
      if(attr(run,'i')==='1')span.style.fontStyle='italic'
      if(attr(run,'u')==='sng')span.style.textDecoration='underline'
      span.style.color=fill(run)
      p.appendChild(span)
     }
     box.appendChild(p)
    }
    area.appendChild(box)
   }
   const tbl=one(sp,'tbl')
   if(tbl){
    const table=el('table','pv-grid')
    for(const tr of kids(tbl,'tr').slice(0,100)){
     const row=table.insertRow()
     for(const tc of kids(tr,'tc').slice(0,40)){
      const cell=row.insertCell();cell.textContent=tags(tc,'t').map(n=>n.textContent).join(' ')
      cell.style.backgroundColor=fill(child(tc,'tcPr'))
     }
    }
    area.appendChild(table)
   }
   if(one(sp,'chart')&&!area.childNodes.length)area.appendChild(el('p','pv-muted','图表请在原文件中查看'))
   surface.appendChild(area)
  }
  for(const sp of kids(tree))draw(sp,0,0,1,1,0)
  return surface
 }
 return {slide,count:pages.length}
}
function openDocument(book,kind){
 const doc=book.xml('content.xml')
 if(!doc)throw Error('未找到文档正文')
 if(kind==='sheet'){
  const tables=tags(doc,'table')
  const sheets=[]
  let budget=60000
  const copies=(n,key)=>Math.floor(clamp(attr(n,'table:number-'+key+'-repeated')||1,1,1000000))
  for(const table of tables.slice(0,25)){
   const sheet={name:attr(table,'table:name')||'工作表 '+(sheets.length+1),rows:[]}
   let position=0
   for(const row of tags(table,'table-row')){
    const values=[]
    let column=0
    // ODS writers often represent blank gaps and trailing blank space by
    // repeated cells or rows. Advance logical indices without allocating them.
    for(const cell of kids(row)){
     if(!['table-cell','covered-table-cell'].includes(cell.localName))continue
     const count=copies(cell,'columns')
     const value=tags(cell,'p').map(n=>n.textContent).join('\n')||attr(cell,'office:value')||attr(cell,'office:date-value')
     if(value){
      if(column+count>128)sheet.truncated=true
      for(let i=column;i<Math.min(128,column+count);i++)values[i]=value
     }
     column+=count
    }
    const repeat=copies(row,'rows')
    if(values.length){
     const displayed=Math.max(0,Math.min(repeat,5000-position,Math.floor(budget/values.length)))
     if(displayed<repeat)sheet.truncated=true
     for(let i=0;i<displayed;i++)sheet.rows[position+i]=values
     budget-=displayed*values.length
    }
    position+=repeat
   }
   sheets.push(sheet)
  }
  if(!sheets.length)throw Error('没有可预览的工作表')
  return {sheets,truncated:tables.length>sheets.length}
 }
 if(kind==='slides')return {pages:tags(doc,'page').map(n=>tags(n,'p').map(p=>p.textContent).join('\n'))}
 const root=el('article','pv-paper')
 for(const n of Array.from(one(doc,'body')?.getElementsByTagName('*')||[]).slice(0,45000)){
  if(n.localName==='p'||n.localName==='h')root.appendChild(el(n.localName==='h'?'h2':'p','',n.textContent))
  if(n.localName==='image'){const img=book.image(attr(n,'xlink:href'));if(img)root.appendChild(img)}
 }
 return {root}
}
export function office(bytes,kind){
 const book=archive(bytes)
 try{
  const data=book.files['content.xml']?openDocument(book,kind):kind==='word'?word(book):kind==='sheet'?excel(book):powerpoint(book)
  return Object.assign(data,{dispose:book.dispose})
 }catch(e){book.dispose();throw e}
}
