# ai剪 桌面版（打包）

把 `../studio` 包成 Windows 桌面软件。壳只做三件事：起本地服务、开窗口、管进程；剪辑功能全在 studio 里。

## 结构

```
desktop/
├── main.js           Electron 主进程：挑端口 → 起 server.mjs → 开窗口
├── package.json      版本号 + electron-builder 配置
├── build/            图标（icon.png 512、icon.ico）
├── verify.mjs        验收脚本：连打包版的调试端口，检查首页/剪辑台并截图
└── dist/             产物
```

服务是用 Electron 自带的 Node 跑的（`ELECTRON_RUN_AS_NODE=1`），不需要另装 Node。

## 构建

```powershell
$nodeDir = "E:\ai剪辑\ADu Director\resources\resources\motion-toolchain\win32-x64\node\bin"
$npmDir  = "C:\Users\QL0423\AppData\Local\ADuDir\npm-runtime\bin"
$env:PATH = "$nodeDir;$npmDir;$env:PATH"
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"

cd "E:\ai剪辑\desktop"
npm install            # 第一次
npm run pack           # 只出 dist/win-unpacked，用来验证
npm run dist           # 出安装包 + 便携版
```

`npm run dist` 会重新打包 studio（约 2.2 GB，8 分钟左右）。

### 已经预打好的 exe，单独出安装包

`win.signAndEditExecutable` 关掉了（这台机器没有代码签名证书，开着会让 electron-builder 去解
`winCodeSign`，里面的 macOS 符号链接在 Windows 上会失败）。所以 exe 的图标/版本号用 rcedit 手工补：

```powershell
$rcedit = "$env:LOCALAPPDATA\electron-builder\Cache\winCodeSign\878562887\rcedit-x64.exe"
& $rcedit "dist\win-unpacked\aiJian.exe" `
  --set-icon "build\icon.ico" `
  --set-version-string "ProductName" "ai剪" `
  --set-version-string "FileDescription" "ai剪 · 本地 AI 剪辑台" `
  --set-version-string "CompanyName" "ai剪" `
  --set-file-version "1.0.0.0" --set-product-version "1.0.0"

npm exec -- electron-builder --win nsis portable --prepackaged dist/win-unpacked
```

改 exe 前要先关掉正在运行的 ai剪，否则 rcedit 会报 `Unable to commit changes`。

## 数据放哪

| 形态 | 工程 / 成片 |
| --- | --- |
| 安装版 | `%APPDATA%\ai剪\`（`projects/`、`exports/`） |
| 便携版 | `<exe 所在目录>\ai剪数据\` |
| 开发（`node server.mjs`） | `E:\ai剪辑\`（跟原来一样） |

代码、素材库、Python 环境、whisper 模型都在 `resources\studio\` 里，跟着安装目录走；
`pyvenv.cfg` 的 `home` 每次启动会被改写成随包的 `runtime\python310`。

## 验收

```powershell
Start-Process "dist\win-unpacked\aiJian.exe" -ArgumentList "--remote-debugging-port=9333"
node verify.mjs 9333
```

会打印首页/剪辑台检查结果，并把截图写到 `docs/packaged-home.png`、`docs/packaged-editor.png`。

> 从 DSH Desktop 的终端里启动时，记得先 `Remove-Item Env:\ELECTRON_RUN_AS_NODE`——
> DSH 自己带了这个变量，会把 Electron 壳当成 Node 跑（报 `bad option: --remote-debugging-port`）。
> 用户双击图标不受影响。

## 更新

`studio/version.json` 的 `updateUrl` 留空时，首页「检查更新」会直接说「本地版没有配置在线更新源」。
以后要发版，把 `updateUrl` 指向一个返回 `{ version, notes, url }` 的 JSON 即可，服务端已经支持。
