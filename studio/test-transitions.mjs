// 转场与色调：滤镜链里该有的部件都在
import { buildExportArgs } from './lib/export.mjs';
import { normalizeProject } from './lib/project.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

function makeProject(transitionType, effects) {
  return normalizeProject({
    schema: 'adu-timeline/1', id: 'p-trans', name: '转场测试',
    width: 1280, height: 720, fps: 30, duration: 8, markers: [],
    tracks: [
      { id: 't-v1', kind: 'video', name: '视频 1', clips: [
        { id: 'a', kind: 'video', src: 'a.mp4', start: 0, in: 0, duration: 4, ...(effects ? { effects } : {}) },
        { id: 'b', kind: 'video', src: 'b.mp4', start: 4, in: 0, duration: 4, transitionIn: { type: transitionType, duration: 1 } },
      ] },
    ],
  });
}

const graph = (project) => {
  const args = buildExportArgs(project, 'x.mp4', 'E:\\ai剪辑\\studio\\.work', new Set(), new Map()).args;
  return args[args.indexOf('-filter_complex') + 1];
};

console.log('=== 七种转场 ===');
{
  check('溶解 → alpha 淡入', graph(makeProject('dissolve')).includes('fade=t=in'));
  check('淡入的 st 是片段起点（不是 0）', graph(makeProject('dissolve')).includes('fade=t=in:st=4:'), graph(makeProject('dissolve')).split(';').find((x) => x.includes('fade=t=in'))?.slice(0, 120));
  check('缩放 → 动态 scale', graph(makeProject('zoom')).includes('1+0.28*max(0,1-'));
  check('推拉 → x 位移', graph(makeProject('push')).includes('(1-max(0,(t-4)/1))*1280'));
  check('上推 → y 位移', graph(makeProject('slideup')).includes('(1-max(0,(t-4)/1))*720'));
  check('擦除 → geq alpha', graph(makeProject('wipe')).includes("geq=r='r(X,Y)'"));
  const iris = graph(makeProject('iris'));
  check('光圈 → 径向 alpha', iris.includes('hypot('), iris.split(';').find((x) => x.includes('hypot'))?.slice(0, 140));
  check('光圈以画面中心为圆心', iris.includes('X-640') && iris.includes('Y-360'), 'canvas 1280x720');
  check('闪白 → 白色浮层', graph(makeProject('flash')).includes('color=c=white'));
  check('闪黑 → 黑色浮层', graph(makeProject('dipblack')).includes('color=c=black'));
  check('闪黑的浮层有淡入淡出', graph(makeProject('dipblack')).includes('fade=t=in:st=0'));
}

console.log('=== 推拉四个方向 ===');
{
  const gPush = graph(makeProject('push'));
  const gLeft = graph(makeProject('pushleft'));
  const gUp = graph(makeProject('slideup'));
  const gDown = graph(makeProject('pushdown'));

  check('推拉→：从正方向进来', gPush.includes('*1280,0)'));
  check('推拉←：从负方向进来', gLeft.includes('-1280'), gLeft.split(';').find((x) => x.includes('overlay'))?.slice(0, 160));
  check('推拉← 和 推拉→ 不一样', gLeft !== gPush);
  check('上推：y 从正方向', gUp.includes('*720,0)'));
  check('下推：y 从负方向', gDown.includes('-720'), gDown.split(';').find((x) => x.includes('overlay'))?.slice(0, 160));
  check('下推 和 上推 不一样', gDown !== gUp);

  // 前一段要让位：方向相反
  check('推拉← 时前段向右让', /\+ if\(gt\(t,4\).*\*1280/.test(gLeft), gLeft.split(';').find((x) => x.includes('overlay'))?.slice(0, 200));
  check('下推 时前段向下让', gDown.split(';').some((x) => /\+ if\(gt\(t,4\).*\*720/.test(x)), '');
}

console.log('=== 归一化认可新方向 ===');
  check('iris 被保留', makeProject('iris').tracks[0].clips[1].transitionIn.type === 'iris');

{
  for (const type of ['pushleft', 'pushdown']) {
    const p = makeProject(type);
    check(`${type} 被保留`, p.tracks[0].clips[1].transitionIn.type === type, p.tracks[0].clips[1].transitionIn.type);
  }
}

console.log('=== 未知类型退回溶解 ===');
{
  const p = makeProject('乱七八糟');
  const clip = p.tracks[0].clips[1];
  check('归一化退回 dissolve', clip.transitionIn.type === 'dissolve', clip.transitionIn.type);
}

console.log('=== 四种色调 ===');
{
  check('黑白', graph(makeProject('dissolve', { tone: 'mono' })).includes('hue=s=0'));
  check('复古', graph(makeProject('dissolve', { tone: 'sepia' })).includes('colorchannelmixer='));
  check('冷调', graph(makeProject('dissolve', { tone: 'cool' })).includes('colorbalance=bs=0.10'));
  check('暖调', graph(makeProject('dissolve', { tone: 'warm' })).includes('colorbalance=rs=0.10'));
  check('未知色调被丢掉', normalizeProject(makeProject('dissolve', { tone: '彩虹' })).tracks[0].clips[0].effects?.tone === undefined);
}

console.log('=== 色调与其它特效共存 ===');
{
  const p = makeProject('dissolve', { tone: 'mono', vignette: 0.5, grain: 0.3, pixelate: 6 });
  const g = graph(p);
  check('四个都在', g.includes('hue=s=0') && g.includes('vignette=') && g.includes('noise=') && g.includes('flags=neighbor'));
  const eff = p.tracks[0].clips[0].effects;
  check('归一化都保留了', eff.tone === 'mono' && eff.vignette === 0.5 && eff.grain === 0.3 && eff.pixelate === 6, JSON.stringify(eff));
}

console.log(`\n转场/色调测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
