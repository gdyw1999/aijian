// 成片预设：提取、保存、套用
import { presetFromProject, applyPreset, savePreset, listPresets, getPreset, deletePreset } from './lib/preset.mjs';
import { normalizeProject } from './lib/project.mjs';
import { rmSync } from 'node:fs';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

function makeProject(extra = {}) {
  return normalizeProject({
    schema: 'adu-timeline/1', id: 'p-preset', name: '预设测试',
    width: 1920, height: 1080, fps: 30, duration: 8, markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [{ id: 's', kind: 'text', text: '一句话', start: 0, duration: 2 }] },
      { id: 't-v1', kind: 'video', name: '视频 1', clips: [
        { id: 'v1', kind: 'video', src: 'a.mp4', start: 0, in: 0, duration: 4 },
        { id: 'v2', kind: 'video', src: 'b.mp4', start: 4, in: 0, duration: 4, transitionIn: { type: 'zoom', duration: 0.8 } },
      ] },
      { id: 't-a1', kind: 'audio', name: '音频', clips: [
        { id: 'm', kind: 'audio', src: 'm.mp3', start: 0, in: 0, duration: 8, autoMusic: true, duck: true, volume: 0.6 },
      ] },
    ],
    ...extra,
  });
}

console.log('=== 从工程提取 ===');
let preset;
{
  const p = makeProject({ aspect: '9:16', captionStyle: 'box', fit: 'cover' });
  p.tracks[1].clips[0].color = { brightness: 1.2, contrast: 1.1, saturation: 1.3 };
  p.tracks[1].clips[1].grade = { curves: { master: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } };
  preset = presetFromProject(p);

  check('带上了字幕样式', preset.captionStyle === 'box', preset.captionStyle);
  check('带上了画幅', preset.aspect === '9:16' && preset.fit === 'cover', `${preset.aspect}/${preset.fit}`);
  check('带上了转场', preset.transition?.type === 'zoom' && preset.transition.duration === 0.8, JSON.stringify(preset.transition));
  check('带上了调色', preset.color?.brightness === 1.2, JSON.stringify(preset.color));
  check('带上了曲线', preset.curve?.points?.length === 2);
  check('带上了配乐设置', preset.music?.volume === 0.6 && preset.music.duck === true, JSON.stringify(preset.music));
}

console.log('=== 套到另一个工程 ===');
{
  const target = makeProject();
  const r = applyPreset(target, preset);
  check('套用成功', r.ok === true, r.reason);
  check('字幕样式变了', target.captionStyle === 'box');
  check('画幅变了', target.aspect === '9:16' && target.width === 1080 && target.height === 1920, `${target.width}×${target.height}`);
  const v1 = target.tracks[1].clips[0];
  const v2 = target.tracks[1].clips[1];
  check('没转场的片段默认不加', !v1.transitionIn);
  check('有转场的片段改了类型', v2.transitionIn.type === 'zoom');
  check('调色套到了空片段', v1.color?.brightness === 1.2, JSON.stringify(v1.color));
  check('曲线套上了', v1.grade?.curves?.master?.length === 2);
  check('配乐设置套上了', target.tracks[2].clips[0].volume === 0.6);
  console.log('     ', r.message);
}

console.log('=== addTransitions：给所有片段加转场 ===');
{
  const bare = makeProject();
  delete bare.tracks[1].clips[1].transitionIn;
  applyPreset(bare, preset, { addTransitions: true });
  check('第一个片段不加（没有前一段）', !bare.tracks[1].clips[0].transitionIn);
  check('不重叠的片段不加（加了也只有半边）', !bare.tracks[1].clips[1].transitionIn, JSON.stringify(bare.tracks[1].clips[1].transitionIn));

  const overlapping = makeProject();
  delete overlapping.tracks[1].clips[1].transitionIn;
  overlapping.tracks[1].clips[1].start = 3.2;   // 制造 0.8s 重叠
  applyPreset(overlapping, preset, { addTransitions: true });
  check('重叠的片段才加', overlapping.tracks[1].clips[1].transitionIn?.type === 'zoom');
}

console.log('=== overwrite：覆盖已有调色 ===');
{
  const target = makeProject();
  target.tracks[1].clips[0].color = { brightness: 0.5, contrast: 1, saturation: 1 };
  applyPreset(target, preset);
  check('不覆盖时保留原调色', target.tracks[1].clips[0].color.brightness === 0.5);
  applyPreset(target, preset, { overwrite: true });
  check('覆盖后变成预设的', target.tracks[1].clips[0].color.brightness === 1.2);
}

console.log('=== 存取 / 列表 / 删除 ===');
{
  const before = listPresets().length;
  const saved = savePreset('测试预设', preset);
  check('保存成功', Boolean(saved.id));
  check('列表里有', listPresets().some((x) => x.id === saved.id));
  check('能读回', getPreset(saved.id)?.preset?.captionStyle === 'box');
  check('删除成功', deletePreset(saved.id) === true);
  check('列表恢复', listPresets().length === before);
  check('删不存在的返回 false', deletePreset('nope') === false);
}

console.log('=== 空预设 ===');
{
  const r = applyPreset(makeProject(), null);
  check('null 预设报错', r.ok === false);
  const empty = applyPreset(makeProject(), {});
  check('空预设不报错但没内容', empty.ok === true && empty.message.includes('没有可应用'));
}

console.log(`\n预设测试通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
