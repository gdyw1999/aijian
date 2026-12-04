// 相册模式：一批图片 → 自动加推拉 + 转场（+ 配乐）的成片
import { existsSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { probeMedia } from './project.mjs';

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']);
const TRANSITIONS = ['dissolve', 'zoom', 'push', 'wipe'];

const R = (n) => Math.round(n * 1000) / 1000;

/** 把一个目录里的图片按文件名排序 */
export function listImages(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => IMAGE_EXT.has(extname(f).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'zh'))
    .map((f) => join(dir, f));
}

/** 交替的推拉方向：放大 / 缩小 / 向左移 / 向右移 */
function kenBurnsFor(index) {
  const mode = index % 4;
  if (mode === 0) return { from: 1, to: 1.14, panX: 0, panY: 0 };
  if (mode === 1) return { from: 1.14, to: 1, panX: 0, panY: 0 };
  if (mode === 2) return { from: 1.08, to: 1.12, panX: -0.04, panY: 0 };
  return { from: 1.12, to: 1.08, panX: 0.04, panY: 0 };
}

/**
 * @param {object} opts
 * @param {string[]} opts.images     图片路径（或给 folder 自动列目录）
 * @param {string}   opts.folder     图片目录
 * @param {number}   opts.secondsEach 每张停留秒数
 * @param {boolean}  opts.transitions 是否加转场
 * @param {string}   opts.musicPath  配乐（可选）
 */
export async function albumFilm({
  images = [], folder = '', secondsEach = 3, width = 1920, height = 1080, fps = 30,
  transitions = true, musicPath = '', name = '相册', transitionDuration = 0.6, title = '',
} = {}) {
  const list = (images.length ? images : listImages(folder)).filter((p) => existsSync(p));
  if (!list.length) return { ok: false, error: '没有找到图片（支持 jpg/png/webp/bmp）' };
  if (list.length > 60) return { ok: false, error: `图片太多（${list.length} 张），先挑一些（上限 60）` };

  const each = Math.max(1, Number(secondsEach) || 3);
  const td = Math.min(1.5, Math.max(0.2, Number(transitionDuration) || 0.6));
  const useTrans = transitions && list.length > 1;
  const overlap = useTrans ? td : 0;

  const clips = [];
  let cursor = 0;
  for (let i = 0; i < list.length; i += 1) {
    const dur = R(Math.min(each, list[i + 1] ? each : each));
    clips.push({
      id: `album-${i}`,
      kind: 'image',
      src: list[i],
      label: list[i].split(/[\\/]/).pop(),
      start: R(cursor),
      duration: dur,
      kenBurns: kenBurnsFor(i),
      ...(useTrans && i > 0 ? { transitionIn: { type: TRANSITIONS[(i - 1) % TRANSITIONS.length], duration: td } } : {}),
    });
    cursor = R(cursor + dur - (i + 1 < list.length ? overlap : 0));
  }

  const tail = R(clips[clips.length - 1].start + clips[clips.length - 1].duration);

  const project = {
    schema: 'adu-timeline/1',
    id: `p-album-${Date.now().toString(36)}`,
    name: String(name).slice(0, 40),
    width, height, fps,
    duration: Math.max(1, tail),
    markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [] },
      { id: 't-v2', kind: 'video', name: '视频 2', clips: [] },
      { id: 't-v1', kind: 'video', name: '视频 1', clips },
      { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
    ],
  };

  // 标题：盖在开头几秒
  if (title) {
    const textTrack = project.tracks.find((t) => t.id === 't-text');
    textTrack.clips.push({
      id: 'album-title',
      kind: 'text',
      text: String(title).slice(0, 40),
      start: 0,
      duration: Math.min(3, each),
      y: 0.78,
      size: 72,
      style: 'box',
    });
  }

  // 配乐
  let musicNote = '';
  if (musicPath) {
    try {
      const { addMusic } = await import('./editor.mjs');
      const r = await addMusic(project, { src: musicPath, volume: 0.45, duck: true });
      musicNote = r.ok ? '，已配乐' : `，配乐失败：${r.reason ?? ''}`;
    } catch (e) {
      musicNote = `，配乐失败：${e.message.slice(0, 40)}`;
    }
  }

  // 顺带探一下图片尺寸，给摘要用
  const probe = await probeMedia(list[0]).catch(() => null);

  return {
    ok: true,
    project,
    summary: `${list.length} 张图 × ${each}s → ${project.duration}s${
      useTrans ? `，${list.length - 1} 个转场` : ''
    }${musicNote}`,
    first: probe?.ok ? { width: probe.width, height: probe.height } : null,
  };
}
