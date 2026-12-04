import * as P from './paths.mjs';
// 参考片 → 工程骨架（确定性生成，不依赖模型）
// 产出一个能直接 render 的 adudir-motion 工程，助手只需要填动画部分。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

const DEFAULT_ROOT = P.PROJECT_ROOT;

function slugify(name) {
  return String(name).replace(/[^\w\u4e00-\u9fa5-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'reference';
}

function fpsNumber(raw, fallback = 30) {
  if (!raw) return fallback;
  const [n, d] = String(raw).split('/').map(Number);
  if (!d) return Number(n) || fallback;
  return Math.round((n / d) * 1000) / 1000;
}

export function scaffoldProject(video, analysis, { root = DEFAULT_ROOT, name, cues = [] } = {}) {
  const p = analysis?.probe ?? {};
  const cut = analysis?.cuts ?? {};
  const bands = analysis?.sharp ?? [];
  const stable = analysis?.bandStable;

  const base = slugify(name ?? basename(video, extname(video)));
  const hash = createHash('sha1').update(video).digest('hex').slice(0, 6);
  let dir = join(root, `${base}-${hash}`);
  if (existsSync(dir)) dir = join(root, `${base}-${hash}-${Date.now().toString(36)}`);

  mkdirSync(join(dir, 'pages'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });

  const width = p.width ?? 1920;
  const height = p.height ?? 1080;
  const fps = fpsNumber(p.fpsRaw ?? p.fps);
  const duration = Number((p.videoDuration ?? p.duration ?? 10).toFixed(3));

  // 主体：来源、量到的关键数，都写进注释，助手不用再问一遍
  const measured = [
    `画布 ${width}×${height} · ${fps}fps · ${duration}s · ${p.frames ?? '?'} 帧`,
    `切点判读 ${cut.verdict ?? '?'}（逐帧中位 ${cut.frameDiff?.medianMae ?? '?'} / p95 ${cut.frameDiff?.p95Mae ?? '?'}）`,
    bands.length && stable !== null && stable !== undefined && stable <= 0.05
      ? `清晰带 ${bands.map((b) => b.bandFraction?.map((v) => v.toFixed(3)).join('–')).join(' / ')}（稳定度 ${stable.toFixed(3)}）`
      : '清晰带：不适用',
  ];

  const manifest = {
    format: 'adudir-motion-project',
    specVersion: '2.0.0',
    packageProfile: 'adudir-motion-project/2',
    project: {
      id: `${hash}-0000-4000-8000-${String(Date.now()).slice(-12)}`,
      name: `${base} 复刻`,
      revision: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    runtime: { profile: 'adudir.composition/1', entry: 'composition.html', engine: 'adudir-motion-studio' },
  };

  const composition = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${width}, height=${height}">
<meta name="film-fps" content="${fps}">
<style>
  html, body { margin: 0; height: 100%; background: #000; }
</style>
</head>
<body>
<section>
  <iframe id="scene" src="pages/scene.html" size="${width}x${height}"
          style="left: 0; top: 0; width: ${width}px; height: ${height}px"></iframe>
</section>
</body>
</html>
`;

  const scene = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${width}, height=${height}">
<style>
  html, body {
    margin: 0;
    width: ${width}px;
    height: ${height}px;
    background: #08080a;
    overflow: hidden;
    font-family: "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif;
  }
  #stage { position: absolute; inset: 0; }
  #label {
    position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%);
    text-align: center; color: rgba(255,255,255,.82);
    font-size: 54px; font-weight: 600; letter-spacing: .08em;
  }
  #sub {
    position: absolute; left: 0; right: 0; top: 50%; margin-top: 58px;
    text-align: center; color: rgba(255,255,255,.42); font-size: 26px;
  }
  #time {
    position: absolute; left: 0; right: 0; bottom: 40px;
    text-align: center; color: rgba(255,255,255,.35);
    font-size: 28px; font-variant-numeric: tabular-nums;
  }
  #cap {
    position: absolute; left: 6%; right: 6%; bottom: 13%;
    text-align: center; color: #fff;
    font-size: ${Math.round(52 * (height / 1080))}px; font-weight: 600; line-height: 1.35;
    text-shadow: 0 2px 10px rgba(0,0,0,.85), 0 0 2px rgba(0,0,0,.9);
  }
</style>
</head>
<body>
<div id="stage"></div>
<div id="label">骨架 · 待填画面</div>
<div id="sub">${width}×${height} · ${fps}fps · ${duration}s</div>
<div id="cap"></div>
<div id="time"></div>

<script>
/*
 * 参考片测量结果（由 tools/measure.mjs 得出）：
${measured.map((m) => ' *   ' + m).join('\n')}
 *
 * 下一步：把 frame(t) 里换成真正的画面。
 * 规矩：
 *   1. 画面只依赖 t，同一个 t 永远画同一张
 *   2. 可改的量（文案、速度、颜色）提成参数，别写死
 *   3. 时间轴相关的常量（时长、帧率）保持与下方一致
 */

const DURATION = ${duration};
const FPS = ${fps};

// 从参考片语音识别出来的字幕（源时间，和参考片对齐）
const CUES = ${JSON.stringify(cues.map((c) => ({ s: Number(c.start.toFixed(3)), e: Number(c.end.toFixed(3)), t: c.text })), null, 2)};

const timeEl = document.getElementById('time');
const capEl = document.getElementById('cap');
const stage = document.getElementById('stage');

window.film = {
  duration: DURATION,
  frame(t) {
    // TODO: 在这里实现画面。当前只是占位，用来确认工程能渲染、时长与帧率对得上。
    const p = t / DURATION;
    stage.style.background =
      'radial-gradient(90% 70% at 50% ' + (35 + p * 30).toFixed(1) + '%, rgba(70,72,96,.55), #0b0b12 72%)';
    timeEl.textContent = t.toFixed(2) + 's / ' + DURATION.toFixed(2) + 's';

    // 字幕跟着 t 走（确定性：同一个 t 永远显示同一句）
    let line = '';
    for (let i = 0; i < CUES.length; i += 1) {
      if (t >= CUES[i].s && t < CUES[i].e) { line = CUES[i].t; break; }
    }
    if (capEl.textContent !== line) capEl.textContent = line;
  },
};
</script>
</body>
</html>
`;

  const notes = `# ${base} · 复刻工程
由「参考片」页签生成。骨架是确定性的：规格来自测量，画面部分留空。

## 量到的

${measured.map((m) => '- ' + m).join('\n')}
- 源文件：\`${video}\`
${cues.length ? `- 字幕：${cues.length} 条（本地识别，已写进 pages/scene.html 的 CUES，另存 assets/captions.srt）` : '- 字幕：未识别'}

${cues.length ? `## 识别到的台词\n\n${cues.map((c) => `- ${c.start.toFixed(2)}–${c.end.toFixed(2)}s  ${c.text}`).join('\n')}\n` : ''}

## 怎么往下做

1. 看 \`pages/scene.html\` 里的注释，把 \`frame(t)\` 换成真正的画面
2. 需要素材就放 \`assets/\`，页面里用相对路径引用
3. 出片：在工程目录跑 \`adu-motion render\`
4. 回到剪辑台对照：参考片页签的「compare」给同一时间点的并排图

## 规程

\`docs/M4-reference-to-template.md\` —— P0 采集 / P1 分段 / P2 区域化测量 / P3 选表示 / P4 变量化 / P5 有边界的保真循环 / P6 交付。
`;

  writeFileSync(join(dir, 'motion.json'), JSON.stringify(manifest, null, 2), 'utf8');
  writeFileSync(join(dir, 'composition.html'), composition, 'utf8');
  writeFileSync(join(dir, 'pages', 'scene.html'), scene, 'utf8');
  writeFileSync(join(dir, 'ANALYSIS.md'), notes, 'utf8');

  // 字幕：既写进页面（渲染就带字幕），也单独存一份 SRT 方便改
  const files = ['motion.json', 'composition.html', 'pages/scene.html', 'ANALYSIS.md'];
  if (cues.length) {
    writeFileSync(join(dir, 'assets', 'captions.srt'), toSrt(cues), 'utf8');
    writeFileSync(join(dir, 'assets', 'captions.json'), JSON.stringify(cues, null, 2), 'utf8');
    files.push('assets/captions.srt', 'assets/captions.json');
  }

  return {
    dir,
    files,
    spec: { width, height, fps, duration },
    measured,
    captions: cues.length,
  };
}

/** cues → SRT 文本 */
function toSrt(cues) {
  const p2 = (n) => String(n).padStart(2, '0');
  const ts = (t) => {
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = Math.floor(t % 60);
    const ms = Math.round((t - Math.floor(t)) * 1000);
    return `${p2(h)}:${p2(m)}:${p2(s)},${String(ms).padStart(3, '0')}`;
  };
  return `${cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n')}\n`;
}
