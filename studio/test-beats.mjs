// 节拍检测：用 120 BPM 的合成节拍验证
import { decodePcm, detectBeats, estimateBpm, detectBeatsPrecise, audioStatus } from './lib/beats.mjs';
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const CLICK = 'E:\\ai剪辑\\studio\\.work\\click120.wav';

// 缺素材就造：每 0.5 秒一个衰减脉冲（= 120 BPM），共 8 秒
if (!existsSync(CLICK)) {
  mkdirSync('E:\\ai剪辑\\studio\\.work', { recursive: true });
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi',
    '-i', "aevalsrc=0.9*sin(2*PI*800*t)*exp(-45*mod(t\\,0.5)):d=8:s=44100",
    '-c:a', 'pcm_s16le', CLICK]);
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

console.log('=== 120 BPM 合成节拍 ===');
{
  const dec = await decodePcm(CLICK);
  check('解码成功', dec.ok === true, dec.error);
  check('有采样点', dec.ok && dec.samples.length > 1000, String(dec.ok ? dec.samples.length : 0));

  const r = detectBeats(dec.samples, dec.sampleRate, { minGap: 0.22, sensitivity: 1.6 });
  check('检测成功', r.ok === true, r.error);
  check('拍到 14–17 个点', r.beats.length >= 14 && r.beats.length <= 17, `${r.beats.length}`);

  const gaps = [];
  for (let i = 1; i < r.beats.length; i += 1) gaps.push(r.beats[i] - r.beats[i - 1]);
  const avgGap = gaps.reduce((n, v) => n + v, 0) / gaps.length;
  check('间隔约 0.5 秒', Math.abs(avgGap - 0.5) < 0.06, avgGap.toFixed(3));

  const bpm = estimateBpm(r.beats);
  check('BPM 约 120', bpm && Math.abs(bpm - 120) <= 6, String(bpm));
  console.log('     拍点:', r.beats.slice(0, 8).join(' / '), '…', '| BPM', bpm);
}

console.log('=== 无节拍素材（静音）===');
{
  const silent = new Float32Array(16000 * 3);
  const r = detectBeats(silent, 16000);
  check('静音检测不到拍点', r.ok === true && r.beats.length === 0, JSON.stringify(r.beats));
}

console.log('=== 边界 ===');
{
  const short = new Float32Array(64);
  const r = detectBeats(short, 16000);
  check('太短返回错误', r.ok === false);
  check('BPM 少于 4 拍返回 null', estimateBpm([0, 0.5]) === null);
}

console.log('=== librosa 精确分析（有 Python 环境时）===');
{
  const st = await audioStatus();
  if (!st.ok) {
    console.log(`  （跳过：${st.reason}）`);
  } else {
    console.log(`     环境：${st.engine} ${st.version}`);
    const r = await detectBeatsPrecise(CLICK);
    check('分析成功', r.ok === true, r.error);
    check('用上了 librosa', r.engine === 'librosa', String(r.engine));
    check('拍到 14–16 个点', r.beats.length >= 14 && r.beats.length <= 16, `${r.beats.length}`);
    check('BPM 在 110–125', r.tempo && r.tempo >= 110 && r.tempo <= 125, String(r.tempo));
    const gaps = [];
    for (let i = 1; i < r.beats.length; i += 1) gaps.push(r.beats[i] - r.beats[i - 1]);
    const avg = gaps.reduce((n, v) => n + v, 0) / gaps.length;
    check('间隔约 0.5 秒', Math.abs(avg - 0.5) < 0.03, avg.toFixed(3));
    console.log('     拍点:', r.beats.slice(0, 6).join(' / '), '… | tempo', r.tempo);
  }
}

console.log(`\n节拍检测通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
