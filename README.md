# 同桌 LanPad · 5.6.0-rc.4

同桌让电脑和安卓手机在局域网内共享文件、预览内容，一起编辑文档。这次可以**先连接，再决定共享什么**。两部安卓手机也能直接互传文件。

**[下载 5.6.0-rc.4 候选版](https://github.com/idvdii/LanPad/releases/tag/v5.6.0-rc.4)**　·　[查看更新日志](CHANGELOG.md)　·　[打开使用说明](docs/使用说明.md)　·　[下载 5.5.0 稳定版](https://github.com/idvdii/LanPad/releases/tag/v5.5.0)

## 选择试用包

| 设备 | 下载 | 使用方法 |
| --- | --- | --- |
| Windows 64 位 | [Windows x64 ZIP](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.4/LanPad-5.6.0-rc.4-Windows-x64.zip) | 退出旧版，完整解压到新目录，双击 `同桌.exe` |
| 安卓手机 | [同桌试用 APK](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.4/LanPad-5.6.0-rc.4-Android-preview.apk) | Android 8 及以上可安装，与正式版并存。免扫码互连需要 Android 12 及以上 |
| Mac，苹果芯片 | [Mac arm64 ZIP](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.4/LanPad-5.6.0-rc.4-Mac-arm64.zip) | macOS 13 及以上，用系统归档工具解压 |
| Mac，Intel 芯片 | [Mac x64 ZIP](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.4/LanPad-5.6.0-rc.4-Mac-x64.zip) | macOS 13 及以上，用系统归档工具解压 |

[离线首次连接指南](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.4/LanPad-5.6.0-rc.4-Guide-zh-CN.html)　·　[完整源码 ZIP](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.4/LanPad-5.6.0-rc.4-Full-source.zip)　·　[SHA-256 校验清单](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.4/LanPad-5.6.0-rc.4-SHA256SUMS.txt)

> **电脑升级前请先备份。** 退出旧版，分别备份共享目录与用户主目录下的 `.lanpad`。新版沿用该工作区，请勿同时启动两个版本。详见[备份和找回内容](docs/使用说明.md#备份和找回内容)。
>
> 桌面包未做发布者代码签名。Mac 包未公证，尚未在 Mac 上运行，系统可能阻止打开。安卓使用独立包名和测试签名。

![同桌首页显示附近设备，选择对方后点连接](docs/images/devices-home.png)

## 第一次试用

建议两端都使用 rc.4，先用只含样例的文件夹测试。免扫码连接需处在允许相互访问的同一私有 IPv4 子网。

### 不扫码，直接连接

1. **先找到对方。** 两端使用 rc.4，连到允许设备互访的同一局域网。Android 12 及以上打开「同桌试用」的「设备」页。电脑打开同桌首页，已有工作区时点左侧「连接其他设备」。
2. **一端点「连接」。** 名称相同时对照末尾四位标识。对方收到申请后，核对两端显示的六位数字，一致再同意。无需输入数字、复制直连码或预先选目录。
3. **有文件的一端再共享。** 手机上点「共享手机文件夹」，在系统选择器选一个文件夹，再在同桌确认。电脑上选中对方，再点「向这台手机共享文件夹」或「向这台电脑共享文件夹」。已添加过目录时，选择要开放的权限并保存。

两部安卓手机可以同时各自开放一个只读目录。点文件可预览，点文件旁的「更多操作 → 下载到手机」保存副本。断开后下次重新选目录。电脑若已选择一个文件夹，收到另一台电脑的申请时也可以核对目录后点「允许只读」。

<p><img src="docs/images/phone-pair-home.png" width="31%" alt="手机发现另一部手机"> <img src="docs/images/phone-pair-review.png" width="31%" alt="接收方核对数字"> <img src="docs/images/phone-pair-empty.png" width="31%" alt="连接后单独共享手机文件夹"></p>

### 找不到电脑时，仍可扫码

电脑点「共享本机文件夹」并选好目录，或从「连接信息」打开二维码。手机点「设备 → 扫一扫」，核对设备标识并确认。按电脑的审批提示选择权限。Android 8 至 11 使用扫码、直连码或手动连接电脑。其他问题见[连接排障](docs/使用说明.md#连接方式)。

协作权限独立控制。开启后，来访者能修改实时文本和当前空间内的全部协作文档，并访问附件副本。详见[权限范围](docs/使用说明.md#先决定开放哪些内容)。

## 适用范围

- 两台设备需能直接互访。使用地址或扫码可以跳过自动发现，无法解决网络隔离。共享期间请保持两端同桌运行。手机间支持查看和下载，上传到可写目录与实时协作需要电脑端。
- 可以预览常见文本、图片、视频、PDF 和 Office 文件。Office 文件不直接参与实时编辑，复杂格式可能显示不完整。同桌协作文档另行保存。
- 安卓试用包名为 `cn.lanpad.mobile.preview`，与正式版分别管理配置。手机互连最长 120 分钟，断开后需要重新选择要共享的目录。
- 两台电脑不在同一网段时，可尝试[跨网段配对](docs/使用说明.md#连接方式)。还需一端能够主动访问另一端。

## 测试和开发

[验证记录](docs/验证记录.md) · [手机互连实测](docs/附近设备互连.md) · [电脑互连实测](docs/局域网电脑连接.md) · [扫码与审批](docs/首次连接优化.md) · [逐文件修改索引](docs/修改索引.md)

[离线指南](https://github.com/idvdii/LanPad/releases/download/v5.6.0-rc.4/LanPad-5.6.0-rc.4-Guide-zh-CN.html)包含 5 条连接路线和 27 个操作画面，可放大、打印，也可[从源码生成](desktop/tests/README.md#10-离线首次连接指南)。[5.5.0 校验清单](docs/SHA256SUMS-5.5.0.txt)只供历史比对。

| 入口 | 内容 |
| --- | --- |
| [桌面构建](desktop/BUILD.md) | Electron 窗口、局域网服务、桌面页面与打包 |
| [安卓构建](android/BUILD.md) | 原生应用、离线编辑器、独立试用包与签名检查 |
| [测试方法](desktop/tests/README.md) | 服务端、浏览器、真实 Windows 窗口、模拟器和性能基准 |
| [产品分析与功能规划](docs/产品分析与功能规划.md) | 目标用户、竞争方案、五项后续优先功能与验证方法 |

共享编辑和预览模块以 `desktop/shared` 为准，安卓源代码副本在 `android/app/editor/shared`。修改后先校验两端，再重新打包网页。第三方许可见[桌面 Node 许可](desktop/Node-LICENSE)、桌面应用资源目录及[安卓许可](android/app/assets/licenses.txt)。
