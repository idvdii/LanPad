// The user approves on the other device. Nothing in this flow reads the
// clipboard. Each TLS connection has a new comparison, with no digits to type.
import {nearbyLabel} from './nearby-label.js'
export const deviceMark=fp=>fp.slice(0,12).match(/.{1,4}/g).join(' ')
export const labelFor=row=>row.nearby?nearbyLabel(row.type,row.fp,row.alias):row.type+' · '+deviceMark(row.fp)
export const localLabel=info=>nearbyLabel(info.platform,info.fingerprint,info.alias)

export function comparison(el,mark){
 const row=el('div','','compareNumbers')
 const number=el('strong',mark?mark.slice(0,3)+' '+mark.slice(3):'••• •••')
 row.append(el('span','本次核对数字'),number)
 return row
}

export function nearbyButton({el,button},row,action,caption='连接'){
 const name=labelFor(row)
 const b=button(caption+' · '+name,row.type==='Android'?'smartphone':'monitor',action)
 b.type='button';b.className='nearDevice';b.dataset.fp=row.fp
 const text=el('span','')
 text.append(el('strong',name),el('small',(row.alias?row.type+' · ':'')+row.addr))
 b.append(text,el('small',caption,'nearAction'))
 return b
}

// Share one in-flight search between the two stages. The short first result
// makes nearby devices clickable while delayed replies are still arriving.
export async function scanNearby(discover,onResult,active){
 const first=await discover(true)
 if(!active())return
 if(first.length)onResult(first,false)
 const rows=await discover(false)
 if(active())onResult(rows,true)
}

// No unsolicited connection, even when there's exactly one result. Keep the
// button identity stable when a later response contains the same target.
export function landingNearby(ui,{container,discover,connect,more,visible,enabled}){
 const {el,button}=ui
 const head=el('div','','nearTop'),title=el('strong','附近的设备')
 const all=button('查看全部附近的设备',null,more,'查看全部')
 const refresh=button('刷新附近的设备','refresh-cw',()=>run(true),'刷新')
 const list=el('div','','nearby')
 const state=el('p','正在查找附近的设备…','homeSearch')
 state.setAttribute('role','status')
 all.hidden=true;head.append(title,all,refresh);container.append(head,list,state)
 let timer,busy=false,stopped=false,previous=''
 const available=()=>!stopped&&container.isConnected&&enabled()&&visible()&&!document.hidden
 function show(rows){
  const ready=rows.filter(x=>x.nearby&&!x.connected).sort((a,b)=>a.fp.localeCompare(b.fp))
  const key=JSON.stringify(ready)
  state.hidden=!!ready.length
  if(!ready.length)state.textContent=rows.some(x=>x.ready)?
   '附近有电脑需要连接码，请点下方「连接其他设备」。':
   '暂未发现设备。请在同一局域网内打开同桌，手机停留在「设备」页。'
  if(key===previous)return
  previous=key
  all.hidden=ready.length<=2
  title.textContent=ready.length>2?'附近的设备 · '+ready.length:'附近的设备'
  list.replaceChildren(...ready.slice(0,2).map(x=>nearbyButton(ui,x,()=>connect(x))))
 }
 function schedule(ms){
  clearTimeout(timer)
  if(!stopped)timer=setTimeout(run,ms)
 }
 async function run(manual=false){
  if(busy||stopped)return
  if(!available()){schedule(4000);return}
  busy=true;refresh.disabled=true
  if(manual&&!state.hidden)state.textContent='正在查找附近的设备…'
  try{await scanNearby(discover,show,available)}
  catch{
   if(available()){
    show([]);state.textContent='暂时无法查找，请刷新或使用直连码。'
   }
  }finally{busy=false;refresh.disabled=false;schedule(5500)}
 }
 function changed(){if(available())run()}
 function update(){
  container.hidden=!enabled()
  if(container.hidden)show([])
  else if(!busy)schedule(0)
 }
 document.addEventListener('visibilitychange',changed)
 update()
 return {update,stop(){
  stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',changed);show([])
 }}
}

export async function requestNearby(target,admin,mark,signal){
 const params=new URLSearchParams({fp:target.fp,addr:target.addr})
 const res=await fetch('/nearby?'+params,{method:'POST',headers:{'X-LanPad':'1','X-Admin':admin},signal})
 if(!res.ok)throw Error(await res.json())
 const stream=res.body.pipeThrough(new TextDecoderStream()).getReader()
 let buffer=''
 try{
  while(true){
   const {done,value}=await stream.read()
   if(done)throw Error('未收到连接结果，请重新申请。')
   buffer+=value
   if(buffer.length>4096)throw Error('连接结果无效，请重试。')
   let cut
   while((cut=buffer.indexOf('\n'))!==-1){
    const data=JSON.parse(buffer.slice(0,cut));buffer=buffer.slice(cut+1)
    if(data.error)throw Error(data.error)
    if(data.result)return data.result
    if(/^\d{6}$/.test(data.mark))mark(data.mark)
   }
  }
 }finally{stream.releaseLock()}
}
