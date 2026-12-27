import {category,types} from './shared/formats.js'
import {nameDialog} from './viewer.js'

const PAGE_SIZE=80
const names=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
const dates=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
const stamps={word:'W',slides:'P',sheet:'X',pdf:'PDF',markdown:'MD',text:'TXT'}
const media=new Set(['img','video','audio'])
const $=id=>document.getElementById(id)
const join=(dir,name)=>dir?dir+'/'+name:name

export function compareFiles(order='name'){
  return (a,b)=>Number(b.dir)-Number(a.dir)
    || (order==='recent'?b.time-a.time:order==='size'&&!a.dir?b.size-a.size:0)
    || names.compare(a.name,b.name)
}
function sameListing(a,b){
  return a?.length===b.length && a.every((f,i)=>{
    const next=b[i]
    return next.name===f.name&&next.time===f.time&&next.size===f.size&&next.dir===f.dir
  })
}

// One browser session per directory. A delayed response can only change the
// session that issued it. Mutations retain their original device and path.
export function fileBrowser({el,button,icon,url,size,request,preview,download,unlock,navigate,toast,shareWith}){
  const list=$('list'), search=$('search'), sort=$('sortFiles')
  let session=null, tiles=localStorage.layout!=='rows'
  const lazy=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting&&entry.target.isConnected){
      entry.target.src=entry.target.dataset.src
      lazy.unobserve(entry.target)
    }
  },{rootMargin:'160px'})

  function setAvailable(ok){
    for(const id of ['mkdir','upload','drop'])$(id).disabled=!ok
  }
  function writable(){
    return !!(session?.folder?.write && session.loaded)
  }
  function close(){
    session?.controller?.abort()
    session=null
    lazy.disconnect()
    list.replaceChildren()
    list.removeAttribute('aria-busy')
    $('pager').hidden=true
    $('fileCount').textContent=''
  }
  function open(device,folder,dir){
    close()
    session={device,folder,dir,page:0,loaded:false}
    search.value=''
    const trail=$('trail')
    trail.replaceChildren()
    if(folder){
      trail.append(button('根目录','folder',()=>navigate(''),'全部文件'))
      if(dir)dir.split('/').forEach((part,i,pieces)=>{
        const target=pieces.slice(0,i+1).join('/')
        trail.append(icon('chevron-right'),button(part,null,()=>navigate(target),part))
      })
      trail.lastChild.setAttribute('aria-current','page')
      trail.scrollLeft=trail.scrollWidth
    }
    for(const id of ['mkdir','upload','drop','autoCrypt'])$(id).hidden=!folder?.write
    for(const id of ['fileTools','refresh','views','sortFiles','search','trail'])$(id).hidden=!folder
    document.querySelector('.head').hidden=true
    $('folderName').textContent=dir.split('/').pop()||folder?.name||'共享文件'
    $('accessBadge').hidden=!folder
    $('accessBadge').textContent=folder?.write?'可读写':'只读'
    $('accessBadge').classList.toggle('limited',!folder?.write)
    $('accessBadge').title=folder?.write?'可上传、新建、重命名和删除':'仅可浏览和下载'
    setAvailable(false)
    if(!folder){
      const noShare=device.info.host
      const empty=el('div','','empty')
      empty.append(icon('folder'),el('strong',noShare?'尚未共享文件夹':'已连接，等待对方开放文件夹'),
        el('span',noShare?'选择本机目录后，其他设备可申请访问。':'请让对方在「设置 → 已授权设备」选中这台电脑，给文件夹设置只读或读写并保存。'))
      if(device.info.nearbyLink&&device.grant){
       empty.querySelector('strong').textContent='已连接，可以共享文件夹了'
       empty.querySelector('span').textContent=device.info.phone?'要查看手机里的文件，请在手机上点「共享手机文件夹」。要让手机查看电脑文件，点下方按钮。':'对方还没有向你开放文件夹。谁有文件，谁就点下方按钮选择要共享的内容。'
      }
      if(noShare)empty.append(button('共享本机文件夹','folder-plus',()=>$('add').click(),'共享本机文件夹'))
      if(!noShare&&device.grant&&shareWith){
       const action=device.info.phone?'向这台手机共享文件夹':'向这台电脑共享文件夹'
       empty.append(button(action,'folder-plus',()=>shareWith(device),action))
      }
      list.replaceChildren(empty)
      return
    }
    list.replaceChildren(el('p','正在读取目录…','empty'))
    return refresh()
  }
  function retryState(s){
    // Never silently switch the write target to the root after a network error.
    s.loaded=false
    setAvailable(false)
    lazy.disconnect()
    const message=el('div','','empty')
    message.setAttribute('role','alert')
    message.append(icon('refresh-cw'),el('strong','无法读取此目录'),
      el('span','请检查设备连接、目录位置和访问权限。'),
      button('重新读取',null,()=>refresh(true),'重新读取'))
    if(s.dir)message.append(button('返回根目录',null,()=>navigate(''),'返回根目录'))
    list.replaceChildren(message)
    $('pager').hidden=document.querySelector('.head').hidden=true
    $('fileCount').textContent=''
  }
  async function refresh(force=false){
    const s=session
    if(!s?.folder)return
    if(s.controller){
      // Coalesce polls and bursts of file changes. At most one trailing fetch.
      if(force)s.again=true
      return
    }
    const controller=s.controller=new AbortController()
    const timeout=setTimeout(()=>controller.abort(),30000)
    list.setAttribute('aria-busy','true')
    $('refresh').classList.add('busy')
    try{
      const data=await request(s.device,'list',{fid:s.folder.id,path:s.dir},undefined,{},controller.signal)
      if(s!==session)return
      if(!Array.isArray(data))throw Error('目录响应格式异常')
      if(!s.loaded||!sameListing(s.data,data)){
        s.data=data
        s.loaded=true
        setAvailable(s.folder.write)
        rebuild(s)
      }
    }catch{
      if(session===s)retryState(s)
    }finally{
      clearTimeout(timeout)
      s.controller=null
      if(s===session){
        list.removeAttribute('aria-busy')
        $('refresh').classList.remove('busy')
        if(s.again){s.again=false;void refresh()}
      }
    }
  }
  function rebuild(s){
    // Never sort during a keystroke. Fold case once per dataset.
    s.sorted=s.data.slice().sort(compareFiles(sort.value)).map(file=>({
      file,lower:file.name.toLowerCase(),type:file.dir?'':category(file.name)
    }))
    filter(false)
  }
  function filter(reset=true){
    const s=session
    if(!s?.loaded)return
    if(reset)s.page=0
    const q=search.value.toLowerCase()
    s.matches=q?s.sorted.filter(item=>item.lower.includes(q)):s.sorted
    s.gallery=null
    draw()
  }
  function locationFor(s,f){
    const q={fid:s.folder.id,path:join(s.dir,f.name)}
    return {name:f.name,size:f.size,src:url(s.device,'preview',{...q,t:f.time}),download:url(s.device,'download',q)}
  }
  function openMedia(s,f){
    if(!s.gallery)s.gallery=s.matches.filter(item=>media.has(item.type)).map(({file})=>locationFor(s,file))
    preview(s.gallery,s.gallery.findIndex(item=>item.name===f.name))
  }
  async function mutate(s,action,data){
    if(session!==s||!writable())return toast('目录或权限已变化，请重试')
    await request(s.device,action,{fid:s.folder.id,...data},'')
    if(session===s)void refresh(true)
  }
  function rowFor(s,{file:f,type}){
    const row=el('div','','grid'),actions=el('div',''),full=join(s.dir,f.name)
    const encrypted=!f.dir&&/\.lpad$/i.test(f.name)
    const save=()=>download(locationFor(s,f))
    const openFile=()=>{
      if(s!==session)return
      if(f.dir)return navigate(full)
      if(encrypted)return unlock(locationFor(s,f))
      if(media.has(type))return openMedia(s,f)
      if(type)return preview([locationFor(s,f)],0)
      save()
    }
    const glyph=f.dir?'folder':encrypted?'lock-keyhole':type==='video'?'film':type==='img'?'image':type?'file-text':'file'
    const name=button(f.name,glyph,openFile,f.name)
    name.className='name'+(f.dir?' dir':'')
    if(tiles&&type&&!media.has(type)){
      const mark=el('div','','lp-file-stamp '+type)
      mark.setAttribute('aria-hidden','true')
      mark.append(el('strong',stamps[type]||'TXT'),el('small',types[type]))
      name.prepend(mark)
    }
    if(tiles&&(type==='img'||type==='video')){
      const thumb=el(type,'','thumb')
      thumb.setAttribute('aria-hidden','true')
      thumb.dataset.src=locationFor(s,f).src+(type==='video'?'#t=0.1':'')
      if(type==='video'){
        thumb.muted=true;thumb.playsInline=true;thumb.preload='metadata'
        name.append(el('small','▶','play'))
      }else{thumb.alt='';thumb.decoding='async'}
      thumb.onerror=()=>thumb.remove()
      name.prepend(thumb)
      lazy.observe(thumb)
    }
    if(!f.dir)actions.append(button('下载','download',save))
    if(s.folder.write){
      actions.append(button('重命名','pencil',async()=>{
        const value=(await nameDialog('重命名',f.name))?.trim()
        if(value&&value!==f.name)await mutate(s,'rename',{path:full,name:value})
      }),button('移到回收目录','trash-2',async()=>{
        if(confirm('将「'+f.name+'」'+(f.dir?'及其全部内容':'')+'移到主机的 .lanpad-trash？')){
          await mutate(s,'delete',{path:full})
        }
      }))
    }
    for(const b of actions.children)b.setAttribute('aria-label',b.title+' '+f.name)
    row.append(name,el('span',f.dir?'文件夹':size(f.size)),el('span',dates.format(f.time)),actions)
    return row
  }
  function draw(){
    const s=session
    if(!s?.loaded)return
    lazy.disconnect()
    const total=s.matches.length,pages=Math.max(1,Math.ceil(total/PAGE_SIZE))
    s.page=Math.min(pages-1,Math.max(s.page,0))
    $('fileCount').textContent=search.value?total+' / '+s.data.length+' 项':total+' 项'
    $('pager').hidden=pages===1
    $('pageInfo').textContent=(s.page+1)+' / '+pages
    $('prevPage').disabled=s.page===0
    $('nextPage').disabled=s.page===pages-1
    for(const [id,active] of [['tiles',tiles],['rows',!tiles]]){
      $(id).classList.toggle('active',active)
      $(id).setAttribute('aria-pressed',String(active))
    }
    list.classList.toggle('tiles',tiles)
    document.querySelector('.head').hidden=tiles||!total
    const fragment=document.createDocumentFragment()
    for(const item of s.matches.slice(s.page*PAGE_SIZE,(s.page+1)*PAGE_SIZE))fragment.append(rowFor(s,item))
    if(!total){
      const box=el('div','','empty')
      box.append(icon(search.value?'search':'folder'),el('strong',search.value?'没有匹配的文件':'文件夹还是空的'))
      if(search.value)box.append(button('清除搜索',null,()=>{search.value='';filter();search.focus()},'清除搜索'))
      else if(s.folder.write)box.append(el('span','可上传文件，或新建文件夹来整理内容。'))
      fragment.append(box)
    }
    list.replaceChildren(fragment)
  }
  for(const id of ['tiles','rows'])$(id).onclick=()=>{
    localStorage.layout=id
    tiles=id==='tiles'
    draw()
  }
  function turn(direction){
    if(!session?.loaded)return
    session.page+=direction
    draw()
    document.querySelector('.workspace').scrollTop=0
  }
  $('prevPage').onclick=()=>turn(-1)
  $('nextPage').onclick=()=>turn(1)
  $('refresh').onclick=()=>refresh(true)
  sort.onchange=()=>{if(session?.loaded){session.page=0;rebuild(session)}}
  search.oninput=()=>filter()
  $('mkdir').onclick=async()=>{
    const s=session,name=(await nameDialog('新建文件夹'))?.trim()
    if(name)await mutate(s,'mkdir',{path:s.dir,name})
  }
  return {open,close,refresh,writable}
}
