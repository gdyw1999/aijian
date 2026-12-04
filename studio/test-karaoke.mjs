// 整句字幕 + 逐词高亮（ASS 卡拉OK）
import { assColor, assTime, buildAss } from './lib/karaoke.mjs';
import { normalizeProject } from './lib/project.mjs';
import { buildExportArgs, runExport, FFMPEG } from './lib/export.mjs';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const W = 'E:\\ai剪辑\\studio\\.work';
const BG = `${W}\\k-bg.mp4`;
mkdirSync(W, { recursive: true });
if (!existsSync(BG)) spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x101018:s=640x360:d=4:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', BG]);

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const words = [{ text: '你好', start: 0, end: 0.8 }, { text: '世界', start: 0.9, end: 1.8 }];
const project = (withWords = true) => normalizeProject({
  schema: 'adu-timeline/1', id: 'p-k', name: 'karaoke', width: 640, height: 360, fps: 30, duration: 4, markers: [],
  tracks: [
    { id: 't-text', kind: 'text', name: '字幕', clips: [{
      id: 's', kind: 'text', text: '你好世界', start: 1, duration: 2, size: 64, y: 0.82,
      ...(withWords ? { words } : {}),
    }] },
    { id: 't-v1', kind: 'video', name: '视频 1', clips: [{ id: 'v', kind: 'video', src: BG, start: 0, duration: 4 }] },
    { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
  ],
});

console.log('=== ASS 基础 ===');
{
  check('时间格式', assTime(0) === '0:00:00.00' && assTime(65.5) === '0:01:05.50', `${assTime(65.5)}`);
  check('颜色格式', assColor('#ffffff') === '&H00FFFFFF' && assColor('#ffe066') === '&H0066E0FF', assColor('#ffe066'));
  check('带透明度', assColor('#000000', 0.6).startsWith('&H99'), assColor('#000000', 0.6));
}

console.log('=== 生成 ASS ===');
{
  const ass = buildAss(project());
  check('有 Script Info', ass.includes('[Script Info]') && ass.includes('PlayResX: 640'));
  check('有样式行', /Style: k-plain/.test(ass), '');
  check('有 Dialogue', /Dialogue: 0,0:00:01\.00,0:00:03\.00,k-plain/.test(ass), ass.split('\n').find((l) => l.startsWith('Dialogue')));
  check('词级 \k 标签', ass.includes('{\\k80}你好') && ass.includes('{\\k90}世界'), ass.split('\n').find((l) => l.startsWith('Dialogue')));

  check('没有词时间就不生成', buildAss(project(false)) === '');
  const escaped = buildAss(normalizeProject({
    schema: 'adu-timeline/1', id: 'x', name: 'x', width: 640, height: 360, fps: 30, duration: 2, markers: [],
    tracks: [{ id: 't-text', kind: 'text', name: 's', clips: [{ id: 's', kind: 'text', text: '{坏}文字', start: 0, duration: 1,
      words: [{ text: '{坏}', start: 0, end: 0.5 }, { text: '文字', start: 0.5, end: 0.9 }] }] }],
  }));
  check('大括号被转义（不会破坏标签）', escaped.includes('｛坏｝') && !escaped.includes('{\\k50}{坏}'), escaped.split('\n').find((l) => l.startsWith('Dialogue')));
}

console.log('=== 归一化 ===');
{
  const norm = project().tracks[0].clips[0];
  check('词级时间保留', norm.words.length === 2 && norm.words[0].text === '你好', JSON.stringify(norm.words));
  const clamped = normalizeProject({
    schema: 'adu-timeline/1', id: 'x', name: 'x', width: 640, height: 360, fps: 30, duration: 2, markers: [],
    tracks: [{ id: 't-text', kind: 'text', name: 's', clips: [{ id: 's', kind: 'text', text: 'ab', start: 0, duration: 1,
      words: [{ text: 'b', start: 9, end: 9 }, { text: 'a', start: 0, end: 0.4 }] }] }],
  }).tracks[0].clips[0];
  check('按开始时间排序并夹在片段内', clamped.words[0].text === 'a' && clamped.words[1].start <= 1, JSON.stringify(clamped.words));
  const one = normalizeProject({
    schema: 'adu-timeline/1', id: 'x', name: 'x', width: 640, height: 360, fps: 30, duration: 2, markers: [],
    tracks: [{ id: 't-text', kind: 'text', name: 's', clips: [{ id: 's', kind: 'text', text: 'a', start: 0, duration: 1, words: [{ text: 'a', start: 0, end: 1 }] }] }],
  }).tracks[0].clips[0];
  check('只有一个词不启用高亮', !one.words);
}

console.log('=== 滤镜链 ===');
{
  const args = buildExportArgs(project(), 'x.mp4', W, new Set(), new Map()).args;
  const g = args[args.indexOf('-filter_complex') + 1];
  check('用 ass 滤镜', g.includes('ass=filename='), '');
  check('这条字幕不再 drawtext', !/drawtext=.*你好/.test(g));
  const plain = buildExportArgs(project(false), 'x.mp4', W, new Set(), new Map()).args;
  const gp = plain[plain.indexOf('-filter_complex') + 1];
  check('普通字幕仍用 drawtext', gp.includes('drawtext=') && !gp.includes('ass=filename='));
}

console.log('=== 真出片：高亮真的出现 ===');
{
  // 用 box 样式（白字黑底），高亮色是黄色，方便按颜色数像素
  const p = project();
  p.tracks[0].clips[0].style = 'box';
  const out = `${W}\\k-ka.mp4`;
  const r = await runExport(p, out, () => {});
  check('出片成功', r.ok === true, r.error);

  const countYellow = (ss) => {
    const raw = `${W}\\k-frame.raw`;
    spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', String(ss), '-i', out, '-frames:v', '1',
      '-vf', 'crop=640:120:0:240', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
    return raw;
  };
  const analyze = (ss) => {
    const raw = `${W}\\k-frame.raw`;
    spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', String(ss), '-i', out, '-frames:v', '1',
      '-vf', 'crop=640:140:0:220', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
    const b = readFileSync(raw);
    let yellow = 0;
    let bright = 0;
    for (let i = 0; i < b.length; i += 3) {
      const r0 = b[i]; const g0 = b[i + 1]; const b0 = b[i + 2];
      if (r0 > 150 && g0 > 100 && b0 < 110) yellow += 1;      // 偏黄
      if (r0 > 180 && g0 > 180 && b0 > 180) bright += 1;      // 白字
    }
    return { yellow, bright };
  };
  const early = analyze(1.2);   // 第一个词还没唱到（\k80 之前）
  const mid = analyze(1.9);     // 第一个词已高亮
  check('开头有白字（底句在显示）', early.bright > 100, JSON.stringify(early));
  check('高亮后出现黄色像素', mid.yellow > early.yellow + 50, `${early.yellow} → ${mid.yellow}`);
}

console.log(`\n卡拉OK字幕通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);

