// 画幅与填充：归一化 + 出片滤镜链
import { normalizeProject, withAspect } from './lib/project.mjs';
import { buildExportArgs } from './lib/export.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const base = (extra) => ({
  schema: 'adu-timeline/1',
  id: 'p-aspect',
  name: '画幅测试',
  width: 1280,
  height: 720,
  fps: 30,
  duration: 4,
  markers: [],
  tracks: [
    { id: 't-v1', kind: 'video', name: '视频', clips: [{ id: 'v', kind: 'video', src: 'x.mp4', start: 0, in: 0, duration: 4 }] },
  ],
  ...extra,
});

console.log('=== 归一化 ===');
{
  const v = normalizeProject(base({ aspect: '9:16' }));
  check('9:16 → 1080×1920', v.width === 1080 && v.height === 1920, `${v.width}×${v.height}`);
  const sq = normalizeProject(base({ aspect: '1:1' }));
  check('1:1 → 1080×1080', sq.width === 1080 && sq.height === 1080, `${sq.width}×${sq.height}`);
  const none = normalizeProject(base({}));
  check('不指定时保持原尺寸', none.width === 1280 && none.height === 720);
  const bad = normalizeProject(base({ aspect: '3:7' }));
  check('非法画幅被忽略', bad.width === 1280 && !bad.aspect, `${bad.width} aspect=${bad.aspect}`);
  check('默认留黑', normalizeProject(base({})).fit === 'contain');
  check('记住铺满', normalizeProject(base({ fit: 'cover' })).fit === 'cover');
}

console.log('=== 出片滤镜链 ===');
{
  const cover = normalizeProject(base({ aspect: '9:16', fit: 'cover' }));
  const a1 = buildExportArgs(cover, 'x.mp4', 'E:\\ai剪辑\\studio\\.work', new Set(), new Map()).args;
  const g1 = a1[a1.indexOf('-filter_complex') + 1];
  check('铺满用 increase', g1.includes('force_original_aspect_ratio=increase'));
  check('铺满要裁到画布', g1.includes('crop=1080:1920'), g1.split(';')[0]?.slice(0, 120));

  const contain = normalizeProject(base({ aspect: '9:16', fit: 'contain' }));
  const a2 = buildExportArgs(contain, 'x.mp4', 'E:\\ai剪辑\\studio\\.work', new Set(), new Map()).args;
  const g2 = a2[a2.indexOf('-filter_complex') + 1];
  check('留黑用 decrease', g2.includes('force_original_aspect_ratio=decrease'));
  check('留黑不裁剪', !g2.includes('crop=1080:1920'));
}

console.log('=== 多版本（withAspect 不改原件）===');
{
  const src = normalizeProject(base({}));
  const a = withAspect(src, '9:16', 'cover');
  const b = withAspect(src, '1:1');
  check('原件仍是 1280×720', src.width === 1280 && src.height === 720, `${src.width}×${src.height}`);
  check('竖屏副本 1080×1920', a.width === 1080 && a.height === 1920);
  check('方形副本 1080×1080', b.width === 1080 && b.height === 1080);
  check('填充各自独立', a.fit === 'cover' && b.fit === 'contain');
  check('片段没被共享修改', src.tracks[0].clips[0].duration === 4);
}

console.log(`\n画幅测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
