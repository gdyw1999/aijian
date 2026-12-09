import * as P from './paths.mjs';
// 时间线工程：自己的数据格式，不依赖阿杜在跑。
// 工程 = 一叠轨道，每条轨道上是一串片段；片段只记“用源文件的哪一段”。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

const FFMPEG_BIN = P.FFMPEG_BIN_DIR;
const FFPROBE = join(FFMPEG_BIN, 'ffprobe.exe');

export const PROJECT_ROOT = P.PROJECT_ROOT;
export const SCHEMA = 'adu-timeline/1';

const VIDEO_EXT = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']);
const AUDIO_EXT = new Set(['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg']);
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']);

export function mediaKind(file) {
  const ext = extname(file).toLowerCase();
  if (VIDEO_EXT.has(ext)) return 'video';
  if (AUDIO_EXT.has(ext)) return 'audio';
  if (IMAGE_EXT.has(ext)) return 'image';
  return null;
}

/** 用 ffprobe 读真实时长与尺寸；读不出来就是不可用素材 */
export function probeMedia(file) {
  const kind = mediaKind(file);
  if (!kind) return { ok: false, error: '不支持的格式' };
  if (!existsSync(file)) return { ok: false, error: '文件不存在' };

  return new Promise((resolve) => {
    const child = spawn(FFPROBE, [
      '-v', 'error', '-show_entries',
      'format=duration,size:stream=codec_type,width,height,duration,sample_rate,channels,r_frame_rate',
      '-of', 'json', file,
    ], { windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.on('error', () => resolve({ ok: false, error: 'ffprobe 不可用' }));
    child.on('close', () => {
      let j;
      try { j = JSON.parse(out); } catch { return resolve({ ok: false, error: '读不出媒体信息' }); }
      const v = (j.streams ?? []).find((s) => s.codec_type === 'video');
      const a = (j.streams ?? []).find((s) => s.codec_type === 'audio');
      const duration = Number(j.format?.duration ?? v?.duration ?? a?.duration ?? 0);
      resolve({
        ok: true,
        path: file,
        name: basename(file),
        kind,
        duration: Number.isFinite(duration) ? Math.round(duration * 1000) / 1000 : 0,
        width: v?.width ?? null,
        height: v?.height ?? null,
        fps: v?.r_frame_rate ?? null,
        hasAudio: Boolean(a),
        sizeMB: Math.round((Number(j.format?.size ?? statSync(file).size) / 1024 / 1024) * 10) / 10,
      });
    });
  });
}

export function emptyProject(name = '未命名工程') {
  const now = Date.now();
  return {
    schema: SCHEMA,
    id: `p-${now.toString(36)}`,
    name,
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 30,
    updatedAt: new Date().toISOString(),
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [] },
      { id: 't-v2', kind: 'video', name: '视频 2', clips: [] },
      { id: 't-v1', kind: 'video', name: '视频 1', clips: [] },
      { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
    ],
  };
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** 序列（嵌套用）：一个可以直接被引用的子时间线 */
function normalizeSequence(input, index) {
  const seq = {
    id: String(input?.id ?? `seq-${index}`),
    name: String(input?.name ?? `序列 ${index + 1}`).slice(0, 40),
    duration: Math.max(0.5, Number(input?.duration) || 5),
    tracks: [],
  };
  for (const [i, t] of (Array.isArray(input?.tracks) ? input.tracks : []).entries()) {
    const kind = ['video', 'audio', 'text'].includes(t?.kind) ? t.kind : 'video';
    const clips = (Array.isArray(t?.clips) ? t.clips : [])
      .map(normalizeClip)
      .filter((c) => (c.kind === 'text' ? c.text.length > 0 : Boolean(c.src || c.sequenceId)))
      .sort((a, b) => a.start - b.start);
    seq.tracks.push({ id: String(t?.id ?? `st-${i}`), kind, name: String(t?.name ?? `轨道 ${i + 1}`), clips });
  }
  const end = Math.max(0.5, ...seq.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)));
  seq.duration = Math.max(seq.duration, Math.ceil(end * 1000) / 1000);
  return seq;
}

/** 字幕样式：plain 白字黑边 / box 黑底条 / yellow 黄字 / boxed-blue 蓝底 */
export const CJK_OK = new Set(['plain', 'box', 'yellow', 'blue']);

/** 关键帧插值方式 */
export const EASINGS = ['linear', 'smooth'];

/** 色调滤镜 */
export const TONES = ['mono', 'sepia', 'cool', 'warm'];

/** 画幅预设 */
export const ASPECTS = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
};

function normalizeClip(c) {
  const start = Math.max(0, Number(c.start) || 0);
  const duration = Math.max(0.05, Number(c.duration) || 0.05);
  const clip = {
    id: String(c.id ?? `c-${Math.random().toString(36).slice(2, 9)}`),
    kind: c.kind === 'text' ? 'text'
      : c.kind === 'sequence' ? 'sequence'
        : (c.kind === 'audio' ? 'audio' : (c.kind === 'image' ? 'image' : 'video')),
    start: Math.round(start * 1000) / 1000,
    duration: Math.round(duration * 1000) / 1000,
    // 变速与反向：speed 改变取帧速率，reversed 倒着取，freeze 定格首帧
    speed: clampNum(c.speed ?? 1, 0.1, 8, 1),
    reversed: Boolean(c.reversed),
    freeze: Boolean(c.freeze),
    // 画面变换与不透明度
    transform: {
      x: clampNum(c.transform?.x ?? 0, -1, 1, 0),        // 相对画面宽度的偏移
      y: clampNum(c.transform?.y ?? 0, -1, 1, 0),
      scale: clampNum(c.transform?.scale ?? 1, 0.05, 4, 1),
      rotate: clampNum(c.transform?.rotate ?? 0, -360, 360, 0),
      opacity: clampNum(c.transform?.opacity ?? 1, 0, 1, 1),
    },
    // 淡入淡出（秒）与音量
    fadeIn: clampNum(c.fadeIn ?? 0, 0, 30, 0),
    fadeOut: clampNum(c.fadeOut ?? 0, 0, 30, 0),
    volume: clampNum(c.volume ?? 1, 0, 2, 1),
    muted: Boolean(c.muted),
  };

  // 闪避：这段是配乐，有人声时自动压低
  clip.duck = Boolean(c.duck);

  // 滤镜特效
  if (c.effects) {
    const vig = clampNum(c.effects.vignette ?? 0, 0, 1, 0);
    const grain = clampNum(c.effects.grain ?? 0, 0, 1, 0);
    const pix = clampNum(c.effects.pixelate ?? 1, 1, 40, 1);
    const tone = TONES.includes(c.effects.tone) ? c.effects.tone : '';
    if (vig > 0 || grain > 0 || pix > 1 || tone) {
      clip.effects = { vignette: vig, grain, pixelate: Math.round(pix), ...(tone ? { tone } : {}) };
    }
  }

  if (c.proxy) clip.proxy = String(c.proxy);   // 代理文件（预览用）

  // 图片缓慢推拉（Ken Burns）：缩放从 from 到 to，可带横纵摇移
  if (c.kenBurns && (clip.kind === 'image')) {
    const from = clampNum(c.kenBurns.from ?? 1, 0.5, 3, 1);
    const to = clampNum(c.kenBurns.to ?? 1.12, 0.5, 3, 1.12);
    const panX = clampNum(c.kenBurns.panX ?? 0, -0.5, 0.5, 0);
    const panY = clampNum(c.kenBurns.panY ?? 0, -0.5, 0.5, 0);
    // 只有缩放变化或摇移都为零时才丢掉
    if (Math.abs(to - from) > 0.005 || Math.abs(panX) > 0.001 || Math.abs(panY) > 0.001) {
      clip.kenBurns = { from, to, panX, panY };
    }
  }
  if (c.autoMusic) clip.autoMusic = true;      // 自动铺的音乐（预设要认它）

  // 速度曲线：从 from 线性变到 to（倍速），覆盖整段
  if (c.speedRamp && clip.kind !== 'text' && clip.kind !== 'image') {
    const from = clampNum(c.speedRamp.from ?? 1, 0.25, 4, 1);
    const to = clampNum(c.speedRamp.to ?? 1, 0.25, 4, 1);
    if (Math.abs(to - from) > 0.02) clip.speedRamp = { from, to };
  }

  // 词级时间：整句字幕里每个词的起止（相对片段起点）
  if (clip.kind === 'text' && Array.isArray(c.words) && c.words.length >= 2) {
    const words = c.words
      .filter((w) => String(w?.text ?? '').trim())
      .map((w) => ({
        text: String(w.text).trim().slice(0, 40),
        start: Math.round(clampNum(w.start, 0, clip.duration, 0) * 100) / 100,
        end: Math.round(clampNum(w.end, 0, clip.duration, 0) * 100) / 100,
      }))
      .sort((a, b) => a.start - b.start)
      .slice(0, 120);
    if (words.length >= 2) clip.words = words;
  }

  // 音量关键帧：[{t, v}]，t 是片段内秒数
  if (Array.isArray(c.volumeKeys) && c.volumeKeys.length) {
    const pts = c.volumeKeys
      .filter((k) => Number.isFinite(Number(k?.t)) && Number.isFinite(Number(k?.v)))
      .map((k) => ({
        t: Math.round(clampNum(k.t, 0, 3600, 0) * 100) / 100,
        v: clampNum(k.v, 0, 2, 1),
      }))
      .sort((a, b) => a.t - b.t);
    if (pts.length) clip.volumeKeys = pts.slice(0, 40);
  }

  // 画中画：宽高和位置都是画布比例（字幕不参与）；crop 是取源画面的哪一块
  if (c.frame && clip.kind !== 'text' && clip.kind !== 'sequence') {
    const width = clampNum(c.frame.width ?? 0.4, 0.05, 1, 0.4);
    const height = clampNum(c.frame.height ?? 0.36, 0.05, 1, 0.36);
    const x = clampNum(c.frame.x ?? 0.05, -0.5, 1, 0.05);
    const y = clampNum(c.frame.y ?? 0.06, -0.5, 1, 0.06);
    const radius = clampNum(c.frame.radius ?? 0, 0, 60, 0);
    const frame = { width, height, x, y, radius };
    const cr = c.frame.crop;
    if (cr && typeof cr === 'object') {
      const cx = clampNum(cr.x ?? 0, 0, 0.95, 0);
      const cy = clampNum(cr.y ?? 0, 0, 0.95, 0);
      const cw = clampNum(cr.w ?? 1, 0.05, Math.max(0.05, 1 - cx), 1);
      const ch = clampNum(cr.h ?? 1, 0.05, Math.max(0.05, 1 - cy), 1);
      if (cx > 0.001 || cy > 0.001 || cw < 0.999 || ch < 0.999) frame.crop = { x: cx, y: cy, w: cw, h: ch };
    }
    if (width < 0.999 || height < 0.999 || Math.abs(x) > 0.001 || Math.abs(y) > 0.001 || frame.crop) {
      clip.frame = frame;
    }
  }
  // 叠放次序：z 大的压在上面（同 z 按轨道/起点）
  const zOrder = Number(c.z);
  if (Number.isFinite(zOrder) && Math.abs(zOrder) > 0.001) {
    clip.z = Math.max(-50, Math.min(50, Math.round(zOrder)));
  }
  if (c.easing === 'smooth') clip.easing = 'smooth';   // 关键帧插值（默认线性，不存字段）

  // 联动分组：同组片段一起选中、一起移动、一起删
  if (c.groupId) clip.groupId = String(c.groupId).slice(0, 40);

  // 关键帧：t 相对片段起点，属性可插值
  const keys = Array.isArray(c.keys) ? c.keys : [];
  const baseRotate = clampNum(c.transform?.rotate ?? 0, -360, 360, 0);
  clip.keys = keys
    .map((k) => ({
      t: clampNum(k?.t ?? 0, 0, 3600, 0),
      scale: clampNum(k?.scale ?? 1, 0.05, 4, 1),
      x: clampNum(k?.x ?? 0, -1, 1, 0),
      y: clampNum(k?.y ?? 0, -1, 1, 0),
      opacity: clampNum(k?.opacity ?? 1, 0, 1, 1),
      rotate: clampNum(k?.rotate ?? baseRotate, -360, 360, 0),
      blur: clampNum(k?.blur ?? c.blur ?? 0, 0, 30, 0),
      vignette: clampNum(k?.vignette ?? c.effects?.vignette ?? 0, 0, 1, 0),
    }))
    .sort((a, b) => a.t - b.t);

  // 转场：作用在这段开头，和同轨前一段交叉
  const TYPES = ['dissolve', 'zoom', 'push', 'pushleft', 'slideup', 'pushdown', 'wipe', 'iris', 'flash', 'dipblack'];
  if (c.transitionIn && Number(c.transitionIn.duration) > 0) {
    clip.transitionIn = {
      type: TYPES.includes(c.transitionIn.type) ? c.transitionIn.type : 'dissolve',
      duration: clampNum(c.transitionIn.duration, 0.1, 5, 0.5),
    };
  }

  // 调色：1 = 原样
  clip.color = {
    brightness: clampNum(c.color?.brightness ?? 1, 0, 2, 1),
    contrast: clampNum(c.color?.contrast ?? 1, 0, 2, 1),
    saturation: clampNum(c.color?.saturation ?? 1, 0, 3, 1),
  };
  clip.blur = clampNum(c.blur ?? 0, 0, 60, 0);

  // 调色曲线：每个通道 2–6 个控制点，坐标 0..1
  const normPts = (pts, fallback) => {
    const list = Array.isArray(pts)
      ? pts
        .map((p) => ({ x: clampNum(p?.x ?? 0, 0, 1, 0), y: clampNum(p?.y ?? 0, 0, 1, 0) }))
        .sort((a, b) => a.x - b.x)
      : [];
    if (list.length < 2) return fallback;
    if (list[0].x > 0) list.unshift({ x: 0, y: list[0].y });
    if (list[list.length - 1].x < 1) list.push({ x: 1, y: list[list.length - 1].y });
    return list.slice(0, 8);
  };
  const cur = c.grade?.curves ?? {};
  const master = normPts(cur.master, null);
  const rC = normPts(cur.r, null);
  const gC = normPts(cur.g, null);
  const bC = normPts(cur.b, null);
  if (master || rC || gC || bC) {
    clip.grade = {
      curves: {
        ...(master ? { master } : {}),
        ...(rC ? { r: rC } : {}),
        ...(gC ? { g: gC } : {}),
        ...(bC ? { b: bC } : {}),
      },
    };
  } else {
    clip.grade = undefined;
  }
  if (c.grade?.lut) clip.grade = { ...(clip.grade ?? {}), lut: String(c.grade.lut) };

  // 抠像（纯色/绿幕）：颜色 + 相似度 + 边缘混合
  if (c.chroma?.on) {
    const hex = /^#[0-9a-fA-F]{6}$/.test(String(c.chroma.color ?? '')) ? String(c.chroma.color) : '#00ff00';
    clip.chroma = {
      on: true,
      color: hex,
      similarity: clampNum(c.chroma.similarity ?? 0.28, 0.01, 0.9, 0.28),
      blend: clampNum(c.chroma.blend ?? 0.12, 0, 0.5, 0.12),
    };
  }

  // 蒙版：none / circle / rect
  const mt = c.mask?.type;
  if (mt === 'circle' || mt === 'rect') {
    clip.mask = {
      type: mt,
      x: clampNum(c.mask.x ?? 0.5, -0.5, 1.5, 0.5),
      y: clampNum(c.mask.y ?? 0.5, -0.5, 1.5, 0.5),
      w: clampNum(c.mask.w ?? 0.6, 0.02, 2, 0.6),
      h: clampNum(c.mask.h ?? 0.6, 0.02, 2, 0.6),
      feather: clampNum(c.mask.feather ?? 0.2, 0, 1, 0.2),
      ...(Array.isArray(c.mask.track) && c.mask.track.length >= 2
        ? { track: c.mask.track.slice(0, 30).map((k) => ({ t: clampNum(k.t, 0, 3600, 0), x: clampNum(k.x, -0.5, 1.5, 0.5), y: clampNum(k.y, -0.5, 1.5, 0.5) })).sort((a, b) => a.t - b.t) }
        : {}),
    };
  } else if (mt === 'polygon') {
    const pts = (Array.isArray(c.mask.points) ? c.mask.points : [])
      .filter((pt) => Array.isArray(pt) && pt.length === 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1])))
      .map((pt) => [Math.round(clampNum(pt[0], 0, 1, 0) * 1000) / 1000, Math.round(clampNum(pt[1], 0, 1, 0) * 1000) / 1000])
      .slice(0, 60);
    if (pts.length >= 3) {
      clip.mask = {
        type: 'polygon',
        points: pts,
        feather: clampNum(c.mask.feather ?? 0.1, 0, 1, 0.1),
        ...(c.mask.file ? { file: String(c.mask.file) } : {}),
      };
    }
  }

  if (clip.kind === 'text') {
    clip.text = String(c.text ?? '');
    clip.text2 = String(c.text2 ?? '');      // 译文（第二行）
    clip.size = clampNum(c.size ?? 64, 16, 200, 64);
    clip.color = String(c.color ?? '#ffffff');
    clip.x = clampNum(c.x ?? 0.5, 0, 1, 0.5);   // 横向位置（0.5 = 居中），预览里拖动改这个
    clip.y = clampNum(c.y ?? 0.82, 0, 1, 0.82);
    if (CJK_OK.has(c.style)) clip.style = c.style;   // 单条字幕的样式覆盖
  } else if (clip.kind === 'sequence') {
    clip.sequenceId = String(c.sequenceId ?? '');
    clip.label = String(c.label ?? '序列').slice(0, 40);
  } else {
    clip.src = String(c.src ?? '');
    clip.in = Math.max(0, Number(c.in) || 0);
    clip.label = String(c.label ?? (clip.src ? basename(clip.src) : ''));
  }
  return clip;
}

/** 存盘前严格整理：不让脏数据进工程文件 */
export function normalizeProject(input) {
  const p = input ?? {};
  const base = emptyProject(String(p.name ?? '未命名工程'));
  const project = {
    schema: SCHEMA,
    id: String(p.id ?? base.id),
    name: String(p.name ?? base.name).slice(0, 60),
    width: Math.min(7680, Math.max(16, Number(p.width) || 1920)),
    height: Math.min(4320, Math.max(16, Number(p.height) || 1080)),
    fps: Math.min(120, Math.max(1, Number(p.fps) || 30)),
    duration: Math.max(1, Number(p.duration) || 30),
    updatedAt: new Date().toISOString(),
    markers: (Array.isArray(p.markers) ? p.markers : [])
      .map((m, i) => ({ id: String(m?.id ?? `m-${i}`), t: Math.max(0, Number(m?.t) || 0), label: String(m?.label ?? '') }))
      .sort((a, b) => a.t - b.t),
    tracks: [],
  };
  // 出片时间：工程列表里标「已出片」用，导出开始时写入
  if (p.lastExportAt) {
    const at = Date.parse(String(p.lastExportAt));
    if (Number.isFinite(at)) project.lastExportAt = new Date(at).toISOString();
  }

  const tracks = Array.isArray(p.tracks) ? p.tracks : [];
  for (const [i, t] of tracks.entries()) {
    const kind = ['video', 'audio', 'text'].includes(t?.kind) ? t.kind : 'video';
    const clips = (Array.isArray(t?.clips) ? t.clips : [])
      .map(normalizeClip)
      .filter((c) => (c.kind === 'text' ? c.text.length > 0 : c.kind === 'sequence' ? Boolean(c.sequenceId) : Boolean(c.src)))
      .sort((a, b) => a.start - b.start);
    project.tracks.push({
      id: String(t?.id ?? `t-${i}`),
      kind,
      name: String(t?.name ?? `轨道 ${i + 1}`).slice(0, 24),
      muted: Boolean(t?.muted),
      solo: Boolean(t?.solo),
      // 轨道高度/锁定要留住：拉高过的轨、锁住的轨下次打开还得是那样
      height: Math.min(220, Math.max(40, Math.round(Number(t?.height) || 56))),
      locked: Boolean(t?.locked),
      clips,
    });
  }
  // 有片段被推到 0 秒之前（裁剪、删除、助手改时间线都可能），整条线往右挪回来
  const minStart = Math.min(0, ...project.tracks.flatMap((tr) => tr.clips.map((c) => c.start ?? 0)));
  if (minStart < 0) {
    for (const tr of project.tracks) {
      for (const c of tr.clips) c.start = Math.round((c.start - minStart) * 1000) / 1000;
    }
  }
  if (!project.tracks.length) project.tracks = base.tracks;

  // 嵌套序列
  project.sequences = (Array.isArray(p.sequences) ? p.sequences : [])
    .map((s, i) => normalizeSequence(s, i))
    .filter((s) => s.tracks.some((t) => t.clips.length));

  // 画幅与填充方式
  if (ASPECTS[p.aspect]) project.aspect = p.aspect;
  project.fit = p.fit === 'cover' ? 'cover' : 'contain';
  if (project.aspect && ASPECTS[project.aspect]) {
    project.width = ASPECTS[project.aspect].width;
    project.height = ASPECTS[project.aspect].height;
  }

  // 全局字幕样式
  if (CJK_OK.has(p.captionStyle)) project.captionStyle = p.captionStyle;

  // 工程时长至少包住最后一个片段
  const end = Math.max(
    1,
    ...project.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)),
  );
  project.duration = Math.ceil(Math.max(project.duration, end) * 1000) / 1000;
  return project;
}

/** 换画幅：返回一个新工程，不动原对象 */
export function withAspect(project, aspect, fit) {
  const next = { ...project };
  if (aspect) next.aspect = aspect; else delete next.aspect;
  next.fit = fit === 'cover' ? 'cover' : 'contain';
  return normalizeProject(next);
}

export function projectPath(id) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error('工程 id 不合法');
  return join(PROJECT_ROOT, `${id}.json`);
}

export function saveProject(input) {
  const project = normalizeProject(input);
  mkdirSync(PROJECT_ROOT, { recursive: true });
  writeFileSync(projectPath(project.id), JSON.stringify(project, null, 2), 'utf8');
  return project;
}

export function loadProject(id) {
  const file = projectPath(id);
  if (!existsSync(file)) return null;
  return normalizeProject(JSON.parse(readFileSync(file, 'utf8')));
}

/** 这个工程出过几版、最近一版是哪个文件（导出文件名以工程 id 开头） */
function exportStats(projectId) {
  if (!projectId || !existsSync(P.EXPORT_ROOT)) return { count: 0, latest: null };
  try {
    const files = readdirSync(P.EXPORT_ROOT)
      .filter((f) => f.startsWith(`${projectId}-`) && f.endsWith('.mp4'))
      .map((f) => ({ f, t: statSync(join(P.EXPORT_ROOT, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    return { count: files.length, latest: files[0]?.f ?? null };
  } catch { return { count: 0, latest: null }; }
}

export function listProjects() {
  if (!existsSync(PROJECT_ROOT)) return [];
  return readdirSync(PROJECT_ROOT)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const full = join(PROJECT_ROOT, f);
      try {
        const j = JSON.parse(readFileSync(full, 'utf8'));
        const st = statSync(full);
        const id = String(j.id ?? f.replace('.json', ''));
        const ex = exportStats(id);
        return {
          id,
          name: j.name ?? f,
          duration: j.duration ?? 0,
          clips: (j.tracks ?? []).reduce((n, t) => n + (t.clips?.length ?? 0), 0),
          mtime: st.mtimeMs,
          updatedAt: j.updatedAt ?? new Date(st.mtimeMs).toISOString(),
          lastExportAt: j.lastExportAt ?? null,
          exports: ex.count,
          lastExportFile: ex.latest,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.mtime - a.mtime);
}
