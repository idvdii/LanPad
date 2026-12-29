import QRCode from 'qrcode'
import {deviceMark} from './nearby-ui.js'

// Never reuse the LAN approval form. In particular, its writable defaults,
// collaboration control and "connect only" action have no remote counterpart.
export function homeApproval({el,button,primary,icon},box,q,minutes,decide){
 const title=el('h2','允许远程访问吗？'),expiry=el('span','','approvalExpiry')
 title.id='approvalTitle';title.tabIndex=-1
 const heading=el('div','','approvalHeading')
 heading.append(title,expiry)
 box.updateTime=expire=>{expiry.textContent=Math.max(0,Math.ceil((expire-Date.now())/1000))+' 秒后失效'}
 box.updateTime(q.expire)
 const identity=el('div','','requestDevice'),label=el('div','')
 label.append(el('strong',q.name),el('small',q.ip+' · 本次授权 '+minutes+' 分钟'))
 identity.append(icon(q.name.startsWith('Android')?'smartphone':'monitor'),label)
 const offer=el('div','','readOffer')
 offer.append(el('strong',q.folder),el('span','只能查看和下载这个文件夹及子目录。不能上传、修改或协作文档。'))
 const tip=el('p','设备名称由申请方提供。请对照设备和地址，未邀请的请求请拒绝。')
 const check=el('input',''),trust=el('label','','homeCheck')
 check.type='checkbox';check.id='homeTrust'
 trust.append(check,el('span','信任这台设备 30 天，期间访问该文件夹免确认。只在自己的设备上使用。'))
 const actions=el('div','','decisionBar')
 const allow=primary('允许本次访问',()=>decide({id:q.id,remember:q.remember&&check.checked?1:0}))
 allow.id='allowDevice'
 check.onchange=()=>{allow.title=allow.textContent=check.checked?'允许并信任 30 天':'允许本次访问'}
 actions.append(button('拒绝',null,()=>decide(null),'拒绝'),allow)
 box.setAttribute('aria-labelledby',title.id)
 box.classList.remove('nearApproval')
 box.replaceChildren(heading,identity,tip,offer,...(q.remember?[trust]:[]),actions)
 if(!box.open)box.showModal()
 box.scrollTop=0
 title.focus({preventScroll:true})
}

const at=stamp=>new Date(stamp).toLocaleString('zh-CN',{hour12:false})
const ticketPattern=/^LPH1\|((?:\d{1,3}\.){3}\d{1,3}:17752)\|([A-F0-9]{64})\|[a-f0-9]{48}$/

// Only an explicit submit sends the invitation, as a header on a loopback
// request. The service validates the address, network and certificate.
export function homeAccessView({el,button,primary,icon},{modal,close,api,attachRemote,ticket,changed,localName}){
 const box=el('section','','homeAccess')
 const active=()=>box.isConnected&&modal.open
 const controller=new AbortController(),signal=controller.signal
 const note=el('p','','homeFeedback'),loading=el('p','正在读取远程访问设置…')
 note.setAttribute('role','status')
 const heading=el('div','','connectionSwitch')
 heading.setAttribute('role','group');heading.setAttribute('aria-label','这台电脑的用途')
 const area=el('div','','homeArea')
 const visit=el('section','','homeVisitor'),host=el('section','','homeHost')
 const saved=el('div','','homeSaved'),more=el('details','','homeHelp')
 const review=button('查看未处理的连接请求','users',null,'查看未处理的连接请求')
 review.className='resumeApproval';review.hidden=true
 const message=el('div','','homeWait')
 message.hidden=true;message.setAttribute('role','status')
 const alert=(text='',problem=false)=>{
  note.textContent=text;note.classList.toggle('problem',problem)
 }
 const actions=(...children)=>{
  const row=el('div','','homeActions')
  row.append(...children);return row
 }
 function action(id,text,click,isPrimary=false,glyph=null){
  const b=isPrimary?primary(text,click):button(text,glyph,click,text)
  if(id)b.id=id
  b.type='button'
  return b
 }
 let state,tab='',selected='',busy=false,checking=false,version=0,invite=null,expiryTimer
 let lastHost='',lastSaved=''
 const asGuest=action('homeGuest','访问家里电脑',()=>show('guest'),false,'monitor')
 const asHost=action('homeHost','设置本机共享',()=>show('host'),false,'folder')
 heading.append(asGuest,asHost)
 const download=action('homeDownload','复制 Tailscale 下载地址',async()=>{
  try{
   await navigator.clipboard.writeText('https://tailscale.com/download')
   download.textContent='已复制下载地址'
  }catch{download.textContent='请在浏览器打开 tailscale.com/download'}
 },false,'copy')
 more.append(el('summary','家里和外面不在同一网络，怎么准备？'),
  el('p','1. 在家里电脑和外出设备安装 Tailscale，登录同一个私人网络。也可使用你已配置好、设备能互访的私人网络。'),
  el('p','2. 在家里电脑点「设置本机共享」，选择只读文件夹和组网地址，开启后生成邀请。'),
  el('p','3. 外出设备扫码或粘贴邀请。第一次要在家里电脑确认，出门前可先配好自己的设备。'),
  el('p','远程访问时，家里电脑需保持开机、联网、不休眠，并运行同桌。不要在路由器上开放公网端口。'),download)
 const form=el('form','','homeForm'),field=el('label','远程邀请'),input=el('input','')
 input.id='homeTicket';input.type='password';input.autocomplete='off';input.spellcheck=false
 input.maxLength=256;input.placeholder='粘贴家里电脑生成的远程邀请'
 input.value=ticket;ticket=''
 field.htmlFor=input.id
 const hint=el('p','','homeHint')
 hint.id='homeHint';hint.setAttribute('role','status');input.setAttribute('aria-describedby',hint.id)
 const remember=el('input',''),choice=el('label','','homeCheck')
 remember.id='homeRemember';remember.type='checkbox'
 choice.append(remember,el('span','申请 30 天内免确认访问。仅在自己的电脑上勾选。'))
 const submit=primary('申请访问',null)
 submit.id='homeConnect';submit.type='submit'
 function read(){
  const raw=input.value.trim(),match=raw.match(ticketPattern)
  submit.disabled=!match
  hint.classList.toggle('problem',!!raw&&!match)
  hint.textContent=!raw?'首次访问需要家里电脑确认。请先让两端加入同一私人网络。':
   match?'目标地址 '+match[1]+' · 请核对家里电脑的设备标识 '+deviceMark(match[2]):
   /^(LP53|LP54|LANPAD1)\|/.test(raw)?'这是局域网连接码，请使用「连接其他设备」。':'邀请不完整，请复制家里电脑的「远程邀请」。'
  return match
 }
 input.oninput=()=>{alert();read()}
 form.onsubmit=e=>{
  e.preventDefault()
  if(busy||!read())return
  const headers={'X-Home-Invite':input.value.trim()}
  input.value='';read()
  const requested=remember.checked
  remember.checked=false
  run('connect',{remember:requested?1:0},headers)
 }
 read()
 form.append(field,input,hint,choice,submit)
 visit.append(saved,form)
 area.append(visit,host)
 area.hidden=heading.hidden=true
 const retry=action('homeRetry','重试',()=>box.refresh())
 retry.hidden=true
 box.append(heading,review,loading,message,note,retry,area,more)

 function clearInvite(){
  clearTimeout(expiryTimer)
  invite=null
  const canvas=host.querySelector('canvas')
  if(canvas)canvas.width=0
 }
 function show(next){
  if(busy||!state||state.locked)return
  if(tab&&tab!==next){
   alert();more.open=false
   // Private codes live only in the screen for which they were issued.
   clearInvite();lastHost=''
   input.value='';remember.checked=false;read()
  }
  tab=next
  visit.hidden=tab!=='guest';host.hidden=tab!=='host'
  asGuest.setAttribute('aria-pressed',String(!visit.hidden))
  asHost.setAttribute('aria-pressed',String(!host.hidden))
  if(!host.hidden)renderHost()
  if(!visit.hidden)renderSaved()
  modal.scrollTop=0
 }
 function card(name,detail,...controls){
  const row=el('div','','homeRow'),text=el('div','')
  text.append(el('strong',name),el('small',detail))
  row.append(text,...controls)
  return row
 }
 function renderSaved(){
  const key=JSON.stringify(state.saved)
  if(lastSaved===key)return
  lastSaved=key;saved.replaceChildren()
  saved.hidden=!state.saved.length
  if(saved.hidden)return
  saved.append(el('h3','已记住的电脑'))
  for(const item of state.saved){
   const connect=action('','连接',()=>run('connect',{id:item.id}),true)
   const forget=action('','忘记',()=>{
    if(confirm('忘记「'+item.name+'」并通知对方撤销信任？如果无法联系家里电脑，请在那里手动撤销。'))run('forget',{id:item.id})
   })
   connect.disabled=item.expires<=Date.now()
   saved.append(card(item.name,item.addr+' · 免确认至 '+at(item.expires),actions(connect,forget)))
  }
 }
 function renderInvite(){
  const section=el('div','','homeInvitation'),expires=state.until
  const cancel=action('homeCancel','撤销邀请',()=>run('cancel'))
  if(!invite||invite.expires!==expires){
   section.append(el('p','已有一份有效邀请，至 '+at(expires)+'。如要重新显示二维码，请先撤销再生成。'),cancel)
   return section
  }
  const canvas=el('canvas',''),text=el('div',''),copy=action('homeCopy','复制邀请',async()=>{
   if(!invite||expires<=Date.now()){alert('邀请已失效，请重新生成。',true);return}
   try{
    await navigator.clipboard.writeText(invite.code)
    if(copy.isConnected)copy.textContent='已复制邀请'
   }catch{alert('未能复制，请在本机允许复制或用手机扫码。',true)}
  },false,'copy')
  canvas.id='homeQR';canvas.setAttribute('aria-label','远程访问邀请二维码')
  QRCode.toCanvas(canvas,invite.code,{width:360,margin:4,errorCorrectionLevel:'M',color:{dark:'#112b32',light:'#ffffff'}},err=>{
   if(err){canvas.hidden=true;alert('未能显示二维码，请复制邀请。',true)}
   canvas.style.removeProperty('width');canvas.style.removeProperty('height')
  })
  text.append(el('strong','用手机「扫一扫」或复制邀请'),
   el('span','设备标识 '+deviceMark(invite.code.split('|')[2]),'homeMark'),
   el('p','只给要连接的人。请留在这里确认申请。'),
   el('small','一次有效 · 至 '+new Date(expires).toLocaleTimeString('zh-CN',{hour12:false})),copy,cancel)
  section.append(canvas,text)
  return section
 }
 function renderHost(){
  const key=JSON.stringify([state.enabled,state.online,state.ip,state.name,state.folder,state.options,state.until,state.trusted,state.active,state.notice,invite?.expires])
  if(lastHost===key)return
  lastHost=key;host.replaceChildren()
  const name=state.name||localName
  if(!state.enabled){
   const folder=action('homeFolder',state.folder?'更换':'选择文件夹',()=>run('folder'),false,'folder')
   const select=el('select','')
   select.id='homeNetwork'
   select.setAttribute('aria-label','家里电脑的组网地址')
   const options=state.options
   select.add(new Option(options.length?'请选择私人网络地址':'尚未发现可用的地址',''))
   for(const {ip,adapter,kind} of options)select.add(new Option((kind==='tailscale'?'Tailscale':adapter)+' · '+ip,ip))
   if(!options.some(o=>o.ip===selected))selected=options.find(o=>o.kind==='tailscale')?.ip||''
   select.value=selected
   const help=el('p','','homeHint')
   const enable=action('homeEnable','开启只读访问',()=>run('enable',{ip:select.value}),true)
   select.onchange=()=>{
    selected=select.value
    const chosen=options.find(o=>o.ip===selected)
    enable.disabled=!chosen||!state.folder
    help.textContent=chosen?.kind==='tailscale'?'外出设备需加入同一个 Tailscale 网络。':
     chosen?'请与私人组网工具显示的地址核对。普通 Wi-Fi 地址只有在两端已能互访时才可用。':
     '外出访问前，请先连接 Tailscale 等私人网络。仅靠邀请无法从外网连入普通家庭 Wi-Fi。'
   }
   select.onchange()
   host.append(el('p','仅共享指定文件夹及子目录。对方能查看和下载，不能修改文件或访问协作文档。'),
    card('1. 只读文件夹',state.folder||'选择一份专用资料，避免包含私人文件。',folder),
    el('h3','2. 这台电脑的组网地址'),select,help,enable)
  }else{
   const online=state.online
   const status=el('span',online?'已开启':'已暂停','homeStatus')
   status.classList.toggle('paused',!online)
   const detail=card(name,state.ip+':17752',status)
   detail.classList.add('homeIdentity')
   host.append(detail,el('p','只读共享 · '+state.folder,'homePath'))
   if(online){
    if(state.until>Date.now()){
     host.append(renderInvite())
     clearTimeout(expiryTimer)
     expiryTimer=setTimeout(()=>{
      clearInvite();lastHost=''
      if(active()&&!host.hidden){renderHost();box.refresh()}
     },Math.max(1,state.until-Date.now()+50))
    }else{
     host.append(action('homeInvite','生成远程邀请',()=>run('invite'),true),
      el('p','邀请一次有效，10 分钟后过期。首次访问要在这里确认。'))
    }
   }else if(!state.notice)host.append(el('p','请确认私人网络在线，原地址与文件夹仍然可用。'))
   if(state.active.length){
    host.append(el('h3','正在访问'))
    for(const item of state.active){
     const disconnect=action('','断开',()=>run('disconnect',{id:item.id}))
     host.append(card(item.name,item.ip+' · 至 '+at(item.expire)+(item.trustId?' · 断开后仍可免确认':''),
      disconnect))
    }
   }
   if(state.trusted.length){
    host.append(el('h3','已信任的设备'))
    for(const item of state.trusted){
     const address=item.approvedIp?'首次授权地址 '+item.approvedIp:''
     const revoke=action('','撤销信任',()=>{
      const detail=address?'（'+address+'）':''
      if(confirm('断开「'+item.name+'」'+detail+'并要求这台设备下次重新申请？'))run('revoke',{id:item.id})
     })
     host.append(card(item.name,(address?address+' · ':'')+'免确认至 '+at(item.expires),revoke))
    }
   }
   const disable=action('homeDisable','关闭远程访问',()=>{
    if(confirm('关闭后将断开全部远程访客、撤销邀请和已授予的信任。下次开启需要重新配对。'))run('disable')
   })
   disable.className='homeDisable'
   host.append(disable,el('p','更换文件夹或组网地址前，请先关闭远程访问。'))
  }
  if(state.notice)host.prepend(el('p',state.notice,'homeNotice'))
 }

 function apply(next){
  if(!active())return
  state=next
  loading.hidden=retry.hidden=true
  heading.hidden=area.hidden=more.hidden=state.locked
  if(invite&&(!state.online||state.until!==invite.expires||state.until<=Date.now()))clearInvite()
  if(state.locked){
   input.value='';remember.checked=false;read()
   host.replaceChildren();saved.replaceChildren();lastHost=lastSaved=''
   alert('已紧急锁定。请在「设置」中解除锁定后再使用远程访问。',true)
   return
  }
  if(!tab)show(input.value||!state.enabled?'guest':'host')
  else if(tab==='host')renderHost()
  else renderSaved()
 }
 const error=e=>{
  if(!active()||e.name==='AbortError')return
  if(!state){
   loading.hidden=true;retry.hidden=false
  }
  alert(e.message?.replace(/LPH1\|\S+/g,'[邀请]')||'远程访问未完成，请重试。',true)
 }
 // The existing owner poll drives updates only while this dialog is open.
 // Ignore an older snapshot that was fetched before a user action.
 box.refresh=async()=>{
  if(!active()||busy||checking)return
  const stamp=version
  checking=true
  try{
   const next=await api('state',{},{},signal)
   if(stamp===version){
    if(!state||state.locked&&!next.locked)alert()
    apply(next)
   }
  }catch(e){if(stamp===version)error(e)}
  finally{checking=false}
 }
 async function run(op,data={},headers={}){
  if(!active()||busy)return
  busy=true;version++
  alert()
  area.inert=more.inert=heading.inert=true
  const connecting=op==='connect'
  if(connecting||op==='folder'){
   area.hidden=more.hidden=true
   close.textContent=connecting?'取消连接':'取消选择'
   message.replaceChildren(el('strong',connecting?data.id?'正在连接家里电脑…':'等待家里电脑确认':'正在选择只读文件夹…'),
    el('p',connecting?data.id?'请确认家里的同桌仍在运行，两端私人网络都在线。':
     '请在家里电脑上核对来自「'+(state.name||localName)+'」的请求，在 90 秒内确认。':'请在系统窗口中选择一个专用文件夹。'))
   message.hidden=false
   close.focus()
  }
  try{
   const result=await api(op,data,headers,signal)
   if(connecting){await attachRemote(result,active,signal);return}
   if(!active())return
   if(op==='invite'){
    invite=result
    apply({...state,until:result.expires})
   }else apply(result)
   if(op==='forget')alert(result.notice||'已忘记这台电脑。',!!result.notice)
   if(op==='disable')alert('已关闭远程访问，已撤销邀请及对其他设备的信任。')
  }catch(e){error(e)}
  finally{
   busy=false
   if(active()){
    area.inert=more.inert=heading.inert=false
    area.hidden=more.hidden=!!state?.locked
    message.hidden=true;close.textContent='关闭'
    if(!note.textContent&&op==='invite')host.querySelector('#homeQR')?.scrollIntoView({block:'nearest'})
    else if(note.textContent)note.scrollIntoView({block:'nearest'})
    changed()
   }
  }
 }
 box.start=()=>{
  modal.addEventListener('close',()=>{
   controller.abort();clearInvite()
   input.value=''
  },{once:true})
  box.refresh()
 }
 return box
}
