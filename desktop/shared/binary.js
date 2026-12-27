// Read-only text views for older OLE documents. Never unpack executable objects.
import * as CFB from 'cfb'
import {decode} from './formats.js'
const u16=(b,p)=>b[p]|(b[p+1]<<8)
const u32=(b,p)=>(u16(b,p)|(u16(b,p+2)<<16))>>>0
const sane=(v,max)=>Number.isFinite(v)&&v>=0&&v<=max
const cleaned=t=>t.replace(/\x13[^\x14\x15]*(?:\x14([^\x15]*))?\x15/g,'$1').replace(/[\r\v\f]/g,'\n').replace(/\x07/g,'\t').replace(/[\x00-\x08\x0e-\x1f\ufffc]/g,'').replace(/\n{4,}/g,'\n\n').trim()
function word(get){
 const b=get('WordDocument')
 if(!b||b.length<128)throw Error('无法读取旧版 Word，建议另存为 DOCX')
 const flags=u16(b,10)
 if(flags&0x100)throw Error('需在电脑上解锁文档后再预览')
 const tb=get(flags&0x200?'1Table':'0Table')
 const len=Math.min(3000000,u32(b,76)||3000000)
 let text=''
 // Use the Word 97+ piece table. Each piece may have a different encoding.
 if(tb&&b.length>=426){
  let p=u32(b,418),end=p+u32(b,422)
  if(end<=tb.length){
   while(p+3<end&&tb[p]===1)p+=3+u16(tb,p+1)
   if(p+5<=end&&tb[p]===2){
    let bytes=u32(tb,p+1),n=(bytes-4)/12;p+=5
    if(Number.isInteger(n)&&sane(n,50000)&&p+bytes<=end){
     for(let i=0;i<n&&text.length<len;i++){
      const from=u32(tb,p+i*4),to=Math.min(len,u32(tb,p+i*4+4))
      if(from>=len)break
      if(to<=from)continue
      const fc=u32(tb,p+(n+1)*4+i*8+2),ansi=(fc&0x40000000)!==0
      const start=(fc&0x3fffffff)/(ansi?2:1),stop=start+(to-from)*(ansi?1:2)
      if(stop>b.length)break
      text+=decode(b.subarray(start,stop),ansi?'windows-1252':'utf-16le')
     }
    }
   }
  }
 }
 if(!text){
  let start=u32(b,24),end=u32(b,28)
  if(start<32||start>=end||end>b.length)throw Error('此文档没有可预览的正文')
  text=decode(b.subarray(start,Math.min(end,start+len*2)),(flags&0x1000)?'utf-16le':'auto')
 }
 return {plain:cleaned(text)}
}
function ppt(get){
 const b=get('PowerPoint Document')
 if(!b)throw Error('无法读取旧版演示文稿，建议另存为 PPTX')
 const sets=[[],[]];let current=null,group=0,budget=140000
 function walk(start,end,depth){
  if(depth>30)return
  for(let i=start;i+8<=end&&budget-->0;){
   const kind=u16(b,i+2),size=u32(b,i+4),next=i+8+size,body=i+8
   if(next>end)return
   if((b[i]&15)===15){
    const old=current,oldGroup=group
    if(kind===1006){group=0;current=[];sets[group].push(current)}
    else if(kind===4080&&(u16(b,i)>>4)===0){group=1;current=null}
    else if(kind===1008||kind===1016||kind===1017)current=null
    walk(body,next,depth+1);current=old;group=oldGroup
   }else if(kind===1011&&group===1){current=[];sets[1].push(current)}
   else if(current&&(kind===4000||kind===4008)&&size<=2000000){
    const t=cleaned(decode(b.subarray(body,next),kind===4000?'utf-16le':'windows-1252'))
    if(t&&current.length<2000)current.push(t)
   }
   i=next
  }
 }
 walk(0,b.length,0)
 const n=Math.max(...sets.map(a=>a.length))
 const pages=[]
 for(let i=0;i<n&&i<500;i++){
  const t=[...new Set([...(sets[1][i]||[]),...(sets[0][i]||[])])].join('\n')
  if(t)pages.push(t)
 }
 if(!pages.length)throw Error('此 PPT 未提取到可读文字，请另存为 PPTX 查看图文')
 return {pages}
}
function xls(get){
 const b=get('Workbook')||get('Book')
 if(!b)throw Error('无法读取旧版工作簿')
 const sheets=[],names=[],strings=[]
 let sheet=null,count=0,truncated=false
 const number=(b,i)=>new DataView(b.buffer,b.byteOffset+i,8).getFloat64(0,true)
 const str=(pos,n,wide)=>decode(b.subarray(pos,pos+n*(wide?2:1)),wide?'utf-16le':'windows-1252')
 function put(row,col,value){
  if(!sheet)return
  if(row>4999||col>127||count++>=60000){truncated=true;return}
  if(!sheet.rows[row])sheet.rows[row]=[]
  sheet.rows[row][col]=value
 }
 let records=0
 for(let at=0;at+4<=b.length&&records++<250000;){
  const type=u16(b,at),p=at+4,end=p+u16(b,at+2)
  if(end>b.length){truncated=true;break}
  if(type===0x2f)throw Error('需先在电脑上解锁此工作簿')
  if(type===0x85)names.push(str(p+8,b[p+6],b[p+7]&1))
  if(type===0xfc){
   const n=u32(b,p+4)
   let pos=p+8
   for(let i=0;i<n&&pos+3<=end&&i<60000;i++){
    const size=u16(b,pos),f=b[pos+2];pos+=3
    const runs=f&8?u16(b,pos):0;pos+=f&8?2:0
    const ext=f&4?u32(b,pos):0;pos+=f&4?4:0
    if(pos+size*((f&1)+1)>end){truncated=true;break}
    strings.push(str(pos,size,f&1));pos+=size*((f&1)+1)+runs*4+ext
   }
   if(strings.length<n)truncated=true
  }
  if([0x809,0x409,0x209].includes(type)&&u16(b,p+2)===0x10){
   if(sheets.length>=64){truncated=true;break}
   sheet={name:names[sheets.length]||'Sheet '+(sheets.length+1),rows:[]};sheets.push(sheet)
  }else if(sheet){
   const r=u16(b,p),c=u16(b,p+2)
   if(type===0xfd){
    const value=strings[u32(b,p+6)]
    if(value==null)truncated=true
    put(r,c,value??'（未读取）')
   }
   if((type===0x203||type===6)&&p+14<=end){const v=number(b,p+6);if(Number.isFinite(v))put(r,c,v)}
   if(type===0x204)put(r,c,str(p+9,u16(b,p+6),b[p+8]&1))
   if(type===0x205)put(r,c,b[p+6]?'TRUE':'FALSE')
   if(type===0x27e||type===0xbd){
    for(let j=p+6,col=c;j+4<=end;j+=6,col++){
     const v=u32(b,j),d=new DataView(new ArrayBuffer(8));d.setUint32(4,v&0xfffffffc,true)
     put(r,col,((v&2)?v>>2:d.getFloat64(0,true))/((v&1)?100:1))
    }
   }
   if(type===0xa)sheet=null
  }
  at=end
 }
 if(!sheets.length)throw Error('工作簿没有可读取的表格')
 return {sheets,truncated:truncated||records>250000}
}
export function binary(bytes,kind){
 if(bytes[0]!==208||bytes[1]!==207)throw Error('文件格式与扩展名不符或内容已损坏，请检查原文件。')
 const tree=CFB.read(bytes,{type:'array'})
 const get=name=>{const file=CFB.find(tree,name);if(file&&file.content)return new Uint8Array(file.content)}
 if(get('EncryptedPackage'))throw Error('加密的 Office 文件需要先在电脑上解锁')
 return kind==='word'?word(get):kind==='slides'?ppt(get):xls(get)
}
