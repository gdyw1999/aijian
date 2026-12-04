// 字幕映射 + 自动字幕（真实 ASR 需要本地模型）
import { mapCuesToTimeline } from './lib/auto.mjs';
import { transcribe } from './lib/asr.mjs';
import { existsSync as fsExists } from 'node:fs';
const fs = { existsSync: fsExists };

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const SAMPLE = 'D:\\xwechat_files\\wxid_tkzg9ta0gxik22_b9ae\\msg\\video\\2026-12\\7e44745283c95afc2a6ed3b9016bec2c.mp4';

console.log('=== 字幕映射（纯逻辑）===');
{
  // 片段：时间线 0–3s 取源 0–3；4–7s 取源 10–13
  const clips = [
    { start: 0, duration: 3, in: 0 },
    { start: 3, duration: 3, in: 10 },
  ];
  const cues = [
    { start: 0.5, end: 2.0, text: '第一句' },
    { start: 2.5, end: 3.2, text: '跨切点' },
    { start: 8.0, end: 8.6, text: '完全在窗口外' },
    { start: 10.5, end: 12.0, text: '第二段里' },
  ];
  const mapped = mapCuesToTimeline(clips, cues);
  check('映射出条目', mapped.length >= 3, JSON.stringify(mapped));
  check('第一条落在 0.5s', Math.abs(mapped[0].start - 0.5) < 1e-6, String(mapped[0]?.start));
  check('完全在窗口外的被丢掉', !mapped.some((m) => m.text.includes('完全在窗口外')));
  check('跨切点的只保留一份', mapped.filter((m) => m.text.includes('跨切点')).length === 1, JSON.stringify(mapped));
  const second = mapped.find((m) => m.text.includes('第二段里'));
  check('第二段偏移正确（10.5→3.5）', second && Math.abs(second.start - 3.5) < 1e-6, JSON.stringify(second));
}

console.log('=== 一句跨两个片段只出现一次 ===');
{
  const clips = [
    { start: 0, duration: 2, in: 0 },
    { start: 2, duration: 2, in: 2 },
  ];
  const cues = [{ start: 1.5, end: 3.5, text: '跨两段的一句' }];
  const mapped = mapCuesToTimeline(clips, cues);
  check('只出现一次', mapped.length === 1, JSON.stringify(mapped));
  check('归给起点所在片段', Math.abs(mapped[0].start - 1.5) < 1e-6, String(mapped[0]?.start));
  check('时长截到片段末尾（0.5s）', Math.abs(mapped[0].duration - 0.5) < 1e-6, String(mapped[0]?.duration));
}

console.log('=== 空输入 ===');
{
  check('没字幕返回空', mapCuesToTimeline([{ start: 0, duration: 5, in: 0 }], []).length === 0);
  check('没片段返回空', mapCuesToTimeline([], [{ start: 0, end: 1, text: 'x' }]).length === 0);
  check('空白文字被跳过', mapCuesToTimeline([{ start: 0, duration: 5, in: 0 }], [{ start: 0, end: 2, text: '   ' }]).length === 0);
}

console.log('=== 真实识别（base 模型）===');
{
  // 用 SAPI 生成的已知语音（.work/speech.wav）；没有就跳过
  const wav = 'E:\\ai剪辑\\studio\\.work\\speech.wav';
  if (!fs.existsSync(wav)) {
    console.log('  （跳过：没有 .work/speech.wav，可以用 SAPI 生成一段已知语音）');
  } else {
    const r = await transcribe(wav, { model: 'base', language: 'zh' });
    check('识别成功', r.ok === true);
    check('能识别出字幕', r.cues.length > 0, JSON.stringify(r.cues?.slice(0, 2)));
    console.log('     文本:', r.cues.map((c) => c.text).join(' / ').slice(0, 120));
    const mapped = mapCuesToTimeline([{ start: 0, duration: 5, in: 0 }], r.cues);
    check('映射后仍有字幕', mapped.length > 0);
    check('映射后不越界', mapped.every((m) => m.start >= 0 && m.start + m.duration <= 5.05));
  }
}

console.log(`\n自动字幕通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
