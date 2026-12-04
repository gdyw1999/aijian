// 滑移/滑动的不变量测试
import { slip, slide, slipRange } from './web/ops.js';

let pass = 0;
let fail = 0;

function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
}

// 造一条轨道：三段首尾相接，源素材 30s
function makeTrack() {
  const a = { id: 'a', start: 0, in: 5, duration: 4, speed: 1, srcDuration: 30 };
  const b = { id: 'b', start: 4, in: 5, duration: 4, speed: 1, srcDuration: 30 };
  const c = { id: 'c', start: 8, in: 5, duration: 4, speed: 1, srcDuration: 30 };
  return { clips: [a, b, c] };
}

console.log('=== 滑移（只改内容）===');
{
  const t = makeTrack();
  const b = t.clips[1];
  const before = { start: b.start, duration: b.duration, in: b.in };
  const r = slip(b, 2, 30);
  check('返回 ok', r.ok === true);
  check('位置没动', b.start === before.start);
  check('时长没动', b.duration === before.duration);
  check('入点 +2', Math.abs(b.in - (before.in + 2)) < 1e-6, `in=${b.in}`);
}

console.log('=== 滑移到底会被夹住 ===');
{
  const t = makeTrack();
  const b = t.clips[1];
  const r = slip(b, -100, 30);
  check('被夹到 0', Math.abs(b.in) < 1e-6, `in=${b.in}`);
  check('delta = -in', Math.abs(r.delta + 5) < 1e-6, `delta=${r.delta}`);
}

console.log('=== 滑动右移 ===');
{
  const t = makeTrack();
  const [a, b, c] = t.clips;
  const span = c.start + c.duration;
  const r = slide(t, b, 1);
  check('返回 ok', r.ok === true);
  check('中段右移 1', Math.abs(b.start - 5) < 1e-6, `b.start=${b.start}`);
  check('前段延长 1', Math.abs(a.duration - 5) < 1e-6, `a.dur=${a.duration}`);
  check('前段尾 = 中段头', Math.abs(a.start + a.duration - b.start) < 1e-6);
  check('中段尾 = 后段头', Math.abs(b.start + b.duration - c.start) < 1e-6, `c.start=${c.start}`);
  check('总长不变', Math.abs(c.start + c.duration - span) < 1e-6);
  check('后段入点 +1', Math.abs(c.in - 6) < 1e-6, `c.in=${c.in}`);
}

console.log('=== 滑动左移 ===');
{
  const t = makeTrack();
  const [a, b, c] = t.clips;
  const r = slide(t, b, -1);
  check('返回 ok', r.ok === true);
  check('中段左移 1', Math.abs(b.start - 3) < 1e-6, `b.start=${b.start}`);
  check('前段缩短 1', Math.abs(a.duration - 3) < 1e-6);
  check('前段尾 = 中段头', Math.abs(a.start + a.duration - b.start) < 1e-6);
  check('中段尾 = 后段头', Math.abs(b.start + b.duration - c.start) < 1e-6);
  check('后段回借 1', Math.abs(c.in - 4) < 1e-6, `c.in=${c.in}`);
}

console.log('=== 边界：没有邻居就被拒绝 ===');
{
  const t = { clips: [{ id: 'x', start: 0, in: 0, duration: 3, speed: 1, srcDuration: 10 }] };
  const r = slide(t, t.clips[0], 0.5);
  check('单片段拒绝滑动', r.ok === false);
}

console.log('=== 边界：前段借不出素材 ===');
{
  const t = makeTrack();
  t.clips[0].srcDuration = 9;      // 前段 in=5 dur=4，只剩 0
  const r = slide(t, t.clips[1], 1);
  check('前段无素材时拒绝', r.ok === false, JSON.stringify(r));
}

console.log('=== slipRange 计算 ===');
{
  const clip = { in: 3, duration: 4, speed: 2, srcDuration: 20 };
  const r = slipRange(clip);
  check('min = -in', r.min === -3);
  check('max = 源长 - 需要 - in', Math.abs(r.max - (20 - 8 - 3)) < 1e-6, `max=${r.max}`);
}

console.log(`\n通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
