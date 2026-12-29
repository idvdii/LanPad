# 桌面与跨端回归 · 5.6.0-rc.5

本版构建号为 `50595`。在包含 `desktop` 和 `android` 的**完整源码根目录**打开 PowerShell 7。使用 Node.js 24、npm 和可写的测试目录。所有组别都需先安装桌面端依赖。看到错误请先停在该步骤，避免后续测试读到旧产物。

只检查远程访问时，安装桌面依赖后可直接看[第 11 节](#11-家庭远程访问)。完整回归中，Windows 打包版、Android 模拟器和离线指南都需要单独运行。

## 1. 核心检查

```powershell
npm --prefix ./desktop ci --ignore-scripts --no-audit --no-fund
npm --prefix ./desktop test
```

[run.cjs](run.cjs) 核对项目版本和锁文件。存在 Android 工程时还会核对版本名、构建编号和共享源码。随后运行 [editor-sync.cjs](editor-sync.cjs) 验证编辑器同步，再依次执行下表的 **57 项**核心测试。该组直接使用源码，无需预先编译、安装 Chrome 或启动手机。

| 脚本 | 默认项数 | 覆盖内容 |
| --- | ---: | --- |
| [server-regression.cjs](server-regression.cjs) | 26 | 本机监听、端口冲突及重试边界，乱序编辑与持久化、授权、目录读取、传输与范围请求 |
| [nearby-regression.cjs](nearby-regression.cjs) | 13 | 发现与连接、双端审批、撤回、设备可见性及显示名称 |
| [phone-nearby.cjs](phone-nearby.cjs) | 4 | 模拟手机端点与桌面连接，核对审批和反向通道的建立顺序 |
| [home-access.cjs](home-access.cjs) | 14 | 远程邀请与身份、只读范围、文件打开后复核、有效期、重启、撤销、紧急锁定及缺少密钥时保留原配置 |

远程访问用例使用回环 TCP 17752，手机附近协议测试使用回环 TCP 和 UDP 17694。占用相同端口的检查需要依次运行。

## 2. 界面与跨端回归

另需已安装的 Google Chrome、Python 3、支持 `libx264` 的 FFmpeg。首次运行请在可用的 Python 环境中安装下列依赖。已有依赖可跳过安装。样例仅用于测试，生成器会重写 `desktop/tests/samples/` 下同名文件。请勿把个人文件放入该目录。

```powershell
python -m pip install Pillow python-docx python-pptx openpyxl reportlab
python ./desktop/tests/samples.py
$movie = './desktop/tests/samples/电影片段.mp4'
if (-not (Test-Path -LiteralPath $movie)) {
    ffmpeg -v error -f lavfi -i 'testsrc2=size=960x540:rate=24:duration=32' -c:v libx264 -pix_fmt yuv420p -movflags +faststart $movie
}
npm --prefix ./desktop run test:ui
```

`test:ui` 先重跑核心检查，确认样例存在并重编译桌面资源。手机网页直接读取 `android/app/assets/` 里的打包文件。使用完整工程自带网页时，测试先在内存中重新构建并逐字节比对两个页面和许可。优先使用手机编辑器的依赖，未安装时使用桌面端相同版本的锁定依赖。如果改过手机网页源码，请先[重建安卓离线资源](../../android/BUILD.md)。测试另一份资源时可将 `LANPAD_PHONE_ASSETS` 设为包含 `editor.html` 和 `preview.html` 的目录绝对路径。指定外部资源后跳过本地网页一致性检查。

核心检查结束后，脚本依次运行以下 **11 组**界面测试。

| 脚本 | 关键判断 |
| --- | --- |
| [files.cjs](files.cjs) | 返回根目录、慢请求和刷新失败后仍指向正确目录。检查搜索、排序、分页、上传、改名与回收 |
| [workspace.cjs](workspace.cjs) | 两个独立桌面服务，检查二维码与手动入口、取消审批、只读加入、授权协作、标题同步、降权和撤销连接 |
| [onboarding.cjs](onboarding.cjs) | 首次选择目录后出现正方形二维码。停用定时检查验证即时审批，覆盖错选、拒绝重试、Esc 找回、仅连接、动态更换目录、默认权限与连接码轮换。另用模拟网卡验证断网恢复、切换地址和发现开关 |
| [nearby-ui.cjs](nearby-ui.cjs) | 两个隔离窗口分别检查首页发现、同屏数字、Esc 找回、取消拒绝、授权和断开。两端无目录时分别从发起方、接收方追加只读共享。检测免输码路径是否调用剪贴板 |
| [home-ui.cjs](home-ui.cjs) | 两台独立桌面实例验证远程入口、12 位标识、一次访问与双方同意免确认、只读预览和下载、撤销与忘记。检查邀请未出现在网址、控制台及浏览器存储中 |
| [transfers.cjs](transfers.cjs) | 真实分块上传、暂停恢复、同名冲突、零字节下载、写入后响应丢失与损坏缓存 |
| [preview.cjs](preview.cjs) | 文本编码、Markdown 和 Office 内容、损坏文件提示、图片缩放与视频跳转。PDF 检查加载容器并截图，内容还需人工复核 |
| [grid.cjs](grid.cjs) | 双端并发修改、表格结构、重新打开、只读行为和 HTML 导出 |
| [cross-ui.cjs](cross-ui.cjs) | 320 像素宽的手机网页与桌面共同编辑，检查多行 TSV 复制粘贴和标题同步 |
| [editor-preview.cjs](editor-preview.cjs) | 分页渲染和末页内容、中文与表情边界、表格日期和稀疏单元格、尺寸限制、WebView 重复长度和异常响应 |
| [editor-phone.cjs](editor-phone.cjs) | 手机网页输入法事件、远端修改、撤销重做、断线恢复及只读切换 |

单独重跑时先执行 `npm --prefix ./desktop run build`，再进入 `desktop/tests/` 执行所选脚本，例如 `node files.cjs`。目录刷新用例会主动模拟一次 HTTP 503，随后断言按钮状态与重试结果。传输用例也会故意触发 400、412 和断网错误，核验恢复逻辑。请以测试退出码和最终断言为准。

## 3. Windows 应用窗口

准备好上面的样例，并在 Windows 按[桌面构建说明](../BUILD.md)生成完整应用后运行。

```powershell
npm --prefix ./desktop run test:window
node ./desktop/tests/nearby-window.cjs
node ./desktop/tests/home-window.cjs
```

[window.cjs](window.cjs) 默认读取 `pack-desktop/current-win32-x64.txt`。也可将 `LANPAD_QA_PATH` 指向完整解压后含 `同桌.exe` 的目录。测试启动真实的 Electron 应用，使用临时配置和模拟对话框结果，核对窗口隔离、取消后重新选目录、二维码比例、设备标识、电脑直连入口、预览、临时写入失败后重试和退出前的最后一次编辑。它不检查真实系统选择器的外观或权限交互。

[nearby-window.cjs](nearby-window.cjs) 从同一交付目录启动两个应用实例。每个实例使用自己的临时用户目录，以真实 UDP 回环、TLS、审批和文件通道完成连接。目录选择器返回测试文件夹，随后打开文本并断开。这个脚本不接触物理局域网。

[home-window.cjs](home-window.cjs) 也支持 `LANPAD_QA_PATH`。只运行此项时，准备当前 Windows x64 包和桌面依赖即可，脚本会自行生成临时资料。它启动同一交付包的两个独立 Electron 实例，分别使用临时配置，只接入回环地址，模拟目录选择和剪贴板。两端同意后检查系统保护的数据密钥和加密配置。重启两个应用后，确认没有自动建立会话，再由访客主动重连、预览只读文件。最后验证撤销信任会断开访客，关闭远程访问后再次启动仍保持关闭。

## 4. 响应速度

完成 npm 安装并准备 Chrome 即可。运行基准前先编译最新桌面资源。

```powershell
npm --prefix ./desktop run build
npm --prefix ./desktop run bench
node ./desktop/tests/editor-preview.cjs --measure-only
node ./desktop/tests/approval-benchmark.cjs
node ./desktop/tests/nearby-benchmark.cjs
```

- [首次发现](nearby-benchmark.cjs)启动两个临时服务，用 9 次回环 UDP 查询比较同一轮首批可用结果与完整结果。每轮结束后等待 1 秒避开缓存。两项都从最初请求开始计时，不包含页面绘制、真实网络和人工审批。
- [审批响应对照](approval-benchmark.cjs)在同一构建中交替启用和屏蔽本机请求提醒，保留 1.8 秒的定时检查。每种方式测试 9 次，分别在定时检查后的 100 至 1,700 毫秒发起请求。记录从准备发出本机登录请求到审批框打开后第一个动画帧回调的时间，包括测试进程与浏览器通信，不含人做决定的时间。逐次数据见[首次连接优化](../../docs/首次连接优化.md)。
- [服务端基准](server-benchmark.cjs)创建 4,000 个小文件，预热一次后测 7 轮。对比 `listMedianMs` 和 `infoMedianMs`，后者是发出目录请求约 5 毫秒后再请求主机信息的响应时间。
- [目录筛选基准](browser-benchmark.cjs)在 Chrome 中替换目录响应，提供 2,000 条合成记录。比较 7 轮单项命中和清空搜索的中位数 `medianNarrow`、`medianClear`，同时观察当前渲染条目和 DOM 节点数。计时从触发输入到两次动画帧回调，不包括目录网络和磁盘读取。
- `--measure-only` 在窄屏 Chrome 中打开 5,000 行、12 列的合成 CSV，输出本次首屏用时和渲染单元格数。对比请在同一台机器和浏览器版本上交替运行多次，另用完整预览回归检查内容。

## 5. 可选的 Android 15 端到端检查

[android-ui.cjs](android-ui.cjs) 在独立的 Android 15 模拟器中运行实际应用。需要完整源码、桌面端依赖、ADB、系统 WebView 和已经安装的独立试用 APK。模拟器应解锁、竖屏、720 × 1440、300 dpi，使用默认显示和字体缩放，应用处于未连接的「设备」页。不要使用个人设备。测试会在模拟器上留下上次连接的本机测试地址。

先用[试用构建](../../android/BUILD.md)生成 APK。下例的模拟器序列号需要改为实际测试实例，ADB 端口默认为 5037。若 ADB 不在 PATH，设置环境变量 `LANPAD_ADB_PATH` 为可执行文件的完整路径。

```powershell
adb -s emulator-5588 install -r ./android/build/preview/LanPad-preview.apk
node ./desktop/tests/android-ui.cjs emulator-5588 5037
```

脚本只接受模拟器序列号并检查系统虚拟设备标记和试用版包名。它启用测试进程专用的 `10.0.2.2` 回环地址，使用临时文件、自动输入的测试码和独立授权，不需要手工输入真实凭据。模拟器先验证单目录自动进入、返回列表及重新选择，再以只读方式打开格式化 Markdown，再撤回目录权限，随后同时授予读写与协作，在「实时文本」输入标记并从主机磁盘重新读取 Yjs 记录，最后撤回文档权限并断开。系统选择器、媒体播放和实际 Wi-Fi 不在脚本中。

## 6. 简版阅读回归

使用第 2 节的 Office 样例和第 5 节的专用模拟器。以下命令用独立包测试 WebView 初始化失败时的降级路径，保留系统组件设置。运行前先设置 JDK 和 Android SDK 路径，详见[安卓构建](../../android/BUILD.md)。

```powershell
pwsh -File ./android/qa/preview.ps1 -ReaderProbe
adb -s emulator-5588 install -r ./android/build/reader-probe/LanPad-reader-probe.apk
node ./desktop/tests/android-ui.cjs emulator-5588 5037 --native
```

脚本检查简版 Markdown 正文、长文本前后翻页、DOCX 文字、PPTX 第二页与 XLSX 第二张工作表。开放文档权限后检查协作页有不可用提示，回到文件页仍为只读。关闭 WebView 的测试程序与原样试用包各运行一次，结果分开记录。

## 7. 首次扫码与审批

先编译桌面资源。使用第 5 节的专用模拟器，AVD 名称设为 `LanPadQA`，安装当前试用包。脚本使用 [android-device.cjs](android-device.cjs) 检查试用包版本、模拟器标志和明确指定的 ADB 目标。已验证 Android 15 AOSP 的系统图片选择器和英文界面。命令中的序列号与端口替换为测试实例值。

```powershell
npm --prefix ./desktop run build
node ./desktop/tests/android-qr.cjs emulator-5588 5037
```

[android-qr.cjs](android-qr.cjs) 让 [harness.cjs](harness.cjs) 在回环地址启动服务，通过模拟器的 `10.0.2.2` 别名访问。它截取桌面小窗口实际绘制的二维码，在测试机上拒绝相机权限，从系统图片选择器选取同名文件，再核对标识、申请设备名、确认前没有请求及只读审批后的第一份文件。还会检查只开文档、多目录和待发送时仍要选择位置。待发送用例使用占位内容标识，不会读取或上传真实文件。一次性模拟器的 Pictures 目录会留下测试图，完成后请销毁测试实例。勿将实际连接二维码用于报告。

需要更新演示图时，在完整工程根目录执行 `node ./desktop/tests/connection-screens.cjs`。脚本会覆盖 `docs/images/` 中九张以 `devices-` 开头的配图，文件名后缀依次为 `start`、`scan`、`computer`、`code`、`approve`、`rights`、`home`、`join`、`manual`。图中地址、名称和标识使用样例值，二维码只含演示文本。本轮手机界面在双模拟器测试中另行取图。

## 8. 两台电脑免输码

`npm --prefix ./desktop test` 包括 13 项附近连接检查。模拟网卡用例替换网卡枚举和数据报传输，保留实际发现逻辑，分别只放行定向广播、第一次漏收后的组播重试、mDNS。服务用例用实际回环 UDP 交换消息，但直接指定另一进程的本机端口。两类检查都不向真实局域网发包。测试环境变量见 [server-harness.cjs](server-harness.cjs)。同一台测试机上同时跑多套服务可能影响端口复用测试。

额外的超时检查会实际等待 90 秒，默认测试不等待这一轮。下面命令在新的 PowerShell 进程里设置临时变量。

```powershell
pwsh -NoProfile -Command '$env:LANPAD_NEARBY_TIMEOUT_TEST="1"; node --test --test-name-pattern=unattended ./desktop/tests/nearby-regression.cjs'
```

单独重跑附近界面并保存图解所用的临时截图时，请先编译桌面资源，再执行下面的命令。

```powershell
pwsh -NoProfile -Command '$env:LANPAD_NEARBY_SCREENSHOTS="1"; node ./desktop/tests/nearby-ui.cjs'
```

截图写入本测试目录。通过后将这次运行的 `nearby-landing.png`、`nearby-first-wait.png`、`nearby-empty.png`、`nearby-connected.png`、`nearby-approve.png` 分别作为 `docs/images/devices-pc-` 开头的 `landing`、`wait`、`consent`、`connected`、`readonly` 配图。注意最后一张为另一轮单目录审批。旧的 `nearby-` 图保留在 rc.3 记录。图解中的回环地址、临时设备标识和本次核对数字只用于演示。

## 9. 手机与电脑、手机与手机

[phone-nearby.cjs](phone-nearby.cjs) 已加入核心回归。用本机真实桌面服务、回环 UDP 和测试手机协议端点验证发现版本、手机确认与反向通道的两种到达次序、拒绝、退出与未完成连接。测试占用回环地址的 TCP 和 UDP 17694，运行前请确保空闲。此测试不启动 Android。

[android-nearby.cjs](android-nearby.cjs) 是独立的双手机端到端检查。只在两台专用的 Android 15 AOSP 英文空白模拟器运行，AVD 名称为 `LanPadQA`、`LanPadQA2`。两台都安装当前普通试用包，使用能在虚拟 Wi-Fi 上互通的模拟器。示例使用端口 5064 的独立 ADB 服务。先确认两台 `wlan0` 的地址不同，系统语言和文件选择器符合测试条件。

```powershell
node ./desktop/tests/android-nearby.cjs emulator-5588 emulator-5590 5064
node ./desktop/tests/android-nearby-settings.cjs emulator-5588 emulator-5590 5064
```

测试会在这两台虚拟设备上重启试用包，在 Download 中放置合成文件并授权专用子目录，检查两端显示的数字、拒绝、取消、空授权、后台选目录、互相下载并比对 SHA-256、预览中文子目录内含特殊字符的 Markdown 文件、撤销时退出预览和断开重连。专用虚拟设备中会保留样例，勿用于含个人资料的设备。临时设置 `LANPAD_PAIR_SCREENS=1` 可把五张截图写入本测试目录，复核画面后再复制到文档。应用不会自动选中实体手机。

第二条命令运行 [android-nearby-settings.cjs](android-nearby-settings.cjs)。请让两台专用模拟器停在未连接的「设备」页，使用默认名称，并开启自动搜索和接收申请。它分别切换这两个选项，检查主动连接、手动刷新、退回桌面时拒绝申请及改名。用例通过后恢复默认名称和两个开关。若要附加双方同时点连接和无人确认超时两项实测，运行第二条命令前在当前 PowerShell 设置 `$env:LANPAD_NEARBY_TIMEOUT_TEST='1'`。请让两台模拟器在前台保持亮屏，至少等满 90 秒。

[android-pc-nearby.cjs](android-pc-nearby.cjs) 验证手机和电脑互相发起连接。沿用上面两台 AVD，手机使用第一台，第二台仅作虚拟局域网转接。先按[安卓构建说明](../../android/BUILD.md)设置 JAVA_HOME 和 ANDROID_HOME，按第 2 节安装 Chrome，确保 `adb` 可用或设置 `LANPAD_ADB_PATH`。关闭占用本机测试端口 17652、17692、17693 的其他服务。

```powershell
npm --prefix ./desktop run build
node ./desktop/tests/android-pc-nearby.cjs emulator-5588 emulator-5590 5064
```

- [测试启动器](android-pc-adapter.cjs)检查 AVD 名称、系统、试用包和两个虚拟地址 `10.0.2.16`、`10.0.2.17`，编译 [VirtualLan.java](../../android/qa/VirtualLan.java)，临时在第二台 AVD 运行。只允许这两个测试端点和主机回环地址。结束时撤回本次添加的 ADB 转发并移除临时 JAR。测试适配器最长运行 12 分钟，不打进 APK。
- 桌面使用测试副本，调整模拟器入口地址、请求地址和端口映射。保留真实 TLS、核对数字、审批、目录授权与反向通道。电脑和手机各自发起一次，再验证收起权限选项不会保留试选的读写权限。系统选目录时特意停留 45 秒，检查回到应用后能否共享和读取。最后额外模拟两项设备名称，验证列表的展开和收起。
- 两台虚拟机请使用英文系统、720 × 1440 竖屏和 300 dpi，保持解锁。只在两个指定的空白测试环境操作，运行期间不要并行启动其他附近回归。默认不保存画面。需要复查时临时设置 `LANPAD_PAIR_SCREENS=1`，并检查图中没有个人信息。

普通核心测试和双手机脚本均不依赖该转接程序。环境差异与现场验收步骤见[本轮报告](../../docs/附近设备互连.md)。

## 10. 离线首次连接指南

在完整源码根目录，用 Node.js 24 从[操作步骤与截图清单](../../docs/guide/build.cjs)、[网页模板](../../docs/guide/template.html)和仓库已复核的截图生成单文件指南。版本号读取桌面项目。生成无需安装 npm 依赖，输出覆盖本地的 `outputs/首次连接指南.html`。请打开生成的文件，模板仅供构建使用。

```powershell
node ./docs/guide/build.cjs
node ./desktop/tests/guide.cjs
```

第二条命令需要桌面依赖和 Chrome。[指南检查](guide.cjs)验证 **6 个场景、35 步**。手机连电脑、电脑连手机、两部手机、两台电脑、扫码与上传、远程访问分别为 6、6、5、4、6、8 步。远程访问场景的前 5 步覆盖首次连接，另有 3 步可选操作。检查涵盖 320、375、850、920、1366 像素宽度、放大、键盘切换、打印布局、脚本禁用和外部请求。临时设置 `LANPAD_GUIDE_SCREENS=1` 可在测试目录保存布局截图。替换图片后先核对来源和设备标识，不得放入可用的邀请、连接码或二维码。

## 11. 家庭远程访问

先按第 1 节安装桌面依赖，再按需逐条执行。`home-access.cjs` 已纳入核心测试，`home-ui.cjs` 已纳入界面回归。单独运行桌面界面或安卓联调时需要 Chrome 和最新桌面资源，脚本自行生成资料，无需准备第 2 节的 Office 和视频样例。

```powershell
node --test ./desktop/tests/home-access.cjs
node ./desktop/build.cjs
node ./desktop/tests/home-ui.cjs
```

服务测试使用独立临时配置和回环服务。到期边界测试只调整测试进程内的时间读数，不修改系统时钟。桌面界面测试在 1120 × 760 和 800 × 550 窗口中检查两端申请和审批。详见[服务验收](../../docs/远程访问-服务验收.md)和[桌面操作及六组界面检查](../../docs/远程访问-桌面.md)。

**Windows 打包版**按[第 3 节](#3-windows-应用窗口)运行 `home-window.cjs`。本版两个打包实例已通过系统密钥保护、应用重启恢复、主动重连、撤销和停用检查。

**Android 15 模拟器**使用第 5、7 节的专用 `LanPadQA` AVD，安装当前版本的普通试用包，解锁后让应用处于未连接状态。确保桌面回环 17652 和 17752 端口可用。示例中的序列号和 ADB 端口替换为该测试实例的值。

```powershell
node ./desktop/tests/android-home.cjs emulator-5588 5037
```

[android-home.cjs](android-home.cjs) 使用 [android-qr-image.cjs](android-qr-image.cjs) 的相册识别流程，与第 7 节的局域网扫码共用。辅助脚本会把本次生成的临时二维码放进模拟器的 `Pictures`，从系统文件选择器选取同名图片。它由联调脚本调用，无需单独执行。模拟器通过 `10.0.2.2` 访问电脑回环服务。

本版在 Android 15 模拟器中已通过以下检查。

1. 从相册识别一次远程邀请，核对两端 12 位设备标识。手机提交申请前，电脑没有待处理项。两端免确认选项默认均未勾选。
2. 双方主动勾选并由电脑批准后，手机只看到指定的只读文件夹。下载 1,048,699 字节的合成文件，手机副本的 SHA-256 与源文件一致。
3. 断开并重启手机应用，点已记住的电脑可免确认重连。再次断开后选择「撤销授权并忘记」，电脑端信任消失。重启手机应用后也不再显示这台电脑。

需要检查单次批准、设备端撤销、拒绝和自然超时时，可在专用模拟器上临时设置 `LANPAD_HOME_MATRIX=1` 再运行 `android-home.cjs`。该项会完整等待一次 90 秒审批到期。测试结束后将选项恢复原值。

临时设置 `LANPAD_HOME_SCREENSHOTS=1` 可让 `home-ui.cjs` 或 `android-home.cjs` 把演示图写入仓库同级的 `qa-rc5-ui/`。演示图不包含邀请二维码。模拟器的 `Pictures` 和 `Download/同桌` 会留下临时邀请图和样例文件，请勿将它们用作配图或转发。上述回归未覆盖实体相机、真实异地网络或 macOS 运行。

## 测试边界

常规桌面服务在回环地址上用独立测试配置运行。可选安卓应用测试使用专用模拟器，双手机通过虚拟 Wi-Fi 互连，测试数据会留在模拟器上。测试目录中的生成样例和截图由 Git 忽略。手机网页界面测试使用 Chrome 和模拟原生接口，实际 Android 系统 WebView、摄像头和文件选择器需分别验证。安卓原生检查见[安卓构建说明](../../android/BUILD.md)，两台电脑实测与清单见[电脑互连记录](../../docs/局域网电脑连接.md)，历史扫码验证见[首次连接优化](../../docs/首次连接优化.md)。
