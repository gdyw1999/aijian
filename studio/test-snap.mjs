// 吸附：纯函数（浏览器和 Node 共用同一份）
import { collectSnapTargets, pickSnap, resolveSnap, snapToGrid } from './web/snap.js';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

console.log('=== 贴剪辑点 ===');
{
  const r = pickSnap(3.02, [0, 2, 3, 5], 0.1);
  check('最近的候选被选中', r.value === 3 && r.snapped === true, JSON.stringify(r));
  check('目标也回报了', r.target === 3);
  const far = pickSnap(4.5, [0, 2, 3, 5], 0.1);
  check('超出容差不吸', far.snapped === false && far.value === 4.5, JSON.stringify(far));
  const empty = pickSnap(1, [], 0.1);
  check('没有候选就原样返回', empty.snapped === false && empty.value === 1);
  const mid = pickSnap(2.5, [2, 3], 1);
  check('两个都够近时取更近的（等距取先到的）', mid.value === 2 || mid.value === 3, String(mid.value));
  check('NaN 候选被跳过', pickSnap(1, [NaN, 1.05], 0.1).value === 1.05);
}

console.log('=== 网格 ===');
{
  const g = snapToGrid(2.03, 0.5, 0.1);
  check('贴到 2.0', g.value === 2 && g.snapped === true, JSON.stringify(g));
  check('半秒网格正确', snapToGrid(0.52, 0.5, 0.1).value === 0.5);
  check('秒网格正确', snapToGrid(6.1, 1, 0.2).value === 6);
  check('没有网格就不吸', snapToGrid(2.03, 0, 0.1).snapped === false);
}

console.log('=== 优先级：剪辑点 > 网格 ===');
{
  const r = resolveSnap({ value: 2.01, candidates: [2], tolerance: 0.1, gridStep: 1 });
  check('优先贴剪辑点', r.value === 2 && r.kind === 'edge', JSON.stringify(r));
  const r2 = resolveSnap({ value: 5.03, candidates: [2, 8], tolerance: 0.1, gridStep: 0.5 });
  check('附近没剪辑点时贴网格', r2.value === 5 && r2.kind === 'grid', JSON.stringify(r2));
  const r3 = resolveSnap({ value: 5.4, candidates: [2, 8], tolerance: 0.1, gridStep: 0 });
  check('都没有就原样', r3.snapped === false && r3.value === 5.4);
}

console.log('=== 候选点收集 ===');
{
  const project = {
    markers: [{ t: 7.5 }, { t: 'x' }],
    tracks: [
      { clips: [{ id: 'a', start: 1, duration: 2 }, { id: 'b', start: 4, duration: 2 }] },
      { clips: [{ id: 'c', start: 10, duration: 1 }] },
    ],
  };
  const t = collectSnapTargets(project, { playhead: 3.3 });
  check('包含 0 和播放头', t.includes(0) && t.includes(3.3));
  check('包含标记', t.includes(7.5));
  check('包含片段两端', t.includes(1) && t.includes(3) && t.includes(6) && t.includes(10) && t.includes(11));
  check('坏标记被跳过', !t.includes(NaN));

  const ignored = collectSnapTargets(project, { ignoreClipId: 'a' });
  check('可以排除自己', !ignored.includes(1) && !ignored.includes(3) && ignored.includes(4));

  check('空工程也安全', collectSnapTargets(null).length === 2, String(collectSnapTargets(null).length));
}

console.log(`\n吸附测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
