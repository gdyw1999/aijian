// 时间线编辑操作（纯函数，可在 Node 里测）
// 所有 op 都作用在 project 对象上并返回一段说明，便于回给助手
import { normalizeProject, probeMedia } from './project.mjs';
import { makeProxy, shouldProxy } from './proxy.mjs';
import { applyPreset, getPreset } from './preset.mjs';
import { checkLut } from './lut.mjs';

const R = (n) => Math.round(n * 1000) / 1000;

function eachClip(project, fn) {
  for (const track of project.tracks) {
    for (const clip of track.clips) fn(clip, track);
  }
}

/** 所有片段里最晚的终点 */
export function projectEnd(project) {
  return Math.max(0, ...project.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)));
}

/** 剪掉开头 N 秒：内容入点后移，整条时间线左移 */
export function cutHead(project, seconds) {
  const s = Number(seconds) || 0;
  if (s <= 0) return { ok: false, reason: '秒数要大于 0' };

  for (const track of project.tracks) {
    const kept = [];
    for (const clip of track.clips) {
      const end = clip.start + clip.duration;
      if (end <= s) continue; // 整段都在被剪掉的区间
      const overlap = Math.max(0, s - clip.start);
      const speed = clip.speed || 1;
      clip.start = R(Math.max(0, clip.start - s));
      if (clip.kind !== 'text') clip.in = R((clip.in ?? 0) + overlap * speed);
      clip.duration = R(clip.duration - overlap);
      kept.push(clip);
    }
    track.clips = kept;
  }
  project.duration = Math.max(1, R(projectEnd(project)));
  return { ok: true, message: `已剪掉开头 ${s}s` };
}

/** 删掉一段区间（波纹删除：后面的片段整体前移） */
export function deleteRange(project, start, end) {
  const a = Math.max(0, Number(start) || 0);
  const b = Math.max(a, Number(end) || 0);
  const len = R(b - a);
  if (len <= 0) return { ok: false, reason: '区间长度要大于 0' };

  for (const track of project.tracks) {
    const kept = [];
    for (const clip of track.clips) {
      const cs = clip.start;
      const ce = clip.start + clip.duration;
      if (ce <= a) { kept.push(clip); continue; }
      if (cs >= b) { clip.start = R(cs - len); kept.push(clip); continue; }
      // 与删除区间相交：保留左边一段和右边一段
      const speed = clip.speed || 1;
      if (cs < a) {
        const left = { ...clip, duration: R(a - cs) };
        kept.push(left);
      }
      if (ce > b) {
        const rightOverlap = b - cs;
        const right = {
          ...clip,
          id: `${clip.id}-r${Math.random().toString(36).slice(2, 6)}`,
          start: R(a),
          in: clip.kind === 'text' ? (clip.in ?? 0) : R((clip.in ?? 0) + rightOverlap * speed),
          duration: R(ce - b),
        };
        kept.push(right);
      }
    }
    track.clips = kept.sort((x, y) => x.start - y.start);
  }
  project.duration = Math.max(1, R(projectEnd(project)));
  return { ok: true, message: `已删除 ${a}s–${b}s` };
}

/** 改片段属性 */
export function setClip(project, clipId, patch) {
  let hit = null;
  eachClip(project, (clip) => { if (clip.id === clipId) hit = clip; });
  if (!hit) return { ok: false, reason: `没有片段 ${clipId}` };
  const allow = ['text', 'text2', 'color', 'y', 'size', 'volume', 'muted', 'speed', 'blur', 'fadeIn', 'fadeOut', 'style', 'easing'];
  const applied = {};
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (!allow.includes(k)) continue;
    hit[k] = v;
    applied[k] = v;
  }
  return { ok: true, message: `已改 ${clipId}：${Object.keys(applied).join('、') || '无字段'}` };
}

/** 移动片段 */
export function moveClip(project, clipId, start) {
  let hit = null;
  eachClip(project, (clip) => { if (clip.id === clipId) hit = clip; });
  if (!hit) return { ok: false, reason: `没有片段 ${clipId}` };
  hit.start = R(Math.max(0, Number(start) || 0));
  project.duration = Math.max(project.duration, R(projectEnd(project)));
  return { ok: true, message: `已把 ${clipId} 移到 ${hit.start}s` };
}

/** 加一条字幕 */
export function addCaption(project, { text, text2 = '', start = 0, duration = 2.5, size = 64, y = 0.82 } = {}) {
  const track = project.tracks.find((t) => t.kind === 'text');
  if (!track) return { ok: false, reason: '没有字幕轨' };
  if (!text) return { ok: false, reason: '缺少文字' };
  const clip = {
    id: `s-${Math.random().toString(36).slice(2, 9)}`,
    kind: 'text',
    text: String(text),
    text2: String(text2),
    start: R(Math.max(0, Number(start) || 0)),
    duration: R(Math.max(0.3, Number(duration) || 2.5)),
    size,
    color: '#ffffff',
    y,
    speed: 1,
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
  };
  track.clips.push(clip);
  track.clips.sort((a, b) => a.start - b.start);
  project.duration = Math.max(project.duration, R(projectEnd(project)));
  return { ok: true, message: `已加字幕「${text}」`, clipId: clip.id };
}

const OPS = { cut_head: (p, a) => cutHead(p, a.seconds), delete_range: (p, a) => deleteRange(p, a.start, a.end), set_clip: (p, a) => setClip(p, a.clipId, a.patch), move_clip: (p, a) => moveClip(p, a.clipId, a.start), add_caption: (p, a) => addCaption(p, a) };

// ── 下面是后加的一批操作（转场/特效/调色/蒙版/关键帧/标记…）──────────

function findClip(project, id) {
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === id);
    if (clip) return { clip, track };
  }
  return null;
}

function withClip(project, id, fn) {
  const hit = findClip(project, id);
  if (!hit) return { ok: false, reason: `没有片段 ${id}` };
  const r = fn(hit.clip, hit.track);
  project.duration = Math.max(project.duration, R(projectEnd(project)));
  return r ?? { ok: true, message: `已更新 ${id}` };
}

const TRANSITIONS = ['dissolve', 'zoom', 'push', 'wipe', 'flash'];

/** 加/改转场 */
export function setTransition(project, clipId, type = 'dissolve', duration = 0.6) {
  return withClip(project, clipId, (clip) => {
    if (!TRANSITIONS.includes(type)) return { ok: false, reason: `转场类型只支持 ${TRANSITIONS.join('/')}` };
    clip.transitionIn = { type, duration: Math.min(5, Math.max(0.1, Number(duration) || 0.6)) };
    return { ok: true, message: `已给 ${clipId} 加 ${type} 转场 ${clip.transitionIn.duration}s` };
  });
}

export function removeTransition(project, clipId) {
  return withClip(project, clipId, (clip) => {
    delete clip.transitionIn;
    return { ok: true, message: `已去掉 ${clipId} 的转场` };
  });
}

/** 特效：暗角 / 颗粒 / 像素化 */
export function setEffect(project, clipId, effects = {}) {
  return withClip(project, clipId, (clip) => {
    const next = { ...(clip.effects ?? {}), ...effects };
    for (const k of Object.keys(next)) {
      // 0 表示关掉；像素化 1（或更小）等于没效果
      if (next[k] === 0 || next[k] === null) { delete next[k]; continue; }
      if (k === 'pixelate' && Number(next[k]) <= 1) delete next[k];
    }
    clip.effects = Object.keys(next).length ? next : undefined;
    return { ok: true, message: `已设置 ${clipId} 特效：${Object.keys(next).join('、') || '清空'}` };
  });
}

/** 三段式调色 */
export function setColor(project, clipId, color = {}) {
  return withClip(project, clipId, (clip) => {
    const next = { brightness: 1, contrast: 1, saturation: 1, ...(clip.color ?? {}) };
    for (const k of ['brightness', 'contrast', 'saturation']) {
      if (color[k] !== undefined) next[k] = Math.max(0, Number(color[k]));
    }
    clip.color = next;
    return { ok: true, message: `已调 ${clipId}：亮度 ${next.brightness} 对比 ${next.contrast} 饱和 ${next.saturation}` };
  });
}

/** 曲线：channel = master/r/g/b，points = [[x,y],…] */
export function setCurve(project, clipId, channel = 'master', points = []) {
  return withClip(project, clipId, (clip) => {
    if (!['master', 'r', 'g', 'b'].includes(channel)) return { ok: false, reason: '通道只能是 master/r/g/b' };
    const pts = (Array.isArray(points) ? points : [])
      .map((p) => (Array.isArray(p) ? { x: Number(p[0]), y: Number(p[1]) } : { x: Number(p?.x), y: Number(p?.y) }))
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      .sort((a, b) => a.x - b.x);
    if (pts.length < 2) return { ok: false, reason: '至少两个点' };
    const grade = clip.grade ?? (clip.grade = {});
    const curves = grade.curves ?? (grade.curves = {});
    curves[channel] = pts;
    return { ok: true, message: `已给 ${clipId} 的 ${channel} 通道设了 ${pts.length} 个点` };
  });
}

/** 蒙版 */
export function setMask(project, clipId, mask = {}) {
  return withClip(project, clipId, (clip) => {
    if (!mask.type || mask.type === 'none') {
      delete clip.mask;
      return { ok: true, message: `已去掉 ${clipId} 的蒙版` };
    }
    if (!['circle', 'rect'].includes(mask.type)) return { ok: false, reason: '蒙版只支持 circle/rect/none' };
    clip.mask = {
      type: mask.type,
      x: mask.x ?? 0.5,
      y: mask.y ?? 0.5,
      w: mask.w ?? 0.6,
      h: mask.h ?? 0.6,
      feather: mask.feather ?? 0.2,
    };
    return { ok: true, message: `已给 ${clipId} 加${mask.type === 'circle' ? '圆形' : '矩形'}蒙版` };
  });
}

/** 变速 / 倒放 / 定格 */
export function setSpeed(project, clipId, { speed = 1, reversed, freeze } = {}) {
  return withClip(project, clipId, (clip) => {
    if (clip.kind === 'text') return { ok: false, reason: '字幕没有变速' };
    clip.speed = Math.min(8, Math.max(0.1, Number(speed) || 1));
    if (reversed !== undefined) clip.reversed = Boolean(reversed);
    if (freeze !== undefined) clip.freeze = Boolean(freeze);
    return { ok: true, message: `已把 ${clipId} 设为 ${clip.speed}×${clip.reversed ? '（倒放）' : ''}${clip.freeze ? '（定格）' : ''}` };
  });
}

/** 音量 / 静音 / 闪避 */
export function setVolume(project, clipId, { volume, muted, duck } = {}) {
  return withClip(project, clipId, (clip) => {
    if (volume !== undefined) clip.volume = Math.min(2, Math.max(0, Number(volume)));
    if (muted !== undefined) clip.muted = Boolean(muted);
    if (duck !== undefined) clip.duck = Boolean(duck);
    return { ok: true, message: `已调 ${clipId} 音量 ${clip.volume ?? 1}${clip.muted ? '（静音）' : ''}${clip.duck ? '（闪避）' : ''}` };
  });
}

/** 淡入淡出 / 模糊 */
export function setFade(project, clipId, { fadeIn, fadeOut, blur } = {}) {
  return withClip(project, clipId, (clip) => {
    if (fadeIn !== undefined) clip.fadeIn = Math.max(0, Number(fadeIn));
    if (fadeOut !== undefined) clip.fadeOut = Math.max(0, Number(fadeOut));
    if (blur !== undefined) clip.blur = Math.min(60, Math.max(0, Number(blur)));
    return { ok: true, message: `已设置 ${clipId} 淡入 ${clip.fadeIn ?? 0}s / 淡出 ${clip.fadeOut ?? 0}s / 模糊 ${clip.blur ?? 0}` };
  });
}

/** 变换 */
export function setTransform(project, clipId, patch = {}) {
  return withClip(project, clipId, (clip) => {
    const tr = clip.transform ?? (clip.transform = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 });
    for (const k of ['x', 'y', 'scale', 'rotate', 'opacity']) {
      if (patch[k] !== undefined) tr[k] = Number(patch[k]);
    }
    return { ok: true, message: `已改 ${clipId} 变换` };
  });
}

/** 关键帧：加一个点 / 清空 */
export function addKeyframe(project, clipId, { t = 0, scale = 1, x = 0, y = 0, opacity = 1 } = {}) {
  return withClip(project, clipId, (clip) => {
    const keys = clip.keys ?? (clip.keys = []);
    const tt = Math.max(0, Number(t) || 0);
    const idx = keys.findIndex((k) => Math.abs(k.t - tt) < 0.01);
    const key = { t: tt, scale: Number(scale), x: Number(x), y: Number(y), opacity: Number(opacity) };
    if (idx >= 0) keys[idx] = key; else keys.push(key);
    keys.sort((a, b) => a.t - b.t);
    return { ok: true, message: `已在 ${clipId} 的 ${tt}s 处打关键帧（共 ${keys.length} 个）` };
  });
}

export function clearKeyframes(project, clipId) {
  return withClip(project, clipId, (clip) => {
    clip.keys = [];
    return { ok: true, message: `已清空 ${clipId} 的关键帧` };
  });
}

/** 在某个时间点切开片段 */
export function splitClip(project, clipId, at) {
  const hit = findClip(project, clipId);
  if (!hit) return { ok: false, reason: `没有片段 ${clipId}` };
  const { clip, track } = hit;
  const t = R(Number(at) || 0);
  if (t <= clip.start + 0.05 || t >= clip.start + clip.duration - 0.05) {
    return { ok: false, reason: `切开点要在片段内部（${R(clip.start)}–${R(clip.start + clip.duration)}s）` };
  }
  const leftDur = R(t - clip.start);
  const right = {
    ...JSON.parse(JSON.stringify(clip)),
    id: `${clip.id}-b${Math.random().toString(36).slice(2, 6)}`,
    start: t,
    duration: R(clip.duration - leftDur),
  };
  if (clip.kind !== 'text') right.in = R((clip.in ?? 0) + leftDur * (clip.speed || 1));
  clip.duration = leftDur;
  track.clips.push(right);
  track.clips.sort((a, b) => a.start - b.start);
  return { ok: true, message: `已在 ${t}s 处把 ${clipId} 切成两段`, clipId: right.id };
}

/** 复制片段（放到它后面） */
export function duplicateClip(project, clipId) {
  const hit = findClip(project, clipId);
  if (!hit) return { ok: false, reason: `没有片段 ${clipId}` };
  const { clip, track } = hit;
  const copy = {
    ...JSON.parse(JSON.stringify(clip)),
    id: `${clip.id}-c${Math.random().toString(36).slice(2, 6)}`,
    start: R(clip.start + clip.duration),
  };
  track.clips.push(copy);
  track.clips.sort((a, b) => a.start - b.start);
  project.duration = Math.max(project.duration, R(projectEnd(project)));
  return { ok: true, message: `已复制 ${clipId}`, clipId: copy.id };
}

/** 整条时间线平移 */
export function shiftAll(project, seconds) {
  const d = R(Number(seconds) || 0);
  if (!d) return { ok: false, reason: '偏移为 0' };
  for (const track of project.tracks) {
    for (const clip of track.clips) clip.start = R(Math.max(0, clip.start + d));
  }
  project.duration = Math.max(1, R(projectEnd(project)));
  return { ok: true, message: `整条时间线平移 ${d}s` };
}

/** 标记 */
export function addMarker(project, { t = 0, label = '' } = {}) {
  const markers = project.markers ?? (project.markers = []);
  markers.push({ id: `m-${Math.random().toString(36).slice(2, 7)}`, t: R(Math.max(0, Number(t) || 0)), label: String(label) });
  markers.sort((a, b) => a.t - b.t);
  return { ok: true, message: `已在 ${R(t)}s 加标记` };
}

export function removeMarker(project, t) {
  const tt = Number(t) || 0;
  const before = (project.markers ?? []).length;
  project.markers = (project.markers ?? []).filter((m) => Math.abs(m.t - tt) > 0.05);
  return { ok: project.markers.length < before, message: `已删除 ${R(tt)}s 附近的标记` };
}

/** 分组 */
export function groupClips(project, clipIds = []) {
  const ids = new Set(Array.isArray(clipIds) ? clipIds : []);
  if (ids.size < 2) return { ok: false, reason: '至少要两个片段' };
  const gid = `grp-${Math.random().toString(36).slice(2, 8)}`;
  let n = 0;
  eachClip(project, (clip) => { if (ids.has(clip.id)) { clip.groupId = gid; n += 1; } });
  return { ok: true, message: `已把 ${n} 个片段成组` };
}

export function ungroupClips(project, clipId) {
  const hit = findClip(project, clipId);
  if (!hit?.clip.groupId) return { ok: false, reason: `${clipId} 不在组里` };
  const gid = hit.clip.groupId;
  let n = 0;
  eachClip(project, (clip) => { if (clip.groupId === gid) { delete clip.groupId; n += 1; } });
  return { ok: true, message: `已解组 ${n} 个片段` };
}

/** 导入素材：探测真实时长，按类型落到对应轨道 */
export async function importMedia(project, { src, start = 0, duration, trackKind, label } = {}) {
  if (!src) return { ok: false, reason: '缺少素材路径' };
  const probe = await probeMedia(src);
  if (!probe.ok) return { ok: false, reason: probe.error ?? '读不出素材' };

  const kind = trackKind && ['video', 'audio'].includes(trackKind) ? trackKind : (probe.kind === 'audio' ? 'audio' : 'video');
  let track = project.tracks.find((t) => t.kind === kind);
  if (!track) {
    track = { id: `t-${kind}-${Math.random().toString(36).slice(2, 6)}`, kind, name: kind === 'audio' ? '音频' : '视频', clips: [] };
    project.tracks.push(track);
  }

  const dur = R(Math.min(Number(duration) || probe.duration || 5, probe.duration || 999));
  const clip = {
    id: `m-${Math.random().toString(36).slice(2, 9)}`,
    kind: probe.kind === 'image' ? 'image' : (probe.kind === 'audio' && kind === 'audio' ? 'audio' : 'video'),
    src,
    label: String(label ?? probe.name).slice(0, 40),
    start: R(Math.max(0, Number(start) || 0)),
    in: 0,
    duration: dur,
    srcDuration: probe.duration,
    speed: 1,
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
  };
  track.clips.push(clip);
  track.clips.sort((a, b) => a.start - b.start);
  project.duration = Math.max(project.duration, R(projectEnd(project)));
  return { ok: true, message: `已导入「${probe.name}」到${track.name}（${dur}s）`, clipId: clip.id };
}

/** 加一条轨道 */
export function addTrack(project, { kind = 'video', name } = {}) {
  if (!['video', 'audio', 'text'].includes(kind)) return { ok: false, reason: '轨道类型只能是 video/audio/text' };
  const count = project.tracks.filter((t) => t.kind === kind).length;
  const track = {
    id: `t-${kind}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    name: String(name ?? `${kind === 'video' ? '视频' : kind === 'audio' ? '音频' : '字幕'} ${count + 1}`).slice(0, 24),
    clips: [],
  };
  project.tracks.push(track);
  return { ok: true, message: `已加轨道「${track.name}」`, trackId: track.id };
}

/** 打包成嵌套序列：把与选定片段同窗口的片段收进去 */
export function packSequence(project, clipId, name) {
  const hit = findClip(project, clipId);
  if (!hit) return { ok: false, reason: `没有片段 ${clipId}` };
  const { clip, track } = hit;
  if (clip.kind === 'sequence') return { ok: false, reason: '这已经是序列了' };

  const start = clip.start;
  const end = clip.start + clip.duration;
  const seq = {
    id: `seq-${Math.random().toString(36).slice(2, 8)}`,
    name: String(name ?? `序列 ${(project.sequences?.length ?? 0) + 1}`).slice(0, 40),
    duration: R(end - start),
    tracks: [],
  };

  for (const t of project.tracks) {
    const kids = t.clips.filter((c) => c.start < end && c.start + c.duration > start);
    if (!kids.length) continue;
    seq.tracks.push({
      id: `st-${Math.random().toString(36).slice(2, 6)}`,
      kind: t.kind,
      name: t.name,
      clips: kids.map((c) => ({
        ...JSON.parse(JSON.stringify(c)),
        id: `${c.id}-in-${Math.random().toString(36).slice(2, 5)}`,
        start: R(c.start - start),
        in: R((c.in ?? 0) + Math.max(0, start - c.start)),
        duration: R(Math.min(end, c.start + c.duration) - Math.max(start, c.start)),
      })),
    });
    t.clips = t.clips.filter((c) => !kids.includes(c));
  }

  (project.sequences ?? (project.sequences = [])).push(seq);
  const packed = {
    id: `cq-${Math.random().toString(36).slice(2, 7)}`,
    kind: 'sequence',
    sequenceId: seq.id,
    label: seq.name,
    start,
    in: 0,
    duration: seq.duration,
    speed: 1,
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
  };
  track.clips.push(packed);
  track.clips.sort((a, b) => a.start - b.start);
  return { ok: true, message: `已打包成「${seq.name}」`, clipId: packed.id, sequenceId: seq.id };
}

/** 自动配乐：按工程时长把音乐循环铺满，可挂闪避 */
export async function addMusic(project, { src, volume = 0.35, duck = true, fadeIn = 1, fadeOut = 1.5 } = {}) {
  if (!src) return { ok: false, reason: '缺少音乐路径' };
  const probe = await probeMedia(src);
  if (!probe.ok) return { ok: false, reason: probe.error ?? '读不出音乐' };
  if (!(probe.duration > 0.3)) return { ok: false, reason: '音乐太短或读不出时长' };

  const total = Math.max(1, R(project.duration || projectEnd(project)));
  const track = project.tracks.find((t) => t.kind === 'audio');
  if (!track) return { ok: false, reason: '没有音频轨' };

  // 先清掉上一次自动铺的音乐，避免叠两层
  track.clips = track.clips.filter((c) => !c.autoMusic);

  const music = probe.duration;
  const count = Math.max(1, Math.ceil(total / music));
  const clips = [];
  let cursor = 0;
  for (let i = 0; i < count; i += 1) {
    const dur = R(Math.min(music, total - cursor));
    if (dur <= 0.15) break;
    clips.push({
      id: `mus-${Math.random().toString(36).slice(2, 8)}`,
      kind: 'audio',
      src,
      label: String(probe.name ?? '音乐').slice(0, 40),
      start: R(cursor),
      in: 0,
      duration: dur,
      srcDuration: probe.duration,
      speed: 1,
      volume: Math.min(2, Math.max(0, Number(volume) || 0.35)),
      duck: Boolean(duck),
      autoMusic: true,
      fadeIn: i === 0 ? Math.max(0, Number(fadeIn) || 0) : 0,
      fadeOut: i === count - 1 ? Math.max(0, Number(fadeOut) || 0) : 0,
    });
    cursor = R(cursor + dur);
  }

  track.clips.push(...clips);
  track.clips.sort((a, b) => a.start - b.start);
  return {
    ok: true,
    message: `配乐铺了 ${clips.length} 段（${R(cursor)}s${duck ? '，有人声时自动压低' : ''}）`,
    clipIds: clips.map((c) => c.id),
  };
}

/** 给片段做代理（预览用低分辨率，出片仍用原片） */
export async function makeClipProxy(project, clipId) {
  const targets = clipId
    ? [findClip(project, clipId)?.clip].filter(Boolean)
    : project.tracks.flatMap((t) => t.clips).filter((c) => c.src);

  if (!targets.length) return { ok: false, reason: '没有可做代理的片段' };

  let made = 0;
  let cached = 0;
  let small = 0;
  const failed = [];

  for (const clip of targets) {
    if (clip.kind === 'text' || clip.kind === 'sequence') continue;
    // 指定单个片段时强制做；批量时只处理大素材
    if (!clipId) {
      const info = await probeMedia(clip.src);
      if (!info.ok || !shouldProxy(info)) { small += 1; continue; }
    }
    const r = await makeProxy(clip.src);
    if (!r.ok) { failed.push(`${clip.id}: ${r.error}`); continue; }
    clip.proxy = r.path;
    if (r.cached) cached += 1; else made += 1;
  }

  if (!made && !cached) {
    if (small && !failed.length) return { ok: true, message: `素材都不大（≤1080p），不用代理：${small} 个片段已跳过` };
    return { ok: false, reason: failed[0] ?? '代理生成失败' };
  }
  const bits = [`新生成 ${made} 个`];
  if (cached) bits.push(`命中缓存 ${cached} 个`);
  if (small) bits.push(`跳过小素材 ${small} 个`);
  if (failed.length) bits.push(`失败 ${failed.length} 个`);
  return { ok: true, message: `代理就绪：${bits.join('，')}` };
}

/** 套用预设（按 id 或直接给预设对象） */
export function usePreset(project, { presetId, preset, overwrite = false, addTransitions = false } = {}) {
  const p = preset ?? (presetId ? getPreset(presetId)?.preset : null);
  if (!p) return { ok: false, reason: `没有预设 ${presetId ?? ''}` };
  return applyPreset(project, p, { overwrite, addTransitions });
}

/** 图片推拉（Ken Burns） */
export function setKenBurns(project, clipId, { from = 1, to = 1.12, panX = 0, panY = 0 } = {}) {
  return withClip(project, clipId, (clip) => {
    if (clip.kind !== 'image') return { ok: false, reason: '只有图片能加推拉' };
    const a = Math.min(3, Math.max(0.5, Number(from) || 1));
    const b = Math.min(3, Math.max(0.5, Number(to) || 1.12));
    clip.kenBurns = { from: a, to: b, panX: Number(panX) || 0, panY: Number(panY) || 0 };
    return { ok: true, message: `推拉：${a}× → ${b}×` };
  });
}

/** 设置/清除 LUT */
export function setLut(project, clipId, { path = '' } = {}) {
  return withClip(project, clipId, (clip) => {
    if (!path) {
      if (clip.grade?.lut) {
        delete clip.grade.lut;
        if (!Object.keys(clip.grade).length) clip.grade = undefined;
      }
      return { ok: true, message: '已清除 LUT' };
    }
    const r = checkLut(path);
    if (!r.ok) return { ok: false, reason: `LUT 不可用：${r.error}` };
    clip.grade = { ...(clip.grade ?? {}), lut: path };
    return { ok: true, message: `LUT：${r.name}（${r.size} 级）` };
  });
}

/** 画中画框 */
export function setFrame(project, clipId, { width, height, x, y, radius } = {}) {
  return withClip(project, clipId, (clip) => {
    if (clip.kind === 'text') return { ok: false, reason: '字幕不能做画中画' };
    if (width === 0 && height === 0) {
      delete clip.frame;
      return { ok: true, message: '已取消画中画' };
    }
    const cur = clip.frame ?? { width: 0.4, height: 0.36, x: 0.05, y: 0.06, radius: 0 };
    const next = {
      width: Number(width ?? cur.width),
      height: Number(height ?? cur.height),
      x: Number(x ?? cur.x),
      y: Number(y ?? cur.y),
      radius: Number(radius ?? cur.radius ?? 0),
    };
    clip.frame = next;
    return { ok: true, message: `画中画：${Math.round(next.width * 100)}% × ${Math.round(next.height * 100)}%，位置 ${Math.round(next.x * 100)}%/${Math.round(next.y * 100)}%` };
  });
}

/** 设置音量关键帧（t 是片段内秒数，v 是 0–2 的倍数） */
export function setVolumeKeys(project, clipId, { keys = [] } = {}) {
  return withClip(project, clipId, (clip) => {
    if (!Array.isArray(keys) || !keys.length) {
      delete clip.volumeKeys;
      return { ok: true, message: '已清空音量关键帧' };
    }
    const pts = keys
      .filter((k) => Number.isFinite(Number(k?.t)) && Number.isFinite(Number(k?.v)))
      .map((k) => ({ t: Math.round(Math.max(0, Number(k.t)) * 100) / 100, v: Math.min(2, Math.max(0, Number(k.v))) }))
      .sort((a, b) => a.t - b.t)
      .slice(0, 40);
    if (!pts.length) return { ok: false, reason: '没有有效的关键帧' };
    clip.volumeKeys = pts;
    return { ok: true, message: `音量关键帧 ${pts.length} 个` };
  });
}

/** 轨道静音 / 独奏 */
export function setTrack(project, trackId, { muted, solo, name } = {}) {
  const track = project.tracks.find((t) => t.id === trackId);
  if (!track) return { ok: false, reason: '没有这条轨道' };
  if (muted !== undefined) track.muted = Boolean(muted);
  if (solo !== undefined) track.solo = Boolean(solo);
  if (name !== undefined) track.name = String(name).slice(0, 24);
  return { ok: true, message: `轨道 ${track.name}：${track.muted ? '静音 ' : ''}${track.solo ? '独奏 ' : ''}`.trim() };
}

Object.assign(OPS, {
  set_volume_keys: (p, a) => setVolumeKeys(p, a.clipId, a),
  set_track: (p, a) => setTrack(p, a.trackId, a),
  set_frame: (p, a) => setFrame(p, a.clipId, a),
  set_lut: (p, a) => setLut(p, a.clipId, a),
  set_easing: (p, a) => withClip(p, a.clipId, (clip) => {
    const v = a.easing === 'smooth' ? 'smooth' : 'linear';
    if (v === 'linear') delete clip.easing; else clip.easing = v;
    return { ok: true, message: `关键帧缓动：${v === 'smooth' ? '柔和' : '线性'}` };
  }),
  set_kenburns: (p, a) => setKenBurns(p, a.clipId, a),
  apply_preset: (p, a) => usePreset(p, a),
  import_media: (p, a) => importMedia(p, a),
  add_music: (p, a) => addMusic(p, a),
  make_proxy: (p, a) => makeClipProxy(p, a.clipId),
  add_track: (p, a) => addTrack(p, a),
  pack_sequence: (p, a) => packSequence(p, a.clipId, a.name),
  set_transition: (p, a) => setTransition(p, a.clipId, a.type, a.duration),
  remove_transition: (p, a) => removeTransition(p, a.clipId),
  set_effect: (p, a) => setEffect(p, a.clipId, a.effects ?? a),
  set_color: (p, a) => setColor(p, a.clipId, a),
  set_curve: (p, a) => setCurve(p, a.clipId, a.channel, a.points),
  set_mask: (p, a) => setMask(p, a.clipId, a),
  set_speed: (p, a) => setSpeed(p, a.clipId, a),
  set_volume: (p, a) => setVolume(p, a.clipId, a),
  set_fade: (p, a) => setFade(p, a.clipId, a),
  set_transform: (p, a) => setTransform(p, a.clipId, a),
  add_keyframe: (p, a) => addKeyframe(p, a.clipId, a),
  clear_keyframes: (p, a) => clearKeyframes(p, a.clipId),
  split_clip: (p, a) => splitClip(p, a.clipId, a.at),
  duplicate_clip: (p, a) => duplicateClip(p, a.clipId),
  shift_all: (p, a) => shiftAll(p, a.seconds),
  add_marker: (p, a) => addMarker(p, a),
  remove_marker: (p, a) => removeMarker(p, a.t),
  group_clips: (p, a) => groupClips(p, a.clipIds),
  ungroup: (p, a) => ungroupClips(p, a.clipId),
});

/** 批量执行；返回整理后的工程 + 每条结果（async：import_media 要探测素材） */
export async function applyOps(project, ops) {
  let next = normalizeProject(project);
  const results = [];
  for (const op of Array.isArray(ops) ? ops : []) {
    const fn = OPS[op?.name];
    if (!fn) { results.push({ ok: false, name: op?.name, reason: '不认识的操作' }); continue; }
    try {
      const r = await fn(next, op.params ?? op.args ?? {});
      results.push({ ok: r.ok !== false, name: op.name, message: r.message ?? '', reason: r.reason, clipId: r.clipId });
      next = normalizeProject(next);
    } catch (e) {
      results.push({ ok: false, name: op.name, reason: e.message });
    }
  }
  return { project: next, results };
}

/** 给助手看的操作说明 */
export function opsDoc() {
  return [
    '可用操作（POST /api/editor/apply，body: { id, ops: [{name, params}] }）：',
    '时间线   cut_head {seconds} | delete_range {start,end} | shift_all {seconds} | split_clip {clipId,at} | duplicate_clip {clipId}',
    '片段     move_clip {clipId,start} | set_clip {clipId,patch} | set_transform {clipId,scale,x,y,rotate,opacity} | set_speed {clipId,speed,reversed,freeze}',
    '声音     set_volume {clipId,volume,muted,duck} | set_volume_keys {clipId,keys:[{t,v}]} | set_track {trackId,muted,solo} | set_fade {clipId,fadeIn,fadeOut,blur}',
    '画面     set_color {clipId,brightness,contrast,saturation} | set_curve {clipId,channel:master|r|g|b,points:[[x,y],…]}',
    '         set_mask {clipId,type:circle|rect|none,x,y,w,h,feather} | set_effect {clipId,effects:{vignette,grain,pixelate}}',
    '转场     set_transition {clipId,type:dissolve|zoom|push|wipe|flash,duration} | remove_transition {clipId}',
    '动画     add_keyframe {clipId,t,scale,x,y,opacity} | clear_keyframes {clipId} | set_easing {clipId,easing:linear|smooth}',
    '图片     set_kenburns {clipId,from,to}  缓慢推拉（Ken Burns）',
    '字幕     add_caption {text,start,duration} | set_clip {clipId,{text,text2,color,size,y}}',
    '组织     group_clips {clipIds:[…]} | ungroup {clipId} | add_marker {t,label} | remove_marker {t}',
    '工程     import_media {src,start,duration} | add_track {kind:video|audio|text,name} | pack_sequence {clipId,name}',
    '配乐     add_music {src,volume,duck,fadeIn,fadeOut}  按工程时长循环铺满，duck=true 时有人声自动压低',
    '素材     make_proxy {clipId?}  给大素材生成 720p 代理（预览用代理，出片仍用原片）',
    '观感     apply_preset {presetId,overwrite,addTransitions}  把成片预设套到当前工程',
    '调色     set_lut {clipId,path}  套 .cube LUT（path 传空字符串即清除）',
    '画面     set_frame {clipId,width,height,x,y,radius}  画中画框（width=height=0 取消）',
    '读取：GET /api/editor/read?id=<工程id>',
  ].join('\n');
}
