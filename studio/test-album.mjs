// 相册模式：图片 → 带推拉和转场的成片
import { albumFilm, listImages } from './lib/album.mjs';
import { normalizeProject } from './lib/project.mjs';
import { buildExportArgs } from './lib/export.mjs';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const W = 'E:\\ai剪辑\\studio\\.work';
const GAL = join(W, 'album');

mkdirSync(GAL, { recursive: true });
// 造 3 张不同颜色的图
const colors = [['red', '1-red.png'], ['green', '2-green.png'], ['blue', '3-blue.png']];
for (const [color, name] of colors) {
  const p = join(GAL, name);
  if (!existsSync(p)) {
    spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=320x180:d=1`, '-frames:v', '1', p]);
  }
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

console.log('=== 列目录 ===');
{
  const imgs = listImages(GAL);
  check('找到 3 张图', imgs.length === 3, String(imgs.length));
  check('按名字排序', imgs[0].includes('1-red'), imgs[0]);
  check('不存在的目录返回空', listImages(join(W, 'nope')).length === 0);
}

console.log('=== 生成相册工程 ===');
{
  const r = await albumFilm({ folder: GAL, secondsEach: 2, name: '测试相册' });
  check('成功', r.ok === true, r.error);
  const clips = r.project.tracks.find((t) => t.id === 't-v1').clips;
  check('3 个片段', clips.length === 3, String(clips.length));
  check('每段都带推拉', clips.every((c) => c.kenBurns && Math.abs(c.kenBurns.to - c.kenBurns.from) > 0.01));
  check('推拉方向有变化', new Set(clips.map((c) => `${c.kenBurns.from}-${c.kenBurns.to}`)).size >= 2);
  check('除首段外都有转场', clips.slice(1).every((c) => c.transitionIn?.duration > 0));
  check('转场有重叠', clips.slice(1).every((c, i) => c.start < clips[i].start + clips[i].duration - 0.01));
  check('总时长合理（2s/张、重叠 0.6s）', Math.abs(r.project.duration - (6 - 2 * 0.6)) < 0.05, String(r.project.duration));
  console.log('     ', r.summary);

  const norm = normalizeProject(r.project);
  check('归一化后推拉还在', Boolean(norm.tracks.find((t) => t.id === 't-v1').clips[0].kenBurns));

  const args = buildExportArgs(norm, 'x.mp4', W, new Set(), new Map()).args;
  const g = args[args.indexOf('-filter_complex') + 1];
  check('滤镜链里有 loop（静态图循环）', g.includes('loop=loop=-1'));
  check('滤镜链里有推拉', /\+\(\d/.test(g) || g.includes('min(1,max(0,(t-0)'));
}

console.log('=== 标题页 ===');
{
  const r = await albumFilm({ folder: GAL, secondsEach: 2, title: '我的相册' });
  const text = r.project.tracks.find((t) => t.id === 't-text').clips;
  check('标题写进了字幕轨', text.length === 1 && text[0].text === '我的相册', JSON.stringify(text));
  check('标题在开头', text[0].start === 0);
  check('标题时长不超过单张', text[0].duration <= 2);
  check('标题有样式', text[0].style === 'box');
  const noTitle = await albumFilm({ folder: GAL, secondsEach: 2 });
  check('不传就没有标题', noTitle.project.tracks.find((t) => t.id === 't-text').clips.length === 0);
}

console.log('=== 参数边界 ===');
{
  const single = await albumFilm({ images: [join(GAL, '1-red.png')], secondsEach: 2 });
  check('单张也能成片', single.ok === true && single.project.tracks.find((t) => t.id === 't-v1').clips.length === 1);
  check('单张没有转场', !single.project.tracks.find((t) => t.id === 't-v1').clips[0].transitionIn);

  const none = await albumFilm({ folder: join(W, 'nope') });
  check('没图片报错', none.ok === false);

  const long = await albumFilm({ folder: GAL, secondsEach: 0.5 });
  check('每张时长有下限', long.ok === true && long.project.tracks.find((t) => t.id === 't-v1').clips.every((c) => c.duration >= 1));
}

console.log(`\n相册测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
