import './compat.js'
import {renderDocument} from './shared/docview.js'
import {readPreview} from './shared/preview-bytes.js'
window.lpViewerStarted=true
const view=document.getElementById('pv')
let dispose,released=false
async function start(){
 try{
  const reply=await fetch('/payload',{cache:'no-store',credentials:'omit'})
  if(!reply.ok)throw Error()
  const name=decodeURIComponent(reply.headers.get('X-LanPad-Name')||'file.txt')
  const rawSize=reply.headers.get('X-LanPad-Size')
  const knownSize=rawSize===null?undefined:Number(rawSize)
  if(rawSize!==null&&(!/^\d+$/.test(rawSize)||!Number.isSafeInteger(knownSize)))throw Error()
  const bytes=await readPreview(reply,name,knownSize)
  if(!released)dispose=renderDocument(view,name,bytes)
 }catch(e){
  if(released)return
  const message=document.createElement('p')
  message.className='pv-message'
  message.textContent='无法预览文档。请刷新目录后重试，也可点右上角保存原件。'
  view.textContent=''
  view.appendChild(message)
 }
}
window.addEventListener('pagehide',()=>{released=true;dispose?.()})
start()
