// 关键帧扩展：旋转 / 模糊 / 暗角强度
import { normalizeProject } from './lib/project.mjs';
import { buildExportArgs, runExport, FFMPEG } from './lib/export.mjs';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const W = 'E:\\ai剪辑\\studio\\.work';
const RED = `${W}\\k-red.mp4`;
const NOISE = `${W}\\k-noise.mp4`;
mkdirSync(W, { recursive: true });
if (!existsSync(RED)) spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=640x360:d=4:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', RED]);
if (!existsSync(NOISE)) {
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=640x360:d=4:r=30',
    '-vf', 'noise=alls=90:allf=t', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', NOISE]);
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const project = (src, keys) => normalizeProject({
  schema: 'adu-timeline/1', id: 'p-kx', name: '关键帧扩展', width: 640, height: 360, fps: 30, duration: 4, markers: [],
  tracks: [
    { id: 't-text', kind: 'text', name: '字幕', clips: [] },
    { id: 't-v1', kind: 'video', name: '视频 1', clips: [{ id: 'v', kind: 'video', src, start: 0, duration: 4, keys }] },
    { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
  ],
});
const graph = (p) => {
  const args = buildExportArgs(p, 'x.mp4', W, new Set(), new Map()).args;
  return args[args.indexOf('-filter_complex') + 1];
};

/** 用 signalstats 取一帧的平均亮度 / 亮度标准差 */
function stats(file, ss) {
  const r = spawnSync(FFMPEG, ['-v', 'info', '-ss', String(ss), '-i', file, '-frames:v', '1',
    '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-'], { encoding: 'utf8' });
  const r2 = spawnSync(FFMPEG, ['-v', 'info', '-ss', String(ss), '-i', file, '-frames:v', '1',
    '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YSTD', '-f', 'null', '-'], { encoding: 'utf8' });
  const y = /YAVG=([\d.]+)/.exec(`${r.stderr}${r.stdout}`);
  const s = /YSTD=([\d.]+)/.exec(`${r2.stderr}${r2.stdout}`);
  return { avg: y ? Number(y[1]) : NaN, std: s ? Number(s[1]) : NaN };
}

console.log('=== 归一化 ===');
{
  const keys = project(RED, [{ t: 0 }, { t: 2, rotate: 45, blur: 12, vignette: 0.8 }]).tracks[1].clips[0].keys;
  check('关键帧补齐了新属性', keys.every((k) => 'rotate' in k && 'blur' in k && 'vignette' in k), JSON.stringify(keys[0]));
  check('默认值与片段一致', keys[0].rotate === 0 && keys[0].blur === 0 && keys[0].vignette === 0);
  const clamped = project(RED, [{ t: 0, rotate: 999, blur: 999, vignette: 9 }]).tracks[1].clips[0].keys[0];
  check('越界被夹住', clamped.rotate === 360 && clamped.blur === 30 && clamped.vignette === 1, JSON.stringify(clamped));
  const fromStatic = normalizeProject({
    schema: 'adu-timeline/1', id: 'x', name: 'x', width: 640, height: 360, fps: 30, duration: 2, markers: [],
    tracks: [{ id: 't-v1', kind: 'video', name: 'v', clips: [{ id: 'v', kind: 'video', src: RED, start: 0, duration: 2, blur: 5, effects: { vignette: 0.4 }, keys: [{ t: 0 }] }] }],
  }).tracks[0].clips[0].keys[0];
  check('关键帧默认继承静态值', fromStatic.blur === 5 && fromStatic.vignette === 0.4, JSON.stringify(fromStatic));
}

console.log('=== 滤镜链 ===');
{
  const g = graph(project(RED, [{ t: 0, rotate: 0, blur: 0, vignette: 0 }, { t: 2, rotate: 45, blur: 12, vignette: 0.8 }, { t: 4, rotate: 0, blur: 0, vignette: 0 }]));
  check('旋转用表达式', g.includes('rotate=angle='), '');
  check('模糊按段切换', (g.match(/gblur=sigma=[\d.]+:enable=/g) ?? []).length >= 3, String((g.match(/gblur=sigma=[\d.]+:enable=/g) ?? []).length));
  check('暗角按段切换', (g.match(/vignette=[\d.]+:enable=/g) ?? []).length >= 2, String((g.match(/vignette=[\d.]+:enable=/g) ?? []).length));
  const staticOnly = graph(project(RED, []));
  check('没有关键帧时不加这些滤镜', !staticOnly.includes('rotate=angle=') && !staticOnly.includes('gblur=sigma=0'));
}

console.log('=== 真出片：旋转（画面转出去，黑角变多）===');
{
  const out = `${W}\\kx-rot.mp4`;
  const r = await runExport(project(RED, [{ t: 0, rotate: 0 }, { t: 2, rotate: 45 }, { t: 4, rotate: 0 }]), out, () => {});
  check('出片成功', r.ok === true, r.error);
  const early = stats(out, 0.1);
  const mid = stats(out, 2.0);
  check('开头几乎是满屏红', early.avg > 60, String(early.avg));
  check('转到 45° 后平均亮度明显下降（黑角）', mid.avg < early.avg * 0.92, `${early.avg} → ${mid.avg}`);
}

console.log('=== 真出片：暗角（角暗下去）===');
{
  const out = `${W}\\kx-vig.mp4`;
  const r = await runExport(project(RED, [{ t: 0, vignette: 0 }, { t: 2, vignette: 0.9 }, { t: 4, vignette: 0 }]), out, () => {});
  check('出片成功', r.ok === true, r.error);
  const early = stats(out, 0.1);
  const mid = stats(out, 2.0);
  check('开头较亮', early.avg > 55, String(early.avg));
  check('暗角最强时明显更暗', mid.avg < early.avg * 0.85, `${early.avg} → ${mid.avg}`);
}

console.log('=== 真出片：模糊（噪点被抹平）===');
{
  const out = `${W}\\kx-blur.mp4`;
  const r = await runExport(project(NOISE, [{ t: 0, blur: 0 }, { t: 2, blur: 14 }, { t: 4, blur: 0 }]), out, () => {});
  check('出片成功', r.ok === true, r.error);
  const sharpPng = `${W}\\kx-sharp.png`;
  const softPng = `${W}\\kx-soft.png`;
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', '0.1', '-i', out, '-frames:v', '1', sharpPng]);
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', '2.0', '-i', out, '-frames:v', '1', softPng]);
  const s1 = statSync(sharpPng).size;
  const s2 = statSync(softPng).size;
  check('开头噪点密集（图更大）', s1 > 20000, String(s1));
  check('模糊后细节变少（图更小）', s2 < s1 * 0.6, `${s1} → ${s2}`);
}

console.log(`\n关键帧扩展通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);

