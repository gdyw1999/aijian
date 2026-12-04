// 速度曲线：模型、滤镜链、真出片（用亮度当时间码验证）
import { normalizeProject } from './lib/project.mjs';
import { buildExportArgs, runExport, FFMPEG } from './lib/export.mjs';
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const W = 'E:\\ai剪辑\\studio\\.work';
const SRC = `${W}\\lum.mp4`;
mkdirSync(W, { recursive: true });
if (!existsSync(SRC)) {
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=320x180:d=8:r=30',
    '-vf', "geq=lum='255*T/8':cb=128:cr=128", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', SRC]);
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const project = (extra = {}) => normalizeProject({
  schema: 'adu-timeline/1', id: 'p-ramp', name: '速度曲线', width: 320, height: 180, fps: 30, duration: 4, markers: [],
  tracks: [
    { id: 't-text', kind: 'text', name: '字幕', clips: [] },
    { id: 't-v1', kind: 'video', name: '视频 1', clips: [{ id: 'v', kind: 'video', src: SRC, start: 0, duration: 4, ...extra }] },
    { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
  ],
});
const graph = (p) => {
  const args = buildExportArgs(p, 'x.mp4', W, new Set(), new Map()).args;
  return args[args.indexOf('-filter_complex') + 1];
};
/** 读某一帧的平均亮度（255*源时间/8） */
function luma(file, ss) {
  const r = spawnSync(FFMPEG, ['-v', 'info', '-ss', String(ss), '-i', file, '-frames:v', '1',
    '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /YAVG=([\d.]+)/.exec(`${r.stderr}${r.stdout}`);
  return m ? Number(m[1]) : NaN;
}
const expectLuma = (t, T, from, to) => {
  const p = Math.max(0, Math.min(1, t / T));
  const off = T * (from * p + (to - from) * p * p / 2);
  return 255 * off / 8;
};

console.log('=== 归一化 ===');
{
  const r = project({ speedRamp: { from: 0.5, to: 2 } }).tracks[1].clips[0].speedRamp;
  check('保留曲线', r && r.from === 0.5 && r.to === 2, JSON.stringify(r));
  const same = project({ speedRamp: { from: 1, to: 1 } }).tracks[1].clips[0].speedRamp;
  check('起止一样就不算曲线', !same);
  const clamped = project({ speedRamp: { from: 0.01, to: 99 } }).tracks[1].clips[0].speedRamp;
  check('倍速被夹到 0.25–4', clamped.from === 0.25 && clamped.to === 4, JSON.stringify(clamped));
}

console.log('=== 滤镜链 ===');
{
  const g = graph(project({ speedRamp: { from: 0.5, to: 2 } }));
  check('切了 6 段', (g.match(/split=6/g) ?? []).length === 1, String((g.match(/split=6/g) ?? []).length));
  check('有 concat', /concat=n=6:v=1:a=0/.test(g), '');
  check('每段都 trim+setpts', (g.match(/trim=start=[\d.]+:duration=[\d.]+,setpts=\(PTS-STARTPTS\)\*/g) ?? []).length === 6,
    String((g.match(/trim=start=[\d.]+:duration=[\d.]+,setpts=\(PTS-STARTPTS\)\*/g) ?? []).length));
  const normal = graph(project({ speed: 1 }));
  check('普通片段不分段', !normal.includes('split=6'));
}

console.log('=== 真出片：速度确实按曲线走 ===');
{
  const out = `${W}\\ramp-out.mp4`;
  const r = await runExport(project({ speedRamp: { from: 0.5, to: 2 } }), out, () => {});
  check('出片成功', r.ok === true, r.error);

  const samples = [0.5, 2.0, 3.5];
  for (const t of samples) {
    const got = luma(out, t);
    const want = expectLuma(t, 4, 0.5, 2);
    check(`${t}s 时源时间对得上（${Math.round(want)} vs ${Math.round(got)}）`, Math.abs(got - want) < 12, `want ${want.toFixed(1)} got ${got}`);
  }
}

console.log('=== 对照：匀速 1 倍 ===');
{
  const out = `${W}\\ramp-const.mp4`;
  const r = await runExport(project({ speed: 1 }), out, () => {});
  check('出片成功', r.ok === true, r.error);
  const got = luma(out, 2.0);
  const want = 255 * 2 / 8;
  check('匀速 2 秒时源时间是 2 秒', Math.abs(got - want) < 8, `want ${want} got ${got}`);
}

console.log(`\n速度曲线通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);

