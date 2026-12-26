# 同桌 · LanPad

用局域网在电脑和安卓手机之间共享文件、预览内容，一起编辑同一份文档。桌面版内置应用窗口和本机服务，手机通过电脑授权的连接访问指定内容。

**[下载版本 5.5.0](https://github.com/idvdii/LanPad/releases/tag/v5.5.0)**　[查看操作指南](docs/使用说明.md)　·　[更新记录](CHANGELOG.md)　·　[测试范围](docs/验证记录.md)

![桌面端协作表格](docs/images/desktop-table.png)

## 从 Releases 选择安装包

| 设备 | 文件名 | 使用方法 |
| --- | --- | --- |
| Windows x64 | [`LanPad-5.5.0-Windows-x64.zip`](https://github.com/idvdii/LanPad/releases/download/v5.5.0/LanPad-5.5.0-Windows-x64.zip) | 将压缩包完整解压到独立目录，双击其中的 `同桌.exe` |
| Android 8 及以上 | [`LanPad-5.5.0-Android.apk`](https://github.com/idvdii/LanPad/releases/download/v5.5.0/LanPad-5.5.0-Android.apk) | 通用 APK，之前同签名的测试版可以直接覆盖安装 |
| Mac，苹果芯片 | [`LanPad-5.5.0-Mac-arm64.zip`](https://github.com/idvdii/LanPad/releases/download/v5.5.0/LanPad-5.5.0-Mac-arm64.zip) | macOS 13 及以上，解压得到 `同桌.app` |
| Mac，Intel 芯片 | [`LanPad-5.5.0-Mac-x64.zip`](https://github.com/idvdii/LanPad/releases/download/v5.5.0/LanPad-5.5.0-Mac-x64.zip) | macOS 13 及以上，解压得到 `同桌.app` |

桌面测试包未作 Windows 代码签名或 macOS 开发者签名与公证，系统可能提示或阻止打开。Mac 包已检查结构，尚未在 Mac 上运行。下载时请选对应平台的发布附件。GitHub 自动生成的 Source code 用于开发。

[下载离线图文指南](https://github.com/idvdii/LanPad/releases/download/v5.5.0/LanPad-5.5.0-Guide-zh-CN.html)　·　[查看 SHA-256 校验值](docs/SHA256SUMS.txt)

## 连接和试用

1. 退出旧版，电脑端选「共享本机文件夹」，再点「连接信息」。
2. 手机端从「设备」扫码或手动连接。在电脑端批准请求，选择可见目录和读写权限。要一起编辑，还需打开文档和附件权限。
3. 在手机「文件」页点文件名看预览。在「协作」页打开文档，点底栏的「表格」「图片」或「格式」。电脑端也能用工具栏和 `/` 命令。
4. 首次试用新格式时，建议让各编辑端都升级到 5.5.0，并先用一份测试文档检查同步。

<p>
<img src="docs/images/mobile-table.png" width="30%" alt="手机文档表格">
<img src="docs/images/mobile-word.png" width="30%" alt="Word 预览">
<img src="docs/images/mobile-video.png" width="30%" alt="视频拖动进度">
</p>

## 能力与限制

- 图片支持全屏查看、双击缩放、拖动和切换。安卓还支持双指缩放。视频使用分段读取，实际可播放格式受设备解码能力影响。
- TXT 可选编码，Markdown 可切换原文。支持 PDF、DOCX、PPTX、XLSX、CSV 等常见格式。旧版 DOC、PPT 以文字预览为主，复杂排版、公式和动画不保证原样显示。
- 共享文档支持多级标题、目录、待办、列表、引用、代码块、高亮块、图片和协作表格。常用编辑功能以本版本实际提供的工具为准。
- 插入的文件会成为文档附件副本。文档授权和目录授权分开管理，请只授予可信设备。
- 不同网段下可由能访问对方的一端主动连接。需要网络本身可达，自动发现受路由器和无线隔离策略影响。

## 构建和测试

| 目录 | 内容 |
| --- | --- |
| [desktop](desktop/BUILD.md) | Windows、macOS 的页面、本机服务和 Electron 窗口 |
| [android](android/BUILD.md) | 原生安卓应用和离线编辑器，含预构建的本地资源 |
| [desktop/tests](desktop/tests/README.md) | 界面、跨端表格、窗口和预览回归测试 |
| [docs](docs/使用说明.md) | 操作说明、测试范围和示例界面 |

共用编辑器模块分别存放在 `desktop/shared` 和 `android/app/editor/shared`，以便两个源码压缩包都可以独立构建。同步修改后请重新生成两端资源。Android 发布密钥由发布者单独保管，自行生成的密钥不能覆盖已发布版本。

第三方组件的许可证见桌面程序资源目录、[Node 许可](desktop/Node-LICENSE) 和 [Android 许可](android/app/assets/licenses.txt)。
