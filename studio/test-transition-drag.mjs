// 转场时长拖拽的计算
import { adjustTransition, maxPrevDuration, MIN_TRANS, transitionWidth } from './web/transitions.js';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const clip = (start, duration, extra = {}) => ({ id: 'b', kind: 'video', start, duration, in: 0, ...extra });
const prev = (start, duration, extra = {}) => ({ id: 'a', kind: 'video', start, duration, in: 0, ...extra });

console.log('=== 基础拉伸 ===');
{
  const p = prev(0, 3);
  const c = clip(2.8, 3);
  const r = adjustTransition({ duration: 0.2, delta: 0.3, clip: c, prev: p });
  check('拉长到 0.5', Math.abs(r.duration - 0.5) < 1e-6, JSON.stringify(r));
  check('前一段跟着延长到盖住转场', Math.abs(r.prevDuration - 3.3) < 0.01, String(r.prevDuration));
  const s = adjustTransition({ duration: 0.5, delta: -0.2, clip: c, prev: p });
  check('缩短到 0.3', Math.abs(s.duration - 0.3) < 1e-6, JSON.stringify(s));
  check('前一段也缩短', Math.abs(s.prevDuration - 3.1) < 0.01, String(s.prevDuration));
}

console.log('=== 下限 ===');
{
  const r = adjustTransition({ duration: 0.2, delta: -5, clip: clip(2.8, 3), prev: prev(0, 3) });
  check('最短不低于 0.1', r.duration === MIN_TRANS, String(r.duration));
  check('被夹住时标记 clamped', r.clamped === true);
}

console.log('=== 上限：前一段素材不够长 ===');
{
  // 前一段源只有 3.2 秒，已经用了 3 秒，最多还能拉 0.2
  const p = prev(0, 3, { srcDuration: 3.2 });
  const r = adjustTransition({ duration: 0.2, delta: 2, clip: clip(2.8, 3), prev: p });
  check('受前一段素材限制', Math.abs(r.max - 0.4) < 0.01, `max=${r.max}`);
  check('拉不到 2.2', r.duration < 0.5, String(r.duration));
  check('标记 clamped', r.clamped === true);
}

console.log('=== 上限：后一段自身长度 ===');
{
  const r = adjustTransition({ duration: 0.5, delta: 10, clip: clip(2.8, 0.5), prev: prev(0, 3) });
  check('不超过后一段的 90%', Math.abs(r.duration - 0.45) < 0.01, String(r.duration));
}

console.log('=== 图片前一段没有素材上限 ===');
{
  const p = prev(0, 3, { kind: 'image' });
  const r = adjustTransition({ duration: 0.3, delta: 1, clip: clip(2.8, 4), prev: p });
  check('图片可以随便拉', Math.abs(r.duration - 1.3) < 1e-6, JSON.stringify(r));
}

console.log('=== 宽度与上限工具 ===');
{
  check('宽度按缩放算', transitionWidth(0.5, 60) === 30);
  check('极窄时至少 6px', transitionWidth(0.01, 60) === 6);
  check('视频上限=源长-入点', maxPrevDuration({ kind: 'video', srcDuration: 5, in: 1 }) === 4);
  check('没源长就不限', maxPrevDuration({ kind: 'video' }) === Infinity);
  check('图片不限', maxPrevDuration({ kind: 'image' }) === Infinity);
}

console.log(`\n转场拖拽通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
