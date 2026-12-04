// 一键成片的规则测试（真实素材部分自己生成样片，不依赖本机私人文件）
import { autoFilm } from './lib/auto.mjs';
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const fs = { existsSync };

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const WORK = 'E:\\ai剪辑\\studio\\.work';
const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const SAMPLE = `${WORK}\\auto-sample.mp4`;
mkdirSync(WORK, { recursive: true });
if (!existsSync(SAMPLE)) {
  const r = spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=12:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', SAMPLE]);
  if (r.status !== 0 || !existsSync(SAMPLE)) {
    console.log('跳过：生成不了测试样片（ffmpeg 不可用）');
    process.exit(0);
  }
}

console.log('=== 单素材切分 ===');
{
  const r = await autoFilm({ sources: [SAMPLE], seconds: 12, segment: 3 });
  check('成功', r.ok === true, r.error);
  const clips = r.project.tracks.find((t) => t.kind === 'video' && t.clips.length).clips;
  check('切成 4 段', clips.length === 4, String(clips.length));
  check('总长接近 12s（转场会少量变化）', Math.abs(r.project.duration - 12) < 2.2, String(r.project.duration));
  check('相邻片段相接或重叠（转场需要重叠）', clips.every((c, i) => i === 0 || c.start <= clips[i - 1].start + clips[i - 1].duration + 0.01));
  check('入点都在素材范围内', clips.every((c) => c.in >= 0 && c.in + c.duration <= c.srcDuration + 0.01));
  check('除首段外都有转场', clips.slice(1).every((c) => c.transitionIn?.duration > 0));
  check('首段没有转场', !clips[0].transitionIn);
  check('转场类型在轮换', new Set(clips.slice(1).map((c) => c.transitionIn.type)).size >= 2);
}

console.log('=== 时长边界 ===');
{
  const short = await autoFilm({ sources: [SAMPLE], seconds: 5, segment: 3 });
  check('5 秒也能切', short.ok === true && short.project.duration <= 6.5, String(short.project?.duration));
  const one = await autoFilm({ sources: [SAMPLE], seconds: 2, segment: 3 });
  check('极短目标至少 1 段', one.ok === true && one.project.tracks.some((t) => t.clips.length >= 1));
}

console.log('=== 异常输入 ===');
{
  const none = await autoFilm({ sources: [], seconds: 10 });
  check('没素材报错', none.ok === false);
  const bad = await autoFilm({ sources: ['D:\\不存在的\\x.mp4'], seconds: 10 });
  check('坏素材报错', bad.ok === false);
  const off = await autoFilm({ sources: [SAMPLE], seconds: 8, transitions: false });
  check('可以关掉转场', off.ok === true && off.project.tracks.every((t) => t.clips.every((c) => !c.transitionIn)));
}

console.log('=== 按节拍切 ===');
{
  const CLICK = 'E:\\ai剪辑\\studio\\.work\\click120.wav';
  if (!fs.existsSync(CLICK)) {
    console.log('  （跳过：没有 .work/click120.wav，可用 test-beats.mjs 生成）');
  } else {
    const r = await autoFilm({ sources: [SAMPLE], seconds: 6, mode: 'beat', musicPath: CLICK, beatStep: 2 });
    check('成功', r.ok === true, r.error);
    const clips = r.project.tracks.find((t) => t.id === 't-v1').clips;
    check('片段长度 = 2 拍 + 转场重叠（1.0–1.6s）', clips.every((c) => c.duration >= 0.99 && c.duration <= 1.62), JSON.stringify(clips.map((c) => c.duration)));
    check('相邻片段相接或重叠', clips.every((c, i) => i === 0 || c.start <= clips[i - 1].start + clips[i - 1].duration + 0.01));
    const audio = r.project.tracks.find((t) => t.kind === 'audio').clips;
    check('音乐也铺上了', audio.length > 0, String(audio.length));
    check('音乐带闪避', audio.every((c) => c.duck === true));
    check('摘要写了 BPM', /BPM/.test(r.summary), r.summary);
  }
}

console.log('=== 转场要真重叠 ===');
{
  const r = await autoFilm({ sources: [SAMPLE], seconds: 9, segment: 3 });
  const clips = r.project.tracks.find((t) => t.id === 't-v1').clips;
  const overlapping = clips.slice(1).every((c, i) => c.start < clips[i].start + clips[i].duration - 0.01);
  check('后一段和前一段重叠', overlapping, JSON.stringify(clips.map((c) => [c.start, c.duration])));
  check('重叠量等于转场时长', clips.slice(1).every((c) => {
    const prev = clips[clips.indexOf(c) - 1];
    return Math.abs((prev.start + prev.duration - c.start) - (c.transitionIn?.duration ?? 0)) < 0.02;
  }));
  const timelineOk = clips.every((c, i) => i === 0 || clips[i - 1].start <= c.start);
  check('顺序没乱', timelineOk);
}

console.log(`\n一键成片通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
