# ai剪

> 低成本适配 `.motion` 模板的可视化 AI 剪辑台。助手可选、模板不锁、本地运行。

![ai剪 首页](desktop/docs/packaged-home.png)

## 这是什么

ai剪 是一个跑在本机的剪辑台：一个本地 HTTP 服务 + 一套网页界面，用 Electron 打包成 Windows 桌面版。

它 **不内置剪辑助手**，也不替你选模型——你可以：

- 直接把 `.motion` 模板包拖进来，改文字、换素材、出片
- 不碰模板，当个普通剪辑台用（多轨、字幕、转场、调色、关键帧都有）
- 用 HTTP API 或 MCP 把你自己的 AI 助手接进来，让它在时间线上动刀

所有素材留在本机，渲染用本机的 ffmpeg，不上传任何东西。

## 为什么做

`.motion` 模板必须靠「能读写文件、能执行命令」的助手来填参数和渲染。直接把模板丢给对话型助手，你只能看到一堆 JSON，看不到画面；而带完整可视化剪辑台的工具，往往又把模板和助手能力锁在订阅里。

ai剪 把这两件事拆开了：**模板解析和渲染走开源那套，界面是自己的，助手你自己带**。所以它出生就是完全体，不需要为「运维一个内置助手」付费。

## 能做什么

**模板**
- 读 `.motion` 包，解析参数 schema、文字槽、素材槽、场景序列
- 按包自带的 `assistant/motion.mjs` 跑 prepare / preview / render
- 支持个人下载包（含签名与 key）的校验与执行

**剪辑**
- 多轨时间线：视频 / 音频 / 字幕，拖拽、切分、波纹删除、吸附、成组
- 字幕：导入 SRT、逐句编辑、批量样式、卡拉 OK 逐词高亮
- 画面：转场、关键帧、缓动、蒙版（圆/矩形/多边形/跟踪）、画中画、LUT、曲线调色、特效
- 声音：音量包络、淡入淡出、自动压低（有人声时）、按节拍卡点
- 结构：序列嵌套（打包/拆开）、多版本批量导出（横/竖/方）

**自动化**
- 按语音切、按镜头切、按节拍切、相册模式（图片 + 推拉 + 转场）
- 参考片 → 工程骨架 → 时间线：`/api/reference/analyze|scaffold|timeline`
- 逐词字幕：ASR + 词边界对齐

**助手接入（三种，任选）**
1. HTTP API：`/api/editor/read`、`/api/editor/apply`、`/api/export/start`
2. MCP：`studio/mcp-server.mjs`
3. API 直连：在「助手设置」里填你自己的模型地址和 key

## 快速开始

### 直接用

到 [Releases](https://github.com/ql0423/aijian/releases) 下载：

- `aijian-Setup-x.y.z.exe` —— 安装版，写注册表和开始菜单
- `aijian-portable-x.y.z.exe` —— 免安装，数据放在 exe 旁边

### 从源码跑

需要 Node.js **22+**，以及 `studio/bin/` 下的 `ffmpeg.exe` / `ffprobe.exe`（或系统 PATH 里有）。

```bash
cd studio
node server.mjs
# 打开 http://127.0.0.1:7717
```

端口被占用会自动往后找（7718、7719…），启动日志里会打印实际地址。

### 打包 Windows 桌面版

```bash
cd desktop
npm install
npm run pack      # 只出解包目录 dist/win-unpacked
npm run dist      # 出安装包 + 便携版
```

打包配置在 `desktop/package.json` 的 `build` 字段；`extraResources` 会把 `../studio` 整个复制进去（排除测试、素材、用户数据）。

## 目录

```
studio/            主程序：本地服务 + 网页界面
  server.mjs       所有 HTTP 路由
  lib/             剪辑、导出、模板、ASR、检测等模块
  web/             前端（原生 JS，无构建步骤）
  tools/           调试与验收脚本（CDP 驱动、截图、样片生成）
  test-*.mjs       45 个自测文件，node test-xxx.mjs 直接跑
desktop/           Electron 外壳与打包配置
  main.js          单实例、端口选择、拉起 studio、窗口状态
  verify*.mjs      连调试端口做的端到端验收
```

## 测试

```bash
cd studio
node test-editor.mjs     # 单个
for f in test-*.mjs; do node "$f"; done   # 全部
```

大部分测试自带素材生成，缺 ffmpeg 时会跳过而不是失败。

## 说明

- 界面是中文的，代码注释也是中文
- 没有代码签名证书，首次运行 Windows 会弹 SmartScreen 提示，「更多信息 → 仍要运行」即可
- 更新检查默认没有配置更新源，`studio/version.json` 的 `updateUrl` 指向一个返回 `{version, notes, url}` 的 JSON（或 GitHub Releases API）就能接通

## 许可证

MIT，见 [LICENSE](LICENSE)。
