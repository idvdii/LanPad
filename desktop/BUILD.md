# 同桌 LanPad 桌面端构建 · 5.6.0-rc.4

以下命令从包含 `desktop` 和 `android` 的**完整源码根目录**执行。Windows 使用 PowerShell 7 和 Node.js 24 x64（含 npm）。在 Mac 上使用与本机架构匹配的 Node.js 24。

## 生成程序

先安装锁定依赖、运行核心测试并编译。如果任何一步失败，请先查看该步骤的输出。

```sh
npm --prefix ./desktop ci --ignore-scripts --no-audit --no-fund
npm --prefix ./desktop test
npm --prefix ./desktop run build
```

[build.cjs](build.cjs) 先生成 `desktop/assets.json`，再把网页资源和本机服务打成 `desktop/main.cjs`。连接页由 [client.js](client.js) 调用 [connection-ui.js](connection-ui.js) 生成，附近列表和对照数字在 [nearby-ui.js](nearby-ui.js)，服务端发现与审批见 [discovery.js](discovery.js)、[nearby.js](nearby.js) 和 [server.js](server.js)。样式在 [style.css](style.css)。直接运行已生成的服务或单个界面测试前要重新编译。平台打包脚本也会先重编译，再复制本次生成的文件。嵌入的 HTML 和 CSS 文本统一为 LF 换行。

按目标平台选一条打包命令。下表最后一列的文件均位于源码根目录的 `pack-desktop/`，内容是本次生成的应用目录。

| 目标 | 命令 | 路径文件 |
| --- | --- | --- |
| Windows x64 | `npm --prefix ./desktop run package:windows` | `current-win32-x64.txt` |
| Mac，Apple 芯片 | `npm --prefix ./desktop run package:mac-arm64` | `current-darwin-arm64.txt` |
| Mac，英特尔芯片 | `npm --prefix ./desktop run package:mac-x64` | `current-darwin-x64.txt` |

Windows 请保留 `同桌.exe` 所在的整个目录，Mac 请保留完整的 `同桌.app`。首次打开用独立的样例文件夹。试用版沿用旧版的本机数据位置，升级前请退出旧版并备份，见[使用说明](../docs/使用说明.md)。

## 下载与离线准备

- `npm ci` 需要锁文件对应的包。使用 `--ignore-scripts` 跳过 Electron 的安装脚本，应用打包时单独准备运行时。已备齐当前平台的 npm 缓存时可给安装命令加 `--offline`。
- [package-app.cjs](package-app.cjs) 优先读取 `pack-desktop/electron-v45.8.2-平台-架构.zip`。例如 Windows 使用 `electron-v45.8.2-win32-x64.zip`。可以提前放入对应版本的官方 ZIP，不需解压。脚本根据 `desktop/node_modules/electron/checksums.json` 核对本地文件，校验不符会中止。缺少 ZIP 时打包工具可能联网下载。
- 即使备好 Electron ZIP，仍需安装 npm 依赖。界面回归另需本机 Chrome 和样例，见[测试说明](tests/README.md)。

## 在 Windows 上生成三种试用 ZIP

1. 完成上面的 Windows 编译和打包。保留 `pack-desktop/` 下的指针文件、应用目录、`shell/`、图标与第三方许可。
2. 把 `electron-v45.8.2-darwin-arm64.zip` 和 `electron-v45.8.2-darwin-x64.zip` 放入 `pack-desktop/`。
3. 用 Python 3.11 或以上运行以下命令。归档脚本依赖断言检查，不要使用 `-O`。

```powershell
python ./desktop/bundle-release.py ./pack-desktop
Get-Content -LiteralPath ./pack-desktop/current-archives.txt
```

[bundle-release.py](bundle-release.py) 从已打包的 Windows 应用提取并比对 `app.asar`，检查 Windows 可执行文件、Mac 架构、可执行权限、符号链接与压缩包完整性。命令成功后，第二行给出三个 ZIP 的输出目录。结构检查无法证明应用能在 Mac 上启动。Windows 试用包未做 Authenticode 签名，Mac 试用包未用开发者身份签名和公证，需在对应系统上另行验证。

## 改动共享代码时

完整源码以 `desktop/shared/` 为准。运行 `node ./android/app/editor/sync-shared.cjs` 核对两端。发现差异时先检查手机端是否有独立改动，确认后再按[安卓构建说明](../android/BUILD.md)同步并重建离线网页，同时重新编译桌面端。`npm test` 会核对共享源码和项目版本。使用工程内安卓网页的 `npm run test:ui` 还会重新计算手机页面和许可，发现与源码不一致时停止并提示重建。

## 连接验证

打包后运行[两个独立 Windows 窗口](tests/README.md#3-windows-应用窗口)验证最短路径。需要验证手机免扫码时，再运行[双手机与电脑联调](tests/README.md#9-手机与电脑手机与手机)。真实设备验收见[互连报告](../docs/附近设备互连.md)。

## 更新版本

发布前核对 [package.json](package.json) 的 `version` 和 `lanpadBuild`。前者与安卓编辑器及两份 npm 锁文件的项目版本、Android 清单的 `versionName` 一致。后者与清单的 `versionCode` 一致。候选版的窗口标题、应用资源和归档名称保留完整的 `5.6.0-rc.4`。macOS 使用三段数字短版本 `5.6.0`，构建号为 `50594`。Windows 文件版本为 `5.6.0.50594`。可参考 [Apple 版本号定义](https://developer.apple.com/help/glossary/version-number/) 和[构建号定义](https://developer.apple.com/help/glossary/build-string/)。
