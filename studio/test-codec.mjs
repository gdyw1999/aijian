// 硬件编码：检测、参数、真出片对比
import { detectEncoders, encoderArgs, pickEncoderArgs, probeEncoder } from './lib/codec.mjs';
import { buildExportArgs, runExport, FFMPEG } from './lib/export.mjs';
import { normalizeProject } from './lib/project.mjs';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const W = 'E:\\ai剪辑\\studio\\.work';
const SRC = `${W}\\codec-src.mp4`;
mkdirSync(W, { recursive: true });
if (!existsSync(SRC)) {
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=3:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', SRC]);
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const project = () => normalizeProject({
  schema: 'adu-timeline/1', id: 'p-codec', name: '编码测试', width: 1280, height: 720, fps: 30, duration: 3, markers: [],
  tracks: [
    { id: 't-text', kind: 'text', name: '字幕', clips: [{ id: 's', kind: 'text', text: '编码', start: 0, duration: 3 }] },
    { id: 't-v1', kind: 'video', name: '视频 1', clips: [{ id: 'v', kind: 'video', src: SRC, start: 0, duration: 3 }] },
    { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
  ],
});

console.log('=== 检测 ===');
const info = detectEncoders();
{
  check('返回结构完整', typeof info.nvenc === 'boolean' && typeof info.usable === 'boolean', JSON.stringify(info));
  check('usable 和 name 一致', info.usable === Boolean(info.name), JSON.stringify(info));
  console.log('     本机:', JSON.stringify(info));

  const auto = pickEncoderArgs('auto');
  const cpu = pickEncoderArgs('cpu');
  check('cpu 一定用 libx264', cpu.name === 'libx264' && cpu.hw === false);
  check('auto 与检测结果一致', info.usable ? auto.hw === true : auto.name === 'libx264', JSON.stringify(auto));

  check('CPU 参数完整', encoderArgs('').join(' ').includes('-c:v libx264'));
  check('NVENC 参数完整', encoderArgs('h264_nvenc').join(' ').includes('-c:v h264_nvenc'));
  check('未知编码器退回 CPU', encoderArgs('nope').join(' ').includes('libx264'));

  // 缓存在生效（第二次调用很快）
  const t0 = Date.now();
  detectEncoders();
  check('缓存命中（<20ms）', Date.now() - t0 < 20, `${Date.now() - t0}ms`);
  if (info.nvenc) check('探测函数对 NVENC 返回 true', probeEncoder('h264_nvenc') === true);
}

console.log('=== 滤镜链里的编码参数 ===');
{
  const a1 = buildExportArgs(project(), `${W}\\o1.mp4`, W, new Set(), new Map(), { codec: 'cpu' }).args;
  check('cpu 模式包含 libx264', a1.join(' ').includes('-c:v libx264'), '');
  const a2 = buildExportArgs(project(), `${W}\\o2.mp4`, W, new Set(), new Map(), { codec: 'auto' }).args;
  const hasHw = /h264_nvenc|h264_qsv|h264_amf/.test(a2.join(' '));
  check('auto 模式按可用性选', info.usable ? hasHw : a2.join(' ').includes('libx264'), '');
}

console.log('=== 真出片 ===');
{
  const out1 = `${W}\\codec-cpu.mp4`;
  const r1 = await runExport(project(), out1, () => {}, { codec: 'cpu' });
  check('CPU 出片成功', r1.ok === true, r1.error);
  check('CPU 成片非空', existsSync(out1) && statSync(out1).size > 20000, existsSync(out1) ? String(statSync(out1).size) : '无文件');

  if (info.usable) {
    const out2 = `${W}\\codec-hw.mp4`;
    const r2 = await runExport(project(), out2, () => {}, { codec: 'auto' });
    check('硬件出片成功', r2.ok === true, r2.error);
    check('硬件成片非空', existsSync(out2) && statSync(out2).size > 20000, existsSync(out2) ? String(statSync(out2).size) : '无文件');

    if (r1.ok && r2.ok) {
      const s1 = statSync(out1).size;
      const s2 = statSync(out2).size;
      const ratio = s2 / s1;
      check('两种编码体积同一量级（0.2–5 倍）', ratio > 0.2 && ratio < 5, `cpu ${s1} / hw ${s2} = ${ratio.toFixed(2)}`);
    }
  } else {
    console.log('  （本机没有可用硬件编码器，跳过硬件出片）');
  }
}

console.log(`\n编码测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
