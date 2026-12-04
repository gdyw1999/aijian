// 代理：路径稳定、大小门槛、真生成一次、命中缓存
import { makeProxy, proxyPathFor, proxyReady, shouldProxy } from './lib/proxy.mjs';
import { makeClipProxy } from './lib/editor.mjs';
import { normalizeProject } from './lib/project.mjs';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const W = 'E:\\ai剪辑\\studio\\.work';
const BIG = `${W}\\big1080.mp4`;
const SMALL = `${W}\\small360.mp4`;

mkdirSync(W, { recursive: true });
if (!existsSync(BIG)) {
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:d=3:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', BIG]);
}
if (!existsSync(SMALL)) {
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=3:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', SMALL]);
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

console.log('=== 路径与门槛 ===');
{
  const a = proxyPathFor(BIG);
  const b = proxyPathFor(BIG);
  check('同一素材路径稳定', a === b);
  check('不同高度不同路径', proxyPathFor(BIG, 540) !== a);
  check('路径是 mp4', a.endsWith('.mp4'));

  check('1080p 不做代理（门槛之上才做）', shouldProxy({ width: 1920, height: 1080 }) === false);
  check('4K 该做代理', shouldProxy({ width: 3840, height: 2160 }) === true);
  check('720p 不做', shouldProxy({ width: 1280, height: 720 }) === false);
  check('没有尺寸不做', shouldProxy({}) === false);
}

console.log('=== 真生成 ===');
{
  // 先清掉上次留下的缓存，保证"第一次"是真的第一次
  const fresh = proxyPathFor(BIG, 480);
  if (existsSync(fresh)) rmSync(fresh, { force: true });

  const r = await makeProxy(BIG, { height: 480 });
  check('生成成功', r.ok === true, r.error);
  check('文件存在', r.ok && existsSync(r.path));
  check('第一次不是缓存', r.cached === false);
  const size = r.ok ? statSync(r.path).size : 0;
  check('文件非空', size > 5000, `${Math.round(size / 1024)} KB`);

  // 尺寸验证
  const probe = spawnSync('E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffprobe.exe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', r.path],
    { encoding: 'utf8', windowsHide: true });
  check('高度是 480', probe.stdout.trim() === '854,480', probe.stdout.trim());
  check('proxyReady 现在为真', proxyReady(BIG, 480) === true);

  const again = await makeProxy(BIG, { height: 480 });
  check('第二次命中缓存', again.ok === true && again.cached === true);
}

console.log('=== 工程级：只给大素材做 ===');
{
  const project = normalizeProject({
    schema: 'adu-timeline/1', id: 'p-proxy', name: '代理测试', width: 1920, height: 1080, fps: 30, duration: 6, markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [] },
      { id: 't-v1', kind: 'video', name: '视频 1', clips: [
        { id: 'big', kind: 'video', src: BIG, start: 0, in: 0, duration: 3 },
        { id: 'small', kind: 'video', src: SMALL, start: 3, in: 0, duration: 3 },
      ] },
      { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
    ],
  });

  const r = await makeClipProxy(project);
  check('批量成功', r.ok === true, r.reason);
  const big = project.tracks[1].clips.find((c) => c.id === 'big');
  const small = project.tracks[1].clips.find((c) => c.id === 'small');
  check('1080p 片段没被强做代理', !small.proxy, small.proxy);
  console.log('     ', r.message);

  const forced = await makeClipProxy(project, 'small');
  check('指定片段可强制做', forced.ok === true, forced.reason);
  check('强制后有了代理', Boolean(project.tracks[1].clips.find((c) => c.id === 'small').proxy));

  check('代理不影响原片路径', big.src === BIG);
}

console.log(`\n代理测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
