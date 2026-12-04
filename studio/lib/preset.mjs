import * as P from './paths.mjs';
// 成片预设：把一套"观感"存下来，套到别的工程上
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ASPECTS } from './project.mjs';

export const PRESET_DIR = P.PRESETS_DIR;

const TRANSITIONS = ['dissolve', 'zoom', 'push', 'pushleft', 'slideup', 'pushdown', 'wipe', 'iris', 'flash', 'dipblack'];

const R = (n) => Math.round(n * 1000) / 1000;

function ensureDir() {
  mkdirSync(PRESET_DIR, { recursive: true });
}

/** 从工程里提取一份预设（只取"观感"，不取内容） */
export function presetFromProject(project) {
  const clips = project.tracks.flatMap((t) => t.clips);
  // 字幕的 color 是 CSS 字符串，不是调色对象——这里只看非字幕片段
  const visual = clips.filter((c) => c.kind !== 'text');
  const withTrans = visual.find((c) => c.transitionIn);
  const withColor = visual.find((c) => c.color && typeof c.color === 'object'
    && ((c.color.brightness ?? 1) !== 1 || (c.color.contrast ?? 1) !== 1 || (c.color.saturation ?? 1) !== 1));
  const withCurve = visual.find((c) => c.grade?.curves?.master);
  const music = clips.find((c) => c.autoMusic || c.duck);

  return {
    captionStyle: project.captionStyle ?? 'plain',
    aspect: project.aspect ?? null,
    fit: project.fit ?? 'contain',
    transition: withTrans
      ? { type: withTrans.transitionIn.type, duration: withTrans.transitionIn.duration }
      : null,
    color: withColor ? { ...withColor.color } : null,
    curve: withCurve ? { channel: 'master', points: withCurve.grade.curves.master } : null,
    music: music ? { volume: music.volume ?? 0.5, duck: music.duck !== false } : null,
    createdAt: new Date().toISOString(),
  };
}

export function listPresets() {
  ensureDir();
  return readdirSync(PRESET_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        const p = JSON.parse(readFileSync(join(PRESET_DIR, f), 'utf8'));
        return { id: f.replace(/\.json$/, ''), name: p.name ?? f, preset: p.preset ?? {} };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name, 'zh'));
}

export function getPreset(id) {
  const f = join(PRESET_DIR, `${id}.json`);
  if (!existsSync(f)) return null;
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

export function savePreset(name, preset) {
  ensureDir();
  const id = `preset-${Date.now().toString(36)}`;
  const data = { id, name: String(name || '未命名预设').slice(0, 40), preset, savedAt: new Date().toISOString() };
  writeFileSync(join(PRESET_DIR, `${id}.json`), JSON.stringify(data, null, 2), 'utf8');
  return data;
}

export function deletePreset(id) {
  const f = join(PRESET_DIR, `${id}.json`);
  if (!existsSync(f)) return false;
  unlinkSync(f);
  return true;
}

/**
 * 把预设套到工程上（原地改）
 * @param {object} project
 * @param {object} preset
 * @param {object} opt overwrite: 覆盖已有的调色/转场；addTransitions: 给没有转场的片段也加上
 */
export function applyPreset(project, preset, { overwrite = false, addTransitions = false } = {}) {
  if (!preset) return { ok: false, reason: '没有预设' };
  const notes = [];

  if (preset.captionStyle) {
    project.captionStyle = preset.captionStyle;
    notes.push(`字幕样式 ${preset.captionStyle}`);
  }
  if (preset.aspect) {
    project.aspect = preset.aspect;
    project.fit = preset.fit ?? project.fit ?? 'contain';
    // 尺寸要跟着画幅走
    if (ASPECTS[preset.aspect]) {
      project.width = ASPECTS[preset.aspect].width;
      project.height = ASPECTS[preset.aspect].height;
    }
    notes.push(`画幅 ${preset.aspect}`);
  } else if (preset.fit) {
    project.fit = preset.fit;
  }

  for (const track of project.tracks) {
    const videoClips = track.clips.filter((c) => c.kind !== 'text');
    videoClips.forEach((clip, index) => {
      // 转场：只有和前一段真的重叠，转场才有意义
      const prev = index > 0 ? videoClips[index - 1] : null;
      const overlaps = prev ? clip.start < prev.start + prev.duration - 0.05 : false;
      if (preset.transition && (clip.transitionIn || (addTransitions && overlaps))) {
        if (!clip.transitionIn || overwrite || (addTransitions && overlaps)) {
          clip.transitionIn = {
            type: TRANSITIONS.includes(preset.transition.type) ? preset.transition.type : 'dissolve',
            duration: R(preset.transition.duration) || 0.6,
          };
        }
      }
      // 调色
      if (preset.color && (overwrite || !clip.color || (clip.color.brightness === 1 && clip.color.contrast === 1 && clip.color.saturation === 1))) {
        clip.color = { ...preset.color };
      }
      // 曲线
      if (preset.curve?.points?.length >= 2 && (overwrite || !clip.grade?.curves?.master)) {
        clip.grade = clip.grade ?? {};
        clip.grade.curves = { ...(clip.grade.curves ?? {}), master: preset.curve.points };
      }
      // 配乐音量/闪避
      if (preset.music && clip.autoMusic) {
        clip.volume = preset.music.volume ?? clip.volume;
        clip.duck = preset.music.duck ?? clip.duck;
      }
    });
  }

  if (preset.transition) notes.push(`转场 ${preset.transition.type} ${preset.transition.duration}s`);
  if (preset.color) notes.push('调色');
  if (preset.curve) notes.push('曲线');
  if (preset.music) notes.push('配乐设置');

  return { ok: true, message: notes.length ? `已套用：${notes.join('、')}` : '这个预设里没有可应用的内容' };
}
