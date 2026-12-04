// 自动配乐：循环铺满、闪避、淡入淡出
import { addMusic } from './lib/editor.mjs';
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const MUSIC = 'E:\\ai剪辑\\studio\\.work\\music.wav';

// 缺素材就自己造（3 秒 440Hz）
if (!existsSync(MUSIC)) {
  mkdirSync('E:\\ai剪辑\\studio\\.work', { recursive: true });
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3:sample_rate=44100', '-c:a', 'pcm_s16le', MUSIC]);
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

function makeProject(duration) {
  return {
    schema: 'adu-timeline/1',
    id: 'p-music',
    name: '配乐测试',
    width: 1280, height: 720, fps: 30,
    duration,
    markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [] },
      { id: 't-v1', kind: 'video', name: '视频 1', clips: [{ id: 'v', kind: 'video', src: 'x.mp4', start: 0, in: 0, duration }] },
      { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
    ],
  };
}

console.log('=== 循环铺满 ===');
{
  // music.wav 是 3 秒，工程 10 秒 → 4 段（3+3+3+1）
  const p = makeProject(10);
  const r = await addMusic(p, { src: MUSIC, volume: 0.3, duck: true });
  check('成功', r.ok === true, r.reason);
  const clips = p.tracks[2].clips;
  check('铺了 4 段', clips.length === 4, `${clips.length}`);
  check('首尾相接', clips.every((c, i) => i === 0 || Math.abs(c.start - (clips[i - 1].start + clips[i - 1].duration)) < 0.01));
  check('总长覆盖工程', Math.abs(clips.reduce((n, c) => n + c.duration, 0) - 10) < 0.05);
  check('每段都标了闪避', clips.every((c) => c.duck === true));
  check('每段都标了 autoMusic', clips.every((c) => c.autoMusic === true));
  check('音量写对', clips.every((c) => c.volume === 0.3));
  check('只有首段有淡入', clips[0].fadeIn > 0 && clips.slice(1).every((c) => !c.fadeIn));
  check('只有末段有淡出', clips[3].fadeOut > 0 && clips.slice(0, 3).every((c) => !c.fadeOut));
}

console.log('=== 重复调用不叠层 ===');
{
  const p = makeProject(10);
  await addMusic(p, { src: MUSIC });
  await addMusic(p, { src: MUSIC, volume: 0.5 });
  check('仍然只有 4 段', p.tracks[2].clips.length === 4, `${p.tracks[2].clips.length}`);
  check('音量用后一次的', p.tracks[2].clips.every((c) => c.volume === 0.5));
}

console.log('=== 边界 ===');
{
  const short = makeProject(2);
  const r = await addMusic(short, { src: MUSIC });
  check('工程比音乐短 → 1 段', r.ok === true && short.tracks[2].clips.length === 1, JSON.stringify(short.tracks[2].clips.map((c) => c.duration)));
  check('时长截到工程长度', Math.abs(short.tracks[2].clips[0].duration - 2) < 0.05);

  const noAudio = makeProject(5);
  noAudio.tracks = noAudio.tracks.filter((t) => t.kind !== 'audio');
  const bad = await addMusic(noAudio, { src: MUSIC });
  check('没有音频轨报错', bad.ok === false, bad.reason);

  const missing = await addMusic(makeProject(5), { src: 'D:\\没有这个.mp3' });
  check('音乐不存在报错', missing.ok === false);

  const noDuck = makeProject(5);
  await addMusic(noDuck, { src: MUSIC, duck: false });
  check('可以关掉闪避', noDuck.tracks.find((t) => t.kind === 'audio').clips.every((c) => c.duck === false));
}

console.log(`\n配乐通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
