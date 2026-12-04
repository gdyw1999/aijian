// 关键帧缓动：linear vs smooth
import { normalizeProject } from './lib/project.mjs';
import { buildExportArgs } from './lib/export.mjs';
import { applyOps } from './lib/editor.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const mk = (easing) => normalizeProject({
  schema: 'adu-timeline/1', id: 'p-ease', name: '缓动', width: 640, height: 360, fps: 30, duration: 4, markers: [],
  tracks: [
    { id: 't-text', kind: 'text', name: '字幕', clips: [] },
    { id: 't-v1', kind: 'video', name: 'V', clips: [{
      id: 'v', kind: 'video', src: 'a.mp4', start: 0, duration: 4, easing,
      keys: [{ t: 0, scale: 1, x: 0, y: 0, opacity: 1 }, { t: 2, scale: 2, x: 0.2, y: 0, opacity: 1 }],
    }] },
    { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
  ],
});

const graph = (p) => {
  const args = buildExportArgs(p, 'x.mp4', 'E:\\ai剪辑\\studio\\.work', new Set(), new Map()).args;
  return args[args.indexOf('-filter_complex') + 1];
};

console.log('=== 归一化 ===');
{
  check('smooth 被保留', mk('smooth').tracks[1].clips[0].easing === 'smooth');
  check('linear 当没设', mk('linear').tracks[1].clips[0].easing === undefined);
  check('乱写被丢掉', mk('bouncy').tracks[1].clips[0].easing === undefined);
  check('没关键帧也能设', mk('smooth').tracks[1].clips[0].easing === 'smooth');
}

console.log('=== 滤镜链 ===');
{
  const lin = graph(mk('linear'));
  const smo = graph(mk('smooth'));
  check('线性没有 smoothstep', !lin.includes('3-2*'));
  check('柔和有 smoothstep', smo.includes('3-2*'), smo.split(';').find((x) => x.includes('scale=w='))?.slice(0, 160));
  check('两种表达式不同', lin !== smo);
  check('x 方向也走缓动', smo.split(';').filter((x) => x.includes('overlay=x=')).every((s) => s.includes('3-2*')), '');
}

console.log('=== 操作 ===');
{
  const p = mk('linear');
  const { project } = await applyOps(p, [{ name: 'set_easing', params: { clipId: 'v', easing: 'smooth' } }]);
  check('设成柔和', project.tracks[1].clips[0].easing === 'smooth');
  const back = await applyOps(project, [{ name: 'set_easing', params: { clipId: 'v', easing: 'linear' } }]);
  check('切回线性会删字段', back.project.tracks[1].clips[0].easing === undefined);
  const viaSetClip = await applyOps(mk('linear'), [{ name: 'set_clip', params: { clipId: 'v', patch: { easing: 'smooth' } } }]);
  check('set_clip 也能改', viaSetClip.project.tracks[1].clips[0].easing === 'smooth');
}

console.log(`\n缓动测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
