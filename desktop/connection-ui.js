import QRCode from 'qrcode'

import {deviceMark,nearbyButton,comparison,scanNearby,labelFor,localLabel} from './nearby-ui.js'

export function approvalView({el,button,primary,icon},box,request,folders,rights,minutes,decide,notice=''){
 const nearby=request.method==='nearby'
 const phone=nearby&&request.phone
 const empty=nearby&&!folders.length
 const title=el('h2',phone?'附近的手机请求连接':nearby?'附近的电脑请求连接':'允许这台设备连接吗？')
 title.id='approvalTitle';title.tabIndex=-1
 box.setAttribute('aria-labelledby',title.id)
 const identity=el('div','','requestDevice'),label=el('div','')
 const method={nearby:phone?'附近的手机':'附近的电脑',cross:'跨网段配对',custom:'自定义码',auto:'限时码'}[request.method]||'连接请求'
 label.append(el('strong',request.name),el('small',request.ip+' · '+method+' · 本次授权 '+minutes+' 分钟'))
 identity.append(icon(phone||request.name.startsWith('Android · ')?'smartphone':'monitor'),label)
 const tip=el('p',nearby?'请核对对方屏幕上的数字。数字相同且是你认识的设备才同意。':'名称由对方填写。请核对设备和地址，陌生请求请拒绝。')
 const expiry=el('span','','approvalExpiry')
 box.updateTime=expire=>{expiry.textContent=Math.max(0,Math.ceil((expire-Date.now())/1000))+' 秒后失效'}
 box.updateTime(request.expire)
 const heading=el('div','','approvalHeading')
 heading.append(title,expiry)
 const single=folders.length===1?folders[0]:null
 const quick=single&&!phone&&!notice&&!request.docs&&!Object.values(request.rights).some(level=>level!=='-')
 const optional=phone||quick
 const choice=el(optional?'details':'section','','reviewOptions'),summary=el(optional?'summary':'strong',phone?'同时开放文件夹或协作文档':quick?'调整权限 · 上传或文档协作':'选择要开放的内容')
 choice.append(summary,...rights.rows,el('p','读写可上传、改名和删除。文档权限包含全部协作文档和附件。'))
 if(quick)choice.open=false
 if(empty)choice.hidden=true
 const preview=el('div','','readOffer')
 if(quick){
  const name=el('strong',single.name)
  name.title=single.path||single.name
  preview.append(name,el('span','只允许查看和下载，不能修改文件。协作文档保持关闭。'))
 }
 if(empty||phone)preview.append(el('strong','先连接，不开放文件'),el('span','连接后可选择要分享的文件夹。对方现在看不到本机文件或文档。'))
 const actions=el('div','','decisionBar')
 const deny=button('拒绝',null,()=>decide(null),'拒绝')
 // A collapsed quick action must never inherit edits from the expanded panel.
 function selected(){
  const {levels,docs}=rights.selection()
  return {levels,docs,none:!docs&&Object.values(levels).every(level=>level==='-')}
 }
 const accept=primary('允许只读',()=>{
  if(empty||phone&&(!choice.open||selected().none))return decide({id:request.id,rights:'{}',docs:0})
  if(quick&&!choice.open)return decide({id:request.id,rights:JSON.stringify({[single.id]:'r'}),docs:0})
  const {levels,docs,none}=selected()
  if(!none)decide({id:request.id,rights:JSON.stringify(levels),docs})
 })
 accept.id='allowDevice'
 const only=button('不开放任何文件和文档',null,()=>{
  if((!quick||choice.open)&&selected().none)decide({id:request.id,rights:'{}',docs:0})
 },'仅连接，不开放内容')
 only.className='connectOnly'
 choice.append(only)
 function update(){
  const shortcut=quick&&!choice.open,none=selected().none
  const connectOnly=empty||phone&&(!choice.open||none)
  preview.hidden=!connectOnly&&!shortcut
  only.hidden=phone||!none
  accept.disabled=!connectOnly&&!shortcut&&none
  accept.textContent=connectOnly?'同意连接':shortcut?'允许只读':'确认授权'
  accept.title=accept.disabled?'请先选择文件夹权限或开启文档':accept.textContent
 }
 // Native toggle is delivered later. Keep the label, disabled state and
 // effective grant in sync during rapid clicks and keyboard activation.
 if(optional)summary.onclick=event=>{
  event.preventDefault()
  choice.open=!choice.open
  update()
 }
 choice.onchange=choice.ontoggle=update
 update()
 actions.append(deny,accept)
 box.replaceChildren(heading,identity,...(nearby?[comparison(el,request.mark)]:[]),tip,preview,choice,actions)
 box.classList.toggle('nearApproval',nearby)
 if(notice)tip.after(el('p',notice,'reviewChange'))
 if(!box.open)box.showModal()
 box.scrollTop=0
 title.focus({preventScroll:true})
}

function qrPanel(el,info,picker){
 const card=el('section','','pairCard'),canvas=el('canvas',''),caption=el('p','')
 canvas.id='pairQR';canvas.setAttribute('aria-label','同桌限时配对二维码')
 let previous
 card.redraw=c=>{
  const pin=c?.pin||''
  const value=c?.auto&&pin.length===26&&c.deadline>Date.now()&&pin.startsWith(info.fingerprint.slice(0,16))?
   'LANPAD1|'+picker.value+'|'+info.fingerprint+'|'+pin:''
  if(previous===value)return
  previous=value;canvas.hidden=true
  if(!value){caption.textContent='限时码不可用，请在「管理连接码」中检查';return}
  QRCode.toCanvas(canvas,value,{width:320,margin:4,errorCorrectionLevel:'M',color:{dark:'#112b32',light:'#ffffff'}},err=>{
   if(value!==previous)return
   if(err){caption.textContent='二维码生成失败，请使用手动连接';return}
   // qrcode sets both inline dimensions. With max-width on a small card that
   // would squash just the width and distort the symbol the phone must scan.
   canvas.style.removeProperty('width');canvas.style.removeProperty('height')
   canvas.hidden=false
   caption.textContent='有效至 '+new Date(c.deadline).toLocaleTimeString('zh-CN',{hour12:false})+' · 请勿转发'
  })
 }
 card.append(canvas,caption)
 card.redraw(info.codes)
 return card
}

function instructions(el,steps){
 const guide=el('ol','','pairSteps')
 for(const [title,text] of steps){
  const item=el('li','')
  item.append(el('strong',title),el('span',text))
  guide.append(item)
 }
 return guide
}

export function sharingView({el,button,primary,icon},info,{readInfo,manage,visible,mode='phone'}){
 const container=el('div','','shareGuide'),mark=el('div','','deviceMark')
 const direct=visible!==false&&info.nearby&&!info.virtualOnly
 const showMark=computer=>{
  mark.classList.toggle('nearName',computer)
  mark.replaceChildren(icon(computer?'monitor':'shield-check'),el('span',computer?'附近显示为':'设备标识'),el('strong',computer?localLabel(info):deviceMark(info.fingerprint)))
 }
 const nearbySteps=()=>instructions(el,[
  ['在对方设备上找到本机','电脑或安卓手机打开同桌，在「附近的设备」里点上方名称旁的「连接」。'],
  ['回到这台电脑确认','两端的核对数字应相同，无需输入。只给认识的设备授权。']
 ])
 showMark(false)
 if(!info.urls.length||!info.codes.auto){
  const offline=!info.urls.length
  container.append(mark,el('h3',offline?'还没有可用的局域网地址':'限时码已关闭'),
   el('p',offline?'请连接 Wi-Fi 或插入网线。获取地址后会自动显示连接方式。':
    '开启限时码后即可扫码或复制直连码。已设置自定义码时，也可展开下方的手动连接。'))
  if(!offline){
   if(direct){showMark(true);container.append(nearbySteps())}
   container.append(primary('管理连接码',manage))
  }
  return container
 }
 const picker=el('select','')
 for(const a of info.urls)picker.add(new Option(a,a))
 picker.setAttribute('aria-label','二维码和直连码使用的局域网地址')
 const phone=el('div','','connectionStage'),pc=el('div','','computerStage')
 const qr=qrPanel(el,info,picker)
 const finalStep=info.approval?['回到这台电脑批准','核对设备名。只看文件选只读，上传需读写。']:
  ['已关闭人工审批','持码者按目录默认权限加入。请在设置中检查权限。']
 const network=['连到同一个局域网',direct?'安卓手机也可以在「附近的设备」点「连接」，免扫码。':'连同一个 Wi-Fi，电脑也可接路由器的网线。']
 phone.append(qr,instructions(el,[network,['在手机上点「扫一扫」','打开同桌的「设备」页，扫码后核对上方标识，点「确认连接」。'],finalStep]))
 const feedback=el('p','','feedback')
 const expires=el('small','','directExpiry')
 const deadline=c=>{expires.textContent=c?.deadline>Date.now()?'有效至 '+new Date(c.deadline).toLocaleTimeString('zh-CN',{hour12:false})+' · 仅发给信任的人':'限时码不可用，请重新打开连接信息'}
 deadline(info.codes)
 feedback.setAttribute('role','status')
 const copy=primary('复制直连码',async()=>{
  copy.disabled=true;feedback.textContent=''
  try{
   const data=await readInfo()
   if(!container.isConnected)return
   if(data.locked||!data.pin||!data.urls.includes(picker.value)||info.fingerprint!==data.fingerprint){
    feedback.textContent='连接信息已变化，请重新打开';return
   }
   await navigator.clipboard.writeText(['LP53',picker.value,data.fingerprint,data.pin].join('|'))
   copy.textContent='已复制直连码'
   feedback.textContent='请私下发给对方，勿发到群聊。'
   setTimeout(()=>copy.textContent='复制直连码',2000)
  }catch{feedback.textContent='无法复制，请使用下方的手动连接。'}
  finally{copy.disabled=false}
 })
 copy.id='copyDirect'
 const help=el('div','','pcHelp')
 help.append(copy,feedback,expires)
 const alternative=el('details','','pinAlternative')
 alternative.append(el('summary','无法传递直连码？'),el('p',visible===false?'本机已关闭局域网发现。请用下方的手动地址和限时码。':'对方可在附近设备里选中上方标识，再输入下方的完整限时码。'),el('b',info.pin,'livepin'),el('p',codeTimeLabel(info.codes),'pintime'))
 const copySteps=instructions(el,[['在另一台电脑点「连接其他设备」','展开「使用直连码或手动连接」，粘贴直连码后点「连接设备」。'],finalStep])
 if(direct){
  const fallback=el('details','','pcFallback')
  fallback.append(el('summary','找不到电脑？使用直连码'),help,el('p','设备标识　'+deviceMark(info.fingerprint),'copyMark'),copySteps,alternative)
  pc.append(nearbySteps(),fallback)
 }else{
  pc.append(el('p',info.virtualOnly?'仅检测到虚拟网络，附近发现可能不可用。':visible===false?'本机已关闭局域网发现。可使用直连码。':'本机已关闭附近连接请求。可使用直连码。','nearOff'),help,copySteps,alternative)
 }
 const switcher=el('div','','connectionSwitch')
 switcher.setAttribute('role','group');switcher.setAttribute('aria-label','选择要连接的设备')
 const phoneButton=button('手机扫码','smartphone',()=>show('phone'),'手机扫码')
 const pcButton=button('另一台电脑','monitor',()=>show('computer'),'另一台电脑')
 function show(next){
  container.dataset.mode=next
  showMark(direct&&next==='computer')
  phone.hidden=next!=='phone';pc.hidden=next!=='computer'
  for(const [b,active] of [[phoneButton,!phone.hidden],[pcButton,!pc.hidden]])b.setAttribute('aria-pressed',String(active))
 }
 switcher.append(phoneButton,pcButton)
 container.append(switcher,mark)
 if(info.urls.length>1){
  const address=el('label','使用地址','pairAddress')
  address.append(picker);container.append(address)
 }
 let active=info.codes
 container.refresh=c=>{
  if(active?.pin!==c?.pin||active?.deadline!==c?.deadline){
   if(feedback.textContent)feedback.textContent='限时码已变化，请重新复制直连码。'
   copy.textContent='复制直连码'
   deadline(c)
  }
  active=c;qr.redraw(c)
 }
 picker.onchange=()=>{qr.redraw(active);feedback.textContent='';copy.textContent='复制直连码'}
 if(info.virtualOnly)container.append(el('p','仅检测到虚拟网络，请先确认两台设备可以互相访问。','feedback'))
 container.append(phone,pc);show(mode)
 return container
}

export function codeTimeLabel(c){
 if(!c.auto)return '限时码已关闭'
 if(c.deadline<=Date.now())return '正在换码…'
 return '有效至 '+new Date(c.deadline).toLocaleString('zh-CN',{hour12:false})+' · 自动更新'
}

// Show a recognizable target before submission. Never expose a pasted secret in
// a status message or read the clipboard on behalf of the visitor.
export function directTicket(value){
 if(!value.startsWith('LP53|'))return null
 const parts=value.split('|'),[,addr,fp,pin]=parts
 if(parts.length!==4||!/^([0-9]{1,3}[.]){3}[0-9]{1,3}:176(5[2-9]|[6-9][0-9])$/.test(addr)||
   !/^[0-9A-F]{64}$/.test(fp)||!/^[0-9A-F]{26}$/.test(pin)||!fp.startsWith(pin.slice(0,16)))return null
 return {addr,fp,pin}
}

export function joinForm({el,button},{folders,localName,levels,field,discover,submit,modal}){
 const form=el('form','','connectForm')
 form.innerHTML='<label for="code">粘贴直连码</label><p class="codeHelp" id="codeHelp">请对方在「连接信息 → 另一台电脑」复制直连码。</p>'+
  '<input required id="code" autocomplete="off" maxlength="180" type="password" aria-describedby="codeHelp targetHint problem">'+
  '<div id="targetHint" role="status"></div><p id="problem" role="status"></p>'+
  '<button type="submit" class="primary">连接设备</button>'
 const code=form.querySelector('#code'),label=form.querySelector('label'),msg=form.querySelector('#problem')
 const targetHint=form.querySelector('#targetHint'),connect=form.querySelector('button'),help=form.querySelector('#codeHelp')
 const list=el('div','','nearby'),area=el('section','','nearWrap'),top=el('div','','nearTop')
 const refresh=button('重新搜索','refresh-cw',()=>scan(),'刷新'),count=el('strong','正在搜索附近设备…')
 const manual=el('details','','byAddress'),address=el('input','')
 const deselect=button('取消选择',null,()=>{if(choice)select(choice)},'取消选择')
 deselect.className='deselect';deselect.type='button';targetHint.after(deselect)
 const grants=el('details','','offer'),summary=el('summary','同时共享给对方 · 已关闭')
 const keyboard=navigator.platform.startsWith('Mac')?'⌘ + V':'Ctrl + V'
 const byCode=el('details','','byCode'),fields=el('div','','codeFields'),status=el('section','','nearWaiting')
 const digits=comparison(el),destination=el('strong','')
 status.setAttribute('role','status');status.hidden=true
 status.append(destination,digits,el('p','请让对方核对相同的数字并确认。无需输入，取消后请重新申请。'))
 fields.append(...form.children)
 byCode.append(el('summary','使用直连码或手动连接'),fields)
 byCode.ontoggle=()=>{if(byCode.open&&!waiting&&!manual.open)code.focus({preventScroll:true});render()}
 form.append(status,msg,byCode)
 let choice=null,busy=false,waiting=false,timer,misses=0,previous='',rows=[]
 address.id='addr';address.autocomplete='off';address.placeholder='粘贴对方复制的完整地址'
 address.setAttribute('aria-label','对方电脑地址')
 manual.append(el('summary','手动输入电脑地址'),address)
 refresh.type='button'
 top.append(count,refresh);area.append(top,list)
 grants.append(summary,el('p','用于凭码连接或跨网段配对。附近连接成功后可单独向对方分享。'))
 for(const f of folders){
  const level=el('select','')
  for(const [v,text] of levels)level.add(new Option(text,v))
  level.dataset.fid=f.id;grants.append(field(f.name,level))
 }
 grants.onchange=()=>{
  const count=[...grants.querySelectorAll('select')].filter(s=>s.value!=='-').length
  summary.textContent='同时共享给对方 · '+(count?'已选 '+count+' 个文件夹':'已关闭')
 }
 fields.append(manual)
 if(folders.length)form.append(grants)
 const current=()=>form.isConnected&&modal.open
 const credentials=()=>code.value.trim()
 function target(){
  const value=credentials(),ticket=directTicket(value)
  if(ticket)return ticket
  if(choice||manual.open||!/^[0-9a-f]{26}$/i.test(value))return choice
  const matches=rows.filter(x=>x.ready&&x.fp.startsWith(value.slice(0,16).toUpperCase()))
  return matches.length===1?matches[0]:null
 }
 function render(){
  const t=target(),usingAddress=manual.open&&!choice
  const selected=choice||usingAddress
  label.textContent=selected?'输入连接码':'粘贴直连码'
  code.placeholder=selected?'限时码或自定义码':'按 '+keyboard+' 粘贴，或输入完整限时码'
  help.textContent=selected?'在对方电脑「连接信息 → 手动连接」里查看限时码。':'请对方在「连接信息 → 另一台电脑」复制直连码。'
  const remote=credentials().includes('LPH1|')
  const mismatch=!remote&&choice&&t&&choice.fp!==t.fp
  const hint=remote?'这是远程邀请，请继续到「远程访问」核对。':t?'核对设备标识  '+deviceMark(t.fp)+'  ·  '+t.addr:''
  const next=mismatch?'直连码与所选设备不符，请取消选择或更换直连码。':hint
  if(targetHint.textContent!==next)targetHint.textContent=next
  if(!waiting)connect.textContent=remote?'前往远程访问':'连接设备'
  targetHint.classList.toggle('mismatch',!!mismatch)
  deselect.hidden=!choice
  for(const b of list.querySelectorAll('button')){
   const row=rows.find(x=>x.fp===b.dataset.fp)
   const ask=!row.connected&&row.nearby&&!(row.ready&&byCode.open)
   const action=row.connected?'已连接':ask?'连接':row.ready?'使用连接码':row.nearby===false?'未开启连接':'等待共享'
   b.setAttribute('aria-label',action+' · '+labelFor(row))
   if(ask)b.removeAttribute('aria-pressed')
   else b.setAttribute('aria-pressed',String(choice?.fp===b.dataset.fp))
   b.title=action+' · '+labelFor(row)+' · '+deviceMark(row.fp)
   b.classList.toggle('quickRequest',!!ask)
   b.querySelector('.nearAction').textContent=action
  }
 }
 function select(item){
  if(waiting)return
  const previousChoice=choice||address.value.trim()
  choice=item&&choice?.fp!==item.fp?item:null
  // Never re-use a custom password when switching between chosen computers.
  if(previousChoice&&credentials()&&!credentials().startsWith('LP53|')&&!/^[0-9a-f]{26}$/i.test(credentials())){
   code.value='';msg.textContent='已切换设备，请重新输入自定义码。'
  }else msg.textContent=''
  misses=0
  if(item){manual.open=false;address.value=''}
  render()
  if(item){byCode.open=true;code.focus()}
 }
 manual.ontoggle=()=>{
  if(manual.open){
   if(choice)select(null)
   address.focus()
  }else address.value=''
  render()
 }
 code.oninput=()=>{
  if(directTicket(credentials())&&manual.open){
   manual.open=false;address.value=''
  }
  msg.textContent='';render()
 }
 // A remote invitation is not an ordinary LAN address. Keep it out of
 // the unmasked address field and never include it in an address query.
 address.oninput=()=>{
  if(address.value.includes('LPH1|')){
   code.value=address.value.trim();address.value='';manual.open=false
   code.dispatchEvent(new Event('input'));code.focus()
   return
  }
  if(address.value.trim()&&directTicket(credentials())){
   code.value='';msg.textContent='已改为手动地址，请输入对应的限时码或自定义码。'
  }else msg.textContent=''
  render()
 }
 async function scan(){
  if(busy||waiting||!current())return
  clearTimeout(timer);busy=true;refresh.disabled=true
  try{
   await scanNearby(discover,(result,complete)=>{
   rows=result.sort((a,b)=>Number(!!b.nearby)-Number(!!a.nearby)||Number(b.ready)-Number(a.ready)||a.type.localeCompare(b.type)||a.fp.localeCompare(b.fp))
   const active=rows.find(x=>x.fp===choice?.fp&&x.ready)
   if(active){
    if(misses>=2&&msg.textContent.startsWith('所选电脑已离线'))msg.textContent=''
    choice=active;misses=0
   }
   else if(complete&&choice&&++misses===2&&!directTicket(credentials())){
    msg.textContent='所选电脑已离线。可以等它重新出现，或粘贴对方的直连码。'
   }
   count.textContent=rows.length?'附近的设备 · '+rows.length:'暂未发现附近的设备'
   const key=JSON.stringify(rows)
   if(key!==previous){
    previous=key
    const items=rows.map(x=>{
     const b=nearbyButton({el,button},x,()=>{
      if(waiting)return
      if(x.nearby&&!(x.ready&&byCode.open))submit(x)
      else select(x)
     })
     b.disabled=!!x.connected||(!x.nearby&&!x.ready)
     return b
    })
    if(!items.length)items.push(el('p','请在同一局域网内打开同桌，允许接收附近设备的申请。安卓手机请停留在「设备」页。'))
    list.replaceChildren(...items)
   }
   render()
   },()=>current()&&!waiting)
  }catch(e){count.textContent=e.message||'搜索失败'}
  finally{busy=false;refresh.disabled=false;if(current()&&!waiting)timer=setTimeout(scan,2900)}
 }
 function setWaiting(on,nearby){
  if(!form.isConnected)return
  status.hidden=!(on&&nearby)
  byCode.hidden=!!(on&&nearby)
  if(on&&nearby){
   destination.textContent='等待 '+labelFor(nearby)+' 确认'
   digits.querySelector('strong').textContent='••• •••'
  }
  waiting=on;clearTimeout(timer)
  area.inert=grants.inert=manual.inert=deselect.inert=on
  code.disabled=connect.disabled=on
  connect.textContent=on?'正在连接…':'连接设备'
  if(!current())return
  if(on)msg.textContent=nearby?'':localName?'请在对方电脑上核对并批准来自「'+localName.slice(0,40)+'」的请求。':'如对方电脑弹出连接请求，请在那里批准。'
  else scan()
  area.hidden=manual.hidden=grants.hidden=on
 }
 form.onsubmit=e=>{e.preventDefault();if(!waiting)submit()}
 render()
 return {form,area,grants,code,address,msg,setWaiting,
  mark(value){
   if(current()&&waiting)digits.querySelector('strong').textContent=value.slice(0,3)+' '+value.slice(3)
  },
  start(preset){
   modal.addEventListener('close',()=>clearTimeout(timer),{once:true})
   if(preset?.nearby)submit(preset)
   else scan()
  },
  selected(){return choice||(!directTicket(credentials())&&target())||null},
  offline(){return !!choice&&misses>=2}
 }
}
