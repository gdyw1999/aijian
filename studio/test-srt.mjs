// SRT 往返测试（含双语）
import { parseSrt, buildSrt } from './web/srt.js';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const sample = `1
00:00:00,300 --> 00:00:03,000
大海为什么是蓝色的？
Why is the ocean blue?

2
00:00:03,600 --> 00:00:06,600
水吸收了长波的光
Water absorbs long wavelengths
`;

console.log('=== 解析双语 SRT ===');
{
  const cues = parseSrt(sample);
  check('条数 2', cues.length === 2, JSON.stringify(cues));
  check('起点 0.30', Math.abs(cues[0].start - 0.3) < 1e-6, String(cues[0]?.start));
  check('终点 3.00', Math.abs(cues[0].end - 3.0) < 1e-6);
  check('原文', cues[0].text === '大海为什么是蓝色的？', cues[0]?.text);
  check('译文', cues[0].text2 === 'Why is the ocean blue?', cues[0]?.text2);
  check('第二条译文', cues[1].text2 === 'Water absorbs long wavelengths');
}

console.log('=== 生成再解析（往返一致）===');
{
  const cues = parseSrt(sample);
  const rebuilt = buildSrt(cues);
  const again = parseSrt(rebuilt);
  check('往返条数', again.length === 2);
  check('往返原文', again[0].text === cues[0].text);
  check('往返译文', again[0].text2 === cues[0].text2);
  check('往返时间', Math.abs(again[1].start - cues[1].start) < 1e-6);
}

console.log('=== 单语 SRT 不产生空译文 ===');
{
  const mono = '1\n00:00:01,000 --> 00:00:02,500\n只有一行\n';
  const cues = parseSrt(mono);
  check('条数 1', cues.length === 1);
  check('译文为空', cues[0].text2 === '', JSON.stringify(cues[0]));
  check('生成后仍是一行', buildSrt(cues).split('\n').filter(Boolean).length === 3);
}

console.log('=== 容错 ===');
{
  check('空文本', parseSrt('').length === 0);
  check('乱文本', parseSrt('这不是字幕\n随便写的').length === 0);
  const noIndex = '00:00:02,000 --> 00:00:04,000\n无序号也能解析\n';
  check('无序号条目', parseSrt(noIndex).length === 1);
}

console.log(`\nSRT 通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
