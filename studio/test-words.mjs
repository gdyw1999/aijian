// 逐词字幕：拆句、平移、边界
import { expandToWords, joinWords } from './lib/words.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const cue = (start, end, words) => ({ start, end, text: words.map((w) => w[2]).join(''), words: words.map(([s, e, t]) => ({ start: s, end: e, word: t })) });

console.log('=== 基本拆分 ===');
{
  const cues = [cue(0, 2, [[0, 0.5, '你好'], [0.6, 1.2, '世界'], [1.4, 2.0, '再见']])];
  const words = expandToWords(cues);
  check('拆成 3 个词', words.length === 3, String(words.length));
  check('文字对', words.map((w) => w.text).join('|') === '你好|世界|再见', words.map((w) => w.text).join('|'));
  check('每个词有标记', words.every((w) => w.word === true));
  check('首词起点 0', words[0].start === 0);
  check('时间递增', words.every((w, i) => i === 0 || w.start >= words[i - 1].start));
  check('没有重叠', words.every((w, i) => i === 0 || w.start >= words[i - 1].end - 0.001), JSON.stringify(words.map((w) => [w.start, w.end])));
  check('joinWords 能拼回去', joinWords(words) === '你好世界再见', joinWords(words));
}

console.log('=== 平移 ===');
{
  const cues = [cue(0, 1, [[0, 0.4, '甲'], [0.5, 0.9, '乙']])];
  const shifted = expandToWords(cues, { offset: 10 });
  check('整体加 10 秒', shifted[0].start === 10 && shifted[0].end === 10.4, JSON.stringify(shifted[0]));
  check('第二个也平移', shifted[1].start === 10.5, String(shifted[1].start));
}

console.log('=== 边界处理 ===');
{
  const tiny = expandToWords([cue(0, 1, [[0, 0.01, '快'], [0.05, 0.09, '速']])]);
  check('极短词拉长到最短时长', tiny.every((w) => w.end - w.start >= 0.15), JSON.stringify(tiny.map((w) => w.end - w.start)));

  const gap = expandToWords([cue(0, 5, [[0, 0.4, '前'], [4, 4.4, '后']])]);
  check('长停顿不挂在前一个词上', gap[0].end <= 0.8, `${gap[0].start}-${gap[0].end}`);

  check('没有 words 的句跳过', expandToWords([{ start: 0, end: 1, text: '没有词' }]).length === 0);
  check('空数组安全', expandToWords([]).length === 0);
  check('null 安全', expandToWords(null).length === 0);
  check('空词被过滤', expandToWords([cue(0, 1, [[0, 0.3, ''], [0.4, 0.8, '有']])]).length === 1);
  check('乱序会自动排序', (() => {
    const w = expandToWords([{ words: [{ start: 1, end: 1.4, word: '后' }, { start: 0, end: 0.4, word: '前' }] }]);
    return w[0].text === '前';
  })());
}

console.log('=== 跨句合并排序 ===');
{
  const words = expandToWords([cue(2, 3, [[2, 2.5, '二']]), cue(0, 1, [[0, 0.5, '一']])]);
  check('按时间排序', words[0].text === '一' && words[1].text === '二', words.map((w) => w.text).join('|'));
}

console.log(`\n逐词字幕通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
