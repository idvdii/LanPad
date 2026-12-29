# 同桌 LanPad · 5.6.0-rc.5

同桌让安卓手机和电脑在局域网里共享文件、预览内容和协作编辑。这一版新增**家庭远程访问**。出门前配对一次，在外面也可以用手机或笔记本查看、下载家里电脑上指定文件夹里的资料。

**[下载 5.6.0-rc.5 候选版](https://github.com/idvdii/LanPad/releases/tag/v5.6.0-rc.5)** · [更新日志](CHANGELOG.md) · [使用说明](docs/使用说明.md) · [下载 5.5.0 稳定版](https://github.com/idvdii/LanPad/releases/tag/v5.5.0)

## 选择试用包

| 设备 | 下载 | 使用方法 |
| --- | --- | --- |
| Windows 64 位 | [Windows x64 ZIP](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.5/LanPad-5.6.0-rc.5-Windows-x64.zip) | 退出旧版，完整解压到新目录，双击 `同桌.exe` |
| 安卓手机 | [同桌试用 APK](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.5/LanPad-5.6.0-rc.5-Android-preview.apk) | Android 8 及以上可安装。与正式版并存，沿用 rc.4 的试用包名和签名 |
| Mac，苹果芯片 | [Mac arm64 ZIP](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.5/LanPad-5.6.0-rc.5-Mac-arm64.zip) | macOS 13 及以上，用系统归档工具解压 |
| Mac，Intel 芯片 | [Mac x64 ZIP](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.5/LanPad-5.6.0-rc.5-Mac-x64.zip) | macOS 13 及以上，用系统归档工具解压 |

[离线首次连接指南](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.5/LanPad-5.6.0-rc.5-Guide-zh-CN.html) · [完整源码 ZIP](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.5/LanPad-5.6.0-rc.5-Full-source.zip) · [SHA-256 校验清单](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.5/LanPad-5.6.0-rc.5-SHA256SUMS.txt)

> **电脑升级前请先退出旧版。** 电脑沿用已有工作区，请分别[备份共享文件和 `.lanpad`](docs/使用说明.md#备份和找回内容)，避免同时运行两个版本。
>
> 安卓使用测试签名。桌面包未做发布者代码签名，Mac 包尚未公证或实机运行，系统可能阻止打开。

## 连接哪台设备

| 使用场景 | 入口 |
| --- | --- |
| 在外面取家里电脑的文件 | [远程访问](#在外面取家里电脑上的文件)。两端需要先接入可互访的私人网络 |
| 手机和电脑、两台电脑或两部安卓手机在同一局域网 | [附近的设备](#不扫码直接连接)。按提示核对六位数字，手机需要 Android 12 及以上 |
| 手机找不到电脑，或使用 Android 8 至 11 | [扫码或手动连接](#找不到电脑时仍可扫码)。电脑也可生成直连码 |

![同桌首页显示远程访问和附近设备入口](docs/images/home-welcome.png)

## 第一次试用

建议两端都使用 rc.5，先用只含样例的文件夹验证连接。

### 在外面取家里电脑上的文件

1. **出门前先连通。** 让家里电脑和随身设备接入同一个能互访的私人网络，例如通过 Tailscale 组网，也可以使用已连通的私网路由。仅安装同桌无法让两个隔离的网络互通。
2. **家里电脑选目录。** 打开「远程访问 → 设置本机共享」，选择一个专用文件夹，核对组网地址。点「开启只读访问 → 生成远程邀请」。
3. **随身设备申请。** 安卓手机扫码或粘贴邀请，笔记本在「访问家里电脑」里粘贴。核对两边显示的 12 位设备标识后提交，在家里电脑确认。邀请只能用一次，10 分钟内有效。收到申请后有 90 秒审批。
4. **需要无人值守时再授权。** 首次申请时，在自己的随身设备上申请免确认，家里电脑也要勾选信任。之后最长 30 天内可以点电脑名重连。离开前请先在移动网络下试连，保持家里电脑开机、不休眠，同桌和组网连接都在线。

<p><img src="docs/images/android-home-panel.png" width="30%" alt="手机扫描或粘贴邀请"> <img src="docs/images/android-home-review.png" width="30%" alt="核对设备标识并申请连接"> <img src="docs/images/android-home-files.png" width="30%" alt="查看远程只读文件夹"></p>

远程访问默认关闭。访客只能浏览、预览和下载选定目录及其子目录里的文件。上传、改名、删除和协作编辑都不开放。断开只结束当前连接，取消已记住设备的权限请在家里电脑点「撤销信任」。详见[家庭远程访问和排障](docs/家庭远程访问.md)。

### 不扫码，直接连接

1. **先找到对方。** 两端使用 rc.5，连到允许设备互访的同一局域网。Android 12 及以上打开「同桌试用」的「设备」页。电脑打开同桌首页，已有工作区时点左侧「连接其他设备」。
2. **一端点「连接」。** 名称相同时对照末尾四位标识。对方收到申请后，核对两端显示的六位数字，一致再同意。无需输入数字、复制直连码或预先选目录。
3. **有文件的一端再共享。** 手机上点「共享手机文件夹」，在系统选择器选一个文件夹，再在同桌确认。电脑上选中对方，再点「向这台手机共享文件夹」或「向这台电脑共享文件夹」。已添加过目录时，选择要开放的权限并保存。

两部安卓手机可以同时各自开放一个只读目录。点文件可预览，点文件旁的「更多操作 → 下载到手机」保存副本。断开后下次重新选目录。电脑若已选择一个文件夹，收到另一台电脑的申请时也可以核对目录后点「允许只读」。

<p><img src="docs/images/phone-pair-home.png" width="31%" alt="手机发现另一部手机"> <img src="docs/images/phone-pair-review.png" width="31%" alt="接收方核对数字"> <img src="docs/images/phone-pair-empty.png" width="31%" alt="连接后单独共享手机文件夹"></p>

### 找不到电脑时，仍可扫码

电脑点「共享本机文件夹」并选好目录，或从「连接信息」打开二维码。手机点「设备 → 扫一扫」，核对设备标识并确认。按电脑的审批提示选择权限。Android 8 至 11 使用扫码、直连码或手动连接电脑。其他问题见[连接排障](docs/使用说明.md#连接方式)。

协作权限独立控制。开启后，来访者能修改实时文本和当前空间内的全部协作文档，并访问附件副本。详见[权限范围](docs/使用说明.md#先决定开放哪些内容)。

## 适用范围

- 局域网模式下两台设备需能直接互访。使用地址或扫码可以跳过自动发现，无法解决网络隔离。共享期间请保持两端同桌运行。手机间支持查看和下载，上传到可写目录与实时协作需要电脑端。
- 可以预览常见文本、图片、视频、PDF 和 Office 文件。Office 文件不直接参与实时编辑，复杂格式可能显示不完整。同桌协作文档另行保存。
- 安卓试用包名为 cn.lanpad.mobile.preview。附近连接需要 Android 12 及以上，Android 8 至 11 仍可扫码或手动连接电脑。手机互传只限同一局域网。
- 两台电脑已有可互访的私网路由时，可用[跨网段配对](docs/使用说明.md#连接方式)。无人值守远程取文件需要提前授权。

## 测试和开发

[本次复测](docs/验证记录.md) · [家庭远程访问](docs/家庭远程访问.md) · [附近互连](docs/附近设备互连.md) · [电脑互连](docs/局域网电脑连接.md) · [扫码与审批](docs/首次连接优化.md) · [逐文件修改索引](docs/修改索引.md)

[离线指南](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.5/LanPad-5.6.0-rc.5-Guide-zh-CN.html)包含 6 种连接流程、35 个操作步骤，可放大、打印，也可[从源码生成](desktop/tests/README.md#10-离线首次连接指南)。[5.5.0 校验清单](docs/SHA256SUMS-5.5.0.txt)只供历史比对。

| 入口 | 内容 |
| --- | --- |
| [桌面构建](desktop/BUILD.md) | Electron 窗口、局域网服务、桌面页面与打包 |
| [安卓构建](android/BUILD.md) | 原生应用、离线编辑器、独立试用包与签名检查 |
| [测试方法](desktop/tests/README.md) | 服务端、浏览器、真实 Windows 窗口、模拟器和性能基准 |
| [产品分析与功能规划](docs/产品分析与功能规划.md) | 目标用户、竞争方案、五项后续优先功能与验证方法 |

共享编辑和预览模块以 `desktop/shared` 为准，安卓源代码副本在 `android/app/editor/shared`。修改后先校验两端，再重新打包网页。第三方许可见[桌面 Node 许可](desktop/Node-LICENSE)、桌面应用资源目录及[安卓许可](android/app/assets/licenses.txt)。
