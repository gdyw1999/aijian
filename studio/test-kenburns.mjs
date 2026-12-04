// 图片推拉（Ken Burns）：模型、滤镜链、真出片
import { normalizeProject } from './lib/project.mjs';
import { buildExportArgs } from './lib/export.mjs';
import { setKenBurns } from './lib/editor.mjs';
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const W = 'E:\\ai剪辑\\studio\\.work';
const IMG = `${W}\\border.png`;

mkdirSync(W, { recursive: true });
// 白底 + 粗黑边框的图：推拉放大后，四角边框会被裁掉
if (!existsSync(IMG)) {
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=640x360:d=1',
    '-vf', 'drawbox=x=0:y=0:w=640:h=360:color=black:t=40', '-frames:v', '1', IMG]);
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const makeProject = (extra = {}) => normalizeProject({
  schema: 'adu-timeline/1', id: 'p-kb', name: '推拉测试',
  width: 640, height: 360, fps: 30, duration: 4, markers: [],
  tracks: [
    { id: 't-text', kind: 'text', name: '字幕', clips: [] },
    { id: 't-v1', kind: 'video', name: '视频', clips: [
      { id: 'img', kind: 'image', src: IMG, start: 0, duration: 4, ...extra },
    ] },
    { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
  ],
});

console.log('=== 归一化 ===');
{
  const p = makeProject({ kenBurns: { from: 1, to: 1.3 } });
  check('图片保留推拉', p.tracks[1].clips[0].kenBurns?.to === 1.3, JSON.stringify(p.tracks[1].clips[0].kenBurns));
  const flat = makeProject({ kenBurns: { from: 1, to: 1 } });
  check('起止一样就当没设', !flat.tracks[1].clips[0].kenBurns);
  const video = normalizeProject({
    schema: 'adu-timeline/1', id: 'p-kb2', name: 'x', width: 640, height: 360, fps: 30, duration: 4, markers: [],
    tracks: [{ id: 't-v1', kind: 'video', name: 'v', clips: [
      { id: 'v', kind: 'video', src: 'a.mp4', start: 0, duration: 4, kenBurns: { from: 1, to: 1.3 } },
    ] }],
  });
  check('视频不吃推拉', !video.tracks[0].clips[0].kenBurns);
  const clamped = makeProject({ kenBurns: { from: 0.1, to: 9 } });
  check('倍数被夹到范围内', clamped.tracks[1].clips[0].kenBurns.from === 0.5 && clamped.tracks[1].clips[0].kenBurns.to === 3, JSON.stringify(clamped.tracks[1].clips[0].kenBurns));
}


console.log('=== 摇移（pan）===');
{
  const p = makeProject({ kenBurns: { from: 1.2, to: 1.2, panX: 0.12 } });
  check('纯摇移也保留（不需要缩放变化）', p.tracks[1].clips[0].kenBurns?.panX === 0.12, JSON.stringify(p.tracks[1].clips[0].kenBurns));

  const args = buildExportArgs(p, 'x.mp4', W, new Set(), new Map()).args;
  const g = args[args.indexOf('-filter_complex') + 1];
  const overlay = g.split(';').find((x) => x.includes('overlay='));
  check('出片表达式里有摇移项', /\(0\)\+0\.12\*min/.test(overlay), overlay?.slice(0, 180));

  const zero = makeProject({ kenBurns: { from: 1.2, to: 1.2 } });
  check('缩放和摇移都没有就丢掉', !zero.tracks[1].clips[0].kenBurns);
}

console.log('=== 滤镜链 ===');
{
  const p = makeProject({ kenBurns: { from: 1, to: 1.3 } });
  const args = buildExportArgs(p, 'x.mp4', W, new Set(), new Map()).args;
  const g = args[args.indexOf('-filter_complex') + 1];
  check('缩放表达式带上推拉', /\(1\+0\*min|\(1\+\(1\.3-1\)\*min/.test(g) || g.includes('+ (1.3 - 1)') || g.includes('+(1.3-1)*min'), g.split(';').find((x) => x.includes('scale=w='))?.slice(0, 200));
  check('用了片段内进度', g.includes('/4)'));
}

console.log('=== 操作 ===');
{
  const p = makeProject();
  const r = setKenBurns(p, 'img', { from: 1, to: 1.25 });
  check('设置成功', r.ok === true, r.reason);
  check('写进了片段', p.tracks[1].clips[0].kenBurns.to === 1.25);
  const bad = setKenBurns(p, 'img', { from: 1, to: 1.25 });
  check('重复设置也 ok', bad.ok === true);
  const videoClip = normalizeProject({
    schema: 'adu-timeline/1', id: 'x', name: 'x', width: 640, height: 360, fps: 30, duration: 2, markers: [],
    tracks: [{ id: 't-v1', kind: 'video', name: 'v', clips: [{ id: 'v', kind: 'video', src: 'a.mp4', start: 0, duration: 2 }] }],
  });
  check('视频拒绝', setKenBurns(videoClip, 'v', { from: 1, to: 1.2 }).ok === false);
}

console.log(`\n推拉测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
