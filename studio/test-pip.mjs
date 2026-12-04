// 画中画：模型、滤镜链、真出片（采样像素判定）
import { normalizeProject } from './lib/project.mjs';
import { buildExportArgs } from './lib/export.mjs';
import { applyOps } from './lib/editor.mjs';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { FFMPEG } from './lib/export.mjs';

const W = 'E:\\ai剪辑\\studio\\.work';
const RED = `${W}\\pip-red.mp4`;
const BLUE = `${W}\\pip-blue.mp4`;
mkdirSync(W, { recursive: true });
if (!existsSync(RED)) spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=640x360:d=3:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', RED]);
if (!existsSync(BLUE)) spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:d=3:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', BLUE]);

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const project = (frame) => normalizeProject({
  schema: 'adu-timeline/1', id: 'p-pip', name: '画中画', width: 640, height: 360, fps: 30, duration: 3, markers: [],
  tracks: [
    { id: 't-text', kind: 'text', name: '字幕', clips: [] },
    { id: 't-v2', kind: 'video', name: '视频 2', clips: [{ id: 'pip', kind: 'video', src: RED, start: 0, duration: 3, ...(frame ? { frame } : {}) }] },
    { id: 't-v1', kind: 'video', name: '视频 1', clips: [{ id: 'bg', kind: 'video', src: BLUE, start: 0, duration: 3 }] },
    { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
  ],
});

const graph = (p) => {
  const args = buildExportArgs(p, 'x.mp4', W, new Set(), new Map()).args;
  return args[args.indexOf('-filter_complex') + 1];
};

console.log('=== 归一化 ===');
{
  const f = project({ width: 0.4, height: 0.4, x: 0.05, y: 0.06 }).tracks[1].clips[0].frame;
  check('保留框', f && Math.abs(f.width - 0.4) < 1e-6, JSON.stringify(f));
  check('越界被夹住', project({ width: 5, height: 0.01, x: -9, y: 9 }).tracks[1].clips[0].frame.width === 1);
  check('满屏就丢掉', !project({ width: 1, height: 1, x: 0, y: 0 }).tracks[1].clips[0].frame);
  const text = normalizeProject({
    schema: 'adu-timeline/1', id: 'x', name: 'x', width: 640, height: 360, fps: 30, duration: 1, markers: [],
    tracks: [{ id: 't-text', kind: 'text', name: '字幕', clips: [{ id: 's', kind: 'text', text: 'hi', start: 0, duration: 1, frame: { width: 0.3, height: 0.3 } }] }],
  });
  check('字幕不带着框', !text.tracks[0].clips[0].frame);
}

console.log('=== 滤镜链 ===');
{
  const g = graph(project({ width: 0.4, height: 0.4, x: 0.05, y: 0.06 }));
  check('缩到 256×144', g.includes('scale=256:144:force_original_aspect_ratio=increase'), '');
  check('裁到框大小', g.includes('crop=256:144:'));
  check('overlay 用绝对坐标', /overlay=x='32':y='22'/.test(g), g.split(';').find((x) => x.includes('overlay='))?.slice(0, 90));

  const full = graph(project(null));
  check('没框时仍是全屏居中', full.includes("overlay=x='(main_w-overlay_w)/2'"));
}

console.log('=== 操作 ===');
{
  const p = project(null);
  const r = await applyOps(p, [{ name: 'set_frame', params: { clipId: 'pip', width: 0.5, height: 0.5, x: 0.5, y: 0.5 } }]);
  check('设置成功', r.results[0].ok !== false, JSON.stringify(r.results[0]));
  check('写进片段', r.project.tracks[1].clips[0].frame.width === 0.5);
  const off = await applyOps(r.project, [{ name: 'set_frame', params: { clipId: 'pip', width: 0, height: 0 } }]);
  check('能取消', !off.project.tracks[1].clips[0].frame);
  const bad = await applyOps(project(null), [{ name: 'set_frame', params: { clipId: 'bg', width: 0.3, height: 0.3 } }]);
  check('背景轨也能设框', bad.project.tracks[2].clips[0].frame.width === 0.3);
}

console.log('=== 真出片（像素判定）===');
{
  const p = project({ width: 0.4, height: 0.4, x: 0.05, y: 0.06 });
  const out = `${W}\\pip-out.mp4`;
  const { runExport } = await import('./lib/export.mjs');
  const r = await runExport(p, out, () => {});
  check('出片成功', r.ok === true, r.error);

  const p1 = `${W}\\pip-a.raw`; const p2 = `${W}\\pip-b.raw`; const p3 = `${W}\\pip-c.raw`;
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', '1', '-i', out, '-frames:v', '1', '-vf', 'crop=2:2:40:30', '-f', 'rawvideo', '-pix_fmt', 'rgb24', p1]);
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', '1', '-i', out, '-frames:v', '1', '-vf', 'crop=2:2:320:180', '-f', 'rawvideo', '-pix_fmt', 'rgb24', p2]);
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', '1', '-i', out, '-frames:v', '1', '-vf', 'crop=2:2:60:60', '-f', 'rawvideo', '-pix_fmt', 'rgb24', p3]);
  const b1 = readFileSync(p1); const b2 = readFileSync(p2); const b3 = readFileSync(p3);

  check('框内（40,30）是红', b1[0] > 180 && b1[2] < 60, `(${b1[0]},${b1[1]},${b1[2]})`);
  check('框外（中心）是蓝', b2[2] > 180 && b2[0] < 60, `(${b2[0]},${b2[1]},${b2[2]})`);
  check('框边缘内（60,60）仍是红', b3[0] > 180, `(${b3[0]},${b3[1]},${b3[2]})`);
}

console.log(`\n画中画测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
