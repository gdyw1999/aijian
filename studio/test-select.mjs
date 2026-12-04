// 框选：几何计算
import { clipsInRect, rectFromPoints, rectsIntersect } from './web/select.js';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};
const R = (x, y, w, h) => ({ x, y, w, h });

console.log('=== 相交判断 ===');
{
  check('完全重叠', rectsIntersect(R(0, 0, 10, 10), R(2, 2, 4, 4)) === true);
  check('分开', rectsIntersect(R(0, 0, 10, 10), R(20, 20, 5, 5)) === false);
  check('边贴边不算相交', rectsIntersect(R(0, 0, 10, 10), R(10, 0, 5, 5)) === false);
  check('只碰到一点不算', rectsIntersect(R(0, 0, 10, 10), R(10, 10, 5, 5)) === false);
  check('横向重叠纵向不重叠', rectsIntersect(R(0, 0, 100, 10), R(50, 20, 10, 10)) === false);
  check('零宽不算', rectsIntersect(R(0, 0, 0, 10), R(0, 0, 10, 10)) === false);
  check('大框套小框', rectsIntersect(R(0, 0, 100, 100), R(40, 40, 5, 5)) === true);
}

console.log('=== 两点成矩形 ===');
{
  const a = rectFromPoints(10, 20, 4, 60);
  check('反向拖也正确', a.x === 4 && a.y === 20 && a.w === 6 && a.h === 40, JSON.stringify(a));
  const b = rectFromPoints(0, 0, 0, 0);
  check('原地按下是零矩形', b.w === 0 && b.h === 0);
}

console.log('=== 挑片段 ===');
{
  const boxes = [
    { trackId: 'v1', clipId: 'a', x: 0, y: 0, w: 100, h: 40 },
    { trackId: 'v1', clipId: 'b', x: 100, y: 0, w: 100, h: 40 },
    { trackId: 'v2', clipId: 'c', x: 0, y: 40, w: 100, h: 40 },
  ];
  const hit = clipsInRect(boxes, R(50, 10, 80, 20));
  check('选中跨界的两个', hit.length === 2 && hit.map((h) => h.clipId).sort().join() === 'a,b', JSON.stringify(hit));

  const trackScoped = clipsInRect(boxes, R(10, 45, 30, 10));
  check('只选到下一行的片段', trackScoped.length === 1 && trackScoped[0].clipId === 'c');

  check('零矩形选不到', clipsInRect(boxes, R(0, 0, 0, 0)).length === 0);
  check('空列表安全', clipsInRect([], R(0, 0, 10, 10)).length === 0);
  check('没矩形安全', clipsInRect(boxes, null).length === 0);
}

console.log(`\n框选测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
