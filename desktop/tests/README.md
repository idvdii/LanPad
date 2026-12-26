# 界面回归

在项目根目录完成 npm ci 和 npm run build 后进入 tests。测试使用独立配置和合成样例文件夹。电脑需安装 Chrome。请在受信任的测试网络中运行。

以下命令使用 Python 3，依赖 Pillow、python-docx、python-pptx、openpyxl、reportlab 和可用的 ffmpeg。

~~~powershell
python samples.py
ffmpeg -v error -f lavfi -i "testsrc2=size=960x540:rate=24:duration=32" -c:v libx264 -pix_fmt yuv420p -movflags +faststart samples/电影片段.mp4
node preview.cjs
node grid.cjs
~~~

将 LANPAD_PHONE_ASSETS 环境变量设为 Android 源码中的 app/assets 绝对路径，运行 node cross-ui.cjs 即可检查手机窄屏编辑器和电脑端互相编辑。复制功能用测试替身接收数据，不会读取系统剪贴板。完成 Windows 打包后用 Node.js 24 运行 node window.cjs，或用 LANPAD_QA_PATH 指向完整解压的同桌.exe 所在目录。该测试使用系统对话框的模拟返回值，分别覆盖取消和返回样例目录两种情况。
