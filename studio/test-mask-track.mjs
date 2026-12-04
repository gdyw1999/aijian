// 蒙版位置跟踪：模型插值 + 出片（遮罩跟着动）
import { normalizeProject } from './lib/project.mjs';
import { runExport, FFMPEG } from './lib/export.mjs';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const W = 'E:\\ai剪辑\\studio\\.work';
const RED = `${W}\\track-red.mp4`;
mkdirSync(W, { recursive: true });
if (!existsSync(RED)) spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=640x360:d=2:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', RED]);

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const project = (mask) => normalizeProject({
  schema: 'adu-timeline/1', id: 'p-track', name: '跟踪', width: 640, height: 360, fps: 30, duration: 2, markers: [],
  tracks: [
    { id: 't-text', kind: 'text', name: '字幕', clips: [] },
    { id: 't-v1', kind: 'video', name: '视频 1', clips: [{ id: 'v', kind: 'video', src: RED, start: 0, duration: 2, mask }] },
    { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
  ],
});

console.log('=== 归一化 ===');
{
  const m = project({
    type: 'circle', x: 0.5, y: 0.5, w: 0.5, feather: 0.2,
    track: [{ t: 1.8, x: 0.7, y: 0.5 }, { t: 0.2, x: 0.3, y: 0.5 }],
  }).tracks[1].clips[0].mask;
  check('跟随点保留并排序', m.track.length === 2 && m.track[0].t === 0.2, JSON.stringify(m.track));
  check('坐标夹在范围内', m.track.every((k) => k.x >= -0.5 && k.x <= 1.5));
  const one = project({ type: 'circle', track: [{ t: 0, x: 0.2, y: 0.2 }] }).tracks[1].clips[0].mask;
  check('只有一个点不算跟踪', !one.track);
}

console.log('=== 真出片：遮罩跟着移动 ===');
{
  const p = project({
    type: 'circle', x: 0.3, y: 0.5, w: 0.5, feather: 0.15,
    track: [{ t: 0, x: 0.3, y: 0.5 }, { t: 2, x: 0.7, y: 0.5 }],
  });
  const out = `${W}\\track-out.mp4`;
  const r = await runExport(p, out, () => {});
  check('出片成功', r.ok === true, r.error);
  const exportsDir = 'E:\\\\ai剪辑\\\\exports';
  let animFound = false;
  try {
    for (const d of readdirSync(exportsDir)) {
      try {
        if (readdirSync(`${exportsDir}\\\\${d}`).some((f) => f.startsWith('mask-anim-') && f.endsWith('.mp4'))) animFound = true;
      } catch { /* 不是目录 */ }
    }
  } catch { /* 目录不在 */ }
  check('生成了动画遮罩视频', animFound);

  const px = (x, y, ss) => {
    const raw = `${W}\\track.raw`;
    spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', String(ss), '-i', out, '-frames:v', '1',
      '-vf', `crop=2:2:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
    const b = readFileSync(raw);
    return [b[0], b[1], b[2]];
  };
  const isRed = (c) => c[0] > 150 && c[2] < 80;
  const isBlack = (c) => c[0] < 60 && c[1] < 60 && c[2] < 60;

  const earlyCenter = px(218, 180, 0.15);
  const earlyRight = px(520, 180, 0.15);
  const lateCenter = px(422, 180, 1.85);
  const lateLeft = px(150, 180, 1.85);

  check('开头圆的中心在左边（可见）', isRed(earlyCenter), earlyCenter.join(','));
  check('开头右边是黑的', isBlack(earlyRight), earlyRight.join(','));
  check('结尾圆的中心已经移到右边', isRed(lateCenter), lateCenter.join(','));
  check('结尾左边变黑了', isBlack(lateLeft), lateLeft.join(','));
}

console.log('=== 对照：没有跟踪点还是静态遮罩 ===');
{
  const p = project({ type: 'circle', x: 0.5, y: 0.5, w: 0.5, feather: 0.15 });
  const out = `${W}\\track-static.mp4`;
  const r = await runExport(p, out, () => {});
  check('出片成功', r.ok === true, r.error);
  const left = (() => {
    const raw = `${W}\\track2.raw`;
    spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', '1.8', '-i', out, '-frames:v', '1',
      '-vf', 'crop=2:2:100:180', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
    const b = readFileSync(raw);
    return [b[0], b[1], b[2]];
  })();
  check('静态遮罩边缘仍是黑的', left[0] < 60, left.join(','));
}

console.log(`\n蒙版跟踪通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);

