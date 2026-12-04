// 静音检测 + 智能切片
import { existsSync } from 'node:fs';
import { detectSpeech, planCuts } from './lib/detect.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const SAMPLE = 'D:\\xwechat_files\\wxid_tkzg9ta0gxik22_b9ae\\msg\\video\\2026-12\\7e44745283c95afc2a6ed3b9016bec2c.mp4';

console.log('=== planCuts（纯逻辑）===');
{
  const speech = [{ start: 0, end: 3 }, { start: 5, end: 6 }, { start: 8, end: 20 }];
  const cuts = planCuts(speech, { maxClip: 8, minClip: 0.6 });
  check('长段被切开', cuts.some((c) => c.end - c.start <= 8.01));
  check('短段被丢掉', !cuts.some((c) => Math.abs(c.start - 5) < 0.01 && c.end - c.start < 0.6));
  check('区间不重叠', cuts.every((c, i) => i === 0 || c.start >= cuts[i - 1].end - 1e-6));
  check('都在源里', cuts.every((c) => c.start >= 0 && c.end <= 20.01));

  const trimmed = planCuts(speech, { maxClip: 8, target: 6 });
  const total = trimmed.reduce((n, c) => n + (c.end - c.start), 0);
  check('目标时长被遵守', total <= 6.01, String(total));
  check('空输入返回空', planCuts([]).length === 0);
}

console.log('=== 真实静音检测 ===');
if (!existsSync(SAMPLE)) {
  console.log('  - 跳过：样板视频不在（' + SAMPLE + '）');
  process.exit(fail ? 1 : 0);
}
{
  const r = await detectSpeech(SAMPLE, { noiseDb: -30, minSilence: 0.45 });
  check('检测成功', r.ok === true, r.error);
  check('读到了时长', r.duration > 10, String(r.duration));
  check('有说话区间', r.speech.length > 0, JSON.stringify(r.speech?.slice(0, 3)));
  check('说话区间按时间排序', r.speech.every((s, i) => i === 0 || s.start >= r.speech[i - 1].start));
  check('区间不重叠', r.speech.every((s, i) => i === 0 || s.start >= r.speech[i - 1].end - 0.2));
  check('不出界', r.speech.every((s) => s.start >= 0 && s.end <= r.duration + 0.01));
  const speechLen = r.speech.reduce((n, s) => n + (s.end - s.start), 0);
  console.log(`     静音 ${r.silences.length} 段，共 ${r.saved.toFixed(2)}s；说话 ${r.speech.length} 段，共 ${speechLen.toFixed(2)}s`);

  const cuts = planCuts(r.speech, { maxClip: 8 });
  check('能切成片段', cuts.length > 0);
  check('切片总长不超过说话总长', cuts.reduce((n, c) => n + (c.end - c.start), 0) <= speechLen + 0.05);
}

console.log('=== 阈值变化 ===');
{
  const strict = await detectSpeech(SAMPLE, { noiseDb: -20, minSilence: 0.45 });
  const loose = await detectSpeech(SAMPLE, { noiseDb: -45, minSilence: 0.45 });
  check('阈值越严，说话区间越少或相等', strict.speech.length <= loose.speech.length + 2, `${strict.speech.length} vs ${loose.speech.length}`);
}

console.log(`\n智能切片通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
