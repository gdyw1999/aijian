// 帧预览：按时间点渲一帧，确认不是黑的、内容对得上
import { renderFrame } from './lib/preview.mjs';
import { buildExportArgs } from './lib/export.mjs';
import { normalizeProject } from './lib/project.mjs';
import { existsSync, statSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const W = 'E:\\ai剪辑\\studio\\.work';
const SRC = `${W}\\preview-src.mp4`;

mkdirSync(W, { recursive: true });
if (!existsSync(SRC)) {
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x2f6fb0:s=640x360:d=6:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', SRC]);
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const project = normalizeProject({
  schema: 'adu-timeline/1',
  id: 'p-preview',
  name: '预览测试',
  width: 1280,
  height: 720,
  fps: 30,
  duration: 6,
  markers: [],
  tracks: [
    { id: 't-text', kind: 'text', name: '字幕', clips: [{ id: 's', kind: 'text', text: '字幕在这一帧', start: 0.5, duration: 5, size: 54, y: 0.8 }] },
    { id: 't-v1', kind: 'video', name: '视频 1', clips: [{ id: 'v', kind: 'video', src: SRC, start: 0, in: 0, duration: 6 }] },
    { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
  ],
});

console.log('=== 滤镜链（单帧模式）===');
{
  const args = buildExportArgs(project, `${W}\\x.png`, W, new Set(), new Map(), { imageAt: 2.5 }).args;
  const g = args[args.indexOf('-filter_complex') + 1];
  check('图里带 trim', g.includes('trim=start=2.5'), g.slice(-120));
  check('重设时间戳', g.includes('setpts=PTS-STARTPTS[vout]'));
  check('音频接空汇', g.includes('[aud]anullsink'));
  check('输出只一帧', args.includes('-frames:v') && args[args.indexOf('-frames:v') + 1] === '1');
  check('没有输出 -ss', !args.includes('-ss'));
}

console.log('=== 真渲一帧 ===');
{
  const t0 = Date.now();
  const r = await renderFrame(project, 2.5);
  check('渲染成功', r.ok === true, r.error);
  check('文件存在', r.ok && existsSync(r.file));
  check('文件非空', r.ok && statSync(r.file).size > 3000, r.ok ? `${Math.round(statSync(r.file).size / 1024)} KB` : '');
  console.log(`     用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  // 亮度：素材是蓝色，字幕是白字，整帧不该是纯黑
  const probe = spawnSync(FFMPEG, ['-v', 'info', '-i', r.file, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true });
  const yavg = Number((probe.stderr.match(/YAVG=([\d.]+)/) ?? [])[1]);
  check('画面不是黑的（YAVG > 20）', yavg > 20, String(yavg));
}

console.log('=== 边界 ===');
{
  const neg = await renderFrame(project, -5);
  check('负时间被夹到 0', neg.ok === true && neg.t === 0, String(neg.t));
  const far = await renderFrame(project, 999);
  check('超出时长被夹到末尾', far.ok === true && far.t < project.duration, String(far.t));
}

console.log(`\n帧预览通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
