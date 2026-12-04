// 混音电平：量出来的峰值要对得上已知音量的素材
import { measureRange, measureProject, dbToLevel } from './lib/meters.mjs';
import { normalizeProject } from './lib/project.mjs';
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { FFMPEG } from './lib/export.mjs';

const W = 'E:\\ai剪辑\\studio\\.work';
const SINE6 = `${W}\\sine-6db.wav`;
const SINE0 = `${W}\\sine-0db.wav`;
const SILENT = `${W}\\silent.wav`;

mkdirSync(W, { recursive: true });
if (!existsSync(SINE6)) spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-af', 'volume=-6dB', SINE6]);
if (!existsSync(SINE0)) spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', SINE0]);
if (!existsSync(SILENT)) spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '2', SILENT]);

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;

console.log('=== 单段测量 ===');
{
  const full = await measureRange(SINE0);
  const minus6 = await measureRange(SINE6);
  check('两种素材都量到了', full.ok && minus6.ok, `${full.error ?? ''} ${minus6.error ?? ''}`);
  check('-6dB 素材比基准低 6dB', near(full.peakDb - minus6.peakDb, 6, 0.5), `${full.peakDb} vs ${minus6.peakDb}`);
  check('均值也差 6dB', near(full.meanDb - minus6.meanDb, 6, 0.5), `${full.meanDb} vs ${minus6.meanDb}`);

  const silent = await measureRange(SILENT);
  check('静音不报错', silent.ok === true, silent.error);
  check('静音峰值很低', !silent.ok || silent.peakDb < -60, `${silent.peakDb} dB`);

  check('文件不存在返回错误', (await measureRange(`${W}\\nope.wav`)).ok === false);
  check('图片没有音轨返回错误', (await measureRange('E:\\ai剪辑\\studio\\web\\favicon.ico')).ok === false);
}

console.log('=== 工程级 ===');
{
  const project = normalizeProject({
    schema: 'adu-timeline/1', id: 'p-meter', name: '电平', width: 640, height: 360, fps: 30, duration: 4, markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [] },
      { id: 't-v1', kind: 'video', name: 'V', clips: [] },
      { id: 't-a1', kind: 'audio', name: '音乐', clips: [
        { id: 'm1', kind: 'audio', src: SINE6, start: 0, in: 0, duration: 2 },
        { id: 'm2', kind: 'audio', src: SINE0, start: 2, in: 0, duration: 2, volume: 0.5 },
        { id: 'm3', kind: 'audio', src: SINE6, start: 2, in: 0, duration: 2, muted: true },
      ] },
    ],
  });
  const r = await measureProject(project);
  const track = r.tracks.find((t) => t.id === 't-a1');
  check('量到一条音轨', r.tracks.length === 2, String(r.tracks.length));
  check('三个片段都有数据', track.clips.length === 3, String(track.clips.length));

  const m1 = track.clips.find((c) => c.id === 'm1');
  const m2 = track.clips.find((c) => c.id === 'm2');
  const m3 = track.clips.find((c) => c.id === 'm3');
  check('m1 和 m2 电平一致（一个源低 6dB、一个是音量 0.5）', near(m1.peakDb, m2.peakDb, 0.5), `${m1.peakDb} vs ${m2.peakDb}`);
  check('m1 比满幅源低 6dB', near((await measureRange(SINE0)).peakDb - m1.peakDb, 6, 0.5), String(m1.peakDb));
  check('m3 静音片段标记出来', m3.muted === true && m3.peakDb === -99, JSON.stringify(m3));
  check('音轨峰值取最大', near(track.peakDb, Math.max(m1.peakDb, m2.peakDb), 0.01), `${track.peakDb}`);
  check('总峰值存在', r.master.peakDb > -90, String(r.master.peakDb));
  check('空轨道不影响', r.tracks.find((t) => t.id === 't-v1')?.clips.length === 0);
}

console.log('=== 显示映射 ===');
{
  check('0dB → 满格', dbToLevel(0) === 1);
  check('-60dB → 0', dbToLevel(-60) === 0);
  check('-30dB → 一半', near(dbToLevel(-30), 0.5, 0.01), String(dbToLevel(-30)));
  check('比 -60 更低也是 0', dbToLevel(-99) === 0);
  check('异常输入不炸', dbToLevel(NaN) === 0);
}

console.log(`\n电平表通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
