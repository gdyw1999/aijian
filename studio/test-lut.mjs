// LUT：解析、校验、采样
import { parseCube, checkLut, sampleLut, listLuts } from './lib/lut.mjs';
import { buildExportArgs } from './lib/export.mjs';
import { normalizeProject } from './lib/project.mjs';
import { applyOps } from './lib/editor.mjs';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const W = 'E:\\ai剪辑\\studio\\.work';
mkdirSync(W, { recursive: true });

// 造一个 2×2×2 的 .cube：把三通道交换（R→B）
const IDENTITY2 = `TITLE "测试交换"
LUT_3D_SIZE 2
0 0 0
1 0 0
0 1 0
1 1 0
0 0 1
1 0 1
0 1 1
1 1 1
`;
const SWAP2 = `TITLE "交换 RB"
LUT_3D_SIZE 2
0 0 0
0 0 1
0 1 0
0 1 1
1 0 0
1 0 1
1 1 0
1 1 1
`;
const LUT_PATH = `${W}\\swap.cube`;
writeFileSync(LUT_PATH, SWAP2, 'utf8');
const BAD = `${W}\\bad.cube`;
writeFileSync(BAD, 'LUT_3D_SIZE 2\n0 0 0\n', 'utf8');

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

console.log('=== 解析 ===');
{
  const id = parseCube(IDENTITY2);
  check('恒等 2 级解析成功', id.ok === true, id.error);
  check('大小是 2', id.size === 2);
  check('数据长度对', id.data.length === 24, String(id.data.length));
  check('读到标题', id.title === '测试交换', id.title);

  const swap = parseCube(SWAP2);
  check('交换表解析成功', swap.ok === true);
  const [r1, g1, b1] = sampleLut(swap, 1, 0, 0);
  check('红色采样 → 蓝', Math.abs(r1 - 0) < 0.01 && Math.abs(b1 - 1) < 0.01, `${r1},${g1},${b1}`);
  const [r0, g0, b0] = sampleLut(id, 0.5, 0.5, 0.5);
  check('恒等表中点不变', Math.abs(r0 - 0.5) < 0.01 && Math.abs(g0 - 0.5) < 0.01, `${r0},${g0},${b0}`);
}

console.log('=== 错误处理 ===');
{
  check('空文本报错', parseCube('').ok === false);
  check('缺 size 报错', parseCube('0 0 0\n1 1 1\n').ok === false);
  check('行数不对报错', parseCube('LUT_3D_SIZE 2\n0 0 0\n').ok === false);
  const oneD = parseCube('LUT_1D_SIZE 4\n0 0 0\n1 1 1\n');
  check('1D LUT 明确拒绝', oneD.ok === false && oneD.error.includes('1D'));
  check('文件不存在', checkLut(`${W}\\nope.cube`).ok === false);
  check('扩展名不对', checkLut(`${W}\\x.txt`).ok === false);
  check('坏文件能报错', checkLut(BAD).ok === false);
  const good = checkLut(LUT_PATH);
  check('好文件通过校验', good.ok === true && good.size === 2, JSON.stringify(good).slice(0, 120));
}

console.log('=== 空目录 ===');
{
  check('不存在目录返回空数组', listLuts(`${W}\\nope`).length === 0);
  check('没给目录返回空数组', listLuts('').length === 0);
}

console.log('=== 归一化与出片 ===');
{
  const p = normalizeProject({
    schema: 'adu-timeline/1', id: 'p-lut', name: 'LUT', width: 640, height: 360, fps: 30, duration: 2, markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [] },
      { id: 't-v1', kind: 'video', name: 'V', clips: [{ id: 'v', kind: 'video', src: 'a.mp4', start: 0, duration: 2, grade: { lut: LUT_PATH } }] },
      { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
    ],
  });
  check('归一化保留 LUT 路径', p.tracks[1].clips[0].grade?.lut === LUT_PATH, JSON.stringify(p.tracks[1].clips[0].grade));

  const args = buildExportArgs(p, 'x.mp4', W, new Set(), new Map()).args;
  const g = args[args.indexOf('-filter_complex') + 1];
  check('出片链里有 lut3d', g.includes('lut3d=file='), g.split(';').find((x) => x.includes('lut3d'))?.slice(0, 120));
  check('盘符被转义', g.includes('E\\:/ai'), '');

  const missing = normalizeProject({
    schema: 'adu-timeline/1', id: 'p-lut2', name: 'x', width: 640, height: 360, fps: 30, duration: 1, markers: [],
    tracks: [{ id: 't-v1', kind: 'video', name: 'v', clips: [{ id: 'v', kind: 'video', src: 'a.mp4', start: 0, duration: 1, grade: { lut: 'E:\\没有.cube' } }] }],
  });
  const g2 = buildExportArgs(missing, 'x.mp4', W, new Set(), new Map()).args;
  const graph2 = g2[g2.indexOf('-filter_complex') + 1];
  check('文件不存在时不加 lut3d（不炸）', !graph2.includes('lut3d='));
}

console.log('=== 操作 set_lut ===');
{
  const p = normalizeProject({
    schema: 'adu-timeline/1', id: 'p-lut3', name: 'x', width: 640, height: 360, fps: 30, duration: 1, markers: [],
    tracks: [{ id: 't-v1', kind: 'video', name: 'v', clips: [{ id: 'v', kind: 'video', src: 'a.mp4', start: 0, duration: 1 }] }],
  });
  const r = await applyOps(p, [{ name: 'set_lut', params: { clipId: 'v', path: LUT_PATH } }]);
  check('设置成功', r.results[0].ok !== false, JSON.stringify(r.results[0]));
  check('写进了 grade.lut', r.project.tracks[0].clips[0].grade?.lut === LUT_PATH);

  const cleared = await applyOps(r.project, [{ name: 'set_lut', params: { clipId: 'v', path: '' } }]);
  check('清空后没有 lut', !cleared.project.tracks[0].clips[0].grade?.lut);

  const badPath = await applyOps(p, [{ name: 'set_lut', params: { clipId: 'v', path: `${W}\\nope.cube` } }]);
  check('坏路径被拒绝', badPath.results[0].ok === false, JSON.stringify(badPath.results[0]).slice(0, 120));
}

console.log(`\nLUT 测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
