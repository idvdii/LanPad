import './compat.js'
import {renderDocument} from './shared/docview.js'
window.lpViewerStarted=true
const view=document.getElementById('pv')
let dispose
async function start(){
 try{
  const reply=await fetch('/payload',{cache:'no-store',credentials:'omit'})
  if(!reply.ok)throw Error()
  const bytes=new Uint8Array(await reply.arrayBuffer())
  dispose=renderDocument(view,decodeURIComponent(reply.headers.get('X-LanPad-Name')||'file.txt'),bytes)
 }catch(e){view.textContent='无法读取文档，点右上角可保存原件后打开。'}
}
window.addEventListener('pagehide',()=>dispose?.())
start()
