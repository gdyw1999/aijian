// 编辑操作测试：剪头、删区间、改片段、加字幕
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
import { cutHead, deleteRange, setClip, moveClip, addCaption, applyOps } from './lib/editor.mjs';
import {
  setTransition, removeTransition, setEffect, setColor, setCurve, setMask,
  setSpeed, setVolume, setFade, setTransform, addKeyframe, clearKeyframes,
  splitClip, duplicateClip, shiftAll, addMarker, removeMarker, groupClips, ungroupClips,
  importMedia, addTrack, packSequence,
} from './lib/editor.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

function makeProject() {
  return {
    schema: 'adu-timeline/1',
    id: 'p-test',
    name: '测试',
    width: 1280,
    height: 720,
    fps: 30,
    duration: 10,
    markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [
        { id: 's1', kind: 'text', text: '第一句', start: 1, duration: 2 },
        { id: 's2', kind: 'text', text: '第二句', start: 5, duration: 2 },
      ] },
      { id: 't-v1', kind: 'video', name: '视频 1', clips: [
        { id: 'v1', kind: 'video', src: 'a.mp4', start: 0, in: 2, duration: 4 },
        { id: 'v2', kind: 'video', src: 'b.mp4', start: 4, in: 0, duration: 4 },
      ] },
      { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
    ],
  };
}

console.log('=== 剪掉开头 2 秒 ===');
{
  const p = makeProject();
  const r = cutHead(p, 2);
  check('返回 ok', r.ok === true);
  const v1 = p.tracks[1].clips[0];
  check('第一段变短（4→2）', Math.abs(v1.duration - 2) < 1e-6, String(v1.duration));
  check('第一段入点后移 2（2→4）', Math.abs(v1.in - 4) < 1e-6, String(v1.in));
  check('第一段起点归零', v1.start === 0);
  const v2 = p.tracks[1].clips[1];
  check('第二段左移 2（4→2）', Math.abs(v2.start - 2) < 1e-6, String(v2.start));
  check('第二段入点不动', v2.in === 0);
  const s1 = p.tracks[0].clips[0];
  check('字幕被剪掉一部分（1–3 → 0–1）', Math.abs(s1.start) < 1e-6 && Math.abs(s1.duration - 1) < 1e-6, `${s1.start}/${s1.duration}`);
}

console.log('=== 剪掉开头会把完全包含的片段丢掉 ===');
{
  const p = makeProject();
  p.tracks[0].clips.push({ id: 's0', kind: 'text', text: '开头一句', start: 0, duration: 1 });
  cutHead(p, 2);
  check('完全在剪掉区间内的字幕消失', !p.tracks[0].clips.some((c) => c.id === 's0'));
}

console.log('=== 删区间（波纹）===');
{
  const p = makeProject();
  const r = deleteRange(p, 2, 4);
  check('返回 ok', r.ok === true);
  const clips = p.tracks[1].clips;
  check('第一段留下 0–2', Math.abs(clips[0].duration - 2) < 1e-6, JSON.stringify(clips.map((c) => [c.start, c.duration])));
  check('第二段前移到 2', Math.abs(clips[1].start - 2) < 1e-6);
  // 第二段起点正好在被删区间末尾，只需左移，入点不动
  check('第二段入点不变', Math.abs(clips[1].in) < 1e-6, String(clips[1].in));
}

console.log('=== 删区间跨过片段时切成两截 ===');
{
  const p = makeProject();
  // 片段横跨 1–7，删中间 3–4 → 左边留 1–3，右边 4–7 前移到 3
  p.tracks[1].clips.push({ id: 'v3', kind: 'video', src: 'c.mp4', start: 1, in: 1, duration: 6 });
  deleteRange(p, 3, 4);
  const left = p.tracks[1].clips.find((c) => c.id === 'v3');
  const right = p.tracks[1].clips.find((c) => c.id.startsWith('v3-r'));
  check('左半截 1–3（2 秒）', left && Math.abs(left.duration - 2) < 1e-6, JSON.stringify(left));
  check('右半截从 3s 开始', right && Math.abs(right.start - 3) < 1e-6, JSON.stringify(right));
  check('右半截入点补 3（1→4）', right && Math.abs(right.in - 4) < 1e-6, String(right?.in));
  check('右半截时长 3', right && Math.abs(right.duration - 3) < 1e-6, String(right?.duration));
}

console.log('=== 改片段 / 移动 / 加字幕 ===');
{
  const p = makeProject();
  check('改字幕文字', setClip(p, 's1', { text: '改过了' }).ok === true && p.tracks[0].clips[0].text === '改过了');
  check('拒绝未知字段', setClip(p, 's1', { src: 'hack.mp4' }).ok === true && p.tracks[0].clips[0].src === undefined);
  check('移动片段', moveClip(p, 'v2', 1).ok === true && p.tracks[1].clips[1].start === 1);
  const added = addCaption(p, { text: '新字幕', start: 6, duration: 2 });
  check('加字幕', added.ok === true && p.tracks[0].clips.some((c) => c.text === '新字幕'));
  check('找不到片段时报错', setClip(p, 'nope', { text: 'x' }).ok === false);
}

console.log('=== 批量 ops ===');
{
  const p = makeProject();
  const { project, results } = await applyOps(p, [
    { name: 'cut_head', params: { seconds: 1 } },
    { name: 'add_caption', params: { text: '批量加的', start: 0, duration: 1 } },
    { name: '不存在的操作', params: {} },
  ]);
  check('两条成功一条失败', results.filter((r) => r.ok).length === 2 && results.some((r) => !r.ok));
  check('工程仍在', project.tracks.length > 0);
  check('字幕已加', project.tracks[0].clips.some((c) => c.text === '批量加的'));
}

console.log('=== 转场 / 特效 / 调色 ===');
{
  const p = makeProject();
  check('加转场', setTransition(p, 'v1', 'zoom', 1.2).ok === true);
  check('转场类型写对', p.tracks[1].clips[0].transitionIn.type === 'zoom');
  check('非法转场被拒', setTransition(p, 'v1', 'spin', 1).ok === false);
  check('去转场', removeTransition(p, 'v1').ok === true && !p.tracks[1].clips[0].transitionIn);

  check('加特效', setEffect(p, 'v1', { vignette: 0.6, grain: 0.3 }).ok === true);
  check('像素化 1 视为关闭', setEffect(p, 'v1', { pixelate: 1 }).ok === true && p.tracks[1].clips[0].effects.pixelate === undefined);

  check('调色', setColor(p, 'v1', { brightness: 1.2, saturation: 1.5 }).ok === true);
  check('调色写对', p.tracks[1].clips[0].color.brightness === 1.2 && p.tracks[1].clips[0].color.saturation === 1.5);

  check('曲线', setCurve(p, 'v1', 'r', [[0, 0.1], [1, 0.95]]).ok === true);
  check('曲线点被排序', p.tracks[1].clips[0].grade.curves.r[0].x === 0);
  check('曲线点太少被拒', setCurve(p, 'v1', 'g', [[0, 0]]).ok === false);
  check('非法通道被拒', setCurve(p, 'v1', 'x', [[0, 0], [1, 1]]).ok === false);

  check('蒙版', setMask(p, 'v1', { type: 'circle', x: 0.4, y: 0.5, w: 0.3, h: 0.3, feather: 0.1 }).ok === true);
  check('蒙版参数写对', p.tracks[1].clips[0].mask.type === 'circle' && p.tracks[1].clips[0].mask.x === 0.4);
  check('去掉蒙版', setMask(p, 'v1', { type: 'none' }).ok === true && !p.tracks[1].clips[0].mask);
}

console.log('=== 变速 / 音量 / 淡入淡出 / 变换 ===');
{
  const p = makeProject();
  check('变速', setSpeed(p, 'v2', { speed: 2, reversed: true }).ok === true);
  check('变速写对', p.tracks[1].clips[1].speed === 2 && p.tracks[1].clips[1].reversed === true);
  check('字幕不变速', setSpeed(p, 's1', { speed: 2 }).ok === false);

  check('音量', setVolume(p, 'v1', { volume: 0.5, muted: true }).ok === true);
  check('音量写对', p.tracks[1].clips[0].volume === 0.5 && p.tracks[1].clips[0].muted === true);

  check('淡入淡出模糊', setFade(p, 'v1', { fadeIn: 0.5, fadeOut: 0.8, blur: 6 }).ok === true);
  check('淡入写对', p.tracks[1].clips[0].fadeIn === 0.5 && p.tracks[1].clips[0].blur === 6);

  check('变换', setTransform(p, 'v2', { scale: 0.5, x: 0.2 }).ok === true);
  check('变换写对', p.tracks[1].clips[1].transform.scale === 0.5);
}

console.log('=== 关键帧 / 切分 / 复制 / 平移 ===');
{
  const p = makeProject();
  check('加关键帧', addKeyframe(p, 'v1', { t: 1, scale: 1.5 }).ok === true);
  addKeyframe(p, 'v1', { t: 0, scale: 1 });
  check('关键帧排序', p.tracks[1].clips[0].keys[0].t === 0);
  check('同时间覆盖不重复', (addKeyframe(p, 'v1', { t: 1, scale: 2 }), p.tracks[1].clips[0].keys.length === 2));
  check('清关键帧', clearKeyframes(p, 'v1').ok === true && p.tracks[1].clips[0].keys.length === 0);

  const p2 = makeProject();
  check('切分', splitClip(p2, 'v2', 6).ok === true);
  const parts = p2.tracks[1].clips.filter((c) => c.id === 'v2' || c.id.startsWith('v2-b'));
  check('切成两段', parts.length === 2, JSON.stringify(parts.map((c) => [c.start, c.duration])));
  check('切口外被拒', splitClip(p2, 'v2', 100).ok === false);

  const p3 = makeProject();
  check('复制', duplicateClip(p3, 'v1').ok === true && p3.tracks[1].clips.length === 3);
  check('复制在后面', p3.tracks[1].clips.some((c) => Math.abs(c.start - 4) < 1e-6 && c.id.startsWith('v1-c')));

  const p4 = makeProject();
  check('整条平移', shiftAll(p4, 2).ok === true && p4.tracks[1].clips[0].start === 2);
}

console.log('=== 标记 / 分组 ===');
{
  const p = makeProject();
  check('加标记', addMarker(p, { t: 3, label: '重点' }).ok === true && p.markers.length === 1);
  check('删标记', removeMarker(p, 3).ok === true && p.markers.length === 0);

  check('成组', groupClips(p, ['v1', 'v2']).ok === true);
  check('组号一致', p.tracks[1].clips[0].groupId === p.tracks[1].clips[1].groupId);
  check('少于两个不组', groupClips(p, ['v1']).ok === false);
  check('解组', ungroupClips(p, 'v1').ok === true && !p.tracks[1].clips[0].groupId);
}

console.log('=== 工程级：导入素材 / 加轨道 / 打包序列 ===');
{
  const p = makeProject();
  const src = './.work/speech-video.mp4';
  // 自己保证素材在：别的测试以前会顺手删掉 .work，别依赖跑测试的人先跑 fixtures
  if (!existsSync(src)) {
    mkdirSync('.work', { recursive: true });
    spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=3:r=30',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src]);
  }
  const imported = await importMedia(p, { src, start: 2 });
  check('导入素材', imported.ok === true, imported.reason);
  check('片段落在视频轨', p.tracks[1].clips.some((c) => c.id === imported.clipId));
  const clipCount = p.tracks[1].clips.length;
  await importMedia(p, { src, start: 8 });
  check('可以连续导入', p.tracks[1].clips.length === clipCount + 1);

  check('加轨道', addTrack(p, { kind: 'audio', name: '旁白' }).ok === true);
  check('轨道名写对', p.tracks.some((t) => t.name === '旁白'));
  check('非法轨道类型被拒', addTrack(p, { kind: 'nope' }).ok === false);

  const packed = packSequence(p, 'v1', '我的开头');
  check('打包序列', packed.ok === true, packed.reason);
  check('序列存在', (p.sequences ?? []).some((s) => s.id === packed.sequenceId));
  check('原位置换成序列片段', p.tracks[1].clips.some((c) => c.id === packed.clipId && c.kind === 'sequence'));
  check('里面的片段被收走', !p.tracks[1].clips.some((c) => c.id === 'v1'));
}

console.log('=== 字幕样式 ===');
{
  const p = makeProject();
  check('给单条字幕设样式', setClip(p, 's1', { style: 'box' }).ok === true && p.tracks[0].clips[0].style === 'box');
  const { project } = await applyOps(makeProject(), [{ name: 'set_clip', params: { clipId: 's1', patch: { style: 'blue' } } }]);
  check('样式经过归一化保留', project.tracks[0].clips[0].style === 'blue', JSON.stringify(project.tracks[0].clips[0].style));
  const { project: bad } = await applyOps(makeProject(), [{ name: 'set_clip', params: { clipId: 's1', patch: { style: '随便' } } }]);
  check('非法样式被丢掉', bad.tracks[0].clips[0].style === undefined, JSON.stringify(bad.tracks[0].clips[0].style));
}

console.log(`\n编辑操作通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
