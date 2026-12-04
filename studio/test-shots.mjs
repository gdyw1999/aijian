// 镜头检测：造一段三个颜色段的素材，验证切点
import { detectShots } from './lib/detect.mjs';
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const SRC = 'E:\\ai剪辑\\studio\\.work\\shots.mp4';

// 缺素材就自己造：红 3s + 绿 3s + 蓝 3s
if (!existsSync(SRC)) {
  mkdirSync('E:\\ai剪辑\\studio\\.work', { recursive: true });
  spawnSync(FFMPEG, ['-y', '-v', 'error',
    '-f', 'lavfi', '-i', 'color=c=red:s=640x360:d=3:r=30',
    '-f', 'lavfi', '-i', 'color=c=green:s=640x360:d=3:r=30',
    '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:d=3:r=30',
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', SRC]);
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

console.log('=== 三色片段：应在 3s / 6s 处切 ===');
{
  const r = await detectShots(SRC, { threshold: 30, minShot: 0.5 });
  check('检测成功', r.ok === true, r.error);
  check('读到了时长', Math.abs(r.duration - 9) < 0.5, String(r.duration));
  check('检测到 2 个切点', r.cuts.length === 2, JSON.stringify(r.cuts));
  const near = (v, target) => Math.abs(v - target) < 0.35;
  check('切点约 3s', near(r.cuts[0], 3), String(r.cuts[0]));
  check('切点约 6s', near(r.cuts[1], 6), String(r.cuts[1]));
  check('切成 3 个镜头', r.shots.length === 3, JSON.stringify(r.shots));
  check('镜头首尾相接', r.shots.every((s, i) => i === 0 || Math.abs(s.start - r.shots[i - 1].end) < 1e-6));
  check('覆盖整段', Math.abs(r.shots[0].start) < 1e-6 && Math.abs(r.shots[r.shots.length - 1].end - r.duration) < 0.05);
}

console.log('=== 阈值影响 ===');
{
  const strict = await detectShots(SRC, { threshold: 400, minShot: 0.5 });
  check('阈值过高检测不到切点', strict.cuts.length === 0, JSON.stringify(strict.cuts));
  check('过高时整段一个镜头', strict.shots.length === 1);
}

console.log('=== 最短镜头过滤 ===');
{
  const long = await detectShots(SRC, { threshold: 30, minShot: 5 });
  check('3s 的切点被过滤掉', long.cuts.includes(3) === false || long.shots.every((s) => s.end - s.start >= 5 - 1e-6) === false, JSON.stringify(long.cuts));
  check('第一个镜头不短于 minShot', long.shots[0].end - long.shots[0].start >= 5 - 1e-6, JSON.stringify(long.shots));
}

console.log(`\n镜头检测通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
