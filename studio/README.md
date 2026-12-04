# ai剪（爱剪）· 本地剪辑台

一个本地剪辑台：**助手由你选，模板不锁，功能不全开在别人的开关上。**

当前进度：M1 骨架 ✅ · M2 模板工坊 ✅ · M4 参考片→模板 排期中 · M3 完整时间线 最后

## 打开

```
http://127.0.0.1:7717
```

双击 `start.cmd`，或：

```cmd
cd /d E:\ai剪辑\studio
node server.mjs
```

端口默认 7717，可用 `PORT` 改；只监听 127.0.0.1。

> Node 用阿杜自带那套（`E:\ai剪辑\ADu Director\resources\resources\motion-toolchain\win32-x64\node\bin`），
> `start.cmd` 已加进 PATH。系统里那个 `node` 是 DSH 的 Electron 替身，没有 npm，别用错。

## 两个页签

### 剪辑对话

- 顶栏选「对话的脑子」：演练模式 / Kimi / 中转站，设置里填 Key 即可切真模型
- 左「读工程」：向阿杜要一次简报，渲染成轨道与片段
- 右对话：一句话 → 模型 → 工具 → 引擎 → 回话，工具调用以 chip 呈现（悬停看参数与返回）
- **演练模式**不花钱，但真的调用引擎工具，用来看接线是否通

### 参考片

1. 左边粘贴参考片路径，点「分析」
2. 出：画布 / 帧率 / 时长 / 帧数、**切点判读**、清晰带位置与稳定度、音轨
3. 「带入对话」把这段简报填进对话框，接着就能让助手动手建工程
4. 「生成工程骨架」直接产出可渲染的工程目录（`E:\ai剪辑\projects\<name>-<hash>`）：
   `motion.json` + `composition.html` + `pages/scene.html` + `ANALYSIS.md`，
   规格来自测量，画面留 `TODO`，助手只需要填 `frame(t)`
5. 需要时用「区域变化」量任意 ROI

判读会自己判断适用性：聊天类片子自动报「清晰带：不适用」，不会硬套一个数。

### 时间线

自己的工程格式（`adu-timeline/1`），不依赖阿杜在跑。

| 能力 | 怎么用 |
| --- | --- |
| 导入素材 | 贴路径 → ffprobe 读时长/尺寸/有无音轨 |
| 上轨道 | `→ V1` / `→ V2` / `→ A1`；字幕轨 `＋字幕` |
| 移动 / 裁剪 | 拖片段移动，拖两端裁剪（同步改入点） |
| 吸附 | 0、播放头、标记、其它片段头尾 8px 内自动吸 |
| 剃刀 | 按 C 开剃刀模式，点片段即切开；或按 S 在播放头切 |
| 波纹删除 | Shift+Delete：删掉后同轨后面的片段整体前移 |
| 变速 | 属性面板 0.1–8×，支持倒放、定格 |
| 淡入淡出 / 音量 | 属性面板按秒设置，音量 0–2，可静音 |
| 变换 | 缩放、旋转、横移、纵移、不透明度 |
| 撤销 / 重做 | Ctrl+Z / Ctrl+Shift+Z，最多 80 步 |
| 标记 | M 在播放头打点，尺子上可见 |
| 属性面板 | 右侧，选中片段后改数值即时生效 |
| 蒙版 | 圆形/矩形，中心/大小/羽化可调；出片时生成灰度图 + alphamerge |
| 调色 | 亮度 / 对比度 / 饱和度 |
| 曲线 | 综合 / R / G / B 四通道，最多 8 个控制点，预览逐像素、出片用 ffmpeg `curves` |
| LUT | `.cube` 文件，出片用 `lut3d`（预览不渲染 3D LUT） |
| 嵌套序列 | 「打包」把同一时间窗口的片段收进子时间线，变成一个可移动/可调变换的片段；「拆开」还原。出片时自动摊平（窗口裁剪 + 变换相乘） |
| 联动分组 | Shift+点击 多选 →「成组」，组内片段一起选中、一起移动、一起删除；「解组」还原 |
| 特效 | 暗角 / 颗粒 / 像素化 + 色调（黑白 / 复古 / 冷调 / 暖调）；预览用 canvas 滤镜，出片 `vignette` / `noise` / `hue` / `colorchannelmixer` / `colorbalance` |
| 关键帧缓动 | 关键帧插值可选「线性」或「柔和」（smoothstep），预览与出片一致；有关键帧时属性面板出现「缓动」下拉 |
| 图片推拉 | Ken Burns：图片从 from 倍缓慢推到 to 倍，可带横纵摇移（pan）；相册里四种方向轮换；`set_kenburns` 操作 |
| 画中画 | 任何视频/图片片段都能缩成框、摆到任意位置、加圆角（预览与出片一致）；`set_frame` 操作 |
| 时间线吸附 | 拖动/裁边自动贴齐剪辑点、播放头、标记，也能贴 0.5s 网格；工具栏「吸附 0.5s」开关，按住 Alt 临时关闭；拖动时显示当前时间，吸附上会变绿 |
| 框选多选 | 空白处拖出选框，选中所有碰到的片段（Shift 累加）；选中后可一起拖动、成组、删除 |
| 音量自动化 | 片段音量可打关键帧（渐强渐弱），轨道可静音 M / 独奏 S；出片用 `volume='…':eval=frame` |
| LUT | 调色面板直接填 `.cube` 路径，输入即校验（级数/行数/1D 拒绝）；预览近似、出片 `lut3d` |
| 撤销持久化 | 撤销/重做栈存在 localStorage（每工程分开，最近 20 步），刷新页面后还能接着撤 |
| 版本历史 | 「历史」按钮看最近 30 版快照（编辑 90 秒自动留一版），一键回滚；回滚前自动备份当前版本 |
| 手画蒙版 | 蒙版类型选「多边形（手画）」→ 在预览上点出轮廓 → Enter 完成；客户端把多边形栅格化成遮罩 PNG 上传，出片用 alphamerge 抠出来 |
| 蒙版跟随 | 圆/矩形蒙版可在播放头记「跟随点」（位置 + 时间），出片时按点插值生成会移动的遮罩视频；多边形蒙版暂不支持跟随 |
| 速度曲线 | 片段可设「起始倍速 → 结束倍速」，播放/预览按曲线走；出片把它切成 6 段，每段取对应源区间再缩放到等长输出后拼接（音频按平均倍速，无法逐段变调） |
| 关键帧 | 关键帧可打：缩放 / 位移 / 不透明度 / **旋转 / 模糊 / 暗角强度**；出片时旋转走表达式、模糊与暗角按段切换（每段 8 帧以内），预览是逐帧真值 |
| 两个界面 | **首页**（左栏 + 开始创作 + 历史项目 / 助手设置 / 模型广场 / 打赏）与**剪辑界面**（左素材、中预览、右 AI 助手与属性、底部整条时间线）；模板可以选文件，也可以直接把 .motion 拖进窗口 |
| 助手设置 | 三条接法：复制命令、MCP 直连、API 直连（供应商列表 + 添加模型供应商表单） |
| 模型广场 | 一键打开 MotionGit 官网，附网址复制与打不开时的手动提示 |
| 打赏 | 只放收款码 + 免费声明，完全自愿 |
| 应用图标 | `web/icon.png`（去掉了外围白边，只留圆角方块），同时用作 favicon |
| 内置素材库 | 900 项 OpenFilm 精选素材（音乐 96 / 音效 522 / 贴纸 200 / 滤镜 82），面板里分类+搜索+试听，点一下就进时间线或套到片段；每项带许可与出处 |
| 素材管理 | 素材库带缩略图；拖到轨道上按落点生成片段；「选文件」或直接把文件拖进窗口即可导入（存到 .runtime/imports）；「检查素材是否还在」找出丢失的素材并可「重链」 |
| 硬件编码 | 出片可选「自动（硬件）」：检测 NVENC / QSV / AMF 并真编一帧确认可用，失败自动回退 CPU；默认 CPU（体积小） |
| 混音电平 | 工具栏「电平」量每条音轨的峰值/平均电平，画成电平条（>`volumedetect`，超过 -3dB 标红） |
| 导出历史 | 作业落盘到 `.runtime/jobs/`，服务重启后仍能查到并下载成片；上次中断的会标成「中断」 |
| 整句高亮字幕 | 字幕台选「整句高亮」：整句显示，念到的词变金色；出片走 ASS 卡拉OK（libass 排版），预览用 canvas 逐词上色，两边同一套配色 |
| 逐词字幕 | 字幕台勾「逐词」→ whisper 用词时间戳拆成一条条词级字幕（适合短视频） |
| 相册模式 | 「相册」选一个图片文件夹 → 自动交替推拉（放大/缩小/左右移）+ 转场 + 可选标题 + 可选配乐；助手工具 `album_film` |
| 模糊 | 0–60，预览与出片一致 |
| 字幕工作台 | SRT 导入/导出、整体平移、由文本按句生成 |
| 双语字幕 | 每条带译文字段，预览与出片都是「原文 + 小一号译文」两行；SRT 读写双语 |
| 字幕样式 | 白字黑边 / 黑底条 / 黄字 / 蓝底，工程级默认 + 单条覆盖，预览与出片同一套参数 |
| 本地识别 | whisper，CPU 跑，素材不出机器 |
| 模型管理 | base 随安装自带；tiny/small/medium 在字幕台里按需下载，带进度 |
| 闪避 | 音频轨标「闪避」后，有人声时自动压低（sidechaincompress） |
| 抠像 | 键色 + 相似度 + 边缘混合，预览逐像素、出片 chromakey |
| 转场时长 | 时间线上转场有一块斜纹区域，拖它的右边缘就能改时长（前一段会跟着伸缩，受源素材长度限制，最短 0.1s） |
| 转场 | **十种**：溶解 / 缩放 / 推拉→ / 推拉← / 上推 / 下推 / 擦除 / **光圈** / 闪白 / 闪黑，预览与出片一致；转场要两段重叠才有两侧画面（一键成片会自动制造重叠） |
| 滑移 / 滑动 | 滑移只挪内容不动位置；滑动让左右邻居让步（Alt+←/→，加 Ctrl 是滑移） |
| 画幅 | 16:9 / 9:16 / 1:1 / 4:5 一键切换；填充可选「留黑」（contain）或「铺满裁切」（cover），预览与出片一致 |
| 成片预设 | 把一套观感（字幕样式 / 画幅 / 转场 / 调色 / 曲线 / 配乐设置）存下来，套到别的工程上；助手可用 `apply_preset` |
| 多版本出片 | 「多版本」一次导出 16:9 / 9:16 / 1:1（排队执行，各自带下载链接；`POST /api/export/batch`） |
| 出片 | 「导出成片」→ ffmpeg 合成 mp4，带进度与下载链接 |
| 一键成片 | 素材自动切片 + 轮换转场；可选「按语音切」（`silencedetect` 去停顿）和「自动字幕」（本地 whisper 转写后按切点映射到新时间线） |
| 参考片 → 工程 | 测量后生成可渲染的 motion 工程骨架；勾选「识别台词」会把本地识别的字幕写进 pages/scene.html（渲染就带字幕），另存 captions.srt 与台词清单 |
| 自动配乐 | 「配乐」按工程时长循环铺满音乐（自动首段淡入、末段淡出），默认挂闪避；重复点会替换上一次而不是叠层（`add_music` 操作） |
| 智能切片 | 静音门限/最短停顿/两端留白可调；说话区间过长自动再切，目标时长更短时截断 |
| 镜头检测 | 采样逐帧 YUV 均值找画面突变（`signalstats`），切点精度约 ±0.1s；一键成片可选「按镜头切」 |
| 节拍卡点 | 一键成片可选「按节拍切」：优先用 **librosa**（频谱起音 + beat tracking，准），没有 Python 环境时退回能量法；并把这首音乐一起铺进音频轨（带闪避） |

### 随包的 Python 环境

两个本地分析环境都在 `.runtime/`，安装时执行一次：

| 环境 | 用途 | 体积 | 安装命令 |
| --- | --- | --- | --- |
| `.runtime/asr` | 语音识别（whisper） | ~972 MB | 见「本地识别」章节 |
| `.runtime/audio` | 节拍分析（librosa 0.11 + soundfile） | ~387 MB | `node tools/setup-audio.mjs` |

`tools/setup-audio.mjs` 会用本机已有的 Python 建 venv 再装依赖（默认走清华源）；重复执行是安全的，已经装好会直接跳过。
没有 Python 时，节拍卡点会自动退回能量法（能跑，但鼓点弱的音乐会漏拍）。`GET /api/audio/status` 可以查当前用的是哪个引擎。

对照阿杜剪辑台的能力清单见 [docs/ADUDIR-FEATURES.md](docs/ADUDIR-FEATURES.md)。

预览是真渲染：视频按 `源时间 = (播放头 − 片段起点) × 变速 + 入点` 取帧画到 canvas，字幕叠在上层。
素材走 `/api/media/stream`（支持 Range，能拖进度）。

![时间线](docs/timeline.png)

字幕工作台（`字幕台` 按钮，或深链接 `#timeline/<工程id>/subs`）：

![字幕工作台](docs/subtitles.png)

### 助手接入（三条路）

助手不是"聊天框"，而是真能读写时间线——它调的是 `timeline_read` / `timeline_apply` 两个工具。

| 方式 | 怎么用 | 适合谁 |
| --- | --- | --- |
| **直接 API** | 右上角「对话的脑子」选助手（Kimi / 中转站 / 演练模式），直接对话改时间线 | 信得过本软件、想开箱即用 |
| **MEP 复制命令** | 点「复制命令（MEP）」，把接口说明粘给你自己的助手（任意能跑命令的 AI），它用 HTTP 读写工程 | 不想把 API Key 放进本软件 |
| **MCP 直连** | `node mcp-server.mjs`，配到助手的 MCP 列表里，之后在助手那边说话就能改 | 已有 MCP 工作流的用户 |

助手能直接调的 10 个工具：

| 工具 | 作用 |
| --- | --- |
| `timeline_read` | 读工程结构 + 操作说明 |
| `timeline_apply` | 执行一批操作（下面 27 条） |
| `timeline_look` | 按时间点渲一帧看效果 |
| `timeline_export` | 出片，可一次出多个画幅（返回批次号） |
| `reference_analyze` | 分析参考片（画布/帧率/切点/清晰带） |
| `reference_scaffold` | 按参考片生成 motion 工程，可带台词 |
| `album_film` | 一个文件夹的图片 → 相册成片（推拉 + 转场 + 标题） |
| `template_list` | 列本机 .motion 模板包 |
| `template_open` | 打开模板包，拿到会话和参数 |
| `template_params` | 改模板参数 |

可用操作（27 条）：

| 组 | 操作 |
| --- | --- |
| 时间线 | `cut_head` `delete_range` `shift_all` `split_clip` `duplicate_clip` |
| 片段 | `move_clip` `set_clip` `set_transform` `set_speed`（变速/倒放/定格） |
| 声音 | `set_volume`（音量/静音/闪避） `set_fade`（淡入淡出/模糊） |
| 画面 | `set_color` `set_curve` `set_mask` `set_effect`（暗角/颗粒/像素化） |
| 转场 | `set_transition`（溶解/缩放/推拉/擦除/闪白） `remove_transition` |
| 动画 | `add_keyframe` `clear_keyframes` |
| 字幕 | `add_caption` `set_clip`（改文字/译文/位置） |
| 组织 | `group_clips` `ungroup` `add_marker` `remove_marker` |
| 工程 | `import_media`（探测时长并落到对应轨道） `add_track` `pack_sequence`（打包成嵌套序列） |

从零搭一条片，全部由操作完成（导入 → 字幕 → 出片）：

![助手搭出来的片](docs/ops-built.png)

接口：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/editor/read?id=` | 读工程 + 操作说明 |
| POST | `/api/editor/apply` | `{ id, ops:[{name, params}] }` 批量执行 |
| GET | `/api/workspace` | 当前打开的工程 id |

### 模板工坊

1. 左边列出本机找到的 `.motion`（`下载`、ADuDir 模板目录、`E:\ai剪辑`），或直接粘贴路径
2. 打开后自动读身份、`params.schema.json`、`presets/demo.json`，生成参数表单
3. 照片用选择框上传（会放进工作副本的 `inputs/assets/`）
4. 八步按钮：建实例 → 运行依赖 → 编排 → 签收方案 → 准备工程 → 预览 → 签收预览 → 出片
5. 预览出 4 帧，点开可放大；出片后页面内直接播放

**关键**：全程走包自带的官方助手 `assistant/motion.mjs`，不解 `release.bin`、不碰签名。原件不动，工作副本在 `.work/<hash>/`。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/state` | 引擎状态 + 助手列表 |
| POST | `/api/chat` | 一轮对话（含工具循环） |
| POST | `/api/brief` | 读工程简报 |
| POST | `/api/settings` | 保存钥匙 |
| GET | `/api/templates` | 发现本机 `.motion` |
| POST | `/api/reference/analyze` | 参考片体检：probe + 切点判读 + 清晰带 → 带文字简报 |
| POST | `/api/reference/region` | 指定 ROI 的逐帧变化 |
| GET | `/api/reference/ink` | 指定 ROI 的字号 |
| GET | `/api/media/info` | ffprobe 读素材（时长/尺寸/有无音轨） |
| GET | `/api/media/stream` | 素材直传，支持 Range |
| GET | `/api/projects` | 工程列表 |
| POST | `/api/projects/save` | 存工程（落盘前严格规范化） |
| GET | `/api/projects/load` | 读工程 |
| POST | `/api/export/start` | 开始出片（ffmpeg 合成） |
| GET | `/api/export/job` | 出片进度 |
| GET | `/api/export/file` | 取成片 |
| POST | `/api/template/open` | 打开包（解出助手、读参数表） |
| POST | `/api/template/:id/params` | 保存参数 |
| POST | `/api/template/:id/photo` | 上传素材（裸二进制） |
| POST | `/api/template/:id/step` | **起一步，立刻返回 202 + jobId**（同包同时只允许一步） |
| GET | `/api/template/:id/job/:jobId` | **进度**：progress / 已用 / 预估 / 最近日志 / 结果 |
| GET | `/api/template/:id/jobs` | 最近作业；刷新页面后可接回正在跑的那一步 |
| GET | `/api/template/:id/asset` | 取预览帧 |
| GET | `/api/template/:id/video` | 取成片 |

进度是「区间 + 预估耗时」推算的（每步有自己的 base/span/expect）。实测助手在渲染时
**不吐任何进度输出**（45 秒探测零日志），所以百分比只能按时间估；真正准的是「已用」和「预估还剩」。
出片这类长步骤不会再占住 HTTP 请求，刷新页面也能接回正在跑的那步。

## 已知边界

- **阿杜必须开着**：对话页的工具走阿杜的 MCP（stdio 桥），没运行时返回 `app_not_running`，这是正常的。
- **出片很慢**：1080p60 / 14 秒约 5–8 分钟（实测 439 秒）。现在是异步任务，进度条会走，可以切页签，但别关服务。
- **重跑一步会清掉该步旧产物**：助手要求每步用全新路径（`Use a fresh plan directory`），所以「编排」重跑会删掉旧 `plan/`，方案要重新签收。
- **只支持有公开参数表的包**：没有 `params.schema.json` 的包只能照示例出片。
- **改代码要开放包**：protected 包只能改参数（这是作者的设计）；想改页面代码用 kinetic-tech 那类开源包。
- 演练模式回答是固定套话，只为验证接线。

## 架构

```
web/  ──HTTP──►  server.mjs ──┬─► lib/agent.mjs ──┬─ lib/providers.mjs（模型适配）
                              │                   └─ lib/engine.mjs ── adudir-mcp.cmd（stdio, 14 工具）
                              ├─► lib/template.mjs ── 官方助手 CLI（setup/plan/prepare/preview/render）
                              │      └─ lib/zip.mjs（零依赖 ZIP，只取助手与说明）
                              └─► lib/settings.mjs（钥匙只存本机）
```

引擎宿主 M1/M2 用正在运行的阿杜；M3 再换成开源的 `@adudir/motion-studio`（MIT），那时彻底不需要它在跑。

## 测量工具（M4）

参考片的测量都走这一条命令，输出 JSON，全部支持 `--roi`：

```cmd
node tools\measure.mjs probe  <video>                 :: 画布/帧率/时长/音轨
node tools\measure.mjs cuts   <video>                 :: 多档 scene + 逐帧差分，给判读
node tools\measure.mjs events <video> --roi x,y,w,h    :: 区域内逐帧变化
node tools\measure.mjs sharp  <video> --at 2,5,8       :: 清晰带位置
node tools\measure.mjs ink    <video> --at 5 --roi ... :: 字号/行距（墨迹包围盒）
node tools\measure.mjs diff   <video> --a 5 --b 5.1    :: 差异图
node tools\measure.mjs frames <video> --at 2,5 --roi ..:: 抽帧
node tools\measure.mjs compare <源> <成片> --at 2,5,8  :: 并排比对
```

`cuts` 会给出三种判读：`scene-cuts`（离散硬切）、`sparse-hard-cuts`（稀疏尖峰）、
**`every-frame-change`**（每帧都在换，scene 检测会完全失灵——踩过这个坑）。

规程：[docs/M4-reference-to-template.md](docs/M4-reference-to-template.md)
实测记录：[docs/measurements/text-wall-portrait.md](docs/measurements/text-wall-portrait.md)

## 目录

```
studio/
  server.mjs          HTTP 与路由
  start.cmd           启动脚本
  lib/                mcp-client / engine / providers / agent / settings / template / zip
  web/                界面（零构建）
  probe-mcp.mjs       验证 MCP 握手
  probe-zip.mjs       验证 ZIP 读取
  test-m2.mjs         端到端自检：node test-m2.mjs <id> <steps> [photo]
  .work/              工作副本与素材（可删）
```

## 路线图

| 阶段 | 内容 | 状态 |
|---|---|---|
| M1 | 骨架：可选助手 + 引擎接线 + 工程面板 | ✅ |
| M2 | 模板工坊：拖包 → 表单 → 预览 → 出片 | ✅ |
| M4 | 参考片 → `.motion` 模板 | ✅ 测量工具链 + 「参考片」页签 + 一键生成工程骨架 |
| M3 | 完整时间线/字幕，引擎换 MIT 版 | ✅ 时间线（剪辑/变换/关键帧/蒙版/调色曲线/LUT/特效/抠像/闪避/滑移滑动/五种转场/嵌套序列/联动分组）+ 字幕台（识别、模型管理、双语）+ 出片；下一阶段：代理与更多滤镜 |

M4 的作业规程是对照 OpenMotion 的 `openmotion-recreate` / `openmotion-video-to-template` /
`reference-video.md` / `rendering.md` 写的，核心是把「猜机制」换成「测机制」：先切点、再逐区域逐帧测量、
然后才选表示。两次复刻失败的原因都记在那份文档开头，别再犯。

## 性能基准（预览渲染）

无头 Chrome + CDP 量真实耗时，别用虚拟时间（会把 performance.now 归零）：

```powershell
$script = Get-Content tools/bench-script.js -Raw -Encoding UTF8
node tools/cdp.mjs "http://127.0.0.1:7717/?bench=1#timeline/p-bench/c0" $script
```

前提：工程 id 换成你想量的（页面要带 `?bench=1` 才会挂 `window.__aiJian` 探针）。

2026-12-04 实测（960×540 画布，单片段，单位 ms/帧）：

| 项目 | 耗时 |
| --- | --- |
| 只画视频 | 2.3 |
| + 颗粒 | 2.9 |
| + 暗角 | 3.4 |
| + 像素化 | 2.7 |
| + 色调 | 4.4 |
| + 曲线 | 5.3 |
| + 抠像 | 6.7 |
| + LUT（优化后） | 6.3 |
| **拖拽快速预览** | **8.1** |
| **全质量（曲线+抠像+画中画）** | **17.1** |

结论与对策：
- LUT 原本 18.3ms（五比特量化查表后 6.3ms）
- 曲线 / 抠像 / LUT 合成一趟 `getImageData`（原来各取一次）
- 拖动和擦洗时 `state.fastPreview` 跳过逐像素处理，松手补一帧全质量

## 真交互测试

`test-interaction.mjs` 用 CDP 发**真实鼠标事件**（不是 DOM dispatch），验证拖拽/吸附/Alt 关闭吸附/框选/点空白清空：

```powershell
node test-interaction.mjs     # 需要服务在跑；没有服务会跳过
```

`tools/cdp.mjs` 现在支持两种模式：
- 传一段 JS 字符串 → 在页面里求值（性能基准用这个）
- 传一个 `.mjs` 文件 → 文件导出 `driver(session, helpers)`，可以发 Input 事件（交互测试用这个）
