# 同桌 LanPad 安卓端构建 · 5.6.0-rc.5

Android 12 及以上可[直接连接电脑或安卓手机](../docs/附近设备互连.md)。Android 8 至 11 仍可用二维码、直连码和手动方式连接电脑。要从外地只读访问家里电脑，先让两端加入同一个私人网络，再按[安卓远程访问说明](../docs/远程访问-安卓.md)完成首次配对。

以下命令均从包含 `android` 和 `desktop` 的**完整源码根目录**执行。在 Windows 上使用 PowerShell 7。示例用 `pwsh -File` 启动各脚本。构建脚本结束后会返回调用目录，失败时也会恢复，便于接着运行验证和跨端测试。

## 准备工具

- 安装 Android SDK Platform 37.0 和 Build Tools 36.0.0。默认读取 `platforms/android-37.0/android.jar` 和 `build-tools/36.0.0/`。
- 使用含 `java`、`javac`、`jar` 和 `keytool` 的 JDK。本轮使用 Android Studio 的 JBR 25。请按本机实际位置设置以下变量。

```powershell
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
```

[清单](app/AndroidManifest.xml)指定版本名 `5.6.0-rc.5`、版本号 `50595`、最低 API 26、目标 API 37。上一版 `5.6.0-rc.4` 的版本号为 `50594`。工程附带 `app/lib/` 中的 JAR 与 `app/assets/` 中的离线网页和许可。只改 Java 或 Android 原生资源时，有上述本地工具即可编译，无需 Gradle、Node.js 或联网。

## 附近连接的依赖

- [OkHttp TLS 4.12.0](https://repo.maven.apache.org/maven2/com/squareup/okhttp3/okhttp-tls/4.12.0/) 与现有 OkHttp 版本一致。`app/lib/okhttp-tls.jar` 用于创建当前设备的临时证书。SHA-256 为 `969896cca029c2bb436cbdf7dc325de0f27e5629e246f3920c9b6c2f6be63af4`。许可同时记录在 [notice.txt](app/licenses/notice.txt) 与[离线许可页](app/assets/licenses.txt)。
- 免扫码的核对数字依赖 Android 12 起提供的 [SSLSockets API](https://developer.android.com/reference/android/net/ssl/SSLSockets)。缺少可用接口时不降级为无核对连接。
- 手机停留在「设备」页时使用 [Wi-Fi 组播锁](https://developer.android.com/reference/android/net/wifi/WifiManager.MulticastLock)。设备确认连接后和打开目录共享期间使用 [connectedDevice 类型前台服务](https://developer.android.com/develop/background-work/services/fgs/service-types)。两者生命周期独立，断开后结束连接服务。
- [双手机与电脑的附近连接联调](../desktop/tests/README.md#9-手机与电脑手机与手机)使用两台专用 Android 15 模拟器。仅手机和电脑的附近连接测试会单独编译 `qa/VirtualLan.java`，它不属于应用源码。双手机和远程访问测试都不需要这个转接程序。

## 并排试用

先在本机检查纯 Java 逻辑，再生成可安装的试用 APK。后一条命令会编译、签名并验证试用包。

```powershell
pwsh -File ./android/qa/run.ps1 -Benchmark -PhoneShare
pwsh -File ./android/qa/preview.ps1
```

| 项目 | 试用包 | 正式包名的构建 |
| --- | --- | --- |
| 桌面图标名称 | 同桌试用 | 同桌 |
| Android 包名 | `cn.lanpad.mobile.preview` | `cn.lanpad.mobile` |
| 签名后文件 | `android/build/preview/LanPad-preview.apk` | `android/build/LanPad.apk` |
| 签名材料 | `android/build/preview/preview.p12` | `android/private/` |

[试用脚本](qa/preview.ps1)首次运行时自动生成本地测试密钥，口令在脚本中公开，仅用于试用。它不会读取正式签名材料。试用包可以和正式包同时安装。若重新生成了试用密钥，旧试用包通常无法直接覆盖升级，请先保留需要的试用数据。

[JVM 检查](qa/run.ps1)默认只需 JDK。本版默认运行 385 项，加 `-PhoneShare` 后共 **446 项**，本轮全部通过。

| 检查 | 项数 | 覆盖范围 |
| --- | ---: | --- |
| 基础功能 | 103 | 文件名、排序、搜索、任务状态、文档同步、读取范围与文本分页 |
| 附近连接 | 99 | 局域网协议、设备识别与申请限流 |
| [远程邀请与授权](qa/RemoteWireChecks.java) | 183 | 私网地址、固定端口、邀请格式、授权期限、只读目录范围和保存记录 |
| 手机共享，需 `-PhoneShare` | 61 | 使用 SDK 生成当前资源索引并重编译 Java 源码，再检查只读共享路径、分段读取及撤权 |

`-Benchmark` 额外比较 20,000 个条目上的连续 8 次查询，不计入检查项数。该结果不含建索引、网络或手机绘制时间。上述检查不启动 Android 系统。

## Android 15 模拟器联调

本版另用专用模拟器和试用 APK 完成[远程访问联调](../desktop/tests/android-home.cjs)与[双手机五组复测](../desktop/tests/android-nearby.cjs)。远程联调从系统图片选择器读取桌面生成的二维码，检查双方确认、只读下载、重启应用后重连以及撤销授权。双手机通过虚拟 Wi-Fi 检查原有的互连与文件共享。详见[安卓远程访问验收记录](../docs/远程访问-安卓.md#android-15-模拟器验收)和[双模拟器准备步骤](../desktop/tests/README.md#9-手机与电脑手机与手机)。

## 使用正式包名

[构建脚本](app/build.ps1)生成已对齐、未签名的 `android/build/aligned.apk`，该文件不能直接安装。

```powershell
pwsh -File ./android/app/build.ps1
```

如需覆盖升级已有应用，请先确认原签名材料和预期的签名证书指纹。首次运行[签名脚本](sign.ps1)时，若未找到现有密钥和口令文件，脚本会在 `android/private/` 创建 `lanpad-release.p12` 和 `sign.dpapi`。新密钥无法替代原发布密钥。口令文件依赖当前 Windows 用户的保护机制，跨账户或重装系统后可能无法解密。请独立备份并验证可恢复性，不要把签名材料交付或提交到 Git。

确认签名身份后按顺序运行，每一步成功后再继续。

```powershell
pwsh -File ./android/sign.ps1
pwsh -File ./android/verify.ps1
```

[验证脚本](verify.ps1)检查包名、版本、启动入口、API 级别、离线资源、通用 APK 结构、对齐及 v2/v3 签名，并分别输出证书指纹和 APK 文件摘要。通过 `-ExpectedSigner` 传入原发布证书的 SHA-256 指纹可核对身份。对试用 APK 独立复检时要同时提供 `-Preview` 和 `-Apk`。

```powershell
pwsh -File ./android/verify.ps1 -Preview -Apk ./android/build/preview/LanPad-preview.apk
```

升级时同步递增清单中的版本号和桌面端 `package.json` 的 `lanpadBuild`，保持版本名与两端 npm 项目及锁文件一致。若单次构建用 `-Code` 覆盖了版本号，验证时也要传入相同的 `-Code`。`qa/preview.ps1` 使用清单版本，不接受该参数。

## 修改编辑器或预览器

仅在调整 `android/app/editor/`、`desktop/shared/` 或相应依赖时执行。完整源码以 `desktop/shared/` 为共享模块来源。先核对差异，确认可以覆盖手机端副本时才运行 `--write`。

```powershell
node ./android/app/editor/sync-shared.cjs
```

若桌面端的共享源码更新且已核对差异，执行 `node ./android/app/editor/sync-shared.cjs --write`。手机端独有文件需要人工核对。接下来用 Node.js 24 和 npm 构建。

```powershell
npm --prefix ./android/app/editor ci --ignore-scripts --no-audit --no-fund
npm --prefix ./android/app/editor run build
```

首次安装需要 npm 包或完整的本机缓存。[bundle.cjs](app/editor/bundle.cjs)会核对两端共享源码，重写 `app/assets/editor.html`、`preview.html` 和 `licenses.txt`。检查并提交生成文件的实际差异，再重新构建 APK。只执行 `app/build.ps1` 会直接打入现有离线资源。共享模块变更还需[重建桌面端](../desktop/BUILD.md)并执行[跨端回归](../desktop/tests/README.md)。

## 发布前实机检查

- 分别验证最低支持系统、常用版本和目标系统的全新安装与同签名升级。检查相机、局域网和通知权限拒绝后的提示、重新授权及取消连接。
- 用隔离目录检查授权、撤销、网络中断与传输重试。Android 8、9 保存位置选择停留超过 10 秒后再继续，检查中断、重新选址和目标文件内容。
- 使用中文文件名、空文件和跨分块样本，逐字节或用 SHA-256 比对传输前后的副本。检查系统分享进入应用后的确认及分享目标。
- 用实体手机和电脑完成首次远程配对，再让手机切到移动数据并保持私人组网连接。复核无人值守重连、只读下载、断网恢复、电脑撤销后无法重连，以及手机显示的授权到期时间。
- 测试系统 WebView 中的输入法、协作与媒体预览。升级 OkHttp 或 Okio 后，重点复查[反向共享](app/src/cn/lanpad/mobile/ReturnChannel.java)的完整下载、范围读取和停止共享，该模块使用了 OkHttp 的内部 HTTP/2 接口。

以上项目用于发布前验收。已验证的范围见[验证记录](../docs/验证记录.md)。


## 检查离线资源是否过期

装好手机编辑器的锁定依赖后，在源码根目录执行 `npm --prefix ./android/app/editor run check`。它只在内存中生成新内容，逐字节核对编辑页、预览页和许可文件。如有差异，先检查源文件和依赖，再重新构建离线资源。正常编译 APK 不额外要求安装 Node.js。

## 测试用的简版阅读程序

在专用模拟器上验证系统 WebView 无法创建时的行为，可执行 `pwsh -File ./android/qa/preview.ps1 -ReaderProbe`。这个命令在 `android/build/reader-probe/` 生成独立的 `LanPad-reader-probe.apk`，包名为 `cn.lanpad.mobile.preview.reader`。只在这个测试程序的进程中关闭 WebView，要求 API 28 或更高。与普通试用包分开签名，不进入交付目录。测试方法见[回归说明](../desktop/tests/README.md#6-简版阅读回归)。
