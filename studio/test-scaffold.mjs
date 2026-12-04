// 参考片 → 工程骨架（含字幕）的测试
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { scaffoldProject } from './lib/scaffold.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const ROOT = 'E:\\ai剪辑\\studio\\.work\\scaffold-test';
const analysis = {
  probe: { width: 1280, height: 720, fpsRaw: '30/1', duration: 9, frames: 270 },
  cuts: {},
  sharp: [],
};
const cues = [
  { start: 0, end: 3.2, text: '大家好,这是一段测试语音。' },
  { start: 3.2, end: 7.38, text: '今天我们来讲讲大海为什么是蓝色的。' },
];

if (existsSync(ROOT)) rmSync(ROOT, { recursive: true, force: true });

console.log('=== 带字幕生成 ===');
{
  const r = scaffoldProject('E:\\demo\\ref.mp4', analysis, { root: ROOT, name: '带字幕', cues });
  check('返回字幕条数', r.captions === 2, String(r.captions));
  check('写了 SRT', existsSync(`${r.dir}\\assets\\captions.srt`));
  check('写了 JSON', existsSync(`${r.dir}\\assets\\captions.json`));
  check('文件清单包含 srt', r.files.includes('assets/captions.srt'));

  const srt = readFileSync(`${r.dir}\\assets\\captions.srt`, 'utf8');
  check('SRT 时间格式正确', /00:00:00,000 --> 00:00:03,200/.test(srt), srt.split('\n').slice(0, 3).join(' / '));
  check('SRT 带两条', (srt.match(/-->/g) ?? []).length === 2);

  const scene = readFileSync(`${r.dir}\\pages\\scene.html`, 'utf8');
  check('页面里嵌了 CUES', scene.includes('大家好,这是一段测试语音。'));
  check('页面有字幕层', scene.includes('id="cap"'));
  check('frame 里查表', scene.includes('CUES[i].s') || scene.includes('CUES[i]'));

  const notes = readFileSync(`${r.dir}\\ANALYSIS.md`, 'utf8');
  check('ANALYSIS 里写了台词', notes.includes('今天我们来讲讲大海为什么是蓝色的。'));
  check('ANALYSIS 写了字幕条数', notes.includes('2 条'));
}

console.log('=== 不带字幕生成 ===');
{
  const r = scaffoldProject('E:\\demo\\ref2.mp4', analysis, { root: ROOT, name: '无字幕' });
  check('captions 为 0', r.captions === 0);
  check('不写 SRT', !existsSync(`${r.dir}\\assets\\captions.srt`));
  const scene = readFileSync(`${r.dir}\\pages\\scene.html`, 'utf8');
  check('页面仍能渲染（CUES 为空数组）', scene.includes('const CUES = []'));
  const notes = readFileSync(`${r.dir}\\ANALYSIS.md`, 'utf8');
  check('ANALYSIS 标注未识别', notes.includes('字幕：未识别'));
}

rmSync(ROOT, { recursive: true, force: true });
console.log(`\n骨架测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
