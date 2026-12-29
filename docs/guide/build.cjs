'use strict'
const fs=require('node:fs'),p=require('node:path')
// Rebuild entirely from versioned local screenshots. No network or dependencies.
const {version}=require('../../desktop/package.json')
const dest=p.resolve(__dirname,'../../outputs/首次连接指南.html')
const source={
 homeSetup:['home-setup','选专用文件夹和电脑的私人网络地址。图中的回环地址仅供演示'],
 homeEnable:['home-enabled','看到「已开启」后点「生成远程邀请」'],
 mobileAway:['android-home-panel','手机点「远程访问」，再扫描或粘贴远程邀请'],
 mobileCheck:['android-home-review','对照电脑上的三组标识，再决定是否申请免确认'],
 homeReview:['home-approval','家里电脑核对申请和目录，免确认默认不勾选'],
 mobileFiles:['android-home-files','远程目录只能查看和下载。文件右侧的三个点可以下载'],
 mobileSaved:['android-home-saved','点已记住的电脑连接。右侧的删除按钮可撤销并忘记'],
 homeManage:['home-manage','在家里电脑核对远程访客和已记住的设备，按需断开或撤销'],
 mobileHome:['devices-mobile-home','手机「设备」页中间，点电脑旁的「连接」'],
 mobileWait:['devices-mobile-wait','手机显示本次核对数字，不需要在任何地方输入'],
 hostApprove:['devices-host-review','电脑核对同一组数字，点右下方「同意连接」'],
 hostHome:['devices-host-home','电脑首页，选择手机右侧的绿色「连接」按钮'],
 hostWait:['devices-host-wait','电脑等待手机确认，请对照下一步的手机画面'],
 mobileReview:['devices-mobile-review','手机确认是刚刚发起的申请，核对数字后点「确认连接」'],
 hostConnected:['devices-host-connected','在左侧选中手机，点中间的「向这台手机共享文件夹」'],
 folder:['devices-mobile-folder','手机点「选择只读文件夹」，选好后还需在同桌确认'],
 hostShare:['devices-host-files','电脑左侧选中手机共享的目录，右侧即可查看和下载'],
 phone:['phone-pair-home','在「附近的设备」里找另一部安卓手机，点右侧的「连接」'],
 scanner:['devices-mobile-home','手机「设备」页下方保留「扫一扫」'],
 sent:['phone-pair-sent','发起方的等待页，核对本次数字'],
 review:['phone-pair-review','接收方核对相同的数字，点「确认连接」'],
 empty:['phone-pair-empty','没有自动开放任何内容。谁有文件，谁点「共享手机文件夹」'],
 receive:['phone-pair-files','文件名右边的三个点可以下载。底部可管理自己开放的目录'],
 landing:['devices-pc-landing','电脑首页的「附近的设备」，点对方旁边的「连接」'],
 wait:['devices-pc-wait','发起方等待确认，保留这个窗口'],
 consent:['devices-pc-consent','接收方核对同一组数字后，点「同意连接」'],
 connected:['devices-pc-connected','点击中间的「向这台电脑共享文件夹」'],
 start:['devices-start','电脑首页右侧，点「共享本机文件夹」'],
 scan:['devices-scan','二维码上方是设备标识。示例码无法连接'],
 approve:['devices-approve','核对手机申请和文件夹后，点「允许只读」'],
 rights:['devices-rights','需要上传时，仅给目标文件夹开启「读写」'],
 files:['phone-files','手机进入读写目录，点底部「上传文件」']
}
const images={}
for(const [file] of Object.values(source)){
 if(!Object.hasOwn(images,file))images[file]='data:image/png;base64,'+fs.readFileSync(p.join(__dirname,'../images',file+'.png')).toString('base64')
}
const desktopFolder=['hostConnected','电脑端','让手机查看电脑文件','选中左侧的手机，点「向这台手机共享文件夹」。首次添加时选好目录并只读共享，已有目录时设置权限并保存。','手机会自动显示唯一获准的文件夹。如果只想把手机文件给电脑，直接看下一步。']
const phoneFolder=['folder','手机端','让电脑查看手机文件','手机在「设备」页点「共享手机文件夹 → 选择只读文件夹」。用系统选择器选好专用目录，回到同桌核对目录和设备，点「共享」。','电脑只能查看和下载这个文件夹及子目录。打开「管理手机共享」可以随时停止共享。']
const take=['hostShare','电脑端','打开手机给你的文件','在左侧选中手机共享的文件夹，点文件名预览。需要保存副本时，点文件旁向下的下载箭头。','结束后可在手机「设备」页点「断开连接」。下次连接要重新选择手机目录。']
const confirm='只确认你认识的设备和刚刚发起的申请。两边数字不同，请拒绝。'
const flows=[
 {label:'手机连电脑',icon:'mobile',required:3,extra:'共享',title:'从手机发起，电脑确认',steps:[
 ['mobileHome','手机端','找到电脑，点「连接」','电脑打开同桌，手机打开「同桌试用」的「设备」页。在「附近的设备」里找到电脑，点右侧「连接」。','同名时核对名称末尾的四位标识。超过两台时，点「查看全部」。'],
 ['mobileWait','手机端','让对方看电脑上的数字','手机显示两组三位数字。对照电脑弹窗中的数字，相同才继续。无需输入，也不用扫码。','申请最多等 90 秒。点错设备可以「取消连接」。'],
 ['hostApprove','电脑端','核对后点「同意连接」','看清手机名称和六位数字。点「同意连接」先连上。已有文件夹时，可按需展开选项，同时指定要共享的内容。',confirm],
 desktopFolder,phoneFolder,take]},
 {label:'电脑连手机',icon:'pc',required:3,extra:'共享',title:'从电脑发起，手机确认',steps:[
 ['hostHome','电脑端','找到手机，点「连接」','手机停在「设备」页。电脑打开同桌，找到「附近的设备」，点目标手机旁的「连接」。','已进入工作区时，点左侧「连接其他设备」。无需先选文件夹。'],
 ['hostWait','电脑端','请对方核对六位数字','电脑会显示本次连接的数字。保持这个窗口打开，在手机上查看同一次申请。','不用复制直连码。90 秒内无人确认，重新发起即可。'],
 ['mobileReview','手机端','点「确认连接」','核对手机上显示的电脑名称、四位标识和本次六位数字，数字相同再确认。连接后双方都不会自动开放文件。',confirm],
 desktopFolder,phoneFolder,take]},
 {label:'两部手机',icon:'phones',required:3,extra:'共享',title:'无需电脑，互相取文件',steps:[
 ['phone','发起方手机','两部手机都打开「设备」','两端都使用 Android 12 或更新系统。打开同桌，找到对方名称和四位标识，一方点「连接」。','每部手机同时连接一台设备。已连上电脑时，请先断开。'],
 ['sent','发起方手机','请对方查看申请','保持等待页打开，对照两边的六位数字。不用输入数字，也不用交换截图。','正在等待时，点「取消连接」可以撤回这次请求。'],
 ['review','接收方手机','点「确认连接」','核对设备与本次数字，一致再确认。连上以后两部手机都可以主动共享自己的文件夹。',confirm],
 ['empty','有文件的手机','选一个只读文件夹','点「共享手机文件夹 → 选择只读文件夹」。在系统选择器选一个专用文件夹，返回同桌核对名称，再点「共享」。','一个方向一次共享一个目录及其子目录。要把文件传回来，另一部手机也这样选。'],
 ['receive','取文件的手机','查看或下载文件','打开「文件」页，点文件名预览，或点旁边的「更多操作 → 下载到手机」。在「传输」看进度，下载副本在「下载/同桌」。','「管理手机共享 → 停止共享」只撤销自己提供的目录。「设备 → 断开连接」结束双方共享。']]},

 {label:'两台电脑',icon:'pc',required:3,extra:'共享',title:'一边点连接，另一边确认',steps:[
 ['landing','发起方电脑','找到对方，点「连接」','两台电脑都打开同桌。在「附近的设备」核对对方名称和末尾四位标识，点旁边的「连接」。','无需先选文件夹。在工作区点左侧「连接其他设备」。'],
 ['wait','发起方电脑','看一眼核对数字','等待窗口显示这次连接的六位数字。请对方看另一台电脑的申请窗口，确认两边的数字相同。','不用输入数字，也不用复制直连码。点错设备可以直接「取消连接」。'],
 ['consent','接收方电脑','确认后点「同意连接」','核对设备和六位数字，确认后点「同意连接」。有一个共享目录时，核对目录后可点「允许只读」。多个目录请逐项选择权限。',confirm],
 ['connected','有文件的电脑','需要时再分享','两边都没选目录时，谁有文件，谁点「向这台电脑共享文件夹」，再点「选择文件夹并只读共享」。选好后对方就能查看和下载。','要允许上传，请在「已授权设备」里单独设置目标目录的读写权限。']]},
 {label:'扫码与上传',icon:'scan',required:4,extra:'上传',title:'手机扫码，按需开放读写',steps:[
 ['start','电脑端','电脑先选文件夹','点「共享本机文件夹」，选好目录后电脑会自动显示二维码。已在工作区时点右上角「连接信息」。','如果已经通过附近连接并且只想上传，直接看第 5 步。'],
 ['scanner','手机端','用同桌扫一扫','打开「设备」页，点「扫一扫」，对准电脑上的二维码。找不到附近设备时也可以扫。','相机不可用时，可以从相册识别二维码截图。Android 8 至 11 也能用。'],
 ['scan','手机端','核对标识，确认连接','对照手机与电脑二维码上方的三组设备标识。全部相同再在手机点「确认连接」，记下等待页的申请设备名。','标识不同请取消。示例码不能用来连接，请扫你电脑上的码。'],
 ['approve','电脑端','只需查看，允许只读','核对申请设备、来源和文件夹，点「允许只读」。手机直接显示唯一获准目录里的文件，点文件名即可预览。','需要上传时，可先展开「调整权限」再审批。已经连上的设备不必重扫。'],
 ['rights','电脑端','需要上传，单独开读写','仅为接收文件的专用目录选择「读写」，确认授权。已连接时从「设置 → 已授权设备」选中手机，调整权限并保存。','读写还允许新建、改名和删除。只需让电脑取走手机文件时，可以直接共享手机文件夹。'],
 ['files','手机端','选择文件上传','进入标有「读写」的目录，点「上传文件」并选好文件。在「传输」里看进度，完成后在电脑目录核对。','从系统分享进入时，先选择存放位置再确认发送。完成后可把电脑目录的权限改回只读。']]},
 {label:'远程访问',icon:'home',required:5,extra:'使用',title:'在外面查看家里电脑的文件',steps:[
 ['homeSetup','家里电脑','加入同一个私人网络','出门前，两端装好同桌和组网工具（如 Tailscale），登录自己的私人网络。电脑点「远程访问 → 设置本机共享」，选一个专用文件夹和组网地址。','已有可互访的私网也能用。请选择自己设备上的真实组网地址，别照抄示例或开放公网端口。'],
 ['homeEnable','家里电脑','生成一次性邀请','点「开启只读访问 → 生成远程邀请」，保留窗口。二维码只给要连接的设备。电脑要开机、联网、保持同桌运行且不休眠。','邀请只用一次，10 分钟内有效。超时、取消或拒绝后重新生成。'],
 ['mobileAway','外出手机','扫描或粘贴邀请','手机点「设备 → 远程访问 → 扫描远程邀请」，也可粘贴对方私下发来的完整邀请。','外出设备是另一台电脑时，点「远程访问 → 访问家里电脑」，粘贴邀请。'],
 ['mobileCheck','外出手机','核对标识，申请连接','核对家里电脑显示的三组设备标识。只需访问一次，直接申请。想在外面自己连，先勾选「申请 30 天内免确认」。','只在自己的设备上勾选。电脑也要同意免确认。标识不一致请取消。'],
 ['homeReview','家里电脑','核对设备与只读目录','在 90 秒内核对申请设备、地址和文件夹，确认后允许访问。要在外面免确认访问，此处也需勾选信任。','双方都同意时最长 30 天内可自行重连。首次连接必须由电脑确认，建议出门前试一次。'],
 ['mobileFiles','外出手机','取一份文件','点文件名预览。要保存副本，点右侧「更多操作 → 下载到手机」。电脑端访客也可以下载。','只开放一个文件夹及其子目录。远程无法上传、删除、编辑协作文档或访问手机目录。'],
 ['mobileSaved','外出手机','下次直接点电脑名','两端确认过免确认授权后，点「远程访问」，在「已记住的电脑」中选目标。电脑端访客也可从远程访问列表重连。','连不上时检查两端的私人网络和家里电脑的状态。授权已到期、已撤销或电脑身份已变更时，需要新邀请。'],
 ['homeManage','家里电脑','停止或撤销访问','想结束当前连接，点「断开」。想让对方下次必须重新获批，点「撤销信任」。要停止全部远程共享，点「关闭远程访问」。','手机可以从电脑名右侧的删除按钮撤销授权并忘记。已下载的副本不受影响。']]},
]
const faq=[
 ['手机用流量，家里电脑用宽带，怎么连？','两端先加入同一个可互访的私人网络，如已登录同一私人网络的 Tailscale。家里电脑开启同桌远程只读访问。出门前完成一次邀请和确认，打开免确认后可在外面点电脑名称重连。'],
 ['远程访问连不上怎么办？','看家里电脑是否开机、联网、未休眠且同桌仍在运行。检查双方组网工具和设备权限，确认私人网络允许访问该电脑的 TCP 17752。不要关闭系统防火墙或在路由器转发公网端口。'],
 ['两端在同一 Wi-Fi，为什么看不到对方？','两端都打开本版同桌。手机停在「设备」页，关闭弹窗，允许本地网络访问，检查「接收附近设备的申请」。电脑在「设置」里开启「允许局域网中的同桌发现本机」和「接收附近设备的连接请求」。再点「刷新」或「重新搜索」。访客网络可能禁止设备互访，扫码也无法解除隔离。'],
 ['同名设备如何辨认？','对照对方首页上的名称和末尾四位标识。可在手机「设置 → 本机名称」或电脑「设置 → 设置附近显示名称」里取一个昵称。四位标识帮你选设备，连接时再核对两边的六位数字。'],
 ['如何暂时不让别人找到手机？','在手机「设备 → 设置」里关闭「接收附近设备的申请」，仍可主动寻找对方。关闭「自动搜索附近设备」只停止自动寻找，别人仍可能看到你。想停止现有连接，请点「断开连接」。'],
 ['附近连接不可用，或其中一台版本较旧','手机连接电脑可用「扫一扫」、相册识别、粘贴直连码或手动连接。两台电脑可从「连接信息 → 另一台电脑」获取直连码，对方从「连接其他设备」进入。两部手机互连需要双方使用 Android 12 或更新系统并支持附近连接。'],
 ['没来得及确认，怎么办？','附近申请最多保留 90 秒。手机在等待时退到后台，申请会取消。电脑可从「查看未处理的连接请求」找回待处理的申请。申请已失效时，重新点「连接」。短时间多次申请会暂时受限，请稍后再试。'],
 ['二维码在哪里？','先在电脑选择共享目录，再打开「连接信息 → 手机扫码」。限时码默认每 15 分钟更新，过期后重新扫。若已停用，请在「管理连接码」中开启。'],
 ['已连接，为什么看不到文件或不能上传？','谁有文件，谁主动选目录。手机共享一个只读文件夹，电脑可给各目录单独设置权限。两部手机传文件时，文件接收方下载副本。要把文件直接上传到电脑，电脑端需开启目标目录的读写权限。'],
 ['断开后还能看到什么？','手机点「设备 → 断开连接」。电脑可在左侧点设备旁的断开按钮，或在「设置 → 已授权设备」里选中对方后断开。手机重新连接后需要重新选择目录。已经下载到对方设备的副本会保留。']
]
const icons={
 home:'<path d="m3 10 9-8 9 8v11h-6v-7H9v7H3z"/>',
 phones:'<rect x="2" y="2" width="9" height="17" rx="2"/><rect x="13" y="5" width="9" height="17" rx="2"/><path d="M6 16h1m10 3h1"/>',
 scan:'<path d="M3 8V4q0-1 1-1h4m8 0h4q1 0 1 1v4m0 8v4q0 1-1 1h-4m-8 0H4q-1 0-1-1v-4M2 12h20"/>',
 logo:'<rect width="32" height="32" rx="9" fill="#076451"/><path stroke="#ccfc99" d="M7 9h12v12H7z" stroke-width="2.3"/><path stroke="white" d="M13 13h12v12H13z" stroke-width="2.3"/>',
 mobile:'<rect x="6" y="2" width="12" height="20" rx="2.8"/><path d="M11 18h2"/>',
 pc:'<rect x="2" y="4" width="20" height="13" rx="2.2"/><path d="M12 17v4m-4 0h8"/>',
 wifi:'<path d="M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8 16a6 6 0 0 1 8 0"/><circle cx="12" cy="20" r="1" fill="currentColor"/>',
 right:'<path d="M4 12h16m-6-6 6 6-6 6"/>',left:'<path d="M20 12H4m6 6-6-6 6-6"/>',
 more:'<path d="M4 12h16M12 4v16"/>',
 zoom:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6m-14-11h6m-3-3v6"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.8"/>'
}
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 '+(k==='logo'?'32 32':'24 24')+'" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[k]+'</svg>'
const html=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const script=data=>JSON.stringify(data).replaceAll('<','\\u003c')
for(const flow of flows){
 if(!icons[flow.icon]||flow.required>flow.steps.length)throw Error('Invalid guide flow')
 for(const [name] of flow.steps)if(!source[name])throw Error('Missing image for '+name)
}
const controls=flows.map((flow,i)=>'<button class="mode" type="button" aria-pressed="'+(i===0)+'">'+icon(flow.icon)+html(flow.label)+'</button>')
const help=faq.map(([q,a])=>'<details><summary>'+html(q)+icon('more')+'</summary><p>'+html(a)+'</p></details>')
const print=flows.map(flow=>{
 const lines=flow.steps.map(([,where,title,body,tip],i)=>{
  const optional=i>=flow.required?'可选 · ':''
  return '<li><b>'+optional+html(where+' · '+title)+'</b><br>'+html(body+' '+tip)+'</li>'
 })
 return '<article><h2>'+html(flow.label)+'</h2><ol>'+lines.join('')+'</ol></article>'
})
const template=fs.readFileSync(p.join(__dirname,'template.html'),'utf8')
const page=template
 .replace(/@icon\((\w+)\)/g,(_,k)=>icon(k))
 .replace('@version',()=>html(version))
 .replace('@flowCount',()=>String(flows.length))
 .replace('@switch',()=>controls.join(''))
 .replace('@faq',()=>help.join(''))
 .replace('@print',()=>print.join(''))
 .replace('@flows',()=>script(flows))
 .replace('@source',()=>script(source))
 .replace('@images',()=>script(images))
fs.mkdirSync(p.dirname(dest),{recursive:true})
fs.writeFileSync(dest,page)
console.log('Generated',dest,fs.statSync(dest).size)
