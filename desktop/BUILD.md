# 同桌 LanPad 桌面版 5.5.0

这个版本把界面、本机服务和文件选择器打包进 Electron 窗口。收藏的目录、文档与附件保留原有存储布局。同一目录的旧版实例请先退出。

## 在 Windows x64 上构建

使用 Node.js 24 x64 与 npm。在本项目目录执行以下命令。

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm run package:windows
```

build.cjs 生成 assets.json 和 main.cjs。package-app.cjs 写入带图标和产品名称的 GUI 应用。第一次构建需要联网获取依赖和 Electron 运行时。可预先把与 package-lock.json 匹配的官方 Electron 压缩包放入相邻的 pack55 目录，脚本会先与 electron/checksums.json 核对 SHA-256。应用路径记录在 ../pack55/current-win32-x64.txt。分发时保留同桌.exe 所在的完整目录。

## macOS 和归档

在 Mac 上安装相同的依赖后可用 npm run build 和 npm run package:mac-arm64 或 npm run package:mac-x64 打包。正式分发还需要使用自己的 Developer ID 进行签名和公证。

在 Windows 主机上生成跨平台测试包时，先打包 Windows 版，再将同版本的两个官方 darwin 运行时 ZIP 放到 ../pack55。使用 Python 3.11 以上版本执行以下命令。

```powershell
python bundle-release.py ../pack55
```

脚本校验运行时、应用归档及每个入口文件，保留 macOS 运行时内的可执行权限与符号链接，更新 Info.plist、图标和应用归档摘要。跨平台测试包未经 Developer ID 签名和公证。Windows 测试包未作 Authenticode 签名。

## 开发提示

- shell.cjs 仅创建应用窗口并管理本机服务。server.js 负责局域网、共享目录和访问权限。运行 node main.cjs 仅用于调试独立服务。
- shared 目录包含两端共同使用的格式识别、Office 与文本解析、文档表格和高亮块。修改后将其复制到 Android 工程 app/editor/shared 并分别重建两端资源。
- 预览转换在本机完成。旧版 DOC、PPT 以提取文字为主。表格预览显示已保存的数据，不执行宏或计算公式。文件不能解析时保留下载入口。
- 表格操作使用独立 Yjs 数据。旧版编辑器不认识新增块，协作端建议一起更新。在独立目录测试文件共享、连接审批和权限撤销，避免将示例数据写到日常文档。
- 运行时依赖使用随包第三方许可。源码不包含签名材料、私有设置、测试资料或 node_modules。
