// ai剪 · 时间线：自己的工程格式 + 本地预览 + 轨道编辑 + 出片
import { slip, slide } from './ops.js';
import { buildSrt, parseSrt } from './srt.js';

const $ = (s) => document.querySelector(s);

let LABEL_W = 68;   // 轨道名那一列的宽度：启动时从 DOM 量，样式改了不用改这里
const MIN_ZOOM = 8;
const MAX_ZOOM = 400;

import { collectSnapTargets, resolveSnap } from './snap.js';

import { clipsInRect, rectFromPoints } from './select.js';

import { adjustTransition, transitionWidth } from './transitions.js';

const state = {
  project: null,
  zoom: 60,
  time: 0,
  playing: false,
  selected: null,
  extra: new Set(),        // Shift+点选的片段（成组用）
  blade: false,
  snap: true,              // 吸附开关（按住 Alt 临时关掉）
  snapGrid: 0.5,           // 网格吸附步长（秒），0 表示不贴网格
  lastSnap: null,          // 最近一次吸附到的位置（画提示用）
  fastPreview: false,      // 拖动/擦洗时跳过逐像素处理
  missing: null,          // 找不到的素材路径集合
  maskDraw: null,         // 正在手画的多边形蒙版
  library: null,           // 内置素材库清单
  libCat: 'all',           // 素材库当前分类
  media: new Map(),
  dragging: null,
  undo: [],
  redo: [],
  exporting: false,
};

const canvas = $('#tlCanvas');
const ctx = canvas.getContext('2d');

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmt = (t) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
};
const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 9)}`;

async function api(path, body) {
  // 第二个参数默认按 JSON 发；传 { raw } 就发原始字节（上传文件用）
  const opts = body && body.raw
    ? { method: 'POST', headers: body.headers ?? { 'Content-Type': 'application/octet-stream' }, body: body.raw }
    : body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) }
      : {};
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

// ── 撤销 / 重做 ─────────────────────────────────────
/** 撤销栈写进 localStorage：刷新/重开工程还能接着撤 */
const UNDO_KEEP = 20;
const undoKey = (id) => 'aijian.undo.' + id;
function persistUndo() {
  const id = state.project?.id;
  if (!id) return;
  try {
    const payload = JSON.stringify({ undo: state.undo.slice(-UNDO_KEEP), redo: state.redo.slice(-UNDO_KEEP) });
    // 超过 4MB 就别塞了，localStorage 有配额
    if (payload.length < 4_000_000) localStorage.setItem(undoKey(id), payload);
  } catch {
    /* 配额满了就放弃持久化，不影响编辑 */
  }
}
function restoreUndo(id) {
  try {
    const raw = localStorage.getItem(undoKey(id));
    if (!raw) return;
    const data = JSON.parse(raw);
    state.undo = Array.isArray(data.undo) ? data.undo.slice(-UNDO_KEEP) : [];
    state.redo = Array.isArray(data.redo) ? data.redo.slice(-UNDO_KEEP) : [];
  } catch {
    state.undo = [];
    state.redo = [];
  }
}

function snapshot() {
  if (!state.project) return;
  state.undo.push(JSON.stringify(state.project));
  if (state.undo.length > 80) state.undo.shift();
  state.redo.length = 0;
  persistUndo();
}

function undo() {
  if (!state.undo.length) return;
  state.redo.push(JSON.stringify(state.project));
  state.project = JSON.parse(state.undo.pop());
  state.selected = null;
  renderAll();
  persistUndo();
  save();
}

function redo() {
  if (!state.redo.length) return;
  state.undo.push(JSON.stringify(state.project));
  state.project = JSON.parse(state.redo.pop());
  state.selected = null;
  renderAll();
  persistUndo();
  save();
}

// ── 工程 ────────────────────────────────────────────
function newProject() {
  return {
    schema: 'adu-timeline/1',
    id: `p-${Date.now().toString(36)}`,
    name: '未命名工程',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 30,
    markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [] },
      { id: 't-v2', kind: 'video', name: '视频 2', clips: [] },
      { id: 't-v1', kind: 'video', name: '视频 1', clips: [] },
      { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
    ],
  };
}

function syncAspectControls() {
  const a = document.querySelector('#tlAspect');
  const f = document.querySelector('#tlFit');
  if (a) a.value = state.project?.aspect ?? '';
  if (f) f.value = state.project?.fit ?? 'contain';
}

function normalizeStarts(p) {
  // 任何片段落到 0 秒之前，整条时间线右移回来（保持片段间的相对关系）
  const minStart = Math.min(0, ...(p.tracks ?? []).flatMap((tr) => (tr.clips ?? []).map((c) => c.start ?? 0)));
  if (minStart < 0) {
    const shift = -minStart;
    for (const tr of p.tracks ?? []) {
      for (const c of tr.clips ?? []) c.start = Math.round((c.start + shift) * 1000) / 1000;
    }
    for (const m of p.markers ?? []) m.t = Math.round((m.t + shift) * 1000) / 1000;
    console.info('已把负时间片段整体右移', shift, '秒');
  }
  return p;
}

/** 轨道头宽度以实际样式为准（skin.css 改宽度时不必再来改常量） */
function measureLabelWidth() {
  const el = document.querySelector('.tl-track-label');
  const w = el ? Math.round(el.getBoundingClientRect().width) : 0;
  if (w > 20 && w !== LABEL_W) {
    LABEL_W = w;
    if (state.project) { renderAll(); positionPlayhead(); }
  }
}
function setProject(p) {
  normalizeStarts(p);
  requestAnimationFrame(measureLabelWidth);
  state.project = p;
  state.time = 0;
  state.selected = null;
  state.undo = [];
  state.redo = [];
  restoreUndo(p.id);
  $('#tlName').value = p.name;
  renderAll();
  syncAspectControls();
}

let lastVersionAt = 0;
/** 每次保存顺手留个版本快照（最短间隔 90 秒） */
async function maybeSnapshotVersion() {
  const p = state.project;
  if (!p) return;
  if (Date.now() - lastVersionAt < 90_000) return;
  lastVersionAt = Date.now();
  try {
    await api('/api/versions', { id: p.id, project: p, label: '自动保存' });
  } catch { /* 快照失败不影响保存 */ }
}

async function save() {
  if (!state.project) return;
  try {
    const r = await api('/api/projects/save', { project: state.project });
    state.project = { ...state.project, updatedAt: r.project.updatedAt };
    maybeSnapshotVersion();
  } catch (e) {
    console.warn('保存失败', e.message);
  }
}

async function refreshProjects() {
  const box = $('#tlProjects');
  try {
    const { projects } = await api('/api/projects');
    box.innerHTML = '';
    if (!projects.length) {
      box.innerHTML = '<p class="hint">还没有工程，点「新建」。</p>';
      return;
    }
    // 按最近活动排序：出片时间也算一次活动
    const stamp = (p) => {
      const a = p.lastExportAt ? Date.parse(p.lastExportAt) : 0;
      const b = p.updatedAt ? Date.parse(p.updatedAt) : 0;
      return Math.max(a || 0, b || 0);
    };
    const ordered = [...projects].sort((a, b) => stamp(b) - stamp(a));
    for (const p of ordered) {
      const row = document.createElement('div');
      row.className = `tl-project${state.project?.id === p.id ? ' on' : ''}`;
      const thumbUrl = `/api/projects/thumb?id=${encodeURIComponent(p.id)}`;
      row.innerHTML = `
        <img class="tl-project-thumb" alt="" loading="lazy" src="${thumbUrl}" />
        <div class="tl-project-text"><b>${escapeHtml(p.name)}</b><span>${p.clips} 片段 · ${p.duration.toFixed(1)}s</span>${(p.lastExportAt || (p.exports ?? 0) > 0) ? `<a class="tl-project-out" href="/api/export/download?file=${encodeURIComponent(p.lastExportFile ?? '')}" download title="${p.lastExportAt ? `最近出片：${new Date(p.lastExportAt).toLocaleString()}` : `已出 ${p.exports} 版`}（点这里下最近一版）">已出片${p.lastExportAt ? ` ${new Date(p.lastExportAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : ''}${(p.exports ?? 0) > 1 ? ` ×${p.exports}` : ''}</a>` : ''}</div>`;
      row.querySelector('.tl-project-out')?.addEventListener('click', (e) => e.stopPropagation());
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeTrackMenu();
        const menu = document.createElement('div');
        menu.className = 'tl-menu';
        const item = (label, fn) => {
          const b = document.createElement('button');
          b.textContent = label;
          b.addEventListener('click', () => { closeTrackMenu(); fn(); });
          menu.append(b);
        };
        item('复制工程路径', async () => {
          try {
            const r = await api('/api/projects/locate', { id: p.id });
            await navigator.clipboard.writeText(r.path);
            flash('工程路径已复制');
          } catch (err) { flash('复制失败：' + err.message); }
        });
        item('复制工程名', async () => {
          try {
            await navigator.clipboard.writeText(p.name ?? p.id);
            flash('工程名已复制');
          } catch (err) { flash('复制失败：' + err.message); }
        });
        item(state.project?.id === p.id ? '（已经在时间线上）' : '在时间线打开', async () => {
          if (state.project?.id === p.id) return;
          try {
            const { project } = await api(`/api/projects/load?id=${encodeURIComponent(p.id)}`);
            setProject(project);
            refreshProjects();
          } catch (err) { flash('打开失败：' + err.message); }
        });
        item('复制最近成片路径', async () => {
          if (!p.lastExportFile) { flash('这个工程还没有成片'); return; }
          try {
            const r = await api('/api/export/reveal', { file: p.lastExportFile, quiet: true });
            await navigator.clipboard.writeText(r.path);
            flash('成片路径已复制');
          } catch (err) { flash('复制失败：' + err.message); }
        });
        item('在文件夹里显示', async () => {
          try { await api('/api/projects/locate', { id: p.id, reveal: true }); flash('已在文件夹里定位'); }
          catch (err) { flash('打开失败：' + err.message); }
        });
        document.body.append(menu);
        const r2 = menu.getBoundingClientRect();
        menu.style.left = `${Math.min(e.clientX, window.innerWidth - r2.width - 8)}px`;
        menu.style.top = `${Math.min(e.clientY, window.innerHeight - r2.height - 8)}px`;
      });
      const thumb = row.querySelector('.tl-project-thumb');
      thumb?.addEventListener('error', () => {
        const ph = document.createElement('i');
        ph.className = 'tl-project-thumb tl-project-thumb-none';
        thumb.replaceWith(ph);
      });
      row.addEventListener('click', async () => {
        const { project } = await api(`/api/projects/load?id=${encodeURIComponent(p.id)}`);
        setProject(project);
        refreshProjects();
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'tl-project-del';
      del.title = '删除这个工程';
      del.textContent = '×';
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!window.confirm(`删除工程「${p.name}」？只删工程文件，素材不动。`)) return;
        try {
          await api(`/api/projects/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
          if (state.project?.id === p.id) setProject(newProject());
          refreshProjects();
          flash('已删除');
        } catch (err) {
          flash('删除失败：' + err.message);
        }
      });
      row.append(del);
      box.append(row);
    }
  } catch (e) {
    box.innerHTML = `<p class="hint">读工程列表失败：${escapeHtml(e.message)}</p>`;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ── 素材 ────────────────────────────────────────────
async function addMedia() {
  const path = $('#tlMediaPath').value.trim();
  if (!path) return;
  const box = $('#tlMediaList');
  box.innerHTML = '<p class="hint">探测中…</p>';
  try {
    const info = await api(`/api/media/info?path=${encodeURIComponent(path)}`);
    if (!info.ok) throw new Error(info.error);
    state.media.set(path, { info, el: null });
    $('#tlMediaPath').value = '';
    renderMediaList();
  } catch (e) {
    box.innerHTML = `<p class="hint">探测失败：${escapeHtml(e.message)}</p>`;
  }
}

function renderMediaList() {
  const box = $('#tlMediaList');
  box.innerHTML = '';
  for (const [path, item] of state.media) {
    const row = document.createElement('div');
    row.className = 'tl-media-item';
    row.classList.toggle('missing', state.missing?.has(path));
    row.draggable = true;
    row.innerHTML = `
      <img class="tl-media-thumb" loading="lazy" alt="" src="/api/media/thumb?w=120&path=${encodeURIComponent(path)}" />
      <b title="${escapeHtml(path)}">${escapeHtml(item.info.name)}</b>
      <span>${item.info.kind} · ${item.info.duration ? item.info.duration.toFixed(1) + 's' : '静帧'}${item.info.width ? ` · ${item.info.width}×${item.info.height}` : ''}</span>
      <div class="tl-media-actions">
        <button class="ghost small" data-add="v1">→ V1</button>
        <button class="ghost small" data-add="v2">→ V2</button>
        <button class="ghost small" data-add="a1">→ A1</button>
        ${state.missing?.has(path) ? '<button class="ghost small" data-relink="1">重链</button>' : ''}
      </div>`;
    row.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/aijian-media', path);
      e.dataTransfer.effectAllowed = 'copy';
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.querySelector('[data-relink]')?.addEventListener('click', () => relinkMedia(path));
    row.querySelectorAll('[data-add]').forEach((btn) => {
      btn.addEventListener('click', () => addClipToTrack(item, btn.dataset.add));
    });
    box.append(row);
  }
}

/** 把素材库里的素材丢到某条轨道的某个时间点 */
function dropMediaOnTrack(track, item, at) {
  const kind = item.info.kind === 'audio' ? 'audio' : item.info.kind === 'image' ? 'image' : 'video';
  if (track.kind === 'text') { flash('字幕轨只能放字幕'); return; }
  if (track.kind === 'audio' && kind !== 'audio') { flash('这条是音频轨'); return; }
  snapshot();
  const duration = kind === 'image'
    ? 4
    : Math.min(item.info.duration || 4, 15);
  const clip = {
    id: uid('c'),
    kind,
    src: item.path,
    label: item.info.name,
    start: at,
    in: 0,
    duration,
    srcDuration: item.info.duration || 0,
    fadeIn: 0.3,
    fadeOut: 0.3,
  };
  track.clips.push(clip);
  track.clips.sort((a, b) => a.start - b.start);
  state.selected = { trackId: track.id, clipId: clip.id };
  growDuration();
  renderAll();
  save();
  flash(`已放入 ${track.name}`);
}

/** 本机文件（拖进窗口或选择器）→ 上传进素材库 */
async function importLocalFiles(files, track = null, at = null) {
  let last = null;
  for (const file of files.slice(0, 20)) {
    try {
      const buf = await file.arrayBuffer();
      const r = await api(`/api/media/upload?name=${encodeURIComponent(file.name)}`, { raw: buf, headers: { 'Content-Type': 'application/octet-stream' } });
      if (r.error) { flash(`${file.name}：${r.error}`); continue; }
      state.media.set(r.path, { info: r.info, el: null });
      last = { path: r.path, info: r.info };
    } catch (e) {
      flash(`${file.name} 上传失败：${e.message}`);
    }
  }
  renderMediaList();
  if (last) {
    // 没指定轨道就放到第一条视频轨的播放头处
    const target = track ?? state.project?.tracks.find((x) => x.kind === 'video' && x.id === 't-v1');
    if (target) dropMediaOnTrack(target, last, at ?? state.time);
    else flash('已加入素材库');
  }
}

/** 重链：把工程里所有指向旧路径的片段换到新文件 */
async function relinkMedia(oldPath) {
  const next = await askText('新的文件路径', '', { title: '重链素材' });
  if (!next) return;
  const info = await api(`/api/media/info?path=${encodeURIComponent(next)}`);
  if (info.error) { flash('这个文件读不出来：' + info.error); return; }
  snapshot();
  let n = 0;
  for (const tr of state.project.tracks) {
    for (const c of tr.clips) {
      if (c.src === oldPath) { c.src = next; c.srcDuration = info.duration ?? c.srcDuration; n += 1; }
    }
  }
  state.media.delete(oldPath);
  state.media.set(next, { info, el: null });
  state.missing?.delete(oldPath);
  renderAll();
  save();
  flash(`重链了 ${n} 个片段`);
}

/** 检查工程里哪些素材已经不在盘上了 */
async function checkMissingMedia() {
  const paths = [...new Set(state.project.tracks.flatMap((t) => t.clips.map((c) => c.src)).filter(Boolean))];
  if (!paths.length) { flash('工程里还没有素材'); return; }
  const r = await api('/api/media/check', { paths });
  const missing = new Set((r.items ?? []).filter((i) => !i.ok).map((i) => i.path));
  state.missing = missing;
  for (const p of paths) {
    if (!state.media.has(p) && !missing.has(p)) {
      const info = await api(`/api/media/info?path=${encodeURIComponent(p)}`).catch(() => null);
      if (info && !info.error) state.media.set(p, { info, el: null });
    }
  }
  renderMediaList();
  flash(missing.size ? `${missing.size} 个素材找不到，点素材上的「重链」` : '素材都在');
}

function addClipToTrack(item, which) {
  const map = { v1: 't-v1', v2: 't-v2', a1: 't-a1' };
  const track = state.project.tracks.find((t) => t.id === map[which]);
  if (!track) return;
  snapshot();
  const width = state.project.width;
  const height = state.project.height;
  const baseDur = item.info.kind === 'image'
    ? 5
    : Math.max(0.4, Math.min(item.info.duration || 5, 30));

  const clip = {
    id: uid(which === 'a1' ? 'a' : 'c'),
    kind: which === 'a1' ? 'audio' : (item.info.kind === 'image' ? 'image' : 'video'),
    src: item.info.path,
    label: item.info.name,
    srcDuration: item.info.duration || undefined,
    start: Math.round(state.time * 100) / 100,
    in: 0,
    duration: Math.round(baseDur * 100) / 100,
    speed: 1,
    transform: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
    fadeIn: 0,
    fadeOut: 0,
    volume: 1,
  };
  // 素材比例和画布不一致时，默认铺满（contain），用户可在属性里调
  if (item.info.width && item.info.height) {
    const fit = Math.min(width / item.info.width, height / item.info.height);
    clip._natural = { w: item.info.width, h: item.info.height, fit };
  }
  track.clips.push(clip);
  track.clips.sort((a, b) => a.start - b.start);
  state.selected = { trackId: track.id, clipId: clip.id };
  growDuration();
  renderAll();
  save();
}

function addTextClip() {
  const track = state.project.tracks.find((t) => t.kind === 'text');
  if (!track) return;
  snapshot();
  const clip = {
    id: uid('s'),
    kind: 'text',
    text: '在这里写字幕',
    start: Math.round(state.time * 100) / 100,
    duration: 2.5,
    size: 64,
    color: '#ffffff',
    y: 0.82,
    speed: 1,
    transform: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
    fadeIn: 0,
    fadeOut: 0,
    volume: 1,
  };
  track.clips.push(clip);
  track.clips.sort((a, b) => a.start - b.start);
  state.selected = { trackId: track.id, clipId: clip.id };
  growDuration();
  renderAll();
  save();
}

function growDuration() {
  const end = Math.max(1, ...state.project.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)));
  if (end > state.project.duration) state.project.duration = Math.ceil(end + 2);
}

// ── 渲染 ────────────────────────────────────────────
function renderAll() {
  renderRuler();
  renderMinimap();
  renderMarkerList();
  renderTracks();
  renderTransport();
  renderInspector();
  draw();
}

/** 轨道区“形状”签名：只有它变了才需要重建 DOM（大工程下 357 段重建要 140ms） */
function trackShapeSig() {
  const p = state.project;
  if (!p) return '';
  let s = `${Math.round(state.zoom * 100)}|${p.duration}|${p.tracks.length}`;
  for (const t of p.tracks) {
    s += `|${t.id}:${t.height ?? ''}:${t.locked ? 1 : 0}:${t.muted ? 1 : 0}:${t.solo ? 1 : 0}:${(t.clips ?? []).length}`;
    for (const c of t.clips ?? []) {
      s += `,${c.id}:${c.start}:${c.duration}:${c.duck ? 1 : 0}:${c.muted ? 1 : 0}:${(c.label ?? '').slice(0, 24)}:${String(c.text ?? '').slice(0, 24)}`;
    }
  }
  return s;
}

/** 只刷新选中态：不重建 DOM，大工程下从 140ms 降到 2ms 左右 */
function refreshSelectionClasses() {
  const p = state.project;
  if (!p) return;
  const selGroup = selectedClip()?.clip?.groupId ?? null;
  for (const row of document.querySelectorAll('#tlTracks .tl-track')) {
    const track = p.tracks.find((t) => t.id === row.dataset.trackId);
    if (!track) continue;
    const lane = row.querySelector('.tl-lane');
    if (!lane) continue;
    for (const el of lane.querySelectorAll('.tl-clip')) {
      const clip = (track.clips ?? []).find((c) => c.id === el.dataset.clipId);
      if (!clip) continue;
      const on = state.selected?.clipId === clip.id;
      const extra = !on && state.extra.has(clip.id);
      const grouped = !on && !extra && selGroup && clip.groupId === selGroup;
      el.classList.toggle('on', on || extra || Boolean(grouped));
      el.classList.toggle('extra', extra);
      el.classList.toggle('grouped', Boolean(grouped));
    }
  }
}

function renderRuler() {
  const ruler = $('#tlRuler');
  const p = state.project;
  // 刻度尺的左边距必须等于轨道头那一列的实测宽度。
  // 以前这里是 style.css 里的 margin-left:96px，轨道头收到 68px 之后
  // 刻度就比片段右移了 28px——看起来就像「素材跑到了 0 秒之前」。
  ruler.style.marginLeft = `${LABEL_W}px`;
  ruler.style.width = `${p.duration * state.zoom}px`;
  ruler.innerHTML = '';
  const step = pickStep(state.zoom);
  for (let t = 0; t <= p.duration; t += step) {
    const tick = document.createElement('div');
    tick.className = 'tl-tick';
    tick.style.left = `${t * state.zoom}px`;
    tick.innerHTML = `<i></i><span>${fmt(t).slice(0, 5)}</span>`;
    ruler.append(tick);
  }
  for (const m of p.markers ?? []) {
    const el = document.createElement('div');
    el.className = 'tl-marker';
    el.style.left = `${m.t * state.zoom}px`;
    el.title = `${m.label || fmt(m.t)} · 拖动可改时间`;
    el.addEventListener('dblclick', () => { setTime(m.t); });
    // 拖动标记改时间（不触发刻度尺的 scrub）
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      snapshot();
      let moved = false;
      const timeAt = (clientX) => {
        const rect = $('#tlRuler').getBoundingClientRect();
        return clamp((clientX - rect.left) / state.zoom, 0, p.duration);
      };
      const move = (ev) => {
        m.t = timeAt(ev.clientX);
        el.style.left = `${m.t * state.zoom}px`;
        el.title = `${fmt(m.t)}（松开生效）`;
        moved = true;
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (!moved) return;
        m.t = Math.round(m.t * 100) / 100;
        m.label = fmt(m.t);
        p.markers.sort((a, b) => a.t - b.t);
        renderAll();
        save();
        flash(`标记挪到 ${fmt(m.t)}`);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    ruler.append(el);
  }
}

function pickStep(zoom) {
  const target = 90 / zoom;
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  return steps.find((s) => s >= target) ?? 300;
}

function renderTracks(force = false) {
  const box = $('#tlTracks');
  const p = state.project;
  if (!force) {
    const sig = trackShapeSig();
    if (sig && sig === state._trackSig && box.childElementCount) {
      refreshSelectionClasses();
      return;
    }
    state._trackSig = sig;
  }
  box.innerHTML = '';
  for (const track of p.tracks) {
    const row = document.createElement('div');
    row.className = 'tl-track' + (track.locked ? ' locked' : '');
    row.dataset.trackId = track.id;
    row.style.setProperty('--tl-track-h', `${Math.round(track.height ?? 56)}px`);

    const label = document.createElement('div');
    label.className = 'tl-track-label';
    label.innerHTML = `<span>${escapeHtml(track.name)}${track.locked ? ' <i class="tl-lock">🔒</i>' : ''}</span>`;
    label.title = '右键：锁定 / 插入轨 / 删除轨 · 双击改名';
    label.addEventListener('contextmenu', (e) => { e.preventDefault(); openTrackMenu(e, track); });
    label.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      renameTrack(track, label);
    });
    if (track.kind === 'text') {
      const btn = document.createElement('button');
      btn.className = 'ghost tiny';
      btn.textContent = '＋字幕';
      btn.addEventListener('click', addTextClip);
      label.append(btn);
    } else {
      const mute = document.createElement('button');
      mute.className = 'ghost tiny tl-track-mute' + (track.muted ? ' on' : '');
      mute.textContent = 'M';
      mute.title = `静音（Alt+M 切换选中片段的轨道）`;
      mute.addEventListener('click', () => {
        snapshot();
        track.muted = !track.muted;
        renderTracks();
        save();
      });
      const solo = document.createElement('button');
      solo.className = 'ghost tiny tl-track-solo' + (track.solo ? ' on' : '');
      solo.textContent = 'S';
      solo.title = `独奏（Alt+S 切换选中片段的轨道）`;
      solo.addEventListener('click', () => {
        snapshot();
        track.solo = !track.solo;
        renderTracks();
        save();
      });
      label.append(mute, solo);
    }

    const lane = document.createElement('div');
    lane.className = `tl-lane ${track.kind}`;
    lane.style.width = `${p.duration * state.zoom}px`;
    lane.addEventListener('pointerdown', (e) => {
      if (e.target !== lane) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      beginMarquee(e);
    });
    lane.addEventListener('dragover', (e) => {
      if (!e.dataTransfer.types.includes('text/aijian-media') && !e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      lane.classList.add('drop-hot');
    });
    lane.addEventListener('dragleave', () => lane.classList.remove('drop-hot'));
    lane.addEventListener('drop', async (e) => {
      e.preventDefault();
      lane.classList.remove('drop-hot');
      if (track.locked) {
        flash('这条轨已锁定 · 右键可解锁');
        return;
      }
      const rect = lane.getBoundingClientRect();
      const at = Math.max(0, Math.round(((e.clientX - rect.left) / state.zoom) * 100) / 100);
      const path = e.dataTransfer.getData('text/aijian-media');
      if (path) {
        const item = state.media.get(path);
        if (item) dropMediaOnTrack(track, item, at);
        return;
      }
      if (e.dataTransfer.files?.length) {
        await importLocalFiles([...e.dataTransfer.files], track, at);
      }
    });

    for (const clip of track.clips) lane.append(buildClipEl(track, clip));

    // 轨道下沿的调高把手
    const grip = document.createElement('div');
    grip.className = 'tl-track-grip';
    grip.title = '拖动调整这条轨道的高度';
    grip.addEventListener('pointerdown', (e) => beginTrackResize(e, track, row));

    row.append(label, lane, grip);
    box.append(row);
  }
}

// ── 轨道高度 / 锁定 / 右键菜单 ──────────────────────
/** 拖轨道下沿改高度：整条轨道（含片段、胶片带）跟着变，松手才落盘 */
function beginTrackResize(e, track, row) {
  e.preventDefault();
  e.stopPropagation();
  const h0 = Math.round(track.height ?? 56);
  const y0 = e.clientY;
  let moved = false;
  snapshot();
  const move = (ev) => {
    const h = clamp(Math.round(h0 + (ev.clientY - y0)), 56, 220);
    if (h === track.height) return;
    moved = true;
    track.height = h;
    row.style.setProperty('--tl-track-h', `${h}px`);
    positionPlayhead();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    // 没真的拖动就别留一条空的撤销记录
    if (!moved) { state.undo.pop(); return; }
    renderAll();
    save();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

/** 片段能不能放进这条轨道（字幕只进字幕轨，声音只进音频轨，画面只进视频轨） */
function clipFitsTrack(clip, track) {
  if (!clip || !track) return false;
  if (clip.kind === 'text') return track.kind === 'text';
  if (clip.kind === 'audio') return track.kind === 'audio';
  return track.kind === 'video';
}

function trackKindLabel(kind) {
  return kind === 'text' ? '字幕' : kind === 'audio' ? '音频' : '视频';
}

function insertTrackNear(track, where) {
  snapshot();
  const same = state.project.tracks.filter((t) => t.kind === track.kind).length;
  const next = {
    id: `t-${Date.now().toString(36)}`,
    kind: track.kind,
    name: `${trackKindLabel(track.kind)} ${same + 1}`,
    clips: [],
  };
  const i = state.project.tracks.indexOf(track);
  state.project.tracks.splice(where === 'below' ? i + 1 : i, 0, next);
  renderAll();
  save();
  flash(`已插入「${next.name}」`);
}

function deleteTrack(track) {
  const p = state.project;
  if (p.tracks.length <= 1) {
    flash('至少要留一条轨道');
    return;
  }
  if (track.clips.length && !confirm(`「${track.name}」上还有 ${track.clips.length} 个片段，确认删除这条轨道？`)) return;
  snapshot();
  p.tracks = p.tracks.filter((t) => t !== track);
  state.selected = null;
  renderAll();
  save();
  flash(`已删除「${track.name}」`);
}

function closeTrackMenu() {
  document.querySelector('.tl-menu')?.remove();
}

/** 拖到轨道区下方：给一个「松手新建轨道」的落点 */
function showNewTrackHint(kind) {
  const box = document.createElement('div');
  box.className = 'tl-newtrack-hint';
  box.textContent = `松手新建「${trackKindLabel(kind)}」轨`;
  document.querySelector('#tlTracks').append(box);
  // 轨道多的时候落点在可视区外，滚一下让用户看见
  box.scrollIntoView({ block: 'nearest' });
  return box;
}

/** 按片段类型新建一条空轨（贴在最后） */
function createTrackForClip(clip) {
  const kind = clip.kind === 'text' ? 'text' : clip.kind === 'audio' ? 'audio' : 'video';
  const same = state.project.tracks.filter((t) => t.kind === kind).length;
  const track = {
    id: `t-${Date.now().toString(36)}`,
    kind,
    name: `${trackKindLabel(kind)} ${same + 1}`,
    clips: [],
  };
  state.project.tracks.push(track);
  return track;
}

/** 轨道右键菜单：静音/独奏/锁定/插入轨/删除轨 */
function openTrackMenu(e, track) {
  closeTrackMenu();
  const menu = document.createElement('div');
  menu.className = 'tl-menu';
  const item = (label, fn, cls = '') => {
    const b = document.createElement('button');
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener('click', () => { closeTrackMenu(); fn(); });
    menu.append(b);
    return b;
  };
  const sep = () => menu.append(document.createElement('hr'));

  item(track.locked ? '解锁轨道' : '锁定轨道', () => {
    snapshot();
    track.locked = !track.locked;
    renderAll();
    save();
    flash(track.locked ? `「${track.name}」已锁定` : `「${track.name}」已解锁`);
  });
  if (track.kind !== 'text') {
    item(track.muted ? '取消静音' : '静音', () => {
      snapshot();
      track.muted = !track.muted;
      renderAll();
      save();
    });
    item(track.solo ? '取消独奏' : '独奏', () => {
      snapshot();
      track.solo = !track.solo;
      renderAll();
      save();
    });
  }
  sep();
  item('重命名轨道…', () => renameTrack(track, document.querySelector(`.tl-track[data-track-id="${track.id}"] .tl-track-label`)));
  item('在上方插入一条轨', () => insertTrackNear(track, 'above'));
  item('在下方插入一条轨', () => insertTrackNear(track, 'below'));
  sep();
  item('恢复默认高度', () => {
    snapshot();
    delete track.height;
    renderAll();
    save();
  });
  item('删除这条轨', () => deleteTrack(track), 'danger');

  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(e.clientX, window.innerWidth - r.width - 8)}px`;
  menu.style.top = `${Math.min(e.clientY, window.innerHeight - r.height - 8)}px`;
}

function bindTrackMenuDismiss() {
  window.addEventListener('pointerdown', (e) => {
    if (e.target.closest?.('.tl-menu')) return;
    closeTrackMenu();
  }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTrackMenu(); });
}
bindTrackMenuDismiss();

// ── 就地改名（轨道名 / 片段名）─────────────────────
/** 在元素上方浮一个输入框：Enter 提交、Esc 取消、失焦提交 */
function inlineEdit(anchor, { value, maxLength = 24, onCommit }) {
  const old = anchor.querySelector('.tl-inline-edit');
  old?.remove();
  const input = document.createElement('input');
  input.className = 'tl-inline-edit';
  input.value = value ?? '';
  input.maxLength = maxLength;
  input.spellcheck = false;
  anchor.append(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    const next = input.value.trim();
    input.remove();
    if (commit) onCommit(next);
  };
  input.addEventListener('pointerdown', (e) => e.stopPropagation());
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  return input;
}

/** 改轨道名 */
function renameTrack(track, anchorEl) {
  inlineEdit(anchorEl, {
    value: track.name,
    maxLength: 24,
    onCommit: (next) => {
      if (!next || next === track.name) return;
      snapshot();
      track.name = next.slice(0, 24);
      renderAll();
      save();
      flash(`轨道改名为「${track.name}」`);
    },
  });
}

/** 改片段名（字幕改的是字幕文字） */
function renameClip(clip, anchorEl) {
  const isText = clip.kind === 'text';
  const current = isText ? (clip.text ?? '') : (clip.label ?? '');
  inlineEdit(anchorEl, {
    value: current,
    maxLength: isText ? 200 : 60,
    onCommit: (next) => {
      if (next === current) return;
      snapshot();
      if (isText) clip.text = next;
      else clip.label = next || (clip.src ? String(clip.src).split(/[\\/]/).pop() : '片段');
      renderAll();
      save();
    },
  });
}

// ── 片段：剪贴板 / 批量操作 / 右键菜单 ─────────────
let clipClipboard = null;

/** 当前选中（主选 + Shift 多选）的片段清单 */
function selectionClips() {
  const sel = selectedClip();
  if (!sel) return [];
  const ids = new Set([sel.clip.id, ...state.extra]);
  const out = [];
  for (const t of state.project.tracks) {
    for (const c of t.clips) if (ids.has(c.id)) out.push({ track: t, clip: c });
  }
  return out;
}

function copySelection() {
  const items = selectionClips();
  if (!items.length) { flash('先选中片段'); return false; }
  const base = Math.min(...items.map((x) => x.clip.start));
  clipClipboard = items.map(({ track, clip }) => ({
    trackId: track.id,
    kind: track.kind,
    offset: Math.round((clip.start - base) * 1000) / 1000,
    data: structuredClone(clip),
  }));
  flash(`已复制 ${items.length} 个片段`);
  return true;
}

/** 粘贴到播放头（保持片段之间的相对位置），落在同一条轨上 */
function pasteClipboard({ at = state.time } = {}) {
  if (!clipClipboard?.length) { flash('剪贴板是空的'); return []; }
  snapshot();
  const made = [];
  for (const item of clipClipboard) {
    const track = state.project.tracks.find((t) => t.id === item.trackId)
      ?? state.project.tracks.find((t) => t.kind === item.kind && clipFitsTrack(item.data, t));
    if (!track || track.locked) continue;
    const clip = structuredClone(item.data);
    clip.id = uid(clip.kind === 'text' ? 't' : clip.kind === 'audio' ? 'a' : 'v');
    clip.start = Math.round(Math.max(0, at + item.offset) * 100) / 100;
    track.clips.push(clip);
    made.push({ track, clip });
  }
  if (!made.length) {
    state.undo.pop();
    flash('没有能放的轨道');
    return [];
  }
  for (const t of state.project.tracks) t.clips.sort((a, b) => a.start - b.start);
  state.selected = { trackId: made[0].track.id, clipId: made[0].clip.id };
  state.extra = new Set(made.slice(1).map((x) => x.clip.id));
  growDuration();
  renderAll();
  save();
  flash(`已粘贴 ${made.length} 个片段`);
  return made;
}

/** 复制一份：接在当前选区后面 */
function duplicateSelection() {
  const items = selectionClips();
  if (!items.length) { flash('先选中片段'); return; }
  const end = Math.max(...items.map((x) => x.clip.start + x.clip.duration));
  if (!copySelection()) return;
  pasteClipboard({ at: Math.round(end * 100) / 100 });
}

/** 批量加溶解转场（每段和同轨前一段重叠） */
function batchTransition() {
  const items = selectionClips();
  if (!items.length) return;
  snapshot();
  let n = 0;
  for (const { track, clip } of items) {
    const i = track.clips.indexOf(clip);
    const prev = i > 0 ? track.clips[i - 1] : null;
    if (!prev) {
      clip.fadeIn = Math.max(clip.fadeIn ?? 0, Math.min(0.5, clip.duration / 3));
      n += 1;
      continue;
    }
    const d = Math.min(0.6, prev.duration / 2, clip.duration / 3);
    clip.start = Math.round(Math.max(prev.start + 0.1, clip.start - d) * 100) / 100;
    clip.duration = Math.round((clip.duration + d) * 100) / 100;
    clip.transitionIn = { type: 'dissolve', duration: Math.round(d * 100) / 100 };
    n += 1;
  }
  for (const t of state.project.tracks) t.clips.sort((a, b) => a.start - b.start);
  renderAll();
  save();
  flash(`已给 ${n} 个片段加转场`);
}

/** 批量淡入淡出 */
function batchFade(seconds = 0.3) {
  const items = selectionClips();
  if (!items.length) return;
  snapshot();
  for (const { clip } of items) {
    const d = Math.min(seconds, clip.duration / 3);
    clip.fadeIn = Math.round(d * 100) / 100;
    clip.fadeOut = Math.round(d * 100) / 100;
  }
  renderAll();
  save();
  flash(`已给 ${items.length} 个片段加淡入淡出`);
}

/** 层级：z 大的画在上面（同一时刻谁压谁） */
function shiftSelectionZ(delta) {
  const items = selectionClips();
  if (!items.length) return;
  snapshot();
  for (const { clip } of items) clip.z = clamp(Math.round((clip.z ?? 0) + delta), -50, 50);
  renderAll();
  save();
  flash(delta > 0 ? '往上挪了一层' : '往下挪了一层');
}

function pinSelectionZ(top) {
  const items = selectionClips();
  if (!items.length) return;
  const all = state.project.tracks.flatMap((t) => t.clips.map((c) => c.z ?? 0));
  const max = Math.max(...all, 0);
  const min = Math.min(...all, 0);
  snapshot();
  for (const { clip } of items) clip.z = top ? max + 1 : min - 1;
  renderAll();
  save();
  flash(top ? '已置顶' : '已置底');
}

/** 片段右键菜单：拆分 / 复制粘贴 / 批量转场 / 成组 / 删除 */
function openClipMenu(e, track, clip) {
  const sel = selectedClip();
  const inSelection = sel && (sel.clip.id === clip.id || state.extra.has(clip.id));
  if (!inSelection) {
    state.selected = { trackId: track.id, clipId: clip.id };
    state.extra.clear();
    renderAll();
  }
  closeTrackMenu();
  const items = selectionClips();
  const count = items.length;
  const menu = document.createElement('div');
  menu.className = 'tl-menu';
  const item = (label, fn, cls = '') => {
    const b = document.createElement('button');
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener('click', () => { closeTrackMenu(); fn(); });
    menu.append(b);
    return b;
  };
  const sep = () => menu.append(document.createElement('hr'));

  const t = state.time;
  const canSplit = t > clip.start + 0.05 && t < clip.start + clip.duration - 0.05;
  item(canSplit ? `在 ${t.toFixed(2)}s 处拆分` : '在播放头处拆分（播放头不在这段里）', () => {
    if (!canSplit) { flash('先把播放头挪到这段里'); return; }
    splitClipAt(track, clip, t);
  });
  if (clip.kind === 'audio') item(auditionEl ? '停止试听' : '试听这一段（5 秒）', () => auditionClip(clip));
  item('复制　Ctrl+C', () => copySelection());
  item('粘贴到播放头　Ctrl+V', () => pasteClipboard());
  item('复制一份　Ctrl+D', () => duplicateSelection());
  sep();
  item(`起点对齐到播放头（${t.toFixed(2)}s）`, () => alignSelectionToPlayhead('start'));
  item(`结尾对齐到播放头（${t.toFixed(2)}s）`, () => alignSelectionToPlayhead('end'));
  item('贴到上一段结尾', () => snapSelectionToPrevious());
  item('贴到下一段开头', () => snapSelectionToNext());
  sep();
  item(`加溶解转场（${count} 段）`, () => batchTransition());
  item(`淡入淡出 0.3s（${count} 段）`, () => batchFade());
  sep();
  item(`上移一层（z=${clip.z ?? 0}）`, () => shiftSelectionZ(1));
  item('下移一层', () => shiftSelectionZ(-1));
  item('置顶', () => pinSelectionZ(true));
  item('置底', () => pinSelectionZ(false));
  sep();
  item(clip.groupId ? '解组' : '成组（Shift 多选）', () => (clip.groupId ? ungroupSelection() : groupSelection()));
  sep();
  item(`删除${count > 1 ? ` ${count} 个片段` : '片段'}　Delete`, () => deleteSelected(false), 'danger');
  item('删除并波纹前移　Shift+Delete', () => deleteSelected(true), 'danger');

  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(e.clientX, window.innerWidth - r.width - 8)}px`;
  menu.style.top = `${Math.min(e.clientY, window.innerHeight - r.height - 8)}px`;
}

/** 空白处 / 刻度尺右键：加轨道、粘贴、跳片头片尾、加标记 */
function openTimelineMenu(e, atTime) {
  closeTrackMenu();
  const menu = document.createElement('div');
  menu.className = 'tl-menu';
  const item = (label, fn, cls = '') => {
    const b = document.createElement('button');
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener('click', () => { closeTrackMenu(); fn(); });
    menu.append(b);
    return b;
  };
  const sep = () => menu.append(document.createElement('hr'));
  const seek = () => { if (Number.isFinite(atTime)) setTime(atTime); };

  item('加一条视频轨', () => { seek(); addEmptyTrack('video'); });
  item('加一条音频轨', () => { seek(); addEmptyTrack('audio'); });
  item('加一条字幕轨', () => { seek(); addEmptyTrack('text'); });
  sep();
  item(clipClipboard?.length ? `粘贴 ${clipClipboard.length} 个片段到播放头` : '粘贴（剪贴板空）', () => { seek(); pasteClipboard({ at: state.time }); });
  sep();
  item('跳到片头　Home', () => setTime(0));
  item('跳到片尾　End', () => setTime(state.project?.duration ?? 0));
  item('在播放头加标记　M', () => { seek(); addMarker(); });
  item('字幕查找替换…', () => openSubsReplace());
  item(`按标记切分·全部轨（${(state.project?.markers ?? []).length} 个）`, () => splitAtMarkers('all'));
  item(`按标记切分·只切视频（${(state.project?.markers ?? []).length} 个）`, () => splitAtMarkers('video'));
  if (state.selected || state.extra.size) {
    item('取消选择', () => { state.selected = null; state.extra.clear(); renderAll(); });
  }

  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(e.clientX, window.innerWidth - r.width - 8)}px`;
  menu.style.top = `${Math.min(e.clientY, window.innerHeight - r.height - 8)}px`;
}

let lastReplaceBackup = null;   // [{ clip, text }] 上一次替换前的字幕文本

/** 使用习惯：次数 / 平均间隔 / 上次使用 */
function openUsageDialog() {
  const dlg = document.querySelector('#usageDialog');
  const body = document.querySelector('#usageBody');
  if (!dlg || !body) return;
  const readJson = (key) => {
    try { return JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { return {}; }
  };
  const counts = readJson('aijian.actCounts');
  const times = readJson('aijian.actTimes');
  const last = readJson('aijian.actLast');
  const fmtAgo = (ts) => {
    if (!ts) return '—';
    const min = Math.floor(Math.max(0, Date.now() - ts) / 60000);
    if (min < 1) return '刚刚';
    if (min < 60) return `${min} 分钟前`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} 小时前`;
    return `${Math.floor(h / 24)} 天前`;
  };
  const fmtAvg = (arr) => {
    if (!arr || arr.length < 2) return '—';
    const gaps = [];
    for (let i = 1; i < arr.length; i += 1) gaps.push(arr[i] - arr[i - 1]);
    const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const min = Math.round(avg / 60000);
    if (min < 1) return '不到 1 分钟';
    if (min < 60) return `${min} 分钟`;
    return `${Math.round(min / 60)} 小时`;
  };
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  body.innerHTML = '';
  const categoryOf = (text) => {
    if (/字幕|替换/.test(text)) return '字幕';
    // 先判剪辑类（「在播放头切开」里也含“播放”，不能先判播放）
    if (/切开|剃刀|删除|撤销|复制|标记|对齐|贴到/.test(text)) return '剪辑';
    if (/播放|暂停|倒放|正放|片头|片尾|慢放/.test(text)) return '播放';
    if (/适配|滚动|平移|迷你条|缩放/.test(text)) return '视图';
    return '剪辑';
  };
  const total = rows.reduce((sum, [, num]) => sum + num, 0);
  let catFilter = null;
  const renderTable = (list) => {
    body.querySelector('.usage-table')?.remove();
    if (!list.length) return;
    const table = document.createElement('table');
    table.className = 'usage-table';
    table.innerHTML = '<thead><tr><th>功能</th><th>次数</th><th>平均间隔</th><th>上次使用</th></tr></thead>';
    const tbody = document.createElement('tbody');
    for (const [text, num] of list) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${text}</td><td>${num}</td><td>${fmtAvg(times[text])}</td><td>${fmtAgo(last[text])}</td>`;
      tbody.append(tr);
    }
    table.append(tbody);
    body.append(table);
  };
  if (total) {
    const byCat = {};
    for (const [text, num] of rows) {
      const cat = categoryOf(text);
      byCat[cat] = (byCat[cat] ?? 0) + num;
    }
    const summary = document.createElement('div');
    summary.className = 'usage-summary';
    const label = document.createElement('span');
    label.textContent = '时间花在哪：';
    summary.append(label);
    const chips = [];
    for (const [cat, num] of Object.entries(byCat).sort((a, b) => b[1] - a[1])) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'usage-cat';
      chip.textContent = `${cat} ${Math.round((num / total) * 100)}%`;
      chip.dataset.cat = cat;
      chip.addEventListener('click', () => {
        catFilter = catFilter === cat ? null : cat;
        for (const c of chips) c.classList.toggle('on', c.dataset.cat === catFilter);
        applyFilter();
      });
      chips.push(chip);
      summary.append(chip);
    }
    body.append(summary);
    // 本周 vs 上周
    const weekLine = document.createElement('p');
    weekLine.className = 'usage-week';
    const now = Date.now();
    const week = 7 * 86400000;
    let thisWeek = 0;
    let lastWeek = 0;
    for (const arr of Object.values(times)) {
      for (const t of arr ?? []) {
        if (t >= now - week) thisWeek += 1;
        else if (t >= now - 2 * week) lastWeek += 1;
      }
    }
    const diff = lastWeek ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : null;
    weekLine.textContent = `本周 ${thisWeek} 次 · 上周 ${lastWeek} 次${diff == null ? '' : `（${diff >= 0 ? '+' : ''}${diff}%）`}`;
    body.append(weekLine);
  }
  const applyFilter = () => {
    renderTable(catFilter ? rows.filter(([text]) => categoryOf(text) === catFilter) : rows);
  };
  if (!rows.length) {
    body.innerHTML = '<p class="hint">还没有使用记录。在快捷键面板里点几条就会开始统计。</p>';
  } else {
    applyFilter();
  }
  const resetBtn = document.querySelector('#usageReset');
  if (resetBtn) {
    resetBtn.onclick = () => {
      localStorage.removeItem('aijian.actCounts');
      localStorage.removeItem('aijian.actTimes');
      localStorage.removeItem('aijian.actLast');
      localStorage.removeItem('aijian.recentActs');
      openUsageDialog();
      flash('使用统计已清空');
    };
  }
  dlg.querySelectorAll('[data-close-usage]').forEach((b) => { b.onclick = () => dlg.close(); });
  dlg.showModal();
}

/** 字幕批量查找替换（自带实时命中预览） */
function openSubsReplace() {
  const dlg = $('#subsReplaceDialog');
  if (!dlg) return;
  const texts = state.project.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips ?? []);
  if (!texts.length) { flash('没有字幕轨'); return; }
  const sel = selectedClip();
  const findEl = $('#srFind');
  const withEl = $('#srWith');
  const regexEl = $('#srRegex');
  const presetEl = $('#srPreset');
  const saveEl = $('#srSavePreset');
  const scopeEl = $('#srScope');
  const previewEl = $('#srPreview');

  const readPresets = () => {
    try { return JSON.parse(localStorage.getItem('aijian.subsPresets') ?? '[]'); } catch { return []; }
  };
  const fillPresets = () => {
    const presets = readPresets();
    presetEl.innerHTML = '<option value="">（不用预设）</option>' +
      presets.map((p, i) => `<option value="${i}">${p.find} → ${p.with}</option>`).join('');
  };
  fillPresets();
  findEl.value = localStorage.getItem('aijian.subsFind') ?? '';
  withEl.value = localStorage.getItem('aijian.subsWith') ?? '';
  regexEl.checked = localStorage.getItem('aijian.srRegex') === '1';
  saveEl.checked = false;
  scopeEl.innerHTML = '<option value="all">全部字幕</option>' +
    (sel && sel.clip.kind === 'text' ? '<option value="sel">只看选中的那条</option>' : '');
  scopeEl.value = 'all';

  const pool = () => (scopeEl.value === 'sel' && sel && sel.clip.kind === 'text' ? [sel.clip] : texts);
  const matcher = () => {
    const find = findEl.value;
    if (!find) return null;
    if (regexEl.checked) {
      try { return new RegExp(find, 'g'); } catch { return 'bad'; }
    }
    return find;
  };
  const countIn = (src, m) => (m instanceof RegExp ? (src.match(m) ?? []).length : m ? src.split(m).length - 1 : 0);

  const preview = () => {
    const m = matcher();
    if (m === null) { previewEl.textContent = `共 ${texts.length} 条字幕 · 输入查找内容后这里显示命中数`; previewEl.className = 'sr-preview'; return { hits: 0, clips: 0 }; }
    if (m === 'bad') { previewEl.textContent = '正则写错了'; previewEl.className = 'sr-preview bad'; return { hits: 0, clips: 0 }; }
    let hits = 0;
    let clips = 0;
    const samples = [];
    for (const c of pool()) {
      const n = countIn(String(c.text ?? ''), m);
      if (!n) continue;
      hits += n;
      clips += 1;
      if (samples.length < 2) samples.push(String(c.text ?? '').slice(0, 16));
    }
    previewEl.className = 'sr-preview' + (hits ? ' ok' : '');
    previewEl.textContent = hits
      ? `命中 ${hits} 处 · 涉及 ${clips} 条字幕${samples.length ? `（如「${samples[0]}…」）` : ''}`
      : '没有匹配的字幕';
    return { hits, clips };
  };

  presetEl.onchange = () => {
    const i = presetEl.value;
    if (i === '') return;
    const p = readPresets()[Number(i)];
    if (!p) return;
    findEl.value = p.find;
    withEl.value = p.with ?? '';
    preview();
  };
  [findEl, withEl, regexEl, scopeEl].forEach((el) => el.addEventListener('input', preview));
  preview();

  const close = () => dlg.close();
  dlg.querySelectorAll('[data-close-sr]').forEach((b) => { b.onclick = close; });
  const undoBtn = $('#srUndo');
  const syncUndo = () => {
    if (!undoBtn) return;
    undoBtn.hidden = !lastReplaceBackup;
    if (lastReplaceBackup) undoBtn.textContent = `撤销上次替换（${lastReplaceBackup.length} 条）`;
  };
  if (undoBtn) {
    undoBtn.onclick = () => {
      if (!lastReplaceBackup) return;
      snapshot();
      for (const item of lastReplaceBackup) item.clip.text = item.text;
      lastReplaceBackup = null;
      renderAll();
      save();
      syncUndo();
      preview();
      flash('已撤销上一次替换');
    };
  }
  syncUndo();
  $('#srApply').onclick = () => {
    const m = matcher();
    if (m === null) { flash('查找内容不能为空'); return; }
    if (m === 'bad') { flash('正则写错了'); return; }
    const { hits } = preview();
    if (!hits) { flash('没有匹配的字幕'); return; }
    const find = findEl.value;
    const withText = withEl.value;
    snapshot();
    let done = 0;
    const backup = [];
    for (const c of pool()) {
      const src = String(c.text ?? '');
      const n = countIn(src, m);
      if (!n) continue;
      backup.push({ clip: c, text: src });
      c.text = m instanceof RegExp ? src.replace(m, withText) : src.split(m).join(withText);
      done += n;
    }
    lastReplaceBackup = backup;
    localStorage.setItem('aijian.subsFind', find);
    localStorage.setItem('aijian.subsWith', withText);
    localStorage.setItem('aijian.srRegex', regexEl.checked ? '1' : '0');
    if (saveEl.checked) {
      const presets = readPresets();
      if (!presets.some((p) => p.find === find && p.with === withText)) {
        presets.unshift({ find, with: withText });
        localStorage.setItem('aijian.subsPresets', JSON.stringify(presets.slice(0, 12)));
      }
      fillPresets();
    }
    renderAll();
    save();
    close();
    flash(`替换了 ${done} 处`);
  };
  dlg.showModal();
  findEl.focus();
  findEl.select();
}

/** 在每个标记处把同轨的片段切开 */
async function splitAtMarkers(mode = 'all') {
  const markers = (state.project.markers ?? []).slice().sort((a, b) => a.t - b.t);
  if (!markers.length) { flash('先加标记（M）'); return; }
  // 先数一下要切多少段，超过 1 段就确认
  const planned = mode === 'video' ? state.project.tracks.filter((t) => t.kind === 'video') : state.project.tracks;
  let willCut = 0;
  for (const track of planned) {
    for (const m of markers) {
      if ((track.clips ?? []).some((c) => m.t > c.start + 0.05 && m.t < c.start + c.duration - 0.05)) willCut += 1;
    }
  }
  if (willCut > 1) {
    const ok = await window.askConfirm?.(
      `将在 ${markers.length} 个标记处切开 ${willCut} 段${mode === 'video' ? '（只切视频轨）' : '（含字幕与音频）'}`,
      { title: '确认批量切分', okText: `切 ${willCut} 刀` },
    );
    if (ok === false) return;
  }
  snapshot();
  let cuts = 0;
  const tracks = mode === 'video' ? state.project.tracks.filter((t) => t.kind === 'video') : state.project.tracks;
  for (const track of tracks) {
    for (const m of markers) {
      const clip = track.clips.find((c) => m.t > c.start + 0.05 && m.t < c.start + c.duration - 0.05);
      if (clip) { splitClipAt(track, clip, m.t, { quiet: true }); cuts += 1; }
    }
  }
  renderAll();
  save();
  flash(cuts ? `按 ${markers.length} 个标记切了 ${cuts} 刀` : '标记处没有片段可切');
}

/** 加一条空轨；视频加在最上面，音频/字幕加在最后 */
function addEmptyTrack(kind) {
  snapshot();
  const count = state.project.tracks.filter((t) => t.kind === kind).length + 1;
  const track = { id: uid('t'), kind, name: `${trackKindLabel(kind)} ${count}`, clips: [] };
  const idx = kind === 'video' ? 0 : state.project.tracks.length;
  state.project.tracks.splice(idx, 0, track);
  renderAll();
  save();
  flash(`加了「${track.name}」`);
}

/** 把选中片段贴到下段开头（这一段结尾正好接下一段） */
function snapSelectionToNext() {
  const items = selectionClips();
  if (!items.length) { flash('先选一个片段'); return; }
  snapshot();
  let moved = 0;
  for (const { track, clip } of items) {
    const next = track.clips
      .filter((c) => c !== clip && c.start >= clip.start + clip.duration - 0.001)
      .sort((a, b) => a.start - b.start)[0];
    if (!next) continue;
    clip.start = Math.round(Math.max(0, next.start - clip.duration) * 100) / 100;
    moved += 1;
  }
  renderAll();
  save();
  flash(moved ? `${moved} 段贴到下一段开头` : '后面没有别的片段');
}

/** 把选中片段贴到同轨上一段的结尾 */
function snapSelectionToPrevious() {
  const items = selectionClips();
  if (!items.length) { flash('先选一个片段'); return; }
  snapshot();
  let moved = 0;
  for (const { track, clip } of items) {
    const ends = track.clips
      .filter((c) => c !== clip && c.start + c.duration <= clip.start + 0.001)
      .map((c) => c.start + c.duration);
    if (!ends.length) continue;
    clip.start = Math.round(Math.max(...ends) * 100) / 100;
    moved += 1;
  }
  renderAll();
  save();
  flash(moved ? `${moved} 段贴到上一段结尾` : '前面没有别的片段');
}

/** 把选中片段的起点/结尾对齐到播放头 */
function alignSelectionToPlayhead(anchor) {
  const items = selectionClips();
  if (!items.length) { flash('先选一个片段'); return; }
  const t = Math.max(0, state.time);
  snapshot();
  for (const { clip } of items) {
    const start = anchor === 'end' ? Math.max(0, t - clip.duration) : t;
    clip.start = Math.round(start * 100) / 100;
  }
  renderAll();
  save();
  flash(`${items.length} 段${anchor === 'end' ? '结尾' : '起点'}对齐到 ${t.toFixed(2)}s`);
}

// ── 波形 ────────────────────────────────────────────
const waveCache = new Map();

async function drawWaveform(el, clip) {
  const width = Math.min(2400, Math.round(clip.duration * state.zoom));
  if (width < 10) return;
  const buckets = Math.max(24, Math.min(1400, Math.round(width / 2)));
  const key = `${clip.src}|${clip.in ?? 0}|${clip.duration}|${buckets}`;
  let peaks = waveCache.get(key);
  if (!peaks) {
    try {
      const r = await api(`/api/media/waveform?path=${encodeURIComponent(clip.src)}` +
        `&buckets=${buckets}&start=${clip.in ?? 0}&duration=${clip.duration}`);
      if (!r.ok) return;
      peaks = r.peaks;
      waveCache.set(key, peaks);
    } catch {
      return;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.className = 'tl-wave';
  canvas.width = buckets;
  canvas.height = 40;
  const c = canvas.getContext('2d');

  const paint = () => {
    c.clearRect(0, 0, buckets, 40);
    c.fillStyle = 'rgba(140,220,180,.5)';
    peaks.forEach((p, i) => {
      const h = Math.max(1, p * 36);
      c.fillRect(i, 20 - h / 2, 1, h);
    });
    paintEnvelope(c, clip, buckets, 40);
  };
  paint();
  canvas.__paint = paint;
  el.prepend(canvas);
}

// ── 音量包络：直接画在波形上，拖点改音量/时间 ──────────
function envelopePointsOf(clip) {
  const dur = Math.max(0.1, clip.duration);
  const keys = (Array.isArray(clip.volumeKeys) ? clip.volumeKeys : [])
    .slice()
    .sort((a, b) => a.t - b.t)
    .map((k) => ({ t: clamp(k.t, 0, dur), v: clamp(k.v ?? 1, 0, 2) }));
  return { dur, keys };
}

function paintEnvelope(c, clip, W, H) {
  const { dur, keys } = envelopePointsOf(clip);
  const selected = state.selected?.clipId === clip.id;
  if (!keys.length && !(selected && clip.kind === 'audio')) return;
  const base = clamp(clip.volume ?? 1, 0, 2);
  const yOf = (v) => H * (1 - clamp(v, 0, 2) / 2);
  const xOf = (t) => (clamp(t, 0, dur) / dur) * W;
  const pts = keys.length
    ? [{ t: 0, v: keys[0].v }, ...keys, { t: dur, v: keys[keys.length - 1].v }]
    : [{ t: 0, v: base }, { t: dur, v: base }];
  c.save();
  c.strokeStyle = 'rgba(108,92,255,.9)';
  c.lineWidth = 1.2;
  c.beginPath();
  pts.forEach((p, i) => {
    const x = xOf(p.t);
    const y = yOf(p.v);
    if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
  });
  c.stroke();
  for (const k of keys) {
    c.beginPath();
    c.arc(xOf(k.t), yOf(k.v), 2.4, 0, Math.PI * 2);
    c.fillStyle = '#0d0d13';
    c.fill();
    c.strokeStyle = 'rgba(160,148,255,.98)';
    c.lineWidth = 1.4;
    c.stroke();
  }
  c.restore();
}

/** 点到音量点没有：返回命中的 key（阈值按显示像素算，12px） */
function envelopeHit(el, clip, ev) {
  const cv = el.querySelector(".tl-wave");
  if (!cv || !Array.isArray(clip.volumeKeys) || !clip.volumeKeys.length) return null;
  const r = cv.getBoundingClientRect();
  if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return null;
  const dur = Math.max(0.1, clip.duration);
  const px = ev.clientX - r.left;
  const py = ev.clientY - r.top;
  let best = null;
  let bestD = 12;
  for (const k of clip.volumeKeys) {
    const kx = (clamp(k.t, 0, dur) / dur) * r.width;
    const ky = (1 - clamp(k.v ?? 1, 0, 2) / 2) * r.height;
    const d = Math.hypot(kx - px, ky - py);
    if (d < bestD) { bestD = d; best = k; }
  }
  return best ? { key: best, canvas: cv } : null;
}

/** 拖音量点：上下改音量、左右改时间，松手才落盘 */
function beginEnvelopeDrag(clip, key, cv) {
  snapshot();
  let moved = false;
  const move = (e2) => {
    const r = cv.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const fx = clamp((e2.clientX - r.left) / r.width, 0, 1);
    const fy = clamp((e2.clientY - r.top) / r.height, 0, 1);
    key.t = Math.round(fx * Math.max(0.1, clip.duration) * 100) / 100;
    key.v = Math.round((1 - fy) * 2 * 100) / 100;
    moved = true;
    if (Array.isArray(clip.volumeKeys)) clip.volumeKeys.sort((a, b) => a.t - b.t);
    cv.__paint?.();
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    if (!moved) { state.undo.pop(); return; }
    renderAll();
    save();
    flash(`音量点 → ${key.t.toFixed(2)}s ×${key.v.toFixed(2)}`);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

/** 在波形画布上按位置加一个音量点（双击走这里：双击在片段上，capture 会吃掉画布的事件） */
function addVolumeKeyAt(canvas, clip, ev) {
  const r = canvas.getBoundingClientRect();
  const fx = clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1);
  const fy = clamp((ev.clientY - r.top) / Math.max(1, r.height), 0, 1);
  const t = Math.round(fx * Math.max(0.1, clip.duration) * 100) / 100;
  const v = Math.round((1 - fy) * 2 * 100) / 100;
  snapshot();
  const keys = clip.volumeKeys ?? (clip.volumeKeys = []);
  keys.push({ t, v });
  keys.sort((a, b) => a.t - b.t);
  renderAll();
  save();
  flash(`加了音量点 ${t.toFixed(2)}s ×${v.toFixed(2)}`);
}

/** 片段缩略帧：一条胶片带。服务端用 tile 一次出整条，每个片段只发一个请求 */
function buildThumbStrip(clip, track) {
  const strip = document.createElement('i');
  strip.className = 'tl-clip-thumbs';
  const px = Math.max(6, (clip.duration ?? 0) * state.zoom);
  // 按宽度分三档，而不是连续算：缩放时不会每换一个比例就重新抽一次帧，缓存才命中
  const n = px < 260 ? 4 : px < 560 ? 6 : 8;
  // 轨道拉高之后要更清晰的帧，不然 90px 的条图撑到 150px 会糊
  const h = Math.round(track?.height ?? 56);
  const w = h > 96 ? 320 : h > 64 ? 240 : 160;
  strip.style.backgroundImage = 'url(/api/media/filmstrip?w=' + w + '&n=' + n +
    '&t=' + (clip.in ?? 0).toFixed(2) +
    '&dur=' + (clip.duration ?? 0).toFixed(2) +
    '&path=' + encodeURIComponent(clip.src) + ')';
  return strip;
}

function buildClipEl(track, clip) {
  const el = document.createElement('div');
  el.className = `tl-clip ${clip.kind}`;
  if (state.selected?.clipId === clip.id) el.classList.add('on');
  else if (state.extra.has(clip.id)) el.classList.add('on', 'extra');
  else if (clip.groupId && state.selected) {
    const sel = selectedClip();
    if (sel && sel.clip.groupId === clip.groupId) el.classList.add('on', 'grouped');
  }
  el.style.left = `${clip.start * state.zoom}px`;
  el.style.width = `${Math.max(6, clip.duration * state.zoom)}px`;
  el.dataset.clipId = clip.id;

  const name = clip.kind === 'text' ? clip.text : clip.label;
  const speedTag = clip.speed && clip.speed !== 1 ? `<i class="tl-badge">${clip.freeze ? '定格' : clip.reversed ? '倒放' : clip.speed + '×'}</i>` : '';
  const keyTag = (clip.keys?.length ?? 0) > 0 ? `<i class="tl-badge tk">◆${clip.keys.length}</i>` : '';
  const transTag = clip.transitionIn ? '<i class="tl-badge tr">转场</i>' : '';
  const groupTag = clip.groupId ? '<i class="tl-badge gp">组</i>' : '';
  const proxyTag = clip.proxy ? '<i class="tl-badge px">代理</i>' : '';
  const zTag = clip.z ? `<i class="tl-badge zk" title="层级 z=${clip.z}：数字大的压在上面">z${clip.z}</i>` : '';
  el.innerHTML = `<span class="tl-clip-name">${escapeHtml(name || '')}</span>${speedTag}${keyTag}${transTag}${groupTag}${proxyTag}${zTag}
    <i class="tl-handle l"></i><i class="tl-handle r"></i>`;

  // 视频/图片片段：垫一条缩略帧胶片带
  // 注意：必须放在 innerHTML 之后——innerHTML 会清掉之前 append 的子节点
  // 服务端一次 ffmpeg 出整条（tile 滤镜），每个片段只发一个请求，避免几十次抽帧把时间线拖卡
  if (clip.kind !== 'text' && clip.kind !== 'audio' && clip.src) {
    el.prepend(buildThumbStrip(clip, track));
  }

  // 转场区域：拖它右边缘就能改时长（前一段会跟着伸缩）
  if (clip.transitionIn) {
    const idx = track.clips.indexOf(clip);
    const prevClip = idx > 0 ? track.clips[idx - 1] : null;
    if (prevClip) {
      const zone = document.createElement('div');
      zone.className = 'tl-trans';
      zone.style.width = transitionWidth(clip.transitionIn.duration, state.zoom) + 'px';
      zone.title = `转场 ${clip.transitionIn.duration.toFixed(2)}s（拖右边缘调整）`;
      const grip = document.createElement('i');
      grip.className = 'tl-trans-grip';
      zone.append(grip);
      el.append(zone);
      grip.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        beginTransitionDrag(e, track, prevClip, clip, zone);
      });
    }
  }

  // 音频/视频片段画出波形
  if (clip.kind !== 'text' && clip.src) drawWaveform(el, clip);

  el.addEventListener('pointerdown', (e) => {
    // 右键是菜单，不是拖动：不拦的话右键会起一次拖动，还会往撤销栈里塞一条空记录
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      // Shift+点击是「往选区里加」，不是「换选区」：
      // 第一个片段当主选，之后点到的都进 extra，多选删除才符合直觉
      if (!state.selected) state.selected = { trackId: track.id, clipId: clip.id };
      else if (state.extra.has(clip.id)) state.extra.delete(clip.id);
      else if (state.selected.clipId !== clip.id) state.extra.add(clip.id);
      renderAll();
      return;
    }
    if (state.blade) {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      splitClipAt(track, clip, clip.start + ((e.clientX - rect.left) / state.zoom));
      return;
    }
    // 音频片段：先看是不是点在音量点把手上（画布本身 pointer-events:none，这里代它判断）
    if (clip.kind === 'audio') {
      const hitEnv = envelopeHit(el, clip, e);
      if (hitEnv) {
        e.preventDefault();
        e.stopPropagation();
        beginEnvelopeDrag(clip, hitEnv.key, hitEnv.canvas);
        return;
      }
    }
    beginClipDrag(e, track, clip, el);
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (clip.kind === 'audio') {
      const hitEnv = envelopeHit(el, clip, e);
      if (hitEnv) {
        snapshot();
        clip.volumeKeys = (clip.volumeKeys ?? []).filter((k) => k !== hitEnv.key);
        if (!clip.volumeKeys.length) delete clip.volumeKeys;
        renderAll();
        save();
        flash('删了一个音量点');
        return;
      }
    }
    openClipMenu(e, track, clip);
  });
  el.addEventListener('dblclick', (e) => {
    e.preventDefault();
    e.stopPropagation();
    // 音频片段：双击波形区=加音量点，双击其它地方才是改名
    if (clip.kind === 'audio') {
      const cv = el.querySelector('.tl-wave');
      if (cv) {
        const r = cv.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          addVolumeKeyAt(cv, clip, e);
          return;
        }
      }
    }
    renameClip(clip, el);
  });
  return el;
}

// ── 拖拽 / 裁剪 ─────────────────────────────────────
/** 拖转场右边缘：同时调整转场时长和前一段长度 */
function beginTransitionDrag(e, track, prevClip, clip, zone) {
  snapshot();
  state.selected = { trackId: track.id, clipId: clip.id };
  const x0 = e.clientX;
  const d0 = clip.transitionIn.duration;
  const prevEl = document.querySelector(`.tl-clip[data-clip-id="${prevClip.id}"]`);

  const move = (ev) => {
    const dx = (ev.clientX - x0) / state.zoom;
    const r = adjustTransition({ duration: d0, delta: dx, clip, prev: prevClip });
    clip.transitionIn.duration = r.duration;
    prevClip.duration = r.prevDuration;
    zone.style.width = transitionWidth(r.duration, state.zoom) + 'px';
    zone.title = `转场 ${r.duration.toFixed(2)}s${r.clamped ? '（已到上限）' : ''}`;
    if (prevEl) prevEl.style.width = `${Math.max(6, prevClip.duration * state.zoom)}px`;
    renderInspector();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    renderAll();
    save();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function beginClipDrag(e, track, clip, el) {
  e.preventDefault();
  e.stopPropagation();
  if (track.locked) {
    flash('这条轨已锁定 · 右键可解锁');
    return;
  }
  state.selected = { trackId: track.id, clipId: clip.id };
  const rect = el.getBoundingClientRect();
  const mode = e.clientX - rect.left < 8 ? 'trim-l'
    : rect.right - e.clientX < 8 ? 'trim-r'
      : 'move';

  // 拖动不在这里 snapshot：只点一下不动的选中不该占一条撤销记录，
  // 等 dragMove 里真的产生位移了再记（见 d.snapped）
  // 同组片段要一起动
  const companions = [];
  if (clip.groupId) {
    for (const t of state.project.tracks) {
      for (const c of t.clips) {
        if (c === clip) continue;
        if (c.groupId === clip.groupId) companions.push({ clip: c, start0: c.start });
      }
    }
  }
  for (const id of state.extra) {
    if (id === clip.id) continue;
    for (const t of state.project.tracks) {
      const c = t.clips.find((x) => x.id === id);
      if (c) companions.push({ clip: c, start0: c.start });
    }
  }
  state.dragging = { mode, track, clip, el, x0: e.clientX, start0: clip.start, dur0: clip.duration, in0: clip.in ?? 0, companions, dropTrack: null, snapped: false, scroll0: $('#tlScroll').scrollLeft, lastX: e.clientX, lastY: e.clientY };
  state.fastPreview = true;
  el.setPointerCapture(e.pointerId);
  el.classList.add('tl-clip-dragging');
  document.body.classList.add('tl-dragging');
  renderInspector();

  const onMove = (ev) => dragMove(ev);
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    dragEnd();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);

  // 拖到视口边缘时时间线自动滚动（和拖播放头一个手感）
  let panAlive = true;
  let panRaf = null;
  let lastPan = 0;
  let panAcc = 0;   // 不足 1px 的先攒着（高刷屏每帧 <1px，直接赋值会被截断成 0）
  const pan = (ts) => {
    const d = state.dragging;
    if (!panAlive || !d) { panAlive = false; setEdgeFade(false, false); return; }
    const scroller = $('#tlScroll');
    const dt = lastPan ? Math.min(0.05, (ts - lastPan) / 1000) : 0;
    lastPan = ts;
    const r = scroller.getBoundingClientRect();
    const EDGE = Math.max(80, Math.round(r.width * 0.06));
    let factor = 0;
    if (d.lastX <= r.left + EDGE) factor = -(1 - Math.max(0, (d.lastX - r.left) / EDGE));
    else if (d.lastX >= r.right - EDGE) factor = 1 - Math.max(0, (r.right - d.lastX) / EDGE);
    setEdgeFade(factor < -0.05, factor > 0.05);
    if (factor !== 0 && dt > 0) {
      const before = scroller.scrollLeft;
      panAcc += factor * state.zoom * 2.2 * (d.boost ?? 1) * dt;
      const whole = Math.trunc(panAcc);
      if (whole !== 0) {
        panAcc -= whole;
        const next = Math.max(0, before + whole);
        if (next !== before) {
          scroller.scrollLeft = next;
          dragMove({ clientX: d.lastX, clientY: d.lastY, altKey: false });
        }
      }
    }
    panRaf = requestAnimationFrame(pan);
  };
  panRaf = requestAnimationFrame(pan);
}

let marqueeEl = null;

/** 在空白处拖出选框，选中所有碰到的片段 */
function beginMarquee(e) {
  const x0 = e.clientX;
  const y0 = e.clientY;
  let moved = false;

  marqueeEl = document.createElement('div');
  marqueeEl.className = 'tl-marquee';
  document.body.append(marqueeEl);

  const move = (ev) => {
    if (Math.abs(ev.clientX - x0) > 3 || Math.abs(ev.clientY - y0) > 3) moved = true;
    const r = rectFromPoints(x0, y0, ev.clientX, ev.clientY);
    marqueeEl.style.left = `${r.x}px`;
    marqueeEl.style.top = `${r.y}px`;
    marqueeEl.style.width = `${r.w}px`;
    marqueeEl.style.height = `${r.h}px`;
  };

  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    marqueeEl?.remove();
    marqueeEl = null;

    const rect = rectFromPoints(x0, y0, ev.clientX, ev.clientY);
    if (!moved) {
      state.selected = null;
      state.extra.clear();
      renderAll();
      return;
    }

    const boxes = [];
    for (const el of document.querySelectorAll('.tl-clip')) {
      const b = el.getBoundingClientRect();
      const row = el.closest('.tl-track');
      boxes.push({
        trackId: row?.dataset.trackId ?? '',
        clipId: el.dataset.clipId ?? '',
        x: b.left, y: b.top, w: b.width, h: b.height,
      });
    }
    const hits = clipsInRect(boxes, rect);
    if (!hits.length) {
      if (!ev.shiftKey) { state.selected = null; state.extra.clear(); }
      renderAll();
      return;
    }
    if (ev.shiftKey) {
      for (const h of hits) state.extra.add(h.clipId);
      state.selected = { trackId: hits[0].trackId, clipId: hits[0].clipId };
    } else {
      state.selected = { trackId: hits[0].trackId, clipId: hits[0].clipId };
      state.extra = new Set(hits.slice(1).map((h) => h.clipId));
    }
    renderAll();
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function snapTime(t, ignoreClip, disabled = false) {
  const p = state.project;
  if (!p || !state.snap || disabled) {
    state.lastSnap = null;
    paintSnapLine();
    return t;
  }
  // 8px 换算成秒：缩放越大，吸附窗口越窄，手感一致
  const tol = 8 / state.zoom;
  const candidates = collectSnapTargets(p, { playhead: state.time, ignoreClipId: ignoreClip?.id ?? '' });
  const r = resolveSnap({ value: t, candidates, tolerance: tol, gridStep: state.snapGrid });
  state.lastSnap = r.snapped ? { at: r.value, kind: r.kind } : null;
  paintSnapLine();
  return r.value;
}

let snapLine = null;
function paintSnapLine() {
  const snap = state.lastSnap;
  if (!snap) { snapLine?.remove(); snapLine = null; return; }
  if (!snapLine) {
    snapLine = document.createElement('div');
    snapLine.className = 'tl-snap-line';
    document.querySelector('#tlContent')?.append(snapLine);
  }
  // 用轨道区（.tl-lane）自己的偏移做基准，不再猜 LABEL_W
  const lane = document.querySelector('.tl-lane');
  if (!lane) return;
  const base = lane.getBoundingClientRect().left - (document.querySelector('#tlContent')?.getBoundingClientRect().left ?? 0);
  snapLine.style.left = (base + snap.at * state.zoom) + 'px';
  snapLine.dataset.kind = snap.kind || '';
}
let dragTip = null;
function showDragTip(ev, text, snapped) {
  if (!dragTip) {
    dragTip = document.createElement('div');
    dragTip.className = 'tl-drag-tip';
    document.body.append(dragTip);
  }
  dragTip.textContent = text;
  dragTip.classList.toggle('snapped', Boolean(snapped));
  dragTip.style.left = `${ev.clientX + 14}px`;
  dragTip.style.top = `${ev.clientY - 30}px`;
}
function hideDragTip() {
  dragTip?.remove();
  dragTip = null;
}

function dragMove(ev) {
  const d = state.dragging;
  if (!d) return;
  if (!d.snapped) { snapshot(); d.snapped = true; }   // 第一次真位移才记撤销
  if (Number.isFinite(ev.clientX)) {
    d.lastX = ev.clientX;
    d.lastY = ev.clientY;
    d.boost = ev.shiftKey ? 3 : ev.altKey ? 0.5 : 1;   // Shift 加速、Alt 慢速
  }
  // 自动滚动会让内容整体平移，位移要算上 scrollLeft 的变化
  const scrollDelta = $('#tlScroll').scrollLeft - (d.scroll0 ?? 0);
  const dt = (ev.clientX - d.x0 + scrollDelta) / state.zoom;
  const { clip } = d;

  if (d.mode === 'move') {
    const newStart = Math.round(Math.max(0, snapTime(d.start0 + dt, clip, ev.altKey)) * 100) / 100;
    const delta = newStart - clip.start;
    clip.start = newStart;
    for (const c of d.companions ?? []) {
      c.clip.start = Math.round(Math.max(0, c.start0 + delta) * 100) / 100;
      const cel = document.querySelector(`.tl-clip[data-clip-id="${c.clip.id}"]`);
      if (cel) cel.style.left = `${c.clip.start * state.zoom}px`;
    }
  } else if (d.mode === 'trim-r') {
    const end = snapTime(d.start0 + d.dur0 + dt, clip, ev.altKey);
    clip.duration = Math.round(Math.max(0.1, end - clip.start) * 100) / 100;
  } else {
    let start = snapTime(d.start0 + dt, clip, ev.altKey);
    start = clamp(start, 0, d.start0 + d.dur0 - 0.1);
    const delta = start - d.start0;
    clip.start = Math.round(start * 100) / 100;
    clip.duration = Math.round((d.dur0 - delta) * 100) / 100;
    if (clip.kind !== 'text' && clip.in !== undefined) {
      clip.in = Math.max(0, Math.round((d.in0 + delta) * 100) / 100);
    }
  }

  const el = document.querySelector(`.tl-clip[data-clip-id="${clip.id}"]`);
  if (el) {
    el.style.left = `${clip.start * state.zoom}px`;
    el.style.width = `${Math.max(6, clip.duration * state.zoom)}px`;
  }

  // 只在「移动」模式下判轨道：光标压到另一条能放的轨就高亮，松手才真移过去
  if (d.mode === 'move') {
    const rows = [...document.querySelectorAll('#tlTracks .tl-track')];
    const last = rows.at(-1);
    // 拖到最后一条轨下面：给一个「松手新建轨道」的落点
    const below = Boolean(last && ev.clientY > last.getBoundingClientRect().bottom - 2);
    if (below) {
      const kind = clip.kind === 'text' ? 'text' : clip.kind === 'audio' ? 'audio' : 'video';
      if (!d.newTrackHint) d.newTrackHint = showNewTrackHint(kind);
      d.dropTrack = null;
      d.newTrack = true;
    } else {
      if (d.newTrackHint) { d.newTrackHint.remove(); d.newTrackHint = null; }
      d.newTrack = false;
      const row = trackRowAt(ev.clientY);
      const hit = row ? state.project.tracks.find((t) => t.id === row.dataset.trackId) : null;
      const ok = Boolean(hit && hit !== d.track && clipFitsTrack(clip, hit) && !hit.locked);
      d.dropTrack = ok ? hit : null;
      for (const r of document.querySelectorAll('.tl-track.drop-target')) r.classList.remove('drop-target');
      if (ok) row.classList.add('drop-target');
    }
  }

  renderInspector();
  const snapText = state.lastSnap
    ? `${state.lastSnap.kind === 'grid' ? '网格 ' : '⇥ '}${clip.start.toFixed(2)}s`
    : `${clip.start.toFixed(2)}s`;
  showDragTip(ev, snapText, Boolean(state.lastSnap));
}

/** 光标纵向落在哪条轨道的行上（跨轨拖动用） */
function trackRowAt(clientY) {
  for (const row of document.querySelectorAll('#tlTracks .tl-track')) {
    const r = row.getBoundingClientRect();
    if (clientY >= r.top && clientY <= r.bottom) return row;
  }
  return null;
}

function dragEnd() {
  const d = state.dragging;
  const moved = Boolean(d?.snapped);
  if (d?.newTrackHint) { d.newTrackHint.remove(); d.newTrackHint = null; }
  // 拖到轨道区下方松手：新建一条同类型轨，把片段放进去
  if (d?.mode === 'move' && d.newTrack) {
    const track = createTrackForClip(d.clip);
    const i = d.track.clips.indexOf(d.clip);
    if (i >= 0) {
      d.track.clips.splice(i, 1);
      track.clips.push(d.clip);
      flash(`已新建「${track.name}」`);
    }
  }
  // 跨轨放下：从原轨摘下来挂到目标轨（同类型才允许）
  if (d?.mode === 'move' && d.dropTrack && d.dropTrack !== d.track && clipFitsTrack(d.clip, d.dropTrack)) {
    const i = d.track.clips.indexOf(d.clip);
    if (i >= 0) {
      d.track.clips.splice(i, 1);
      d.dropTrack.clips.push(d.clip);
      d.dropTrack.clips.sort((a, b) => a.start - b.start);
      flash(`已移到「${d.dropTrack.name}」`);
    }
  }
  for (const r of document.querySelectorAll('.tl-track.drop-target')) r.classList.remove('drop-target');
  d?.el?.classList.remove('tl-clip-dragging');
  state.lastSnap = null;
  paintSnapLine();
  state.dragging = null;
  state.lastSnap = null;
  state.fastPreview = false;
  hideDragTip();
  draw();   // 松手补一帧全质量
  document.body.classList.remove('tl-dragging');
  if (!state.project) return;

  if (!moved) {
    // 只是点了一下：只更新选中样式，不重建 DOM。
    // 重建的话第二次点击会落在新元素上，dblclick 永远不触发（双击改名就废了）
    const sel = selectedClip();
    for (const el of document.querySelectorAll('.tl-clip')) {
      const id = el.dataset.clipId;
      el.classList.toggle('on', id === sel?.clip.id);
      el.classList.toggle('extra', state.extra.has(id));
    }
    renderInspector();
    return;
  }

  for (const t of state.project.tracks) t.clips.sort((a, b) => a.start - b.start);
  growDuration();
  renderAll();
  save();
}

// ── 播放头 ──────────────────────────────────────────
function setTime(t) {
  state.time = clamp(t, 0, state.project?.duration ?? 0);
  positionPlayhead();
  renderTransport();
  draw();
  syncPreviewAudio(state.time, state.playing && playDir > 0);
  // 字幕工作台开着时，跟着播放头标出当前这条
  if (document.querySelector('#subDialog')?.open) markSubNow();
}

function positionPlayhead() {
  const head = $('#tlPlayhead');
  const content = $('#tlContent');
  head.style.left = `${LABEL_W + state.time * state.zoom - $('#tlScroll').scrollLeft}px`;
  head.style.height = `${content.offsetHeight}px`;
}

/** 拖到边缘时两边的渐隐提示 */
function setEdgeFade(left, right) {
  document.querySelector('#tlEdgeL')?.classList.toggle('on', Boolean(left));
  document.querySelector('#tlEdgeR')?.classList.toggle('on', Boolean(right));
}

let panBoost = 1;   // 边缘滚动速度档位：Shift ×3、Alt ×0.5

function beginScrub(e) {
  if (e.button !== undefined && e.button !== 0) return;   // 右键留给菜单，别开始拖播放头
  state.fastPreview = true;
  e.preventDefault?.();
  const scroller = $('#tlScroll');
  let lastX = e.clientX;
  let raf = null;
  let alive = true;
  // 每次都用当前刻度尺位置算时间：滚动以后刻度尺跟着动，指针不动时间也会变
  const timeAt = (clientX) => {
    const rect = $('#tlRuler').getBoundingClientRect();
    return Math.max(0, (clientX - rect.left) / state.zoom);
  };
  const move = (ev) => {
    lastX = ev.clientX;
    panBoost = ev.shiftKey ? 3 : ev.altKey ? 0.5 : 1;   // Shift 加速、Alt 慢速
    setTime(timeAt(ev.clientX));
  };
  // 拖到视口左右边缘附近时，时间线自己缓慢滚动（跟成熟剪辑台一样）
  // 速度按「每秒推进多少个时间线秒」算，缩放越大像素速度越快，手感一致
  const SEC_PER_SEC = 2.2;
  let lastPan = 0;
  let panAcc = 0;
  const pan = (ts) => {
    if (!alive) return;
    const dt = lastPan ? Math.min(0.05, (ts - lastPan) / 1000) : 0;
    lastPan = ts;
    const r = scroller.getBoundingClientRect();
    const EDGE = Math.max(80, Math.round(r.width * 0.06));
    let factor = 0;
    if (lastX <= r.left + EDGE) {
      factor = -(1 - Math.max(0, (lastX - r.left) / EDGE));
    } else if (lastX >= r.right - EDGE) {
      factor = 1 - Math.max(0, (r.right - lastX) / EDGE);
    }
    setEdgeFade(factor < -0.05, factor > 0.05);
    if (factor !== 0 && dt > 0) {
      const before = scroller.scrollLeft;
      panAcc += factor * state.zoom * SEC_PER_SEC * panBoost * dt;
      const whole = Math.trunc(panAcc);
      if (whole !== 0) {
        panAcc -= whole;
        const next = Math.max(0, before + whole);
        if (next !== before) {
          scroller.scrollLeft = next;
          setTime(timeAt(lastX));
        }
      }
    }
    raf = requestAnimationFrame(pan);
  };
  raf = requestAnimationFrame(pan);
  move(e);
  const up = () => {
    alive = false;
    setEdgeFade(false, false);
    if (raf) cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    state.fastPreview = false;
    draw();   // 松手补一帧全质量
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

// ── 预览 ────────────────────────────────────────────
function mediaEl(src, kind) {
  let item = state.media.get(src);
  if (!item) {
    item = { info: { path: src, kind }, el: null };
    state.media.set(src, item);
  }
  if (!item.el) {
    if (kind === 'image') {
      const img = new Image();
      img.src = `/api/media/stream?path=${encodeURIComponent(src)}`;
      item.el = img;
    } else {
      const v = document.createElement('video');
      v.src = `/api/media/stream?path=${encodeURIComponent(src)}`;
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      item.el = v;
    }
  }
  return item.el;
}

function activeClips(t) {
  const out = [];
  for (const track of state.project.tracks) {
    for (const clip of track.clips) {
      if (t >= clip.start && t < clip.start + clip.duration) out.push({ track, clip });
    }
  }
  return out;
}

/** 速度曲线在输出进度 p 处的瞬时倍速 */
function rampSpeedAt(clip, p) {
  const r = clip.speedRamp;
  if (!r) return clip.speed || 1;
  const k = Math.max(0, Math.min(1, p));
  return r.from + (r.to - r.from) * k;
}

/** 速度曲线累计消耗的源时间：∫0^p m dp * duration */
function rampSourceOffset(clip, p) {
  const r = clip.speedRamp;
  const base = (clip.speed || 1);
  const T = clip.duration;
  const k = Math.max(0, Math.min(1, p));
  if (!r) return T * base * k;
  const m0 = r.from;
  const m1 = r.to;
  return T * (m0 * k + (m1 - m0) * k * k / 2);
}

function clipLocalTime(clip, t) {
  const rel = t - clip.start;
  if (clip.freeze) return clip.in ?? 0;
  if (clip.speedRamp) {
    const p = clip.duration > 0 ? rel / clip.duration : 0;
    const off = rampSourceOffset(clip, p);
    return Math.max(0, clip.reversed ? (clip.in ?? 0) + rampSourceOffset(clip, 1) - off : (clip.in ?? 0) + off);
  }
  const speed = clip.speed || 1;
  if (clip.reversed) {
    const srcDur = clip.duration * speed;
    return Math.max(0, (clip.in ?? 0) + srcDur - rel * speed);
  }
  return (clip.in ?? 0) + rel * speed;
}

/** 关键帧插值：没有关键帧就用静态 transform */
function keyframeAt(clip, t) {
  const tr = clip.transform ?? {};
  const base = {
    scale: tr.scale ?? 1, x: tr.x ?? 0, y: tr.y ?? 0, opacity: tr.opacity ?? 1,
    rotate: tr.rotate ?? 0, blur: clip.blur ?? 0, vignette: clip.effects?.vignette ?? 0,
  };
  const keys = Array.isArray(clip.keys) ? clip.keys : [];
  if (!keys.length) return base;
  const rel = clamp(t - clip.start, 0, clip.duration);
  if (rel <= keys[0].t) return { ...base, ...pick(keys[0]) };
  const last = keys[keys.length - 1];
  if (rel >= last.t) return { ...base, ...pick(last) };
  for (let i = 0; i < keys.length - 1; i += 1) {
    const a = keys[i];
    const b = keys[i + 1];
    if (rel >= a.t && rel <= b.t) {
      let p = (rel - a.t) / ((b.t - a.t) || 1);
      const easeP = clip.easing === 'smooth' ? p * p * (3 - 2 * p) : p;
      const num = (k) => (typeof k === 'number' ? k : 0);
      return {
        scale: a.scale + (b.scale - a.scale) * easeP,
        x: a.x + (b.x - a.x) * easeP,
        y: a.y + (b.y - a.y) * easeP,
        opacity: a.opacity + (b.opacity - a.opacity) * easeP,
        rotate: num(a.rotate) + (num(b.rotate) - num(a.rotate)) * easeP,
        blur: num(a.blur) + (num(b.blur) - num(a.blur)) * easeP,
        vignette: num(a.vignette) + (num(b.vignette) - num(a.vignette)) * easeP,
      };
    }
  }
  return base;
}

const pick = (k) => ({
  scale: k.scale, x: k.x, y: k.y, opacity: k.opacity,
  rotate: k.rotate, blur: k.blur, vignette: k.vignette,
});

/** 同轨前后重叠量 —— 重叠区做交叉溶解 */
function overlapFor(track, clip) {
  const i = track.clips.indexOf(clip);
  const prev = i > 0 ? track.clips[i - 1] : null;
  const next = i >= 0 && i + 1 < track.clips.length ? track.clips[i + 1] : null;
  return {
    inOverlap: prev ? Math.max(0, prev.start + prev.duration - clip.start) : 0,
    outOverlap: next ? Math.max(0, clip.start + clip.duration - next.start) : 0,
  };
}

function fadeAlpha(clip, t) {
  const rel = t - clip.start;
  let a = 1;
  if (clip.fadeIn > 0) a = Math.min(a, rel / clip.fadeIn);
  if (clip.fadeOut > 0) a = Math.min(a, (clip.duration - rel) / clip.fadeOut);
  return clamp(a, 0, 1);
}

/** 把转场换算成绘制参数：alpha、横向偏移、缩放、擦除比例 */
function transitionMods(track, clip, t, W) {
  const mods = { alpha: 1, dx: 0, dy: 0, scale: 1, wipe: 1, iris: 1, flash: 0, dark: 0 };
  const inc = transitionState(track, clip, t);
  if (inc) {
    const p = inc.p;
    if (inc.type === 'dissolve') mods.alpha *= p;
    else if (inc.type === 'zoom') { mods.alpha *= p; mods.scale *= 1 + 0.28 * (1 - p); }
    else if (inc.type === 'push') mods.dx += (1 - p) * W;
    else if (inc.type === 'wipe') mods.wipe = p;
    else if (inc.type === 'iris') mods.iris = p;
    else if (inc.type === 'flash') { mods.alpha *= p; mods.flash = Math.sin(Math.PI * p); }
    else if (inc.type === 'dipblack') { mods.alpha *= p; mods.dark = Math.sin(Math.PI * p); }
    else if (inc.type === 'slideup') mods.dy += (1 - p) * W * 0.8;
    else if (inc.type === 'pushleft') mods.dx -= (1 - p) * W;
    else if (inc.type === 'pushdown') mods.dy -= (1 - p) * W * 0.8;
  }
  const out = exitState(track, clip, t);
  if (out) {
    const p = out.p;
    if (out.type === 'push') mods.dx -= p * W;
    else if (out.type === 'slideup') mods.dy -= p * W * 0.8;
    else if (out.type === 'pushleft') mods.dx += p * W;
    else if (out.type === 'pushdown') mods.dy += p * W * 0.8;
    else if (out.type === 'wipe') mods.wipe = 1 - p;
    else if (out.type === 'iris') mods.iris = 1 - p;
    else mods.alpha *= (1 - p);
  }
  return mods;
}

// 性能探针：只有带 ?bench=1 才暴露（不影响正常使用）
if (typeof location !== 'undefined' && location.search.includes('bench=1')) {
  window.addEventListener('load', () => {
    window.__aiJian = {
      get state() { return state; },
      draw,
      setTime,
      renderAll,
      renderMediaList,
      undo,
      redo,
      markExported,
      preflight,
    };
  });
}

// ── 手画多边形蒙版 ──────────────────────────────────
/** 进入画蒙版模式：在预览上点几个点，Enter 完成 */
function startMaskDraw(clip) {
  state.maskDraw = { clipId: clip.id, points: [] };
  state.selected = { trackId: state.selected?.trackId ?? null, clipId: clip.id };
  canvas.classList.add('mask-drawing');
  flash('在画面上点出蒙版轮廓，Enter 完成，Esc 取消');
  draw();
}

function cancelMaskDraw() {
  if (!state.maskDraw) return;
  state.maskDraw = null;
  canvas.classList.remove('mask-drawing');
  draw();
}

/** 把多边形渲染成遮罩 PNG 并上传（出片用） */
async function commitMaskDraw() {
  const m = state.maskDraw;
  if (!m) return;
  if (m.points.length < 3) { flash('至少点 3 个点'); return; }
  const clip = findClipById(m.clipId);
  if (!clip) { cancelMaskDraw(); return; }
  const W = state.project.width;
  const H = state.project.height;
  const feather = clip.mask?.feather ?? 0.1;

  // 离屏画遮罩：黑底白多边形（羽化交给模糊）
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.save();
  if (feather > 0) g.filter = `blur(${Math.max(1, feather * Math.min(W, H) * 0.05)}px)`;
  g.fillStyle = '#fff';
  g.beginPath();
  m.points.forEach(([px, py], i) => {
    if (i === 0) g.moveTo(px * W, py * H);
    else g.lineTo(px * W, py * H);
  });
  g.closePath();
  g.fill();
  g.restore();

  let file = '';
  try {
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    const buf = await blob.arrayBuffer();
    const r = await api('/api/mask/png', { raw: buf, headers: { 'Content-Type': 'image/png' } });
    file = r.path ?? '';
  } catch (e) {
    flash('遮罩上传失败：' + e.message);
  }

  snapshot();
  clip.mask = {
    type: 'polygon',
    points: m.points,
    feather,
    ...(file ? { file } : {}),
  };
  state.maskDraw = null;
  canvas.classList.remove('mask-drawing');
  renderAll();
  save();
  flash(`蒙版画好了（${m.points.length} 个点）`);
}

function findClipById(id) {
  for (const tr of state.project?.tracks ?? []) {
    const c = tr.clips.find((x) => x.id === id);
    if (c) return c;
  }
  return null;
}

function draw() {
  const p = state.project;
  if (!p) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  const list = activeClips(state.time);
  // 轨道数组靠前的在上层：从下往上画；同轨内按起点顺序画，后出现的压在上面
  // clip.z 可以单独把某段拎上来/压下去（谁压谁）：z 大的后画，z 相同保持原顺序
  const order = [];
  for (const track of state.project.tracks.slice().reverse()) {
    if (track.kind === 'audio') continue;
    const clips = track.clips
      .filter((c) => state.time >= c.start && state.time < c.start + c.duration)
      .sort((a, b) => a.start - b.start);
    for (const clip of clips) order.push({ track, clip });
  }
  order.sort((a, b) => (a.clip.z ?? 0) - (b.clip.z ?? 0));
  for (const { track, clip } of order) {
    if (clip.kind === 'text') drawText(clip, W, H, track);
    else if (clip.kind === 'sequence') drawSequence(clip, W, H, track);
    else drawVisual(clip, W, H, track);
  }

  // 手画蒙版时的轮廓与点
  if (state.maskDraw) {
    const pts = state.maskDraw.points;
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(124,108,255,.95)';
    ctx.fillStyle = 'rgba(124,108,255,.9)';
    if (pts.length) {
      ctx.beginPath();
      pts.forEach(([px, py], i) => {
        if (i === 0) ctx.moveTo(px * W, py * H);
        else ctx.lineTo(px * W, py * H);
      });
      if (pts.length >= 3) ctx.closePath();
      ctx.stroke();
      for (const [px, py] of pts) {
        ctx.beginPath();
        ctx.arc(px * W, py * H, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  if (!list.some(({ track }) => track.kind !== 'audio')) {
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    ctx.font = '22px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('把素材放到轨道上', W / 2, H / 2);
    ctx.textAlign = 'left';
  }
  ctx.globalAlpha = 1;
}

function applyTransform(clip, W, H) {
  const tr = keyframeAt(clip, state.time);
  const cx = W / 2 + (tr.x ?? 0) * W;
  const cy = H / 2 + (tr.y ?? 0) * H;
  ctx.translate(cx, cy);
  ctx.rotate(((clip.transform?.rotate ?? 0) * Math.PI) / 180);
  ctx.scale(tr.scale ?? 1, tr.scale ?? 1);
  ctx.translate(-W / 2, -H / 2);
}

const off = { canvas: null, ctx: null };
function ensureOff(W, H) {
  if (!off.canvas) {
    off.canvas = document.createElement('canvas');
    off.ctx = off.canvas.getContext('2d');
  }
  if (off.canvas.width !== W || off.canvas.height !== H) {
    off.canvas.width = W;
    off.canvas.height = H;
  }
  return off.ctx;
}

/** 取某个时刻的蒙版（有跟随点就插值中心） */
function maskAtTime(clip, mask, time) {
  if (!mask || !Array.isArray(mask.track) || mask.track.length < 2) return mask;
  const pts = mask.track;
  const rel = Math.max(0, Math.min(clip.duration, time - clip.start));
  let x = pts[0].x;
  let y = pts[0].y;
  if (rel <= pts[0].t) {
    x = pts[0].x; y = pts[0].y;
  } else if (rel >= pts[pts.length - 1].t) {
    x = pts[pts.length - 1].x; y = pts[pts.length - 1].y;
  } else {
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i]; const b = pts[i + 1];
      if (rel >= a.t && rel <= b.t) {
        const p = (rel - a.t) / ((b.t - a.t) || 1);
        x = a.x + (b.x - a.x) * p;
        y = a.y + (b.y - a.y) * p;
        break;
      }
    }
  }
  return { ...mask, x, y };
}

function maskPathOn(c, mask, W, H) {
  c.fillStyle = '#fff';
  if (mask.type === 'polygon' && Array.isArray(mask.points) && mask.points.length >= 3) {
    c.beginPath();
    mask.points.forEach(([px, py], i) => {
      if (i === 0) c.moveTo(px * W, py * H);
      else c.lineTo(px * W, py * H);
    });
    c.closePath();
    c.fill();
    return;
  }
  if (mask.type === 'circle') {
    const cx = mask.x * W;
    const cy = mask.y * H;
    const r = Math.max(2, (mask.w * W) / 2);
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fill();
  } else {
    const w = Math.max(2, mask.w * W);
    const h = Math.max(2, mask.h * H);
    c.fillRect(mask.x * W - w / 2, mask.y * H - h / 2, w, h);
  }
}

function colorFilter(clip) {
  const c = clip.color ?? {};
  const b = c.brightness ?? 1;
  const ct = c.contrast ?? 1;
  const s = c.saturation ?? 1;
  const blur = clip.blur ?? 0;
  const parts = [];
  if (b !== 1 || ct !== 1 || s !== 1) parts.push(`brightness(${b}) contrast(${ct}) saturate(${s})`);
  if (blur > 0) parts.push(`blur(${((blur * canvas.height) / 1080).toFixed(1)}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

/** 把视频/图片按变换画到指定 ctx（不含蒙版与整体 alpha） */
/** 音量关键帧插值（0–2） */
function volumeAt(clip, time) {
  const keys = clip.volumeKeys;
  if (!Array.isArray(keys) || !keys.length) return 1;
  const rel = clamp(time - clip.start, 0, clip.duration);
  if (rel <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (rel >= last.t) return last.v;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const a = keys[i];
    const b = keys[i + 1];
    if (rel >= a.t && rel <= b.t) {
      const p = (rel - a.t) / ((b.t - a.t) || 1);
      return a.v + (b.v - a.v) * p;
    }
  }
  return last.v;
}

/** 画中画的框（画布像素） */
function pipRect(clip, W, H) {
  const f = clip.frame;
  if (!f) return null;
  return {
    x: W * f.x,
    y: H * f.y,
    w: Math.max(2, W * f.width),
    h: Math.max(2, H * f.height),
    r: Math.max(0, Math.min(Math.min(W, H) * (f.radius ?? 0) / 100, Math.min(W, H) / 2)),
  };
}

/** 圆角矩形路径 */
function roundRectPath(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.lineTo(x + w - rr, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rr);
  c.lineTo(x + w, y + h - rr);
  c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  c.lineTo(x + rr, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rr);
  c.lineTo(x, y + rr);
  c.quadraticCurveTo(x, y, x + rr, y);
  c.closePath();
}

function paintClip(c, clip, el, W, H, forceCover = false) {
  const kf = keyframeAt(clip, state.time);
  c.save();
  const cx = W / 2 + (kf.x ?? 0) * W;
  const cy = H / 2 + (kf.y ?? 0) * H;
  c.translate(cx, cy);
  c.rotate((((clip.transform?.rotate ?? 0) + (kf.rotate ?? 0)) * Math.PI) / 180);
  c.scale(kf.scale ?? 1, kf.scale ?? 1);
  c.translate(-W / 2, -H / 2);

  if (clip.kind === 'image') {
    if (el.complete && el.naturalWidth) {
      const cover = forceCover || state.project?.fit === 'cover';
      const scale = cover
        ? Math.max(W / el.naturalWidth, H / el.naturalHeight)
        : Math.min(W / el.naturalWidth, H / el.naturalHeight);
      const w = el.naturalWidth * scale;
      const h = el.naturalHeight * scale;
      c.drawImage(el, (W - w) / 2, (H - h) / 2, w, h);
    }
    c.restore();
    return;
  }

  const local = clipLocalTime(clip, state.time);
  if (state.playing) {
    if (el.paused) el.play().catch(() => {});
    const rate = clip.speedRamp
      ? Math.max(0.25, Math.min(4, rampSpeedAt(clip, (state.time - clip.start) / Math.max(0.001, clip.duration))))
      : 1;
    el.playbackRate = clip.freeze ? 1 : Math.min(2, rate * playRate);
    if (Math.abs(el.currentTime - local) > 0.25) el.currentTime = local;
  } else {
    if (!el.paused) el.pause();
    if (Math.abs(el.currentTime - local) > 0.04) el.currentTime = local;
  }

  if (el.videoWidth) {
    const cover = forceCover || state.project?.fit === 'cover';
    const scale = cover
      ? Math.max(W / el.videoWidth, H / el.videoHeight)
      : Math.min(W / el.videoWidth, H / el.videoHeight);
    const w = el.videoWidth * scale;
    const h = el.videoHeight * scale;
    c.drawImage(el, (W - w) / 2, (H - h) / 2, w, h);
  } else {
    c.fillStyle = '#101018';
    c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(255,255,255,.28)';
    c.font = '18px "PingFang SC", "Microsoft YaHei", sans-serif';
    c.textAlign = 'center';
    c.fillText('素材加载中…', W / 2, H / 2);
    c.textAlign = 'left';
  }
  c.restore();
}

/** 抠像：把接近键色的像素变透明（在离屏画布上做，逐像素） */
function applyChroma(c, W, H, chroma) {
  const hex = (chroma.color ?? '#00ff00').replace('#', '');
  const kr = parseInt(hex.slice(0, 2), 16);
  const kg = parseInt(hex.slice(2, 4), 16);
  const kb = parseInt(hex.slice(4, 6), 16);
  const sim = (chroma.similarity ?? 0.28) * 441;   // 归一化到 RGB 距离
  const blend = Math.max(0.001, (chroma.blend ?? 0.12) * 441);

  const img = c.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const dr = d[i] - kr;
    const dg = d[i + 1] - kg;
    const db = d[i + 2] - kb;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    if (dist < sim) d[i + 3] = 0;
    else if (dist < sim + blend) d[i + 3] = Math.round(d[i + 3] * ((dist - sim) / blend));
  }
  c.putImageData(img, 0, 0);
}

/** 转场状态：这段正在以哪种方式进场（p: 0→1），以及它是否正被下一段推走 */
function transitionState(track, clip, t) {
  const tr = clip.transitionIn;
  if (!tr) return null;
  const d = tr.duration ?? 0.5;
  if (t < clip.start || t >= clip.start + d) return null;
  return { type: tr.type ?? 'dissolve', p: clamp((t - clip.start) / d, 0, 1) };
}

/** 下一段有转场时，这一段需要配合（推、让） */
function exitState(track, clip, t) {
  const i = track.clips.indexOf(clip);
  const next = track.clips[i + 1];
  const tr = next?.transitionIn;
  if (!tr) return null;
  const d = tr.duration ?? 0.5;
  if (t < next.start || t >= next.start + d) return null;
  return { type: tr.type ?? 'dissolve', p: clamp((t - next.start) / d, 0, 1) };
}

/** LUT：按需从服务端取 .cube 解析结果，缓存起来 */
const LUT_CACHE = new Map();
function getLut(path) {
  if (!path) return null;
  const hit = LUT_CACHE.get(path);
  if (hit) return hit.ok ? hit.lut : null;
  LUT_CACHE.set(path, { ok: false, loading: true });
  fetch('/api/lut/json?path=' + encodeURIComponent(path))
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('读取失败'))))
    .then((d) => {
      LUT_CACHE.set(path, { ok: true, lut: { size: d.size, domain: d.domain, data: Float32Array.from(d.data) } });
      draw();
    })
    .catch(() => LUT_CACHE.set(path, { ok: false }));
  return null;
}

/** 三线性采样（写进 out，避免每像素分配） */
function sampleLutFast(lut, r, g, b, out) {
  const n = lut.size;
  const [dmin, dmax] = lut.domain;
  const span = (dmax - dmin) || 1;
  const d = lut.data;
  const nm1 = n - 1;
  let x = (r - dmin) / span; x = (x < 0 ? 0 : x > 1 ? 1 : x) * nm1;
  let y = (g - dmin) / span; y = (y < 0 ? 0 : y > 1 ? 1 : y) * nm1;
  let z = (b - dmin) / span; z = (z < 0 ? 0 : z > 1 ? 1 : z) * nm1;
  const x0 = x | 0; const y0 = y | 0; const z0 = z | 0;
  const x1 = x0 < nm1 ? x0 + 1 : nm1;
  const y1 = y0 < nm1 ? y0 + 1 : nm1;
  const z1 = z0 < nm1 ? z0 + 1 : nm1;
  const fx = x - x0; const fy = y - y0; const fz = z - z0;
  const strideY = n * 3;
  const strideZ = n * n * 3;
  const i000 = (z0 * n + y0) * strideY / 3 * 3 + x0 * 3;
  const i100 = i000 + (x1 - x0) * 3;
  const i010 = i000 + (y1 - y0) * strideY;
  const i110 = i010 + (x1 - x0) * 3;
  const i001 = i000 + (z1 - z0) * strideZ;
  const i101 = i001 + (x1 - x0) * 3;
  const i011 = i001 + (y1 - y0) * strideY;
  const i111 = i011 + (x1 - x0) * 3;
  for (let c = 0; c < 3; c += 1) {
    const a000 = d[i000 + c]; const a100 = d[i100 + c];
    const a010 = d[i010 + c]; const a110 = d[i110 + c];
    const a001 = d[i001 + c]; const a101 = d[i101 + c];
    const a011 = d[i011 + c]; const a111 = d[i111 + c];
    const x00 = a000 + (a100 - a000) * fx;
    const x10 = a010 + (a110 - a010) * fx;
    const x01 = a001 + (a101 - a001) * fx;
    const x11 = a011 + (a111 - a011) * fx;
    const y0v = x00 + (x10 - x00) * fy;
    const y1v = x01 + (x11 - x01) * fy;
    out[c] = y0v + (y1v - y0v) * fz;
  }
  return out;
}

/** 三线性采样 */
function sampleLut(lut, r, g, b) {
  const n = lut.size;
  const [dmin, dmax] = lut.domain;
  const span = (dmax - dmin) || 1;
  const cl = (v) => Math.max(0, Math.min(1, (v - dmin) / span));
  const x = cl(r) * (n - 1); const y = cl(g) * (n - 1); const z = cl(b) * (n - 1);
  const x0 = Math.floor(x); const y0 = Math.floor(y); const z0 = Math.floor(z);
  const x1 = Math.min(n - 1, x0 + 1); const y1 = Math.min(n - 1, y0 + 1); const z1 = Math.min(n - 1, z0 + 1);
  const fx = x - x0; const fy = y - y0; const fz = z - z0;
  const d = lut.data;
  const at = (ix, iy, iz, c) => d[((iz * n + iy) * n + ix) * 3 + c];
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c += 1) {
    const x00 = at(x0, y0, z0, c) + (at(x1, y0, z0, c) - at(x0, y0, z0, c)) * fx;
    const x10 = at(x0, y1, z0, c) + (at(x1, y1, z0, c) - at(x0, y1, z0, c)) * fx;
    const x01 = at(x0, y0, z1, c) + (at(x1, y0, z1, c) - at(x0, y0, z1, c)) * fx;
    const x11 = at(x0, y1, z1, c) + (at(x1, y1, z1, c) - at(x0, y1, z1, c)) * fx;
    out[c] = (x00 + (x10 - x00) * fy) * (1 - fz) + (x01 + (x11 - x01) * fy) * fz;
  }
  return out;
}

/** 把 LUT 作用到一块画布上（先缩到 ≤640 宽） */
function applyLutImage(ctx, W, H, lut) {
  const scale = Math.min(1, 640 / W);
  const w = Math.max(1, Math.round(W * scale));
  const h = Math.max(1, Math.round(H * scale));
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const tc = tmp.getContext('2d');
  tc.drawImage(ctx.canvas, 0, 0, w, h);
  const img = tc.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = sampleLut(lut, d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
    d[i] = Math.max(0, Math.min(255, Math.round(r * 255)));
    d[i + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
    d[i + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
  }
  tc.putImageData(img, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(tmp, 0, 0, W, H);
  ctx.restore();
}

/** 曲线：控制点 → 0..255 查表 */
const curveCache = new WeakMap();
function curveTable(points) {
  if (Array.isArray(points)) {
    const hit = curveCache.get(points);
    if (hit) return hit;
    const made = buildCurveTable(points);
    curveCache.set(points, made);
    return made;
  }
  return buildCurveTable(points);
}

function buildCurveTable(points) {
  const table = new Uint8Array(256);
  if (!Array.isArray(points) || points.length < 2) {
    for (let i = 0; i < 256; i += 1) table[i] = i;
    return table;
  }
  const pts = points.slice().sort((a, b) => a.x - b.x);
  for (let i = 0; i < 256; i += 1) {
    const x = i / 255;
    let k = 0;
    while (k < pts.length - 2 && x > pts[k + 1].x) k += 1;
    const a = pts[k];
    const b = pts[k + 1];
    const t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x);
    const y = a.y + (b.y - a.y) * clamp(t, 0, 1);
    table[i] = Math.round(clamp(y, 0, 1) * 255);
  }
  return table;
}

/**
 * 一趟走完曲线 / 抠像 / LUT：只取一次 ImageData
 * 有 LUT 时先缩到 ≤640 宽处理再放大（预览够看，省 4 倍像素）
 */
/** LUT 量化缓存（5bit/通道），按 LUT 对象缓存 */
const lutCaches = new WeakMap();
function lutCacheFor(lut) {
  let entry = lutCaches.get(lut);
  if (entry) return entry;
  const grid = new Float32Array(32768 * 3);
  const out = new Float32Array(3);
  for (let r = 0; r < 32; r += 1) {
    for (let g = 0; g < 32; g += 1) {
      for (let b = 0; b < 32; b += 1) {
        sampleLutFast(lut, r / 31, g / 31, b / 31, out);
        const i = ((r << 10) | (g << 5) | b) * 3;
        grid[i] = out[0]; grid[i + 1] = out[1]; grid[i + 2] = out[2];
      }
    }
  }
  entry = { grid };
  lutCaches.set(lut, entry);
  return entry;
}

function applyPixelPass(c, W, H, { curves, chroma, lut } = {}) {
  const hasCurves = Boolean(curves && (curves.master || curves.r || curves.g || curves.b));
  if (!hasCurves && !chroma?.on && !lut) return;

  const grid3 = lut ? lutCacheFor(lut).grid : null;
  // 没有 LUT 就原地处理；有 LUT 先缩到 ≤640 宽再放大（省 4 倍像素）
  let tc = c;
  let w = W;
  let h = H;
  if (lut) {
    const scale = Math.min(1, 640 / W);
    w = Math.max(1, Math.round(W * scale));
    h = Math.max(1, Math.round(H * scale));
    tc = document.createElement('canvas');
    tc.width = w; tc.height = h;
    tc = tc.getContext('2d', { willReadFrequently: true });
    tc.drawImage(c.canvas, 0, 0, w, h);
  }
  const img = tc.getImageData(0, 0, w, h);
  const d = img.data;

  const master = hasCurves && curves.master ? curveTable(curves.master) : null;
  const tr = hasCurves && curves.r ? curveTable(curves.r) : null;
  const tg = hasCurves && curves.g ? curveTable(curves.g) : null;
  const tb = hasCurves && curves.b ? curveTable(curves.b) : null;

  let kr = 0; let kg = 0; let kb = 0; let sim = 0; let blend = 0;
  if (chroma?.on) {
    const hex = (chroma.color ?? '#00ff00').replace('#', '');
    kr = parseInt(hex.slice(0, 2), 16);
    kg = parseInt(hex.slice(2, 4), 16);
    kb = parseInt(hex.slice(4, 6), 16);
    sim = (chroma.similarity ?? 0.28) * 441;
    blend = Math.max(0.001, (chroma.blend ?? 0.12) * 441);
  }
  const out3 = new Float32Array(3);

  for (let i = 0; i < d.length; i += 4) {
    if (chroma?.on && d[i + 3]) {
      const dr = d[i] - kr;
      const dg = d[i + 1] - kg;
      const db = d[i + 2] - kb;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist < sim) d[i + 3] = 0;
      else if (dist < sim + blend) d[i + 3] = Math.round(d[i + 3] * ((dist - sim) / blend));
    }
    if (!d[i + 3]) continue;
    if (master) { d[i] = master[d[i]]; d[i + 1] = master[d[i + 1]]; d[i + 2] = master[d[i + 2]]; }
    if (tr) d[i] = tr[d[i]];
    if (tg) d[i + 1] = tg[d[i + 1]];
    if (tb) d[i + 2] = tb[d[i + 2]];
    if (grid3) {
      const idx = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
      const j = idx * 3;
      d[i] = grid3[j] * 255; d[i + 1] = grid3[j + 1] * 255; d[i + 2] = grid3[j + 2] * 255;
    }
  }

  if (tc === c) {
    c.putImageData(img, 0, 0);
    return;
  }
  tc.putImageData(img, 0, 0);
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, W, H);
  c.drawImage(tc.canvas, 0, 0, W, H);
  c.restore();
}

/** 把曲线作用到离屏画布上（逐像素） */
function applyCurves(c, W, H, curves) {
  const master = curves.master ? curveTable(curves.master) : null;
  const tr = curves.r ? curveTable(curves.r) : null;
  const tg = curves.g ? curveTable(curves.g) : null;
  const tb = curves.b ? curveTable(curves.b) : null;
  const img = c.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];
    if (master) { r = master[r]; g = master[g]; b = master[b]; }
    if (tr) r = tr[r];
    if (tg) g = tg[g];
    if (tb) b = tb[b];
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
  c.putImageData(img, 0, 0);
}

/** 嵌套序列：把子时间线按当前时间画进来 */
function drawSequence(clip, W, H, track) {
  const seq = state.project.sequences?.find((s) => s.id === clip.sequenceId);
  if (!seq) return;
  const local = state.time - clip.start + (clip.in ?? 0);
  if (local < 0 || local > (clip.in ?? 0) + clip.duration) return;

  const kf = keyframeAt(clip, state.time);
  const mods = transitionMods(track, clip, state.time, W);
  ctx.save();
  const cx = W / 2 + (kf.x ?? 0) * W + mods.dx;
  const cy = H / 2 + (kf.y ?? 0) * H;
  ctx.translate(cx, cy);
  ctx.rotate(((clip.transform?.rotate ?? 0) * Math.PI) / 180);
  const s = (kf.scale ?? 1) * mods.scale;
  ctx.scale(s, s);
  ctx.translate(-W / 2, -H / 2);
  ctx.globalAlpha = clamp((kf.opacity ?? 1) * fadeAlpha(clip, state.time) * mods.alpha, 0, 1);

  const prev = state.time;
  state.time = local;
  for (const st of seq.tracks.slice().reverse()) {
    if (st.kind === 'audio') continue;
    const kids = st.clips
      .filter((c) => local >= c.start && local < c.start + c.duration)
      .sort((a, b) => a.start - b.start);
    for (const child of kids) {
      if (child.kind === 'text') drawText(child, W, H, st);
      else if (child.kind === 'sequence') drawSequence(child, W, H, st);
      else drawVisual(child, W, H, st);
    }
  }
  state.time = prev;
  ctx.restore();
}

/** 像素化 / 暗角 / 颗粒（预览） */
function applyPixelate(c, W, H, block) {
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(W / block));
  small.height = Math.max(1, Math.round(H / block));
  const sc = small.getContext('2d');
  sc.drawImage(c.canvas, 0, 0, small.width, small.height);
  c.imageSmoothingEnabled = false;
  c.drawImage(small, 0, 0, W, H);
  c.imageSmoothingEnabled = true;
}

function applyVignette(c, W, H, amount) {
  const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${(0.85 * amount).toFixed(3)})`);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
}

function applyGrain(c, W, H, amount) {
  const n = Math.round(1400 * amount);
  c.save();
  for (let i = 0; i < n; i += 1) {
    const x = Math.random() * W;
    const y = Math.random() * H;
    const a = 0.04 + Math.random() * 0.12 * amount;
    c.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    c.fillRect(x, y, 1.4, 1.4);
  }
  c.restore();
}

/** 色调滤镜（预览用 canvas 滤镜 + 一层色偏近似） */
const TONE_FILTERS = {
  mono: { filter: 'grayscale(1)', tint: null },
  sepia: { filter: 'sepia(0.85)', tint: null },
  cool: { filter: 'saturate(1.05)', tint: 'rgba(40,110,255,0.10)' },
  warm: { filter: 'saturate(1.05)', tint: 'rgba(255,150,40,0.10)' },
};

function applyTone(c, W, H, tone) {
  const t = TONE_FILTERS[tone];
  if (!t) return;
  if (t.tint) {
    c.save();
    c.globalCompositeOperation = 'overlay';
    c.fillStyle = t.tint;
    c.fillRect(0, 0, W, H);
    c.restore();
  }
}

/** 色调对应的 canvas filter 片段 */
function toneFilterCss(tone) {
  return TONE_FILTERS[tone]?.filter ?? '';
}

function drawVisual(clip, W, H, track) {
  const el = mediaEl(clip.proxy || clip.src, clip.kind);
  const kf = keyframeAt(clip, state.time);
  const mods = transitionMods(track, clip, state.time, W);
  const kenBurnsScale = (() => {
    if (!clip.kenBurns || clip.kind !== 'image') return 1;
    const p = clamp((state.time - clip.start) / Math.max(0.001, clip.duration), 0, 1);
    return clip.kenBurns.from + (clip.kenBurns.to - clip.kenBurns.from) * p;
  })();
  mods.scale *= kenBurnsScale;

  // 摇移：整段里平移一点
  if (clip.kenBurns && clip.kind === 'image') {
    const p = clamp((state.time - clip.start) / Math.max(0.001, clip.duration), 0, 1);
    mods.dx += (clip.kenBurns.panX ?? 0) * W * p;
    mods.dy += (clip.kenBurns.panY ?? 0) * H * p;
  }
  const alpha = clamp((kf.opacity ?? 1) * fadeAlpha(clip, state.time) * mods.alpha, 0, 1);
  const tone = clip.effects?.tone;
  const baseFilter = colorFilter(clip);
  const blurPx = Math.max(0, kf.blur ?? 0);
  const filter = [baseFilter !== 'none' ? baseFilter : '', toneFilterCss(tone), blurPx > 0.2 ? `blur(${blurPx.toFixed(1)}px)` : ''].filter(Boolean).join(' ') || 'none';
  if (el && (clip.kind === 'audio' || clip.kind === 'video')) {
    const anySolo = (state.project?.tracks ?? []).some((x) => x.solo);
    el.muted = Boolean(track?.muted) || (anySolo && !track?.solo);
    el.volume = Math.min(1, Math.max(0, volumeAt(clip, state.time) * (clip.volume ?? 1)));
  }
  const lut = clip.grade?.lut ? getLut(clip.grade.lut) : null;
  const hasMask = Boolean(lut) || (clip.mask && clip.mask.type !== 'none')
    || Boolean(clip.chroma?.on)
    || Boolean(clip.grade?.curves)
    || (clip.effects?.pixelate ?? 1) > 1;

  if (!hasMask) {
    ctx.save();
    if (mods.wipe < 1) {
      ctx.beginPath();
      ctx.rect(0, 0, W * mods.wipe, H);
      ctx.clip();
    }
    if (mods.iris < 1) {
      // 圆形张开：半径从 0 到对角一半
      const maxR = Math.hypot(W / 2, H / 2);
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, maxR * mods.iris, 0, Math.PI * 2);
      ctx.clip();
    }
    ctx.globalAlpha = alpha;
    if (filter !== 'none') ctx.filter = filter;
    ctx.translate(mods.dx, mods.dy);
    const box = pipRect(clip, W, H);
    if (box) {
      ctx.save();
      roundRectPath(ctx, box.x, box.y, box.w, box.h, box.r);
      ctx.clip();
      ctx.translate(box.x, box.y);
      // 裁切：只取源画面的一块铺满小窗（crop 是源画面的比例）
      const crop = clip.frame?.crop;
      if (crop && (crop.x > 0.001 || crop.y > 0.001 || crop.w < 0.999 || crop.h < 0.999)) {
        ctx.scale(1 / Math.max(0.05, crop.w), 1 / Math.max(0.05, crop.h));
        ctx.translate(-crop.x * box.w, -crop.y * box.h);
      }
      paintClip(ctx, clip, el, box.w, box.h, true);
      ctx.restore();
    }
    if (mods.scale !== 1 && !box) {
      ctx.translate(W / 2, H / 2);
      ctx.scale(mods.scale, mods.scale);
      ctx.translate(-W / 2, -H / 2);
    }
    if (!box) paintClip(ctx, clip, el, W, H);
    ctx.restore();
    if (tone) applyTone(ctx, W, H, tone);
    const vigAmt = kf.vignette ?? clip.effects?.vignette ?? 0;
    if (vigAmt > 0) applyVignette(ctx, W, H, vigAmt);
    if (clip.effects?.grain) applyGrain(ctx, W, H, clip.effects.grain);
    if (mods.flash > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, mods.flash * 0.9);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    if (mods.dark > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, mods.dark);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    return;
  }

  // 有蒙版或抠像：先画到离屏
  const oc = ensureOff(W, H);
  oc.setTransform(1, 0, 0, 1, 0, 0);
  oc.clearRect(0, 0, W, H);
  oc.filter = filter;
  paintClip(oc, clip, el, W, H);
  oc.filter = 'none';

  if ((clip.effects?.pixelate ?? 1) > 1) applyPixelate(oc, W, H, clip.effects.pixelate);
  // 快速预览（拖动/擦洗时）跳过逐像素处理，松手再补
  if (!state.fastPreview) {
    applyPixelPass(oc, W, H, { curves: clip.grade?.curves, chroma: clip.chroma, lut });
  }

  if (clip.mask && clip.mask.type !== 'none') {
    oc.save();
    oc.globalCompositeOperation = 'destination-in';
    const featherPx = Math.round((clip.mask.feather ?? 0) * 60);
    if (featherPx > 0) oc.filter = `blur(${featherPx}px)`;
    maskPathOn(oc, maskAtTime(clip, clip.mask, state.time), W, H);
    oc.restore();
    oc.filter = 'none';
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  const offBox = pipRect(clip, W, H);
  if (offBox) {
    ctx.save();
    roundRectPath(ctx, offBox.x + mods.dx, offBox.y + mods.dy, offBox.w, offBox.h, offBox.r);
    ctx.clip();
    const oc = clip.frame?.crop;
    if (oc && (oc.x > 0.001 || oc.y > 0.001 || oc.w < 0.999 || oc.h < 0.999)) {
      const sw = off.canvas.width;
      const sh = off.canvas.height;
      ctx.drawImage(
        off.canvas,
        oc.x * sw, oc.y * sh, Math.max(1, oc.w * sw), Math.max(1, oc.h * sh),
        offBox.x + mods.dx, offBox.y + mods.dy, offBox.w, offBox.h,
      );
    } else {
      ctx.drawImage(off.canvas, offBox.x + mods.dx, offBox.y + mods.dy, offBox.w, offBox.h);
    }
    ctx.restore();
    ctx.restore();
    return;
  }
  if (mods.scale !== 1) {
    ctx.translate(W / 2 + mods.dx, H / 2);
    ctx.scale(mods.scale, mods.scale);
    ctx.translate(-W / 2, -H / 2);
    ctx.drawImage(off.canvas, 0, 0);
  } else {
    ctx.drawImage(off.canvas, mods.dx, 0);
  }
  if (tone) applyTone(ctx, W, H, tone);
  if (clip.effects?.vignette) applyVignette(ctx, W, H, clip.effects.vignette);
  if (clip.effects?.grain) applyGrain(ctx, W, H, clip.effects.grain);
  ctx.restore();
}

/** 字幕样式解析 */
const CAPTION_STYLES = {
  plain: { color: '#ffffff', outline: true, box: null },
  box: { color: '#ffffff', outline: false, box: 'rgba(0,0,0,.62)' },
  yellow: { color: '#ffe066', outline: true, box: null },
  blue: { color: '#ffffff', outline: false, box: 'rgba(30,107,255,.85)' },
};

function styleOf(clip) {
  const key = clip.style ?? state.project?.captionStyle ?? 'plain';
  return CAPTION_STYLES[key] ?? CAPTION_STYLES.plain;
}

/** 整句字幕 + 逐词高亮（预览用 canvas 逐词上色，和出片 ASS 同一套配色） */
function drawKaraoke(clip, W, H, size, cx, y, st) {
  const words = clip.words;
  const line = String(clip.text ?? '').trim();
  const joined = words.map((w) => w.text).join('');
  const noSpace = (s) => s.replace(/\s+/g, '');
  if (noSpace(joined) !== noSpace(line)) return false;

  const local = state.time - clip.start;
  const total = words.reduce((n, w) => n + ctx.measureText(w.text).width, 0);
  let x = cx - total / 2;
  const lineH = size * 1.3;
  // 底：整句先画一遍（统一底色/描边）
  const bg = st.box;
  if (bg) {
    ctx.fillStyle = bg;
    const padX = size * 0.28;
    const padY = size * 0.18;
    ctx.fillRect(cx - total / 2 - padX, y - size * 0.86 - padY, total + padX * 2, lineH + padY);
  }
  ctx.textAlign = 'left';
  for (const w of words) {
    const ww = ctx.measureText(w.text).width;
    const sung = local >= w.start;
    if (st.outline) {
      ctx.lineWidth = Math.max(2, size * 0.09);
      ctx.strokeStyle = 'rgba(0,0,0,.78)';
      ctx.strokeText(w.text, x, y);
    }
    ctx.fillStyle = sung ? '#ffd54a' : st.color;
    ctx.fillText(w.text, x, y);
    x += ww;
  }
  return true;
}

function drawText(clip, W, H, track) {
  const tr = clip.transform ?? {};
  const kf = keyframeAt(clip, state.time);
  const mods = transitionMods(track, clip, state.time, W);
  const size = (clip.size ?? 64) * (H / 1080) * (kf.scale ?? 1);
  ctx.save();
  ctx.globalAlpha = clamp((kf.opacity ?? 1) * fadeAlpha(clip, state.time) * mods.alpha, 0, 1);
  ctx.font = `600 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const y = (clip.y ?? 0.82) * H + (kf.y ?? 0) * H;
  const cx = (clip.x ?? 0.5) * W + (kf.x ?? 0) * W + mods.dx;
  const st = styleOf(clip);
  if (Array.isArray(clip.words) && clip.words.length >= 2) {
    const ok = drawKaraoke(clip, W, H, size, cx, y, st);
    if (ok) { ctx.restore(); return; }
  }
  const lines = wrapText(clip.text ?? '', W * 0.86);
  const lh = size * 1.3;
  const fillBox = (line, yy, fs) => {
    const w = ctx.measureText(line).width;
    const padX = fs * 0.28;
    const padY = fs * 0.18;
    ctx.fillStyle = st.box;
    ctx.fillRect(cx - w / 2 - padX, yy - fs * 0.82 - padY, w + padX * 2, fs * 1.15 + padY * 2);
  };
  lines.forEach((line, i) => {
    const yy = y + (i - (lines.length - 1)) * lh;
    if (st.box) fillBox(line, yy, size);
    if (st.outline) {
      ctx.lineWidth = Math.max(2, size * 0.09);
      ctx.strokeStyle = 'rgba(0,0,0,.72)';
      ctx.strokeText(line, cx, yy);
    }
    ctx.fillStyle = st.color;
    ctx.fillText(line, cx, yy);
  });

  // 译文：小一号，压在原文下面
  if (clip.text2) {
    const size2 = size * 0.74;
    ctx.font = `500 ${size2}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    const lines2 = wrapText(clip.text2, W * 0.86);
    const lh2 = size2 * 1.25;
    lines2.forEach((line, i) => {
      const yy = y + lines.length * lh * 0.5 + size2 + i * lh2;
      if (st.box) fillBox(line, yy, size2);
      if (st.outline) {
        ctx.lineWidth = Math.max(2, size2 * 0.09);
        ctx.strokeStyle = 'rgba(0,0,0,.72)';
        ctx.strokeText(line, cx, yy);
      }
      ctx.fillStyle = st.box ? st.color : 'rgba(255,255,255,.92)';
      ctx.fillText(line, cx, yy);
    });
  }
  ctx.restore();
}

function wrapText(text, maxWidth) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const ch of para) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        out.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    out.push(line);
  }
  return out;
}

// ── 传送带 ──────────────────────────────────────────
function renderTransport() {
  const snapBtn = $('#tlSnap');
  if (snapBtn) {
    snapBtn.classList.toggle('on', state.snap);
    snapBtn.textContent = state.snap ? `吸附 ${state.snapGrid ? state.snapGrid + 's' : ''}` : '吸附关';
  }
  $('#tlTime').textContent = fmt(state.time);
  const posTag = $('#tlPos');
  if (posTag) {
    const fps = state.project?.fps ?? 30;
    posTag.textContent = `${state.time.toFixed(1)} / ${(state.project?.duration ?? 0).toFixed(1)}s · f${Math.round(state.time * fps)}`;
  }
  const rateTag = $('#tlRate');
  if (rateTag) {
    // 播放时一直显示当前倍速（暂停且 1× 时隐藏）
    const active = state.playing || playRate !== 1;
    rateTag.hidden = !active;
    if (active) rateTag.textContent = playDir < 0 ? `倒放 ${playSpeed}×` : `${playRate * playSpeed}×`;
  }
  $('#tlDur').textContent = `/ ${fmt(state.project?.duration ?? 0)}`;
  const infoTag = $('#tlClipInfo');
  if (infoTag) {
    const sel = selectedClip();
    infoTag.hidden = !sel;
    if (sel) {
      const end = sel.clip.start + sel.clip.duration;
      infoTag.textContent = `${sel.clip.start.toFixed(2)}–${end.toFixed(2)}s · 时长 ${sel.clip.duration.toFixed(2)}s`;
      infoTag.title = '选中片段的起点 / 终点 / 时长';
    }
  }
  // 4) 已出片小标签
  const chip = $('#tlExportChip');
  if (chip) {
    const at = state.project?.lastExportAt;
    chip.hidden = !at;
    if (at) {
      const d = new Date(at);
      const pad = (x) => String(x).padStart(2, '0');
      chip.textContent = `已出片 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
      chip.title = `最近导出 ${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} · 点一下打开导出文件夹`;
    }
  }
  $('#tlPlay').classList.toggle('playing', state.playing);
  $('#tlZoomLabel').textContent = `${Math.round(state.zoom)} px/s`;
  const healthBtn = $('#tlHealth');
  if (healthBtn) {
    const count = healthIssues().length;
    healthBtn.textContent = count ? `体检 ${count}` : '体检 ✓';
    healthBtn.classList.toggle('warn', count > 0);
    healthBtn.title = count ? `发现问题 ${count} 项，点开看` : '工程健康';
  }
  $('#tlBlade').classList.toggle('on', state.blade);
  $('#tlUndo').disabled = !state.undo.length;
  $('#tlRedo').disabled = !state.redo.length;
}

function selectedClip() {
  if (!state.selected) return null;
  const track = state.project?.tracks.find((t) => t.id === state.selected.trackId);
  const clip = track?.clips.find((c) => c.id === state.selected.clipId);
  return track && clip ? { track, clip } : null;
}

let rafId = null;
let lastTick = 0;
let playRate = 1;   // 1 = 正常；长按播放键时 0.5 慢放
let playSpeed = 1;  // J/L 变速档：1× / 2× / 4×
let playDir = 1;    // 1 正放，-1 倒放
function loop(ts) {
  if (!state.playing) return;
  const dt = lastTick ? Math.min(0.25, (ts - lastTick) / 1000) : 0;
  lastTick = ts;
  let t = state.time + dt * playRate * playSpeed * playDir;
  if (playDir < 0) {
    if (t <= 0) { t = 0; transportKey('k'); }
  } else if (t >= state.project.duration) t = 0;
  setTime(t);
  // 播放头跑出视口就跟着滚，长片预览不用手动拖
  const scroller = $('#tlScroll');
  if (scroller) {
    const viewW = scroller.clientWidth;
    const headX = LABEL_W + t * state.zoom - scroller.scrollLeft;
    if (headX > viewW - 90) {
      scroller.scrollLeft = Math.max(0, t * state.zoom - viewW * 0.25);
      positionPlayhead();
    } else if (headX < LABEL_W + 70) {
      scroller.scrollLeft = Math.max(0, t * state.zoom - viewW * 0.25);
      positionPlayhead();
    }
  }
  rafId = requestAnimationFrame(loop);
}

/** J / K / L：倒放 / 暂停 / 正放（连按加倍速） */
function transportKey(kind) {
  if (kind === 'k') {
    if (state.playing) togglePlay();
    playSpeed = 1;
    playDir = 1;
    renderTransport();
    return;
  }
  const dir = kind === 'l' ? 1 : -1;
  if (state.playing && playDir === dir) {
    playSpeed = Math.min(4, playSpeed * 2);
    flash(`${dir < 0 ? '倒放' : '播放'} ${playSpeed}×`);
    renderTransport();
    return;
  }
  playDir = dir;
  playSpeed = 1;
  if (!state.playing) togglePlay();
  flash(dir < 0 ? '倒放 1×' : '播放 1×');
  renderTransport();
}

function togglePlay() {
  state.playing = !state.playing;
  lastTick = 0;
  if (state.playing) stopAudition();   // 整条时间线开播时，别和单段试听叠在一起
  if (state.playing) rafId = requestAnimationFrame(loop);
  else if (rafId) cancelAnimationFrame(rafId);
  renderTransport();
  draw();
  // 播放/暂停都要让预览的声音跟着走：暂停立刻停，播放从当前播放头起
  syncPreviewAudio(state.time, state.playing);
}

// ── 编辑操作 ────────────────────────────────────────
async function deleteSelected(ripple = false) {
  const sel = selectedClip();
  if (!sel) return;
  // 波纹删除会连带挪动后面的片段，先问一句
  if (ripple) {
    const after = (sel.track.clips ?? []).filter((c) => c !== sel.clip && c.start > sel.clip.start - 0.001).length;
    if (after > 0) {
      const ok = await window.askConfirm?.(
        `波纹删除「${sel.clip.label ?? sel.clip.kind}」（${sel.clip.duration.toFixed(2)}s）\n后面 ${after} 段会整体前移 ${sel.clip.duration.toFixed(2)}s`,
        { title: '确认波纹删除', okText: '删除并前移' },
      );
      if (ok === false) return;
    }
  }
  snapshot();
  const targets = [{ track: sel.track, clip: sel.clip }];
  if (sel.clip.groupId) {
    for (const t of state.project.tracks) {
      for (const c of t.clips) {
        if (c !== sel.clip && c.groupId === sel.clip.groupId) targets.push({ track: t, clip: c });
      }
    }
  }
  for (const id of state.extra) {
    if (id === sel.clip.id) continue;
    for (const t of state.project.tracks) {
      const c = t.clips.find((x) => x.id === id);
      if (c && !targets.some((x) => x.clip === c)) targets.push({ track: t, clip: c });
    }
  }
  for (const { track, clip } of targets) {
    const idx = track.clips.indexOf(clip);
    if (idx < 0) continue;
    track.clips.splice(idx, 1);
    if (ripple) {
      for (const c of track.clips) {
        if (c.start > clip.start - 0.001) c.start = Math.round((c.start - clip.duration) * 100) / 100;
      }
    }
  }
  state.selected = null;
  state.extra.clear();
  renderAll();
  save();
}

function splitClipAt(track, clip, t, opts = {}) {
  if (t <= clip.start + 0.05 || t >= clip.start + clip.duration - 0.05) return null;
  if (!opts.quiet) snapshot();
  const leftDur = t - clip.start;
  const right = {
    ...clip,
    id: uid(clip.kind),
    start: Math.round(t * 100) / 100,
    duration: Math.round((clip.duration - leftDur) * 100) / 100,
  };
  if (clip.kind !== 'text') right.in = Math.round((clipLocalTime(clip, t)) * 100) / 100;
  clip.duration = Math.round(leftDur * 100) / 100;
  track.clips.push(right);
  track.clips.sort((a, b) => a.start - b.start);
  state.selected = { trackId: track.id, clipId: right.id };
  if (!opts.quiet) {
    renderAll();
    save();
  }
  return right;
}

function splitAtPlayhead() {
  const sel = selectedClip();
  const target = sel ?? pickClipAtPlayhead();
  if (target) splitClipAt(target.track, target.clip, state.time);
}

function pickClipAtPlayhead(t = state.time) {
  const order = ['text', 'video', 'audio'];
  for (const kind of order) {
    for (const track of state.project.tracks.filter((x) => x.kind === kind)) {
      for (const clip of track.clips) {
        if (t >= clip.start && t < clip.start + clip.duration) return { track, clip };
      }
    }
  }
  return null;
}

/** 加转场：让本段与同轨前一段重叠，重叠区就是溶解区 */
function addTransition() {
  const sel = selectedClip();
  if (!sel) return;
  const { track, clip } = sel;
  const i = track.clips.indexOf(clip);
  const prev = i > 0 ? track.clips[i - 1] : null;
  const d = prev
    ? Math.min(0.6, prev.duration / 2, clip.duration / 3)
    : Math.min(0.5, clip.duration / 3);
  snapshot();
  if (!prev) {
    clip.fadeIn = Math.max(clip.fadeIn ?? 0, d);
  } else {
    clip.start = Math.round(Math.max(prev.start + 0.1, clip.start - d) * 100) / 100;
    clip.duration = Math.round((clip.duration + d) * 100) / 100;
    clip.transitionIn = { type: 'dissolve', duration: Math.round(d * 100) / 100 };
    track.clips.sort((a, b) => a.start - b.start);
  }
  renderAll();
  save();
}

function addMarker() {
  snapshot();
  const p = state.project;
  p.markers = p.markers ?? [];
  if (p.markers.some((m) => Math.abs(m.t - state.time) < 0.02)) return;
  p.markers.push({ id: uid('m'), t: Math.round(state.time * 100) / 100, label: fmt(state.time) });
  p.markers.sort((a, b) => a.t - b.t);
  renderRuler();
  renderMarkerList();
  save();
  flash(`加了标记 ${fmt(state.time)}`);
}

/** 把整片缩放到刚好铺满视口 */
function fitZoom() {
  const scroller = $('#tlScroll');
  const dur = state.project?.duration ?? 0;
  const w = (scroller?.clientWidth ?? 0) - LABEL_W - 24;
  if (!dur || w < 40) return;
  // 适配可以比常规最小缩放更小，不然长片永远铺不满
  state.zoom = clamp(w / dur, 1, MAX_ZOOM);
  renderAll();
  // 播放头放在视口中偏左一点的位置，方便往两边看
  scroller.scrollLeft = Math.max(0, state.time * state.zoom - (scroller.clientWidth - LABEL_W) * 0.35);
  positionPlayhead();
  flash(`适配窗口：${Math.round(state.zoom)} px/s`);
}

/** 时间线顶上的迷你刻度条：全片标记 + 当前视口范围 */
function renderMinimap() {
  const bar = $('#tlMinimap');
  if (!bar) return;
  const p = state.project;
  bar.innerHTML = '';
  if (!p) return;
  const dur = Math.max(0.001, p.duration);
  const contentW = Math.max(1, dur * state.zoom);
  const scroller = $('#tlScroll');
  const viewW = Math.max(0, (scroller?.clientWidth ?? 0) - LABEL_W);
  const scroll = scroller?.scrollLeft ?? 0;

  const win = document.createElement('i');
  win.className = 'tl-mini-view';
  win.style.left = `${Math.max(0, (scroll / contentW) * 100)}%`;
  win.style.width = `${Math.min(100, (viewW / contentW) * 100)}%`;
  bar.append(win);

  // 选中片段的位置
  const sel = selectedClip();
  if (sel) {
    const hi = document.createElement('i');
    hi.className = 'tl-mini-sel';
    hi.style.left = `${(sel.clip.start / dur) * 100}%`;
    hi.style.width = `${Math.max(0.35, (sel.clip.duration / dur) * 100)}%`;
    bar.append(hi);
  }

  // 片段密度：按视口宽度分桶，越密越亮
  const videoClips = p.tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips ?? []);
  if (videoClips.length) {
    const buckets = Math.max(40, Math.round(bar.clientWidth / 3));
    const hits = new Array(buckets).fill(0);
    for (const c of videoClips) {
      const a = Math.max(0, Math.min(buckets - 1, Math.floor((c.start / dur) * buckets)));
      const b = Math.max(0, Math.min(buckets - 1, Math.floor(((c.start + c.duration) / dur) * buckets)));
      for (let i = a; i <= b; i += 1) hits[i] += 1;
    }
    const dense = document.createElement('i');
    dense.className = 'tl-mini-dense';
    for (let i = 0; i < buckets; i += 1) {
      if (!hits[i]) continue;
      const seg = document.createElement('b');
      seg.style.left = `${(i / buckets) * 100}%`;
      seg.style.width = `${(100 / buckets) + 0.2}%`;
      seg.style.opacity = String(Math.min(0.55, 0.12 + hits[i] * 0.1));
      dense.append(seg);
    }
    bar.append(dense);
  }

  for (const m of p.markers ?? []) {
    const tick = document.createElement('i');
    tick.className = 'tl-mini-mark';
    tick.style.left = `${(m.t / dur) * 100}%`;
    tick.title = `${m.label || fmt(m.t)}`;
    bar.append(tick);
  }
  drawMiniAudio(bar, p, dur);

  bar.title = '整个工程的标记总览 · 点一下跳到那个位置';
}

const miniWaveCache = new Map();
let miniWaveSig = '';

/** 迷你条底部的音轨波形概览（粗粒度，走缓存不重复请求） */
async function drawMiniAudio(bar, p, dur) {
  const audio = p.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips ?? []);
  const sig = `${Math.round(dur)}|${audio.length}|${audio.map((c) => `${c.id}:${c.start.toFixed(1)}:${c.duration.toFixed(1)}`).join(',')}`;
  if (!audio.length) { bar.querySelector('.tl-mini-wave')?.remove(); miniWaveSig = ''; return; }
  let canvas = bar.querySelector('.tl-mini-wave');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'tl-mini-wave';
    bar.append(canvas);
  }
  const w = Math.max(80, Math.round(bar.clientWidth));
  const h = 8;
  if (canvas.width !== w) { canvas.width = w; canvas.height = h; }
  if (miniWaveSig === sig && canvas.dataset.painted === sig) return;
  miniWaveSig = sig;
  for (const c of audio) {
    const key = `${c.src}|${c.in ?? 0}|${c.duration}|48`;
    let peaks = miniWaveCache.get(key);
    if (!peaks) {
      try {
        const r = await api(`/api/media/waveform?path=${encodeURIComponent(c.src)}&buckets=48&start=${c.in ?? 0}&duration=${c.duration}`);
        if (!r.ok || !r.peaks) continue;
        peaks = r.peaks;
        miniWaveCache.set(key, peaks);
      } catch { continue; }
    }
    const ctx = canvas.getContext('2d');
    const x0 = (c.start / dur) * w;
    const x1 = ((c.start + c.duration) / dur) * w;
    const bw = Math.max(1, (x1 - x0) / peaks.length);
    const silent = c.muted || (c.volume ?? 1) <= 0.001;
    const ducked = !silent && Boolean(c.duck);
    const quiet = !silent && !ducked && (c.volume ?? 1) < 0.35;
    ctx.fillStyle = silent
      ? 'rgba(140, 140, 152, .38)'
      : ducked
        ? 'rgba(96, 176, 255, .42)'
        : quiet
          ? 'rgba(255, 150, 120, .45)'
          : 'rgba(62, 207, 142, .5)';
    peaks.forEach((v, i) => {
      const bh = Math.max(1, Math.abs(v) * (h - 1));
      ctx.fillRect(Math.round(x0 + i * bw), h - bh, Math.max(1, Math.floor(bw)), bh);
    });
  }
  canvas.dataset.painted = sig;
}

/** 跳到上一个 / 下一个标记 */
function jumpToMarker(dir, select = false) {
  const list = (state.project?.markers ?? []).slice().sort((a, b) => a.t - b.t);
  if (!list.length) { flash('还没有标记（按 M 加一个）'); return; }
  const t = state.time;
  const target = dir < 0
    ? [...list].reverse().find((m) => m.t < t - 0.01)
    : list.find((m) => m.t > t + 0.01);
  if (!target) { flash(dir < 0 ? '前面没有标记了' : '后面没有标记了'); return; }
  setTime(target.t);
  const scroller = $('#tlScroll');
  if (scroller) {
    const x = LABEL_W + target.t * state.zoom - scroller.scrollLeft;
    if (x > scroller.clientWidth - 60 || x < LABEL_W + 20) {
      scroller.scrollLeft = Math.max(0, target.t * state.zoom - scroller.clientWidth * 0.4);
      positionPlayhead();
    }
  }
  if (select) {
    const hit = pickClipAtPlayhead(target.t);
    if (hit) {
      state.selected = { trackId: hit.track.id, clipId: hit.clip.id };
      state.extra.clear();
      renderAll();
      flash(`跳到标记 ${fmt(target.t)}，选中了「${hit.clip.label ?? hit.clip.kind}」`);
      return;
    }
    flash('那个位置没有片段');
    return;
  }
  flash(`跳到标记 ${fmt(target.t)}`);
}

/** 属性面板顶部的标记列表：点时间跳过去，点 × 删掉 */
function renderMarkerList() {
  const box = $('#tlMarkerList');
  if (!box) return;
  const markers = state.project?.markers ?? [];
  // 没有标记也显示表头（带 + 按钮），否则永远没法从列表里加第一个
  box.hidden = !state.project;
  box.innerHTML = '';
  if (!state.project) return;
  const head = document.createElement('div');
  head.className = 'insp-sep mk-head';
  head.innerHTML = `<span>标记 ${markers.length}</span>`;
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'mk-add';
  add.textContent = '+';
  add.title = '在播放头加一个标记（M）';
  add.addEventListener('click', (e) => { e.stopPropagation(); addMarker(); });
  const jumpBtn = (label, title, dir) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mk-add mk-jump';
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      jumpToMarker(dir, e.shiftKey);   // Shift：跳过去并把那里的片段也选上
    });
    return b;
  };
  const sortBtn = document.createElement('button');
  sortBtn.type = 'button';
  sortBtn.className = 'mk-add mk-jump';
  sortBtn.textContent = '⇅';
  sortBtn.title = '按时间排序';
  sortBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    snapshot();
    state.project.markers = (state.project.markers ?? []).slice().sort((a, b) => a.t - b.t);
    renderAll();
    save();
    flash('标记已按时间排序');
  });
  head.append(jumpBtn('◀', '上一个标记（Shift：并选中那里的片段）', -1), jumpBtn('▶', '下一个标记（Shift：并选中那里的片段）', 1), sortBtn, add);
  box.append(head);
  for (const m of markers) {
    const rowEl = document.createElement('div');
    rowEl.className = 'mk-row';
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'mk-time';
    go.textContent = m.label || fmt(m.t);
    go.title = `跳到 ${fmt(m.t)}（双击改名）`;
    go.addEventListener('click', (e) => {
      e.stopPropagation();
      setTime(m.t);
      const scroller = $('#tlScroll');
      if (scroller) {
        const viewW = scroller.clientWidth;
        const x = LABEL_W + m.t * state.zoom - scroller.scrollLeft;
        if (x > viewW - 60 || x < LABEL_W + 20) {
          scroller.scrollLeft = Math.max(0, m.t * state.zoom - viewW * 0.4);
          positionPlayhead();
        }
      }
    });
    // 「已出片」标记额外给一个直接打开成片文件夹的按钮
    if (String(m.label ?? '').startsWith('已出片')) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'mk-del mk-open';
      open.textContent = '↗';
      open.title = m.jobId ? '在文件夹里定位这次成片' : '打开导出文件夹';
      open.addEventListener('click', (e) => {
        e.stopPropagation();
        const body = m.jobId ? { id: m.jobId } : { folder: true };
        api('/api/export/reveal', body)
          .then(() => flash(m.jobId ? '已在文件夹里定位成片' : '已打开导出文件夹'))
          .catch((err) => flash('打开失败：' + err.message));
      });
      rowEl.append(open);
    }
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mk-del';
    del.textContent = '×';
    del.title = '删除这个标记';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      snapshot();
      state.project.markers = (state.project.markers ?? []).filter((x) => x !== m);
      renderAll();
      save();
      flash('删掉一个标记');
    });
    go.addEventListener('dblclick', async (e) => {
      e.stopPropagation();
      const name = await window.askText?.('给这个标记起个名字', m.label || fmt(m.t), { title: '重命名标记' });
      if (name == null) return;
      snapshot();
      m.label = String(name).trim() || fmt(m.t);
      renderAll();
      save();
      flash('标记改名了');
    });
    rowEl.append(go, del);
    box.append(rowEl);
  }
}

function setZoom(z) {
  state.zoom = clamp(z, MIN_ZOOM, MAX_ZOOM);
  renderAll();
  positionPlayhead();
}

// ── 属性面板 ────────────────────────────────────────
// ── 关键帧曲线编辑器 ────────────────────────────────
const KEY_CHANNELS = {
  opacity: { label: '不透明度', min: 0, max: 1 },
  scale: { label: '缩放', min: 0.2, max: 3 },
  x: { label: '横移', min: -1, max: 1 },
  y: { label: '纵移', min: -1, max: 1 },
  rotate: { label: '旋转', min: -180, max: 180 },
  volume: { label: '音量', min: 0, max: 2, field: 'volumeKeys', prop: 'v' },
};
let keyChannel = 'opacity';

function keyCurveValue(key, ch) {
  const prop = ch === 'volume' ? 'v' : ch;
  const v = key?.[prop];
  if (typeof v === 'number') return v;
  return ch === 'scale' || ch === 'opacity' ? 1 : 0;
}

/** 关键帧曲线的可视化编辑：拖点改时间和数值，双击空白加点，右键点删点 */
function buildKeyCurve(clip) {
  const wrap = document.createElement('div');
  wrap.className = 'key-curve';

  const head = document.createElement('div');
  head.className = 'key-curve-head';
  const label = document.createElement('span');
  label.textContent = '曲线（拖圆点；Shift 拖框选）';
  const sel = document.createElement('select');
  for (const [id, cfg] of Object.entries(KEY_CHANNELS)) {
    if (id === 'volume' && clip.kind === 'text') continue;   // 字幕没有声音
    const o = document.createElement('option');
    o.value = id;
    o.textContent = cfg.label;
    sel.append(o);
  }
  if (keyChannel === 'volume' && clip.kind === 'text') keyChannel = 'opacity';
  sel.value = keyChannel;
  sel.addEventListener('change', () => {
    keyChannel = sel.value;
    renderInspector();
  });
  const delBtn = document.createElement('button');
  delBtn.className = 'ghost tiny';
  delBtn.hidden = true;
  delBtn.textContent = '删除选中';
  head.append(label, sel, delBtn);

  const cv = document.createElement('canvas');
  cv.className = 'key-canvas';
  cv.width = 472;
  cv.height = 232;
  cv.style.width = '236px';
  cv.style.height = '116px';
  wrap.append(head, cv);

  const W = 236;
  const H = 116;
  const PAD = 10;
  const picked = new Set();     // 框选中的点
  let boxRect = null;           // 正在拉的选框
  let dragHint = '';            // 拖动时画在右上角的位移提示
  const updateDelBtn = () => {
    delBtn.hidden = picked.size === 0;
    delBtn.textContent = `删除选中（${picked.size}）`;
  };
  delBtn.addEventListener('click', () => {
    if (!picked.size) return;
    snapshot();
    const arr = keysWrite();
    for (const k of [...picked]) {
      const i = arr.indexOf(k);
      if (i >= 0) arr.splice(i, 1);
    }
    if (keyChannel === 'volume' && !arr.length) delete clip.volumeKeys;
    const count = picked.size;
    picked.clear();
    renderAll();
    save();
    flash(`删了 ${count} 个点`);
  });
  // 音量通道的数据在 volumeKeys 里（v 字段），其余在 keys 里
  const keysRead = () => (keyChannel === 'volume' ? (clip.volumeKeys ?? []) : (clip.keys ?? []));
  const keysWrite = () => (keyChannel === 'volume'
    ? (Array.isArray(clip.volumeKeys) ? clip.volumeKeys : (clip.volumeKeys = []))
    : (Array.isArray(clip.keys) ? clip.keys : (clip.keys = [])));
  const propName = () => (keyChannel === 'volume' ? 'v' : keyChannel);
  const cfgOf = () => KEY_CHANNELS[keyChannel] ?? KEY_CHANNELS.opacity;
  const dur = () => Math.max(0.1, clip.duration);
  const xOf = (t) => PAD + (clamp(t, 0, dur()) / dur()) * (W - PAD * 2);
  const tOf = (x) => clamp((x - PAD) / (W - PAD * 2), 0, 1) * dur();
  const yOf = (v) => {
    const c = cfgOf();
    const p = clamp((v - c.min) / (c.max - c.min), 0, 1);
    return H - PAD - p * (H - PAD * 2);
  };
  const vOf = (y) => {
    const c = cfgOf();
    const p = clamp((H - PAD - y) / (H - PAD * 2), 0, 1);
    return c.min + p * (c.max - c.min);
  };
  const ptOf = (ev) => {
    const r = cv.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
  };

  const paint = () => {
    const g = cv.getContext('2d');
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#0d0d13';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.07)';
    g.lineWidth = 1;
    for (let i = 1; i < 4; i += 1) {
      const x = PAD + ((W - PAD * 2) * i) / 4;
      const y = PAD + ((H - PAD * 2) * i) / 4;
      g.beginPath(); g.moveTo(x, PAD); g.lineTo(x, H - PAD); g.stroke();
      g.beginPath(); g.moveTo(PAD, y); g.lineTo(W - PAD, y); g.stroke();
    }
    // 播放头
    const px = xOf(state.time - clip.start);
    g.strokeStyle = 'rgba(120,108,255,.8)';
    g.beginPath(); g.moveTo(px, PAD - 4); g.lineTo(px, H - PAD + 4); g.stroke();
    // 曲线 + 圆点
    const pts = [...keysRead()].sort((a, b) => a.t - b.t);
    if (pts.length) {
      g.strokeStyle = '#7cf0c0';
      g.lineWidth = 1.6;
      g.beginPath();
      pts.forEach((k, i) => {
        const x = xOf(k.t);
        const y = yOf(keyCurveValue(k, keyChannel));
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.stroke();
      for (const k of pts) {
        const x = xOf(k.t);
        const y = yOf(keyCurveValue(k, keyChannel));
        const on = picked.has(k);
        g.beginPath();
        g.arc(x, y, on ? 4.4 : 3.4, 0, Math.PI * 2);
        g.fillStyle = on ? 'rgba(255,209,102,.9)' : '#0d0d13';
        g.fill();
        g.strokeStyle = on ? '#ffd166' : '#7cf0c0';
        g.lineWidth = on ? 2 : 1.6;
        g.stroke();
      }
    } else {
      g.fillStyle = 'rgba(255,255,255,.35)';
      g.font = '10px system-ui, sans-serif';
      g.fillText(keyChannel === 'volume' ? '双击空白处加一个音量点' : '双击空白处加一个关键帧', PAD + 2, H / 2);
    }
    if (dragHint) {
      g.font = '10px system-ui, sans-serif';
      g.fillStyle = 'rgba(255,209,102,.95)';
      g.fillText(dragHint, W - PAD - 4 - g.measureText(dragHint).width, PAD + 10);
    }
    if (boxRect) {
      g.fillStyle = 'rgba(124,108,255,.16)';
      g.fillRect(boxRect.x, boxRect.y, boxRect.w, boxRect.h);
      g.strokeStyle = 'rgba(160,148,255,.9)';
      g.setLineDash([4, 3]);
      g.lineWidth = 1;
      g.strokeRect(boxRect.x, boxRect.y, boxRect.w, boxRect.h);
      g.setLineDash([]);
    }
    // 当前值
    const cur = keyChannel === 'volume'
      ? (keysRead().length ? volumeAt(clip, state.time) : (clip.volume ?? 1))
      : keyframeAt(clip, state.time)[keyChannel];
    g.fillStyle = 'rgba(255,255,255,.6)';
    g.font = '10px system-ui, sans-serif';
    g.fillText(`${cfgOf().label} ${Number(cur ?? 0).toFixed(2)}`, PAD + 2, H - 2);
  };
  paint();

  const nearKey = (x, y) => {
    let best = null;
    let bestD = 10;
    for (const k of keysRead()) {
      const d = Math.hypot(xOf(k.t) - x, yOf(keyCurveValue(k, keyChannel)) - y);
      if (d < bestD) { bestD = d; best = k; }
    }
    return best;
  };

  cv.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    const p = ptOf(ev);
    const hit = nearKey(p.x, p.y);
    if (!hit) {
      if (ev.shiftKey) {
        const remove = ev.altKey;   // Alt+Shift 拖框 = 反选（从选区里去掉）
        const x0 = p.x;
        const y0 = p.y;
        boxRect = { x: x0, y: y0, w: 0, h: 0 };
        const move = (e2) => {
          const q = ptOf(e2);
          boxRect = { x: Math.min(x0, q.x), y: Math.min(y0, q.y), w: Math.abs(q.x - x0), h: Math.abs(q.y - y0) };
          paint();
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          const r = boxRect;
          boxRect = null;
          if (!remove) picked.clear();
          if (r && (r.w > 4 || r.h > 4)) {
            for (const k of keysRead()) {
              const kx = xOf(k.t);
              const ky = yOf(keyCurveValue(k, keyChannel));
              if (kx < r.x || kx > r.x + r.w || ky < r.y || ky > r.y + r.h) continue;
              if (remove) picked.delete(k); else picked.add(k);
            }
            flash(picked.size
              ? `${remove ? '反选后' : '框选中'} ${picked.size} 个点，点「删除选中」删掉`
              : '没有选中的点');
          }
          updateDelBtn();
          paint();
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        paint();
        return;
      }
      setTime(clip.start + tOf(p.x));
      return;
    }
    snapshot();
    let moved = false;
    // 拖的是框选中的点 → 整组一起动（时间/数值同样平移）
    const group = picked.has(hit) && picked.size > 1 ? [...picked] : null;
    const origins = group ? group.map((k) => ({ k, t: k.t, v: keyCurveValue(k, keyChannel) })) : null;
    const startT = tOf(p.x);
    const startV = vOf(p.y);
    const move = (e2) => {
      const q = ptOf(e2);
      if (group) {
        const cfg = cfgOf();
        const dt = tOf(q.x) - startT;
        const dv = vOf(q.y) - startV;
        for (const o of origins) {
          o.k.t = Math.round(clamp(o.t + dt, 0, dur()) * 100) / 100;
          o.k[propName()] = Math.round(clamp(o.v + dv, cfg.min, cfg.max) * 1000) / 1000;
        }
        dragHint = `Δ ${dt >= 0 ? '+' : ''}${dt.toFixed(2)}s · ${dv >= 0 ? '+' : ''}${dv.toFixed(2)}（${group.length} 个点）`;
      } else {
        hit.t = Math.round(tOf(q.x) * 100) / 100;
        hit[propName()] = Math.round(vOf(q.y) * 1000) / 1000;
        dragHint = `${hit.t.toFixed(2)}s · ${Number(hit[propName()] ?? 0).toFixed(2)}`;
      }
      moved = true;
      keysWrite().sort((a, b) => a.t - b.t);
      paint();
      draw();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      dragHint = '';
      if (!moved) { state.undo.pop(); return; }
      renderAll();
      save();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  cv.addEventListener('dblclick', (ev) => {
    const p = ptOf(ev);
    if (nearKey(p.x, p.y)) return;
    snapshot();
    const t = Math.round(tOf(p.x) * 100) / 100;
    const arr = keysWrite();
    const value = Math.round(vOf(p.y) * 1000) / 1000;
    if (keyChannel === 'volume') {
      arr.push({ t, v: value });
    } else {
      const kf = keyframeAt(clip, clip.start + t);
      arr.push({ t, ...kf, [keyChannel]: value });
    }
    arr.sort((a, b) => a.t - b.t);
    renderAll();
    save();
    flash(keyChannel === 'volume' ? '加了一个音量点' : '加了一个关键帧');
  });

  cv.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    const p = ptOf(ev);
    const hit = nearKey(p.x, p.y);
    if (!hit) return;
    snapshot();
    const arr = keysWrite();
    arr.splice(arr.indexOf(hit), 1);
    if (keyChannel === 'volume' && !arr.length) delete clip.volumeKeys;
    renderAll();
    save();
    flash(keyChannel === 'volume' ? '删了一个音量点' : '删了一个关键帧');
  });

  return wrap;
}

function renderInspector() {
  const box = $('#tlInspBody');
  const sel = selectedClip();
  if (!sel) {
    box.innerHTML = '<p class="hint">选中一个片段。空格播放、S 切开、C 剃刀、M 标记。</p>';
    return;
  }
  const { clip } = sel;
  box.innerHTML = '';

  const row = (label, el) => {
    const d = document.createElement('label');
    d.className = 'insp-row';
    d.innerHTML = `<span>${label}</span>`;
    d.append(el);
    box.append(d);
  };

  /** 分组标题：这一列最后会被折成一块可点击收起的区域 */
  const inspTitle = (text) => {
    const d = document.createElement('div');
    d.className = 'insp-sep';
    d.textContent = text;
    box.append(d);
  };

  const num = (value, on, opts = {}) => {
    const i = document.createElement('input');
    i.type = 'number';
    i.value = value;
    if (opts.step) i.step = opts.step;
    if (opts.min !== undefined) i.min = opts.min;
    if (opts.max !== undefined) i.max = opts.max;
    i.addEventListener('change', () => {
      snapshot();
      on(Number(i.value));
      renderAll();
      save();
    });
    return i;
  };

  const check = (value, on, label) => {
    const w = document.createElement('label');
    w.className = 'insp-check';
    const i = document.createElement('input');
    i.type = 'checkbox';
    i.checked = Boolean(value);
    i.addEventListener('change', () => {
      snapshot();
      on(i.checked);
      renderAll();
      save();
    });
    w.append(i, document.createTextNode(' ' + label));
    return w;
  };

  if (clip.kind === 'text') {
    const ta = document.createElement('textarea');
    ta.value = clip.text ?? '';
    ta.rows = 3;
    ta.addEventListener('change', () => {
      snapshot();
      clip.text = ta.value;
      renderAll();
      save();
    });
    row('文字', ta);

    const ta2 = document.createElement('textarea');
    ta2.value = clip.text2 ?? '';
    ta2.rows = 2;
    ta2.placeholder = '译文（可选，显示在第二行）';
    ta2.addEventListener('change', () => {
      snapshot();
      clip.text2 = ta2.value;
      renderAll();
      save();
    });
    row('译文', ta2);

    inspTitle('字幕样式');
    const styleRow = document.createElement('select');
    for (const [v, label] of [['', '跟随工程'], ['plain', '白字黑边'], ['box', '黑底条'], ['yellow', '黄字'], ['blue', '蓝底']]) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = label;
      styleRow.append(o);
    }
    styleRow.value = clip.style ?? '';
    styleRow.addEventListener('change', () => {
      snapshot();
      if (styleRow.value) clip.style = styleRow.value;
      else delete clip.style;
      renderAll();
      save();
    });
    row('字幕样式', styleRow);

    const color = document.createElement('input');
    color.type = 'color';
    color.value = clip.color ?? '#ffffff';
    color.addEventListener('input', () => { clip.color = color.value; draw(); });
    color.addEventListener('change', () => { snapshot(); save(); });
    row('颜色', color);

    row('字号', num(clip.size ?? 64, (v) => { clip.size = v; }, { min: 16, max: 200 }));
    row('纵向位置', num(clip.y ?? 0.82, (v) => { clip.y = clamp(v, 0, 1); }, { min: 0, max: 1, step: 0.01 }));

    // 一键把这条字幕的字号/位置/样式/颜色刷到所有字幕
    const unifyRow = document.createElement('div');
    unifyRow.className = 'insp-row';
    unifyRow.innerHTML = '<span>统一全部字幕</span>';
    const unifyBtn = document.createElement('button');
    unifyBtn.type = 'button';
    unifyBtn.className = 'ghost tiny';
    unifyBtn.textContent = '照这条统一';
    unifyBtn.title = '把字号、位置、样式、颜色刷到所有字幕片段';
    unifyBtn.addEventListener('click', async () => {
      const all = state.project.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips ?? []);
      if (all.length < 2) { flash('只有一条字幕，不用统一'); return; }
      const ok = await window.askConfirm?.(`把这条字幕的字号 / 位置 / 样式 / 颜色套到全部 ${all.length} 条字幕？`, { title: '统一字幕样式', okText: '统一' });
      if (ok === false) return;
      snapshot();
      for (const c of all) {
        if (c === clip) continue;
        c.size = clip.size ?? 64;
        c.y = clip.y ?? 0.82;
        c.color = clip.color ?? '#ffffff';
        if (clip.style) c.style = clip.style;
        else delete c.style;
      }
      renderAll();
      save();
      flash(`已统一 ${all.length} 条字幕`);
    });
    unifyRow.append(unifyBtn);
    box.append(unifyRow);
  } else {
    row('源入点', num(clip.in ?? 0, (v) => { clip.in = Math.max(0, v); }, { min: 0, step: 0.1 }));
    row('变速', num(clip.speed ?? 1, (v) => { clip.speed = clamp(v, 0.1, 8); }, { min: 0.1, max: 8, step: 0.1 }));

  // 速度曲线（从 A 慢慢变到 B）
  {
    const ramp = clip.speedRamp;
    const toggle = document.createElement('button');
    toggle.className = 'ghost tiny';
    toggle.textContent = ramp ? '取消速度曲线' : '加速度曲线';
    toggle.addEventListener('click', () => {
      snapshot();
      if (ramp) delete clip.speedRamp;
      else clip.speedRamp = { from: 1, to: 2 };
      renderAll();
      save();
    });
    row('速度曲线', toggle);
    if (ramp) {
      const setRamp = (key, v) => { snapshot(); clip.speedRamp = { ...clip.speedRamp, [key]: clamp(v, 0.25, 4) }; renderAll(); save(); };
      row('起始倍速', num(ramp.from, (v) => setRamp('from', v), { min: 0.25, max: 4, step: 0.05 }));
      row('结束倍速', num(ramp.to, (v) => setRamp('to', v), { min: 0.25, max: 4, step: 0.05 }));
    }
  }
    const flags = document.createElement('div');
    flags.className = 'insp-flags';
    flags.append(
      check(clip.reversed, (v) => { clip.reversed = v; }, '倒放'),
      check(clip.freeze, (v) => { clip.freeze = v; }, '定格'),
      check(clip.muted, (v) => { clip.muted = v; }, '静音'),
      check(clip.duck, (v) => { clip.duck = v; }, '闪避'),
    );
    row('播放', flags);
    row('音量', num(clip.volume ?? 1, (v) => { clip.volume = clamp(v, 0, 2); }, { min: 0, max: 2, step: 0.05 }));

  // 音量关键帧：在播放头处插一个点
  if (clip.kind === 'audio' || clip.kind === 'video') {
    const vk = clip.volumeKeys ?? (clip.volumeKeys = []);
    const vkRow = document.createElement('div');
    vkRow.className = 'insp-row';
    vkRow.innerHTML = `<span>音量点 ${vk.length}</span>`;
    const addVk = document.createElement('button');
    addVk.className = 'ghost tiny';
    addVk.textContent = '在播放头加';
    addVk.addEventListener('click', () => {
      const local = Math.round(clamp(state.time - clip.start, 0, clip.duration) * 100) / 100;
      snapshot();
      const cur = clip.volume ?? 1;
      const key = clip.volumeKeys ?? (clip.volumeKeys = []);
      key.push({ t: local, v: Math.round(cur * 100) / 100 });
      key.sort((a, b) => a.t - b.t);
      renderAll();
      save();
    });
    vkRow.append(addVk);
    if (vk.length) {
      const clr = document.createElement('button');
      clr.className = 'ghost tiny';
      clr.textContent = '清空';
      clr.addEventListener('click', () => {
        snapshot();
        delete clip.volumeKeys;
        renderAll();
        save();
      });
      vkRow.append(clr);
    }
    box.append(vkRow);
    for (const [i, k] of vk.entries()) {
      const line = document.createElement('div');
      line.className = 'insp-key';
      line.innerHTML = `<span>${k.t.toFixed(2)}s · ×${k.v.toFixed(2)}</span>`;
      const del = document.createElement('button');
      del.className = 'ghost tiny';
      del.textContent = '×';
      del.addEventListener('click', () => {
        snapshot();
        clip.volumeKeys.splice(i, 1);
        if (!clip.volumeKeys.length) delete clip.volumeKeys;
        renderAll();
        save();
      });
      line.append(del);
      box.append(line);
    }
  }
    row('淡入', num(clip.fadeIn ?? 0, (v) => { clip.fadeIn = Math.max(0, v); }, { min: 0, step: 0.1 }));
    row('淡出', num(clip.fadeOut ?? 0, (v) => { clip.fadeOut = Math.max(0, v); }, { min: 0, step: 0.1 }));
  }

  inspTitle('位置与时长');
  row('起点', num(clip.start, (v) => { clip.start = Math.max(0, v); }, { min: 0, step: 0.1 }));
  row('时长', num(clip.duration, (v) => { clip.duration = Math.max(0.1, v); }, { min: 0.1, step: 0.1 }));

  // 画中画
  if (clip.kind !== 'text') {
    const f = clip.frame;
    const head = document.createElement('div');
    head.className = 'insp-sep';
    head.textContent = '画中画';
    box.append(head);
    const toggle = document.createElement('button');
    toggle.className = 'ghost tiny';
    toggle.textContent = f ? '取消画中画' : '做成画中画';
    toggle.addEventListener('click', () => {
      snapshot();
      if (f) delete clip.frame;
      else clip.frame = { width: 0.4, height: 0.36, x: 0.05, y: 0.06, radius: 0 };
      renderAll();
      save();
    });
    row('画中画', toggle);
    if (f) {
      const setF = (key, v) => { snapshot(); clip.frame = { ...clip.frame, [key]: v }; renderAll(); save(); };
      row('宽', num(f.width, (v) => setF('width', clamp(v, 0.05, 1)), { min: 0.05, max: 1, step: 0.01 }));
      row('高', num(f.height, (v) => setF('height', clamp(v, 0.05, 1)), { min: 0.05, max: 1, step: 0.01 }));
      row('位置 X', num(f.x, (v) => setF('x', clamp(v, -0.5, 1)), { min: -0.5, max: 1, step: 0.01 }));
      row('位置 Y', num(f.y, (v) => setF('y', clamp(v, -0.5, 1)), { min: -0.5, max: 1, step: 0.01 }));
      row('圆角', num(f.radius ?? 0, (v) => setF('radius', clamp(v, 0, 60)), { min: 0, max: 60, step: 1 }));

      // 裁切：只取源画面的一块（0–1 比例），切掉截图边缘/水印
      const crop = f.crop ?? { x: 0, y: 0, w: 1, h: 1 };
      const setCrop = (key, v) => {
        const next = { ...crop, [key]: clamp(v, 0, 1) };
        // 锁定比例：改宽时高按原来的宽高比跟着变（反之亦然）
        if (localStorage.getItem('aijian.cropLock') === '1' && (key === 'w' || key === 'h') && crop.w > 0.001 && crop.h > 0.001) {
          const ratio = crop.h / crop.w;
          if (key === 'w') next.h = clamp(next.w * ratio, 0.02, Math.max(0.02, 1 - next.y));
          else next.w = clamp(next.h / ratio, 0.02, Math.max(0.02, 1 - next.x));
        }
        next.w = clamp(next.w, 0.05, Math.max(0.05, 1 - next.x));
        next.h = clamp(next.h, 0.05, Math.max(0.05, 1 - next.y));
        snapshot();
        if (next.x < 0.001 && next.y < 0.001 && next.w > 0.999 && next.h > 0.999) delete f.crop;
        else f.crop = next;
        clip.frame = { ...f };
        renderAll();
        save();
      };
      row('裁切左', num(crop.x, (v) => setCrop('x', v), { min: 0, max: 0.95, step: 0.01 }));
      row('裁切上', num(crop.y, (v) => setCrop('y', v), { min: 0, max: 0.95, step: 0.01 }));
      {
        const lockBox = document.createElement('input');
        lockBox.type = 'checkbox';
        lockBox.checked = localStorage.getItem('aijian.cropLock') === '1';
        lockBox.addEventListener('change', () => {
          localStorage.setItem('aijian.cropLock', lockBox.checked ? '1' : '0');
          flash(lockBox.checked ? '裁切比例已锁定（改宽高互相跟着变）' : '裁切比例解锁');
        });
        const lockLabel = document.createElement('label');
        lockLabel.className = 'insp-inline';
        lockLabel.append(lockBox, document.createTextNode('锁定比例'));
        row('裁切', lockLabel);
      }
      row('裁切宽', num(crop.w, (v) => setCrop('w', v), { min: 0.05, max: 1, step: 0.01 }));
      row('裁切高', num(crop.h, (v) => setCrop('h', v), { min: 0.05, max: 1, step: 0.01 }));
      if (f.crop) {
        const reset = document.createElement('button');
        reset.className = 'ghost tiny';
        reset.textContent = '复位裁切';
        reset.addEventListener('click', () => {
          snapshot();
          delete f.crop;
          clip.frame = { ...f };
          renderAll();
          save();
        });
        row('裁切', reset);
      }
      row('层级 z', num(clip.z ?? 0, (v) => {
        snapshot();
        const z = Math.round(clamp(v, -50, 50));
        if (z === 0) delete clip.z; else clip.z = z;
        renderAll();
        save();
      }, { min: -50, max: 50, step: 1 }));
    }
  }

  inspTitle('动画');
  // 关键帧缓动
  if ((clip.keys?.length ?? 0) > 0) {
    const easSel = document.createElement('select');
    for (const [v, label] of [['linear', '线性'], ['smooth', '柔和']]) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = label;
      easSel.append(o);
    }
    easSel.value = clip.easing ?? 'linear';
    easSel.addEventListener('change', () => {
      snapshot();
      if (easSel.value === 'smooth') clip.easing = 'smooth'; else delete clip.easing;
      renderAll();
      save();
    });
    row('缓动', easSel);
  }

  // 图片推拉（Ken Burns）
  if (clip.kind === 'image') {
    const kb = clip.kenBurns ?? { from: 1, to: 1.12 };
    const setKb = (key, value) => {
      snapshot();
      const next = { from: kb.from ?? 1, to: kb.to ?? 1.12, [key]: value };
      if (Math.abs(next.to - next.from) < 0.005) { delete clip.kenBurns; } else { clip.kenBurns = next; }
      renderAll();
      save();
    };
    row('推拉起', num(kb.from ?? 1, (v) => setKb('from', clamp(v, 0.5, 3)), { min: 0.5, max: 3, step: 0.02 }));
    row('推拉止', num(kb.to ?? 1.12, (v) => setKb('to', clamp(v, 0.5, 3)), { min: 0.5, max: 3, step: 0.02 }));
  }

  inspTitle('转场');
  // 转场：与同轨前一段交叉
  if (clip.kind !== 'text') {
    const typeSel = document.createElement('select');
    for (const [v, label] of [['dissolve', '溶解'], ['zoom', '缩放'], ['push', '推拉→'], ['pushleft', '推拉←'], ['slideup', '上推'], ['pushdown', '下推'], ['wipe', '擦除'], ['iris', '光圈'], ['flash', '闪白'], ['dipblack', '闪黑']]) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = label;
      typeSel.append(o);
    }
    typeSel.value = clip.transitionIn?.type ?? 'dissolve';
    typeSel.addEventListener('change', () => {
      snapshot();
      clip.transitionIn = {
        type: typeSel.value,
        duration: clip.transitionIn?.duration ?? 0.5,
      };
      renderAll();
      save();
    });
    row('转场类型', typeSel);
    row('转场(入)', num(clip.transitionIn?.duration ?? 0, (v) => {
      clip.transitionIn = v > 0 ? { type: clip.transitionIn?.type ?? 'dissolve', duration: v } : undefined;
    }, { min: 0, max: 5, step: 0.1 }));

    // 滑移 / 滑动
    const btnRow = (title, pairs) => {
      const wrap = document.createElement('div');
      wrap.className = 'insp-row';
      wrap.innerHTML = `<span>${title}</span>`;
      const bar = document.createElement('div');
      bar.className = 'insp-flags';
      for (const [label, delta, fn] of pairs) {
        const b = document.createElement('button');
        b.className = 'ghost tiny';
        b.textContent = label;
        b.addEventListener('click', () => fn(delta));
        bar.append(b);
      }
      wrap.append(bar);
      box.append(wrap);
    };
    btnRow('滑移（只挪内容）', [['◀ −0.5s', -0.5, applySlip], ['+0.5s ▶', 0.5, applySlip]]);
    btnRow('滑动（左右让步）', [['◀ −0.5s', -0.5, applySlide], ['+0.5s ▶', 0.5, applySlide]]);
  }

  inspTitle('关键帧');
  // 关键帧
  const keyBox = document.createElement('div');
  keyBox.className = 'insp-keys';
  const keys = clip.keys ?? (clip.keys = []);
  keyBox.innerHTML = `<div class="insp-keys-head"><span>关键帧 ${keys.length}</span></div>`;
  const addKey = document.createElement('button');
  addKey.className = 'ghost tiny';
  addKey.textContent = keyChannel === 'volume' ? '在播放头加音量点' : '在播放头加关键帧';
  addKey.addEventListener('click', () => {
    snapshot();
    const t = Math.max(0, Math.round((state.time - clip.start) * 100) / 100);
    if (keyChannel === 'volume') {
      const cur = (Array.isArray(clip.volumeKeys) && clip.volumeKeys.length)
        ? volumeAt(clip, state.time)
        : (clip.volume ?? 1);
      const arr = Array.isArray(clip.volumeKeys) ? clip.volumeKeys : (clip.volumeKeys = []);
      arr.push({ t, v: Math.round(cur * 100) / 100 });
      arr.sort((a, b) => a.t - b.t);
    } else {
      const kf = keyframeAt(clip, state.time);
      keys.push({ t, ...kf });
      keys.sort((a, b) => a.t - b.t);
    }
    renderAll();
    save();
  });
  keyBox.querySelector('.insp-keys-head').append(addKey);
  keyBox.append(buildKeyCurve(clip));
  for (const [i, k] of keys.entries()) {
    const line = document.createElement('div');
    line.className = 'insp-key';
    line.innerHTML = `<span>${k.t.toFixed(2)}s · ×${(k.scale ?? 1).toFixed(2)} · 不透明 ${(k.opacity ?? 1).toFixed(2)}</span>`;
    const del = document.createElement('button');
    del.className = 'ghost tiny';
    del.textContent = '×';
    del.addEventListener('click', () => {
      snapshot();
      keys.splice(i, 1);
      renderAll();
      save();
    });
    line.append(del);
    keyBox.append(line);
  }
  // 音量点也列出来（和曲线里的音量通道是同一份数据）
  if (Array.isArray(clip.volumeKeys) && clip.volumeKeys.length) {
    const vh = document.createElement('div');
    vh.className = 'insp-keys-head';
    vh.innerHTML = `<span>音量点 ${clip.volumeKeys.length}</span>`;
    keyBox.append(vh);
    for (const k of [...clip.volumeKeys].sort((a, b) => a.t - b.t)) {
      const line = document.createElement('div');
      line.className = 'insp-key';
      line.innerHTML = `<span>${k.t.toFixed(2)}s · 音量 ×${(k.v ?? 1).toFixed(2)}</span>`;
      const del = document.createElement('button');
      del.className = 'ghost tiny';
      del.textContent = '×';
      del.addEventListener('click', () => {
        snapshot();
        clip.volumeKeys = clip.volumeKeys.filter((x) => x !== k);
        if (!clip.volumeKeys.length) delete clip.volumeKeys;
        renderAll();
        save();
      });
      line.append(del);
      keyBox.append(line);
    }
  }
  box.append(keyBox);

  inspTitle('变换');
  if (clip.kind !== 'text') {
    const tr = clip.transform ?? (clip.transform = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 });
    row('缩放', num(tr.scale ?? 1, (v) => { tr.scale = clamp(v, 0.05, 4); }, { min: 0.05, max: 4, step: 0.05 }));
    row('旋转', num(tr.rotate ?? 0, (v) => { tr.rotate = v; }, { step: 1 }));
    row('横移', num(tr.x ?? 0, (v) => { tr.x = clamp(v, -1, 1); }, { min: -1, max: 1, step: 0.01 }));
    row('纵移', num(tr.y ?? 0, (v) => { tr.y = clamp(v, -1, 1); }, { min: -1, max: 1, step: 0.01 }));
    row('不透明度', num(tr.opacity ?? 1, (v) => { tr.opacity = clamp(v, 0, 1); }, { min: 0, max: 1, step: 0.05 }));

    // 调色
    const col = clip.color ?? (clip.color = { brightness: 1, contrast: 1, saturation: 1 });
    const ctitle = document.createElement('div');
    ctitle.className = 'insp-sep';
    ctitle.textContent = '调色';
    box.append(ctitle);
    row('亮度', num(col.brightness ?? 1, (v) => { col.brightness = clamp(v, 0, 2); }, { min: 0, max: 2, step: 0.05 }));
    row('对比度', num(col.contrast ?? 1, (v) => { col.contrast = clamp(v, 0, 2); }, { min: 0, max: 2, step: 0.05 }));
    row('饱和度', num(col.saturation ?? 1, (v) => { col.saturation = clamp(v, 0, 3); }, { min: 0, max: 3, step: 0.05 }));
    row('模糊', num(clip.blur ?? 0, (v) => { clip.blur = clamp(v, 0, 60); }, { min: 0, max: 60, step: 1 }));

    // 蒙版
    const mtitle = document.createElement('div');
    mtitle.className = 'insp-sep';
    mtitle.textContent = '蒙版';
    box.append(mtitle);

    const sel = document.createElement('select');
    for (const [v, label] of [['none', '无'], ['circle', '圆形'], ['rect', '矩形'], ['polygon', '多边形（手画）']]) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = label;
      sel.append(o);
    }
    sel.value = clip.mask?.type ?? 'none';
    sel.addEventListener('change', () => {
      snapshot();
      if (sel.value === 'none') { clip.mask = undefined; cancelMaskDraw(); }
      else if (sel.value === 'polygon') { startMaskDraw(clip); return; }
      else clip.mask = { type: sel.value, x: 0.5, y: 0.5, w: 0.6, h: 0.6, feather: 0.2 };
      renderAll();
      save();
    });
    row('类型', sel);

    if (clip.mask?.type === 'polygon') {
      const redraw = document.createElement('button');
      redraw.className = 'ghost tiny';
      redraw.textContent = '重画多边形';
      redraw.addEventListener('click', () => startMaskDraw(clip));
      row('多边形', redraw);
      row('点数', String(clip.mask.points?.length ?? 0));
    }
    if (clip.mask && clip.mask.type !== 'polygon') {
      const m = clip.mask;
      // 位置跟踪：在播放头记一个中心点
      const trackRow = document.createElement('div');
      trackRow.className = 'insp-row';
      trackRow.innerHTML = `<span>跟随点 ${m.track?.length ?? 0}</span>`;
      const addTrack = document.createElement('button');
      addTrack.className = 'ghost tiny';
      addTrack.textContent = '记一个跟随点';
      addTrack.addEventListener('click', () => {
        const rel = Math.round(clamp(state.time - clip.start, 0, clip.duration) * 100) / 100;
        snapshot();
        const track = clip.mask.track ?? (clip.mask.track = []);
        track.push({ t: rel, x: clip.mask.x ?? 0.5, y: clip.mask.y ?? 0.5 });
        track.sort((a, b) => a.t - b.t);
        renderAll();
        save();
        flash(`记住 ${rel.toFixed(2)}s 的位置（共 ${track.length} 个）`);
      });
      trackRow.append(addTrack);
      if (m.track?.length) {
        const clr = document.createElement('button');
        clr.className = 'ghost tiny';
        clr.textContent = '清空';
        clr.addEventListener('click', () => {
          snapshot();
          delete clip.mask.track;
          renderAll();
          save();
        });
        trackRow.append(clr);
      }
      box.append(trackRow);
      row('中心 X', num(m.x, (v) => { m.x = v; }, { min: -0.5, max: 1.5, step: 0.01 }));
      row('中心 Y', num(m.y, (v) => { m.y = v; }, { min: -0.5, max: 1.5, step: 0.01 }));
      row('宽度', num(m.w, (v) => { m.w = clamp(v, 0.02, 2); }, { min: 0.02, max: 2, step: 0.01 }));
      if (m.type === 'rect') row('高度', num(m.h, (v) => { m.h = clamp(v, 0.02, 2); }, { min: 0.02, max: 2, step: 0.01 }));
      row('羽化', num(m.feather, (v) => { m.feather = clamp(v, 0, 1); }, { min: 0, max: 1, step: 0.05 }));
    }

    // 抠像
    const kTitle = document.createElement('div');
    kTitle.className = 'insp-sep';
    kTitle.textContent = '抠像';
    box.append(kTitle);

    row('开启', check(Boolean(clip.chroma?.on), (v) => {
      if (v) clip.chroma = clip.chroma ?? { on: true, color: '#00ff00', similarity: 0.28, blend: 0.12 };
      else clip.chroma = undefined;
    }, '把键色变透明'));

    if (clip.chroma?.on) {
      const cIn = document.createElement('input');
      cIn.type = 'color';
      cIn.value = clip.chroma.color ?? '#00ff00';
      cIn.addEventListener('input', () => { clip.chroma.color = cIn.value; draw(); });
      cIn.addEventListener('change', () => { snapshot(); save(); });
      row('键色', cIn);
      row('相似度', num(clip.chroma.similarity, (v) => { clip.chroma.similarity = clamp(v, 0.01, 0.9); }, { min: 0.01, max: 0.9, step: 0.01 }));
      row('边缘混合', num(clip.chroma.blend, (v) => { clip.chroma.blend = clamp(v, 0, 0.5); }, { min: 0, max: 0.5, step: 0.01 }));
    }

    // 曲线
    const cTitle = document.createElement('div');
    cTitle.className = 'insp-sep';
    cTitle.textContent = '曲线';
    box.append(cTitle);

    const grade = clip.grade ?? (clip.grade = {});
    const curves = grade.curves ?? (grade.curves = {});

    const tabs = document.createElement('div');
    tabs.className = 'curve-tabs';
    const cv = document.createElement('canvas');
    cv.width = 220;
    cv.height = 150;
    cv.className = 'curve-canvas';

    let channel = 'master';
    const ptsOf = () => (curves[channel] ?? (curves[channel] = [{ x: 0, y: 0 }, { x: 1, y: 1 }]));

    const paintCurve = () => {
      const g2 = cv.getContext('2d');
      const { width, height } = cv;
      g2.clearRect(0, 0, width, height);
      g2.fillStyle = '#0e0e13';
      g2.fillRect(0, 0, width, height);
      g2.strokeStyle = '#22222b';
      g2.lineWidth = 1;
      for (let i = 1; i < 4; i += 1) {
        g2.beginPath();
        g2.moveTo((width * i) / 4, 0);
        g2.lineTo((width * i) / 4, height);
        g2.moveTo(0, (height * i) / 4);
        g2.lineTo(width, (height * i) / 4);
        g2.stroke();
      }
      g2.strokeStyle = '#3a3a46';
      g2.beginPath();
      g2.moveTo(0, height);
      g2.lineTo(width, 0);
      g2.stroke();

      const pts = ptsOf();
      g2.strokeStyle = channel === 'master' ? '#7c6cff' : channel === 'r' ? '#ff6b6b' : channel === 'g' ? '#3ecf8e' : '#5aa9ff';
      g2.lineWidth = 2;
      g2.beginPath();
      for (let x = 0; x <= width; x += 1) {
        const nx = x / width;
        let k = 0;
        while (k < pts.length - 2 && nx > pts[k + 1].x) k += 1;
        const a = pts[k];
        const b = pts[k + 1];
        const t = b.x === a.x ? 0 : (nx - a.x) / (b.x - a.x);
        const ny = a.y + (b.y - a.y) * clamp(t, 0, 1);
        const py = height - clamp(ny, 0, 1) * height;
        if (x === 0) g2.moveTo(x, py); else g2.lineTo(x, py);
      }
      g2.stroke();

      g2.fillStyle = '#fff';
      for (const p of pts) {
        g2.beginPath();
        g2.arc(p.x * width, height - p.y * height, 3.5, 0, Math.PI * 2);
        g2.fill();
      }
    };

    for (const [key, label] of [['master', '综合'], ['r', 'R'], ['g', 'G'], ['b', 'B']]) {
      const b = document.createElement('button');
      b.className = `ghost tiny${key === channel ? ' on' : ''}`;
      b.textContent = label;
      b.addEventListener('click', () => {
        channel = key;
        for (const btn of tabs.querySelectorAll('button')) btn.classList.toggle('on', btn.textContent === label);
        paintCurve();
      });
      tabs.append(b);
    }

    let dragIndex = -1;
    const posFromEvent = (ev) => {
      const r = cv.getBoundingClientRect();
      return {
        x: clamp((ev.clientX - r.left) / r.width, 0, 1),
        y: clamp(1 - (ev.clientY - r.top) / r.height, 0, 1),
      };
    };
    cv.addEventListener('pointerdown', (ev) => {
      const p = posFromEvent(ev);
      const pts = ptsOf();
      let idx = -1;
      let best = 0.06;
      pts.forEach((q, i) => {
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < best) { best = d; idx = i; }
      });
      if (idx < 0 && pts.length < 8) {
        snapshot();
        pts.push({ x: p.x, y: p.y });
        pts.sort((a, b) => a.x - b.x);
        idx = pts.findIndex((q) => q.x === p.x && q.y === p.y);
      } else if (idx >= 0) {
        snapshot();
      }
      dragIndex = idx;
      cv.setPointerCapture(ev.pointerId);
      paintCurve();
      draw();
    });
    cv.addEventListener('pointermove', (ev) => {
      if (dragIndex < 0) return;
      const pts = ptsOf();
      const p = posFromEvent(ev);
      const left = dragIndex > 0 ? pts[dragIndex - 1].x + 0.01 : 0;
      const right = dragIndex < pts.length - 1 ? pts[dragIndex + 1].x - 0.01 : 1;
      const isEdge = dragIndex === 0 || dragIndex === pts.length - 1;
      pts[dragIndex] = { x: isEdge ? pts[dragIndex].x : clamp(p.x, left, right), y: p.y };
      paintCurve();
      draw();
    });
    const endDrag = () => {
      if (dragIndex < 0) return;
      dragIndex = -1;
      save();
    };
    cv.addEventListener('pointerup', endDrag);
    cv.addEventListener('pointercancel', endDrag);
    cv.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      const p = posFromEvent(ev);
      const pts = ptsOf();
      const idx = pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.06);
      if (idx > 0 && idx < pts.length - 1) {
        snapshot();
        pts.splice(idx, 1);
        paintCurve();
        draw();
        save();
      }
    });

    const resetBtn = document.createElement('button');
    resetBtn.className = 'ghost tiny';
    resetBtn.textContent = '复位';
    resetBtn.addEventListener('click', () => {
      snapshot();
      delete curves[channel];
      paintCurve();
      draw();
      save();
    });
    tabs.append(resetBtn);

    const curveWrap = document.createElement('div');
    curveWrap.className = 'curve-box';
    curveWrap.append(tabs, cv);
    box.append(curveWrap);
    paintCurve();

    const lutRow = document.createElement('div');
    lutRow.className = 'insp-row';
    lutRow.innerHTML = '<span>LUT（.cube，出片生效）</span>';
    const lutInput = document.createElement('input');
    lutInput.type = 'text';
    lutInput.placeholder = 'D:\\...\\look.cube';
    lutInput.value = grade.lut ?? '';
    const lutState = document.createElement('span');
    lutState.className = 'lut-check';
    if (grade.lut) lutState.textContent = '✓';
    lutInput.addEventListener('change', async () => {
      const v = lutInput.value.trim();
      snapshot();
      if (!v) {
        delete grade.lut;
        lutState.textContent = '';
        renderAll();
        save();
        return;
      }
      lutState.textContent = '校验中…';
      try {
        const r = await api('/api/lut/check?path=' + encodeURIComponent(v));
        if (!r.ok) {
          lutState.textContent = '✗ ' + r.error;
          lutState.classList.add('bad');
          return;
        }
        lutState.textContent = `✓ ${r.size} 级`;
        lutState.classList.remove('bad');
        grade.lut = v;
        LUT_CACHE.delete(v);
        renderAll();
        save();
      } catch (e) {
        lutState.textContent = '✗ ' + e.message;
        lutState.classList.add('bad');
      }
    });
    lutRow.append(lutInput, lutState);
    box.append(lutRow);

    // 滤镜特效
    const eTitle = document.createElement('div');
    eTitle.className = 'insp-sep';
    eTitle.textContent = '特效';
    box.append(eTitle);
    const eff = clip.effects ?? (clip.effects = { vignette: 0, grain: 0, pixelate: 1 });
    const setEff = () => {
      if (!eff.vignette && !eff.grain && eff.pixelate <= 1) clip.effects = undefined;
    };
    row('暗角', num(eff.vignette ?? 0, (v) => { eff.vignette = clamp(v, 0, 1); setEff(); }, { min: 0, max: 1, step: 0.05 }));
    row('颗粒', num(eff.grain ?? 0, (v) => { eff.grain = clamp(v, 0, 1); setEff(); }, { min: 0, max: 1, step: 0.05 }));
    row('像素化', num(eff.pixelate ?? 1, (v) => { eff.pixelate = clamp(Math.round(v), 1, 40); setEff(); }, { min: 1, max: 40, step: 1 }));

    const toneSel = document.createElement('select');
    for (const [v, label] of [['', '原色'], ['mono', '黑白'], ['sepia', '复古'], ['cool', '冷调'], ['warm', '暖调']]) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = label;
      toneSel.append(o);
    }
    toneSel.value = eff.tone ?? '';
    toneSel.addEventListener('change', () => {
      snapshot();
      if (toneSel.value) eff.tone = toneSel.value; else delete eff.tone;
      setEff();
      renderAll();
      save();
    });
    row('色调', toneSel);
  }

  // 属性面板：把这一长列按标题折成可点击收起的几块（展开状态记在本地，重绘不丢）
  collapseInspector(box, clip.kind === 'text' ? '字幕内容' : '速度与声音');
}

const INSP_OPEN_KEY = 'aijian.inspOpen';

function inspOpenState() {
  try { return JSON.parse(localStorage.getItem(INSP_OPEN_KEY) || '{}'); } catch { return {}; }
}

function inspRemember(title, open) {
  const m = inspOpenState();
  if (m[title] === open) return;   // 值没变就不写，避免拖动时每帧刷 localStorage
  m[title] = open;
  try { localStorage.setItem(INSP_OPEN_KEY, JSON.stringify(m)); } catch { /* 存不了就算了 */ }
}

/** 把属性面板里平铺的一列，按 .insp-sep 标题折成若干块可收起的 <details> */
function collapseInspector(box, firstTitle) {
  const kids = [...box.children];
  if (!kids.length) return;
  const openMap = inspOpenState();
  const buckets = [{ title: firstTitle, nodes: [] }];
  for (const el of kids) {
    if (el.classList.contains('insp-sep')) {
      buckets.push({ title: el.textContent.trim(), nodes: [] });
      continue;
    }
    buckets[buckets.length - 1].nodes.push(el);
  }
  const frag = document.createDocumentFragment();
  const made = [];
  for (const b of buckets) {
    if (!b.nodes.length) continue;
    const det = document.createElement('details');
    det.className = 'insp-sec';
    det.open = openMap[b.title] !== false;
    const sum = document.createElement('summary');
    sum.append(document.createTextNode(b.title));
    const count = document.createElement('i');
    count.textContent = String(b.nodes.length);
    sum.append(count);
    const body = document.createElement('div');
    body.className = 'insp-sec-body';
    body.append(...b.nodes);
    det.append(sum, body);
    frag.append(det);
    made.push({ det, title: b.title });
  }
  box.replaceChildren(frag);
  // 监听器要在挂进文档之后再绑：否则创建时设置 open 会触发一轮 toggle，
  // 每帧都往 localStorage 写一遍（拖动时是每秒几十次）
  for (const { det, title } of made) {
    det.addEventListener('toggle', () => inspRemember(title, det.open));
  }
}

/** 取源素材时长（滑移/滑动要用它算能借多少） */
async function srcDurationOf(clip) {
  if (!clip.src) return 0;
  if (clip.srcDuration) return clip.srcDuration;
  const cached = state.media.get(clip.src);
  if (cached?.info?.duration) {
    clip.srcDuration = cached.info.duration;
    return clip.srcDuration;
  }
  try {
    const info = await api(`/api/media/info?path=${encodeURIComponent(clip.src)}`);
    if (info.ok && info.duration) {
      clip.srcDuration = info.duration;
      state.media.set(clip.src, { info, el: state.media.get(clip.src)?.el ?? null });
      return clip.srcDuration;
    }
  } catch { /* 拿不到就当没有 */ }
  return 0;
}

async function applySlip(delta) {
  const sel = selectedClip();
  if (!sel) return;
  const { clip } = sel;
  const total = await srcDurationOf(clip);
  snapshot();
  const r = slip(clip, delta, total);
  if (!r.ok) {
    state.undo.pop();
    flash(r.reason ?? '滑移失败');
    return;
  }
  renderAll();
  save();
}

async function applySlide(delta) {
  const sel = selectedClip();
  if (!sel) return;
  const { track, clip } = sel;
  // 滑动会动到邻居，先把它们的源时长补齐
  const i = track.clips.indexOf(clip);
  for (const c of [track.clips[i - 1], track.clips[i + 1]]) {
    if (c) await srcDurationOf(c);
  }
  snapshot();
  const r = slide(track, clip, delta);
  if (!r.ok) {
    state.undo.pop();
    flash(r.reason ?? '滑动失败');
    return;
  }
  renderAll();
  save();
}

function flash(text) {
  const el = $('#tlTip');
  if (!el) return;
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => el.classList.remove('on'), 1800);
}

/** 打包：把与选中片段同时间窗口的所有片段收进一个嵌套序列 */
function packSequence() {
  const sel = selectedClip();
  if (!sel) return;
  const { track, clip } = sel;
  if (clip.kind === 'sequence') { flash('这已经是一个序列了'); return; }

  const start = clip.start;
  const end = clip.start + clip.duration;
  const seqId = uid('seq');
  const seq = {
    id: seqId,
    name: `序列 ${(state.project.sequences?.length ?? 0) + 1}`,
    duration: Math.round((end - start) * 1000) / 1000,
    tracks: [],
  };

  snapshot();
  for (const t of state.project.tracks) {
    const kids = t.clips.filter((c) => c.start < end && c.start + c.duration > start).sort((a, b) => a.start - b.start);
    if (!kids.length) continue;
    seq.tracks.push({
      id: uid('st'),
      kind: t.kind,
      name: t.name,
      clips: kids.map((c) => ({
        ...c,
        id: uid(c.kind),
        start: Math.round((c.start - start) * 1000) / 1000,
        in: Math.round(((c.in ?? 0) + Math.max(0, start - c.start)) * 1000) / 1000,
        duration: Math.round((Math.min(end, c.start + c.duration) - Math.max(start, c.start)) * 1000) / 1000,
      })),
    });
    for (const c of kids) {
      const i = t.clips.indexOf(c);
      if (i >= 0) t.clips.splice(i, 1);
    }
  }

  state.project.sequences = [...(state.project.sequences ?? []), seq];
  const packed = {
    id: uid('cq'),
    kind: 'sequence',
    sequenceId: seqId,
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
  state.selected = { trackId: track.id, clipId: packed.id };
  renderAll();
  save();
  flash(`已打包成「${seq.name}」`);
}

/** 拆开：把序列片段还原成里面的片段 */
function explodeSequence() {
  const sel = selectedClip();
  if (!sel || sel.clip.kind !== 'sequence') return;
  const { track, clip } = sel;
  const seq = state.project.sequences?.find((s) => s.id === clip.sequenceId);
  if (!seq) { flash('找不到这个序列'); return; }

  snapshot();
  const offset = clip.start - (clip.in ?? 0);
  for (const st of seq.tracks) {
    const target = state.project.tracks.find((t) => t.kind === st.kind) ?? track;
    for (const child of st.clips) {
      target.clips.push({
        ...child,
        id: uid(child.kind),
        start: Math.round((offset + child.start) * 1000) / 1000,
      });
    }
    target.clips.sort((a, b) => a.start - b.start);
  }
  const i = track.clips.indexOf(clip);
  if (i >= 0) track.clips.splice(i, 1);
  state.selected = null;
  renderAll();
  save();
  flash('已拆开序列');
}

/** 成组：把选中（含 Shift 加点选的）片段绑成一组 */
function groupSelection() {
  const sel = selectedClip();
  if (!sel) return;
  const ids = new Set([sel.clip.id, ...state.extra]);
  if (ids.size < 2) { flash('先 Shift+点击 选中至少两个片段'); return; }
  const gid = `grp-${Math.random().toString(36).slice(2, 8)}`;
  snapshot();
  let n = 0;
  for (const t of state.project.tracks) {
    for (const c of t.clips) {
      if (ids.has(c.id)) { c.groupId = gid; n += 1; }
    }
  }
  state.extra.clear();
  renderAll();
  save();
  flash(`已把 ${n} 个片段成组`);
}

/** 解组 */
function ungroupSelection() {
  const sel = selectedClip();
  if (!sel?.clip.groupId) { flash('选中的片段不在组里'); return; }
  snapshot();
  const gid = sel.clip.groupId;
  let n = 0;
  for (const t of state.project.tracks) {
    for (const c of t.clips) {
      if (c.groupId === gid) { delete c.groupId; n += 1; }
    }
  }
  renderAll();
  save();
  flash(`已解组 ${n} 个片段`);
}

/** 一键成片：素材库里的素材自动切片 + 转场 */
async function autoFilm() {
  const sources = [...state.media.keys()];
  const needSources = !sources.length;
  const form = await askForm({
    title: '一键成片',
    message: '用工程里的素材自动切片 + 转场。',
    fields: [
      ...(needSources ? [{ name: 'sources', label: '素材路径（分号分隔）', placeholder: 'D:\\a.mp4; D:\\b.mp4' }] : []),
      { name: 'seconds', label: '成片多长（秒）', type: 'number', value: '20' },
      {
        name: 'how',
        label: '怎么切',
        type: 'select',
        value: '1',
        options: [
          { value: '1', label: '按语音（去停顿）' },
          { value: '2', label: '按镜头（画面切换处）' },
          { value: '3', label: '均匀切' },
          { value: '4', label: '按节拍（需要一首音乐）' },
        ],
      },
      { name: 'music', label: '节拍配乐路径（选「按节拍」才用）', placeholder: '可留空' },
    ],
  });
  if (!form) return;
  if (needSources) {
    sources.push(...String(form.sources ?? '').split(/[;\n]/).map((s) => s.trim()).filter(Boolean));
  }
  if (!sources.length) { flash('没有可用素材'); return; }
  const seconds = Number(form.seconds) || 0;
  if (!seconds) return;
  const pick = String(form.how ?? '1').trim();
  const mode = pick === '2' ? 'shots' : pick === '3' ? 'uniform' : pick === '4' ? 'beat' : 'speech';
  let musicPath = '';
  if (mode === 'beat') {
    musicPath = String(form.music ?? '').trim();
    if (!musicPath) { flash('按节拍切需要填一首音乐'); return; }
  }
  const captions = mode === 'beat' ? false : window.confirm('自动生成字幕？\n（本地识别，素材不出机器；会比较慢）');
  flash(mode === 'speech' ? '正在检测语音…' : mode === 'shots' ? '正在检测镜头…' : mode === 'beat' ? '正在找节拍…' : '正在切片…');
  try {
    const { project, summary } = await api('/api/auto/film', {
      method: 'POST',
      body: JSON.stringify({ sources, seconds, segment: 3, mode, captions, musicPath }),
    });
    setProject(project);
    refreshProjects();
    renderAll();
    save();
    flash(summary);
  } catch (e) {
    flash(`一键成片失败：${e.message}`);
  }
}

/** 自动配乐：按工程时长铺满音乐，默认闪避 */
async function autoMusic() {
  const form = await askForm({
    title: '自动配乐',
    message: '按工程时长铺满一首音乐，默认带人声闪避。',
    fields: [
      { name: 'src', label: '音乐路径（.mp3/.wav/.m4a）', placeholder: 'D:\\bgm.mp3' },
      { name: 'volume', label: '音量（0–1）', value: '0.35' },
    ],
  });
  if (!form) return;
  const src = String(form.src ?? '').trim();
  if (!src) return;
  const volume = Number(form.volume) || 0.35;
  await save();
  try {
    const r = await api('/api/editor/apply', {
      method: 'POST',
      body: JSON.stringify({
        id: state.project.id,
        ops: [{ name: 'add_music', params: { src, volume: volume || 0.35, duck: true } }],
      }),
    });
    setProject(r.project);
    renderAll();
    flash(r.results?.[0]?.message ?? '已配乐');
  } catch (e) {
    flash(`配乐失败：${e.message}`);
  }
}

/** 多版本出片：一次排队导出多个画幅，进度和下载链接都落在工具栏 */
async function batchExport(variants) {
  const out = document.querySelector('#tlBatchOut');
  const bar = $('#tlExportBar');
  const fill = $('#tlExportFill');
  const text = $('#tlExportText');
  const cancelBtn = $('#tlExportCancel');
  const pauseBtn = $('#tlExportPause');
  const revealBtn = $('#tlExportReveal');
  let batchId = null;
  let paused = false;
  if (!Array.isArray(variants) || !variants.length) return;
  if (out) out.innerHTML = '<div class="row"><span>排队中…</span><span></span></div>';
  if (bar) bar.hidden = false;
  if (revealBtn) { revealBtn.hidden = true; revealBtn.onclick = null; revealBtn.textContent = '打开文件夹'; }
  if (fill) fill.style.width = '0%';
  if (text) text.textContent = `多版本导出（${variants.length} 版）…`;
  if (cancelBtn) {
    cancelBtn.hidden = false;
    cancelBtn.disabled = false;
    cancelBtn.onclick = async () => {
      if (!batchId) return;
      cancelBtn.disabled = true;
      if (text) text.textContent = '正在取消…';
      try { await api('/api/export/batch/cancel', { id: batchId }); } catch { /* 可能已经结束 */ }
    };
  }
  if (pauseBtn) {
    pauseBtn.hidden = false;
    pauseBtn.textContent = '暂停排队';
    pauseBtn.onclick = async () => {
      if (!batchId) return;
      pauseBtn.disabled = true;
      try {
        const r = await api('/api/export/batch/pause', { id: batchId, paused: !paused });
        if (r.ok) paused = !paused;
      } catch { /* 作业可能已经结束 */ }
      pauseBtn.disabled = false;
      pauseBtn.textContent = paused ? '继续排队' : '暂停排队';
      if (text) text.textContent = paused ? '已暂停（当前这版会跑完）' : '继续排队…';
    };
  }

  const fmtSec = (s) => (s == null ? '' : s >= 60 ? `${Math.floor(s / 60)} 分 ${Math.round(s % 60)} 秒` : `${Math.round(s)} 秒`);
  const render = (st) => {
    paused = Boolean(st.paused);
    const done = st.variants.filter((v) => v.status === 'done').length;
    const running = st.variants.find((v) => v.status === 'running');
    if (out) {
      out.innerHTML = st.variants.map((v) => `<div class="row"><span>${v.aspect || '原始'}</span><span>${
        v.status === 'done' ? `<a href="${v.file}" download>下载</a>`
          : v.status === 'failed' ? '失败'
            : v.status === 'cancelled' ? '已取消'
              : v.status === 'running' ? `导出中 ${Math.round((v.progress ?? 0) * 100)}%` : '排队中'
      }</span></div>`).join('');
    }
    if (fill) fill.style.width = `${Math.round(((done + (running?.progress ?? 0)) / st.variants.length) * 100)}%`;
    if (text) {
      if (paused) text.textContent = `已暂停（${done}/${st.variants.length}，当前这版会跑完）`;
      else {
        const eta = st.eta != null ? ` · 剩约 ${fmtSec(st.eta)}` : '';
        text.textContent = `多版本导出 ${done}/${st.variants.length}${running ? ` · ${running.aspect || '原始'} ${Math.round((running.progress ?? 0) * 100)}%` : ''}${eta}`;
      }
    }
    if (pauseBtn) {
      pauseBtn.hidden = false;
      pauseBtn.textContent = paused ? '继续排队' : '暂停排队';
    }
  };

  try {
    const started = await api('/api/export/batch', { project: state.project, variants });
    batchId = started.batchId;

    // 收尾：拿最后一帧状态，接上「打开文件夹 / 提示语」这套逻辑
    const finish = (st) => {
      render(st);
      if (text) {
        text.textContent = st.status === 'done'
          ? `多版本导出完成（${st.variants.length} 版）`
          : st.status === 'cancelled' ? '多版本导出已取消' : '部分版本失败';
      }
      const dones = st.variants.filter((v) => v.status === 'done' && v.file);
      if (dones.length && revealBtn) {
        revealBtn.hidden = false;
        if (dones.length > 1) {
          revealBtn.textContent = '打开全部';
          revealBtn.onclick = () => api('/api/export/reveal', { folder: true })
            .catch((e) => flash('打开文件夹失败：' + e.message));
          if ($('#exAutoOpen')?.checked) api('/api/export/reveal', { folder: true }).catch(() => {});
        } else {
          const name = decodeURIComponent(String(dones[0].file).split('file=')[1] ?? '');
          revealBtn.textContent = '打开文件夹';
          revealBtn.onclick = () => api('/api/export/reveal', { file: name })
            .catch((e) => flash('打开文件夹失败：' + e.message));
          if ($('#exAutoOpen')?.checked) api('/api/export/reveal', { file: name }).catch(() => {});
        }
      }
      if (st.status === 'done') flash(`多版本导出完成：${st.variants.length} 版`);
      else if (st.status === 'cancelled') flash('多版本导出已取消');
      else flash('部分版本失败，看工具栏里的状态');
    };

    // SSE 推送进度；断线自动退回轮询（老的稳路子还在）
    const watch = () => new Promise((resolve, reject) => {
      let settled = false;
      let source;
      try {
        source = new EventSource(`/api/export/batch/stream?id=${encodeURIComponent(batchId)}`);
      } catch (e) { reject(e); return; }
      const clean = () => { try { source.close(); } catch { /* ignore */ } };
      source.onmessage = (ev) => {
        try {
          const st = JSON.parse(ev.data);
          render(st);
          batchId = st.id ?? batchId;
        } catch { /* 单帧坏了继续 */ }
      };
      source.addEventListener('end', (ev) => {
        if (settled) return;
        settled = true;
        clean();
        try { resolve(JSON.parse(ev.data)); } catch { reject(new Error('收尾数据坏了')); }
      });
      source.onerror = () => {
        if (settled) return;
        settled = true;
        clean();
        reject(new Error('SSE 断开'));
      };
    });

    const poll = async () => {
      for (let i = 0; i < 1500; i += 1) {
        await new Promise((r) => setTimeout(r, 900));
        const st = await api('/api/export/batch?id=' + encodeURIComponent(batchId));
        render(st);
        if (!st.variants.some((v) => v.status === 'running' || v.status === 'waiting')) return st;
      }
      throw new Error('超时');
    };

    let finalState;
    try {
      finalState = await watch();       // SSE 一路推完
    } catch {
      finalState = await poll();        // SSE 不通就退回轮询
    }
    finish(finalState);
  } catch (e) {
    if (out) out.innerHTML = `<div class="row"><span>失败：${escapeHtml(e.message)}</span><span></span></div>`;
    if (text) text.textContent = `多版本导出失败：${e.message}`;
    if (bar) bar.hidden = false;
  } finally {
    if (cancelBtn) { cancelBtn.hidden = true; cancelBtn.onclick = null; }
    if (pauseBtn) { pauseBtn.hidden = true; pauseBtn.onclick = null; pauseBtn.disabled = false; }
    refreshProjects();
  }
}

/** 代理：给工程里的大素材生成 720p 预览拷贝 */
async function makeProxies() {
  const big = state.project.tracks.flatMap((tr) => tr.clips).filter((c) => c.src && !c.proxy);
  if (!big.length) { flash('没有需要做代理的片段（或都已经有代理）'); return; }
  flash('正在生成代理…（大素材可能要一会儿）');
  try {
    const r = await api('/api/editor/apply', {
      method: 'POST',
      body: JSON.stringify({ id: state.project.id, ops: [{ name: 'make_proxy', params: {} }] }),
    });
    setProject(r.project);
    renderAll();
    flash(r.results?.[0]?.message ?? '代理已生成');
  } catch (e) {
    flash('代理生成失败：' + e.message);
  }
}

// ── 成片预设 ────────────────────────────────────────
async function refreshPresets() {
  const sel = document.querySelector('#presetList');
  if (!sel) return;
  try {
    const { presets } = await api('/api/presets');
    const keep = sel.value;
    sel.innerHTML = presets.length ? '' : '<option value="">（没有预设）</option>';
    for (const p of presets) {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = p.name;
      sel.append(o);
    }
    if (presets.some((p) => p.id === keep)) sel.value = keep;
  } catch (e) {
    console.warn('读预设失败', e.message);
  }
}

async function savePresetFromProject() {
  const name = await askText('这个预设叫什么？（比如「蓝调科普」「聊天体」）', '我的预设', { title: '存预设' });
  if (!name) return;
  await save();
  try {
    const r = await api('/api/presets', {
      method: 'POST',
      body: JSON.stringify({ id: state.project.id, name }),
    });
    flash(`已保存预设「${r.name}」`);
    await refreshPresets();
    document.querySelector('#presetList').value = r.id;
  } catch (e) {
    flash('保存失败：' + e.message);
  }
}

async function applyPresetToProject() {
  const sel = document.querySelector('#presetList');
  const id = sel?.value;
  if (!id) { flash('先选一个预设'); return; }
  await save();
  try {
    const r = await api('/api/presets/apply', {
      method: 'POST',
      body: JSON.stringify({ id: state.project.id, presetId: id }),
    });
    setProject(r.project);
    renderAll();
    flash(r.message);
  } catch (e) {
    flash('套用失败：' + e.message);
  }
}

async function deletePreset() {
  const sel = document.querySelector('#presetList');
  const id = sel?.value;
  if (!id) return;
  if (!window.confirm('删掉这个预设？')) return;
  try {
    await api('/api/presets?id=' + encodeURIComponent(id), { method: 'DELETE' });
    flash('已删除');
    await refreshPresets();
  } catch (e) {
    flash('删除失败：' + e.message);
  }
}

/** 相册：一批图片 → 自动推拉 + 转场 */
async function makeAlbum() {
  const form = await askForm({
    title: '图片相册',
    message: '一批图片 → 自动推拉 + 转场，可以带标题和配乐。',
    fields: [
      { name: 'folder', label: '图片文件夹（支持 jpg/png/webp/bmp，按文件名排序）', placeholder: 'D:\\photos' },
      { name: 'each', label: '每张停留几秒', type: 'number', value: '3' },
      { name: 'title', label: '标题文案（可留空）', placeholder: '可留空' },
      { name: 'music', label: '配乐路径（可留空）', placeholder: '可留空' },
    ],
  });
  if (!form) return;
  const folder = String(form.folder ?? '').trim();
  if (!folder) return;
  const each = Number(form.each) || 0;
  if (!each) return;
  const title = String(form.title ?? '');
  const music = String(form.music ?? '');
  flash('正在生成相册…');
  try {
    const { project, summary } = await api('/api/album/film', {
      method: 'POST',
      body: JSON.stringify({ folder, secondsEach: each, musicPath: music.trim() || undefined, title: title.trim() || undefined }),
    });
    setProject(project);
    refreshProjects();
    renderAll();
    save();
    flash(summary);
  } catch (e) {
    flash('相册失败：' + e.message);
  }
}

/** 混音电平：量出来画条 */
async function showMeters() {
  if (!state.project) return;
  await save();
  flash('正在量电平…');
  let r;
  try {
    r = await api('/api/audio/meters', { method: 'POST', body: JSON.stringify({ id: state.project.id }) });
  } catch (e) {
    flash('量电平失败：' + e.message);
    return;
  }
  const level = (db) => Math.max(0, Math.min(1, (Math.max(db, -60) + 60) / 60));
  const wrap = document.createElement('div');
  wrap.className = 'meter-panel';
  const rows = (r.tracks ?? []).filter((t) => t.clips.length);
  wrap.innerHTML = `<div class="meter-head">混音电平 <span>总峰值 ${r.master.peakDb > -90 ? r.master.peakDb + ' dB' : '—'}</span></div>`;
  if (!rows.length) {
    const empty = document.createElement('div');
    empty.className = 'meter-row';
    empty.textContent = '还没有音频片段';
    wrap.append(empty);
  }
  for (const track of rows) {
    const row = document.createElement('div');
    row.className = 'meter-row';
    const name = document.createElement('span');
    name.className = 'meter-name';
    name.textContent = track.name;
    const bar = document.createElement('div');
    bar.className = 'meter-bar';
    const fill = document.createElement('i');
    fill.style.width = Math.round(level(track.peakDb) * 100) + '%';
    fill.className = track.peakDb > -3 ? 'hot' : track.peakDb > -12 ? 'warm' : '';
    bar.append(fill);
    const val = document.createElement('span');
    val.className = 'meter-val';
    val.textContent = track.peakDb > -90 ? `${track.peakDb} dB` : '—';
    row.append(name, bar, val);
    wrap.append(row);
  }
  const close = document.createElement('button');
  close.className = 'ghost tiny';
  close.textContent = '关闭';
  close.addEventListener('click', () => wrap.remove());
  wrap.append(close);
  document.querySelector('#timelineView')?.append(wrap);
}


/** 版本历史：列出快照，点一下就回滚 */
async function openVersions() {
  if (!state.project) return;
  await save();
  const panel = document.createElement('div');
  panel.className = 'versions-panel';
  panel.innerHTML = '<div class="versions-head">版本历史 <span>（最近 30 版）</span></div>';
  const list = document.createElement('div');
  list.className = 'versions-list';
  list.textContent = '读取中…';
  panel.append(list);
  const ops = document.createElement('div');
  ops.className = 'versions-ops';
  const snap = document.createElement('button');
  snap.className = 'ghost small';
  snap.textContent = '现在存一版';
  snap.addEventListener('click', async () => {
    await api('/api/versions', { id: state.project.id, project: state.project, label: '手动快照' });
    flash('已存快照');
    panel.remove();
    openVersions();
  });
  const close = document.createElement('button');
  close.className = 'ghost small';
  close.textContent = '关闭';
  close.addEventListener('click', () => panel.remove());
  ops.append(snap, close);
  panel.append(ops);
  document.querySelector('#timelineView')?.append(panel);

  let data;
  try {
    data = await api('/api/versions?id=' + encodeURIComponent(state.project.id));
  } catch (e) {
    list.textContent = '读取失败：' + e.message;
    return;
  }
  const versions = data.versions ?? [];
  list.innerHTML = '';
  if (!versions.length) {
    list.textContent = '还没有历史版本（编辑 90 秒后会自动留一版）';
    return;
  }
  for (const v of versions) {
    const row = document.createElement('div');
    row.className = 'versions-row';
    const when = String(v.at).replace('T', ' ').slice(0, 19);
    row.innerHTML = `<b>${escapeHtml(when)}</b><span>${escapeHtml(v.label)} · ${v.clips} 段 · ${(v.duration ?? 0).toFixed(1)}s</span>`;
    const btn = document.createElement('button');
    btn.className = 'ghost tiny';
    btn.textContent = '恢复';
    btn.addEventListener('click', async () => {
      if (!window.confirm('回到这一版？当前内容会先存一版作为备份。')) return;
      try {
        const r = await api('/api/versions/restore', { id: state.project.id, versionId: v.id });
        setProject(r.project);
        renderAll();
        save();
        panel.remove();
        flash('已回到 ' + when);
      } catch (e) {
        flash('恢复失败：' + e.message);
      }
    });
    row.append(btn);
    list.append(row);
  }
}


// ── 剪辑界面布局：底部整条时间线，右侧助手 ──────────
function layoutEditor() {
  const view = document.querySelector('#view-timeline');
  const tl = document.querySelector('.tl-timeline');
  if (view && tl && tl.parentElement !== view) view.append(tl);
  const chat = document.querySelector('#view-chat .chat');
  const chatHost = document.querySelector('#tlChatHost');
  if (chat && chatHost && chat.parentElement !== chatHost) chatHost.append(chat);
  const insp = document.querySelector('#view-timeline .tl-inspector');
  const inspHost = document.querySelector('#tlInspHost');
  if (insp && inspHost && insp.parentElement !== inspHost) inspHost.append(insp);

  // 模板工坊并进右栏第三个页签：不再单独占一个大界面
  const tpl = document.querySelector('#view-templates');
  const tplHost = document.querySelector('#tlTplHost');
  if (tpl && tplHost && tpl.parentElement !== tplHost) tplHost.append(tpl);

  const tabs = document.querySelectorAll('.tl-assist-tabs button');
  const hosts = {
    chat: document.querySelector('#tlChatHost'),
    insp: document.querySelector('#tlInspHost'),
    tpl: tplHost,
  };
  const showAssist = (which) => {
    for (const [k, h] of Object.entries(hosts)) if (h) h.hidden = k !== which;
    if (tpl) tpl.hidden = which !== 'tpl';
    for (const b of tabs) b.classList.toggle('on', b.dataset.assist === which);
  };
  for (const b of tabs) b.addEventListener('click', () => showAssist(b.dataset.assist));
  showAssist('chat');
}
layoutEditor();

/**
 * 剪辑台会把「对话」「模板」这两块整页视图借进右栏。
 * 切到别的视图时必须还回去，否则 #view-chat / #view-templates 只剩左栏，
 * 看起来就是一张空白页（从参考片点「带进对话」正好会撞上）。
 */
function relayoutSharedPanels(view) {
  const inTimeline = view === 'timeline';
  const chat = document.querySelector('.chat');
  const chatHome = document.querySelector('#view-chat');
  const chatHost = document.querySelector('#tlChatHost');
  if (chat && chatHome && chatHost) {
    const target = inTimeline ? chatHost : chatHome;
    if (chat.parentElement !== target) target.append(chat);
  }
  const tpl = document.querySelector('#view-templates');
  const tplHost = document.querySelector('#tlTplHost');
  if (tpl && tplHost) {
    if (inTimeline) {
      if (tpl.parentElement !== tplHost) tplHost.append(tpl);
    } else {
      if (tpl.parentElement !== document.body) document.body.append(tpl);
      // 剪辑台的 showAssist('chat') 会把它 hidden 掉；还回整页视图时得按当前路由恢复，
      // 否则 #templates 深链进来是一张空白页（只剩顶栏）
      tpl.hidden = view !== 'templates';
    }
  }
}

function currentViewName() {
  const m = location.hash.match(/^#(chat|templates|reference|timeline)(\/|$)/);
  return m ? m[1] : 'chat';
}

window.__relayoutSharedPanels = relayoutSharedPanels;
relayoutSharedPanels(currentViewName());

// ── 内置素材库（OpenFilm 精选）──────────────────────
const LIB_LABELS = { all: '全部', music: '音乐', sfx: '音效', sticker: '贴纸', lut: '滤镜' };
let libAudio = null;

async function openLibrary() {
  libHayCache = null;
  const panel = $('#libPanel');
  if (!panel) return;
  panel.hidden = false;
  if (!state.library) {
    $('#libList').textContent = '读取中…';
    try {
      state.library = await api('/api/library');
    } catch (e) {
      $('#libList').textContent = '素材库读取失败：' + e.message;
      return;
    }
  }
  renderLibTabs();
  renderLibList();
}

const LIB_RECENT_KEY = 'aijian.libRecent';

let libHayCache = null;

/** 名字 → 全拼 + 首字母（表在 lib-pinyin.js，只收录素材名里出现过的字） */
function libPinyinOf(text) {
  const map = window.LIB_PINYIN ?? {};
  let full = '';
  let ini = '';
  for (const ch of String(text ?? '')) {
    const py = map[ch];
    if (py) { full += py; ini += py[0]; }
    else if (/[a-z0-9]/i.test(ch)) { full += ch.toLowerCase(); ini += ch.toLowerCase(); }
    else if (/\s/.test(ch)) { full += ' '; ini += ' '; }
  }
  return { full, ini };
}

function libHaystackOf(item) {
  const py = libPinyinOf(item.name);
  return `${item.name} ${item.nameEn ?? ''} ${(item.tags ?? []).join(' ')} ${py.full} ${py.ini}`.toLowerCase();
}

function libRecentList() {
  try {
    const raw = JSON.parse(localStorage.getItem(LIB_RECENT_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x) => x && x.id) : [];
  } catch { return []; }
}

function pushLibRecent(item) {
  if (!item?.id) return;
  const list = libRecentList().filter((x) => x.id !== item.id);
  list.unshift({ id: item.id, name: item.name, cat: item.cat, at: Date.now() });
  localStorage.setItem(LIB_RECENT_KEY, JSON.stringify(list.slice(0, 24)));
  // 素材库开着的时候立刻把「最近」标签刷出来
  const panel = document.querySelector('#libPanel');
  if (panel && !panel.hidden) renderLibTabs();
}

function renderLibTabs() {
  const box = $('#libTabs');
  if (!box) return;
  const clearBtn = $('#libRecentClear');
  if (clearBtn) clearBtn.hidden = libRecentList().length === 0;
  box.innerHTML = '';
  const counts = state.library?.counts ?? {};
  const recent = libRecentList();
  for (const cat of ['recent', 'all', 'music', 'sfx', 'sticker', 'lut']) {
    if (cat === 'recent' && !recent.length) continue;
    const b = document.createElement('button');
    b.className = 'lib-tab' + (state.libCat === cat ? ' on' : '');
    b.textContent = cat === 'all' ? '全部'
      : cat === 'recent' ? `最近 ${recent.length}`
        : `${LIB_LABELS[cat]} ${counts[cat] ?? 0}`;
    b.addEventListener('click', () => {
      state.libCat = cat;
      renderLibTabs();
      renderLibList(true);
    });
    box.append(b);
  }
}

function libCard(item) {
  const card = document.createElement('div');
  card.className = 'lib-card lib-' + item.cat;
  const isAudio = item.cat === 'music' || item.cat === 'sfx';
  const isLut = item.cat === 'lut';

  if (isLut && item.poster) {
    const img = document.createElement('img');
    img.className = 'lib-thumb';
    img.alt = '';
    img.loading = 'lazy';
    img.src = `/api/library/file?id=${encodeURIComponent(item.id)}&kind=poster`;
    card.append(img);
  } else if (isAudio) {
    const icon = document.createElement('div');
    icon.className = 'lib-thumb lib-icon';
    icon.textContent = item.cat === 'music' ? '♪' : '🔊';
    card.append(icon);
    attachLibWave(card, item, icon);
  } else if (item.cat === 'sticker') {
    const img = document.createElement('img');
    img.className = 'lib-thumb sticker';
    img.alt = '';
    img.loading = 'lazy';
    img.src = `/api/library/file?id=${encodeURIComponent(item.id)}`;
    card.append(img);
  }

  const name = document.createElement('div');
  name.className = 'lib-name';
  name.textContent = item.name;
  card.append(name);

  const meta = document.createElement('div');
  meta.className = 'lib-meta';
  const bits = [];
  if (item.durationMs) bits.push(`${(item.durationMs / 1000).toFixed(1)}s`);
  if (item.cat === 'lut') bits.push(item.lutSize ? `${item.lutSize}³ LUT` : 'LUT');
  if (item.license) bits.push(item.license);
  meta.textContent = bits.join(' · ') || '素材';
  meta.title = item.source || '';
  card.append(meta);

  const ops = document.createElement('div');
  ops.className = 'lib-ops';
  if (isAudio) {
    const play = document.createElement('button');
    play.className = 'ghost tiny';
    play.textContent = '试听';
    play.addEventListener('click', () => {
      if (libAudio) { libAudio.pause(); libAudio = null; play.textContent = '试听'; return; }
      libAudio = new Audio(`/api/library/file?id=${encodeURIComponent(item.id)}`);
      libAudio.addEventListener('ended', () => { play.textContent = '试听'; libAudio = null; });
      libAudio.play().catch(() => flash('试听失败'));
      play.textContent = '停止';
    });
    ops.append(play);
  }
  const add = document.createElement('button');
  add.className = 'ghost tiny';
  add.textContent = isLut ? '套到所选片段' : '加入时间线';
  add.addEventListener('click', () => {
    if (isLut) applyLibraryLut(item);
    else if (item.cat === 'sticker') addLibrarySticker(item);
    else addLibraryAudio(item);
  });
  ops.append(add);
  card.append(ops);
  return card;
}

let libShown = 200;
const libWaveCache = new Map();

function renderLibList(reset = false) {
  if (reset) libShown = 200;
  const box = $('#libList');
  if (!box) return;
  const q = ($('#libSearch')?.value ?? '').trim().toLowerCase();
  const recent = libRecentList();
  const recentOrder = new Map(recent.map((r, i) => [r.id, i]));
  const all = state.library?.items ?? [];
  if (!libHayCache) {
    libHayCache = new Map();
    for (const it of all) libHayCache.set(it.id, libHaystackOf(it));
  }
  const items = all.filter((it) => {
    if (state.libCat === 'recent') {
      if (!recentOrder.has(it.id)) return false;
    } else if (state.libCat !== 'all' && it.cat !== state.libCat) return false;
    if (!q) return true;
    return (libHayCache.get(it.id) ?? libHaystackOf(it)).includes(q);
  });
  if (state.libCat === 'recent') items.sort((a, b) => (recentOrder.get(a.id) ?? 99) - (recentOrder.get(b.id) ?? 99));
  box.innerHTML = '';
  if (!items.length) {
    box.innerHTML = '<p class="hint">没有匹配的素材</p>';
    $('#libCount').textContent = '0 项';
    return;
  }
  $('#libCount').textContent = `${items.length} 项`;
  for (const it of items.slice(0, libShown)) box.append(libCard(it));
  // 以前固定只画 500 张，剩下 400 项在「全部」里根本刷不出来
  if (items.length > libShown) {
    const more = document.createElement('button');
    more.className = 'ghost small lib-more';
    more.textContent = `再显示 200 项（还剩 ${items.length - libShown}）`;
    more.addEventListener('click', () => {
      libShown += 200;
      renderLibList();
    });
    box.append(more);
  }
}

/** 音频卡的迷你波形：鼠标移上去才取，取过的按素材 id 缓存 */
function attachLibWave(card, item, thumb) {
  let pending = false;
  card.addEventListener('mouseenter', async () => {
    if (pending || !item.path) return;
    pending = true;
    try {
      let peaks = libWaveCache.get(item.id);
      if (!peaks) {
        const dur = Math.min(30, Math.max(1, (item.durationMs || 30000) / 1000));
        const r = await api(`/api/media/waveform?path=${encodeURIComponent(item.path)}&buckets=64&start=0&duration=${dur}`);
        if (!r.ok || !Array.isArray(r.peaks)) return;
        peaks = r.peaks;
        libWaveCache.set(item.id, peaks);
      }
      const cv = document.createElement('canvas');
      cv.className = 'lib-thumb lib-wave';
      cv.width = 160;
      cv.height = 64;
      const g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      g.fillStyle = 'rgba(124,108,255,.75)';
      const n = peaks.length;
      peaks.forEach((p, i) => {
        const h = Math.max(1, Math.round(p * cv.height * 0.9));
        const x = Math.round((i / n) * cv.width);
        g.fillRect(x, Math.round((cv.height - h) / 2), Math.max(1, cv.width / n - 1), h);
      });
      thumb.replaceWith(cv);
    } catch { /* 取不到波形就算了，图标也能用 */ }
  });
}

/** 音乐/音效 → 音频轨，落在播放头 */
function addLibraryAudio(item) {
  if (!state.project) return;
  pushLibRecent(item);
  snapshot();
  let track = state.project.tracks.find((t) => t.kind === 'audio');
  if (!track) {
    track = { id: uid('t'), kind: 'audio', name: '音频 1', clips: [] };
    state.project.tracks.push(track);
  }
  const dur = Math.max(0.5, Math.round(((item.durationMs || 3000) / 1000) * 100) / 100);
  const clip = {
    id: uid('a'),
    kind: 'audio',
    src: item.path,
    label: item.name,
    start: Math.round(state.time * 100) / 100,
    in: 0,
    duration: dur,
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
    keys: [],
  };
  track.clips.push(clip);
  track.clips.sort((a, b) => a.start - b.start);
  growDuration();
  state.selected = { trackId: track.id, clipId: clip.id };
  renderAll();
  save();
  flash(`已加入「${item.name}」`);
}

/** 贴纸 → 视频轨上的图片片段 */
function addLibrarySticker(item) {
  if (!state.project) return;
  pushLibRecent(item);
  snapshot();
  let track = state.project.tracks.find((t) => t.kind === 'video');
  if (!track) {
    track = { id: uid('t'), kind: 'video', name: '视频 1', clips: [] };
    state.project.tracks.unshift(track);
  }
  const clip = {
    id: uid('i'),
    kind: 'image',
    src: item.path,
    label: item.name,
    start: Math.round(state.time * 100) / 100,
    in: 0,
    duration: 3,
    transform: { x: 0, y: 0, scale: 0.38, rotate: 0, opacity: 1 },
    keys: [],
  };
  track.clips.push(clip);
  track.clips.sort((a, b) => a.start - b.start);
  growDuration();
  state.selected = { trackId: track.id, clipId: clip.id };
  renderAll();
  save();
  flash(`已加入贴纸「${item.name}」`);
}

/** 滤镜 → 套到当前选中的片段 */
function applyLibraryLut(item) {
  const sel = selectedClip();
  if (!sel) { flash('先在时间线上选一个片段，再套滤镜'); return; }
  snapshot();
  sel.clip.grade = { ...(sel.clip.grade ?? {}), lut: item.path, lutName: item.name };
  renderAll();
  save();
  flash(`已套用「${item.name}」`);
}

// ── 字幕工作台 ──────────────────────────────────────
function textTrack() {
  return state.project.tracks.find((t) => t.kind === 'text');
}

function captionCues() {
  const track = textTrack();
  if (!track) return [];
  return track.clips
    .slice()
    .sort((a, b) => a.start - b.start)
    .map((c) => ({ start: c.start, end: c.start + c.duration, text: c.text ?? '', text2: c.text2 ?? '', clip: c }));
}

function openSubs() {
  renderSubList();
  loadAsrModels();
  $('#subDialog').showModal();
}

function renderSubList() {
  const list = $('#subList');
  const cues = captionCues();
  $('#subCount').textContent = `${cues.length} 条`;
  list.innerHTML = '';
  if (!cues.length) {
    list.innerHTML = '<p class="hint" style="padding:10px">字幕轨上还没有片段。</p>';
    const all = $('#subAll');
    if (all) { all.checked = false; all.indeterminate = false; }
    return;
  }
  for (const cue of cues) {
    const row = document.createElement('div');
    row.className = 'subs-row';
    row.dataset.clipId = cue.clip.id;
    row.innerHTML = `<input type="checkbox" class="chk" title="勾选这条（可批量删/换）" />
      <span class="t" title="点一下把播放头移到这里">${fmt(cue.start)} → ${fmt(cue.end)}</span>
      <div class="x" title="点一下改字">${escapeHtml(cue.text.replace(/\n/g, ' / '))}${cue.text2 ? `<i class="tr">${escapeHtml(cue.text2)}</i>` : ''}</div>
      <span class="acts"><button class="ghost tiny" data-act="tr" title="加/改第二行译文">译</button><button class="ghost tiny" data-act="del" title="删除这条">×</button></span>`;

    row.querySelector('.t').addEventListener('click', () => { setTime(cue.start); });
    row.querySelector('.x').addEventListener('click', () => subEdit(cue, 'text'));
    row.querySelector('[data-act="tr"]').addEventListener('click', () => subEdit(cue, 'text2'));
    row.querySelector('[data-act="del"]').addEventListener('click', () => {
      snapshot();
      const tr = textTrack();
      if (tr) tr.clips = tr.clips.filter((c) => c.id !== cue.clip.id);
      renderAll();
      save();
      renderSubList();
      flash('删掉了一条字幕');
    });
    row.classList.toggle('now', state.time >= cue.start - 0.001 && state.time < cue.end);
    list.append(row);
  }
  syncSubAll();
  markSubNow();
}

/** 播放头一动，就把字幕列表里「当前这条」标出来 */
function markSubNow() {
  const rows = document.querySelectorAll('#subList .subs-row');
  if (!rows.length) return;
  const tr = textTrack();
  if (!tr) return;
  const byId = new Map((tr.clips ?? []).map((c) => [c.id, c]));
  let hit = null;
  for (const row of rows) {
    const clip = byId.get(row.dataset.clipId);
    const on = Boolean(clip) && state.time >= clip.start - 0.001 && state.time < clip.start + clip.duration;
    row.classList.toggle('now', on);
    if (on) hit = row;
  }
  // 当前这条滚进可视区（用户自己在列表里拖的时候不要抢）
  if (hit && !document.querySelector('#subList')?.matches(':hover')) {
    hit.scrollIntoView({ block: 'nearest' });
  }
}

function syncSubAll() {
  const boxes = [...document.querySelectorAll('#subList .subs-row .chk')];
  const all = $('#subAll');
  if (!all) return;
  all.checked = boxes.length > 0 && boxes.every((b) => b.checked);
  all.indeterminate = !all.checked && boxes.some((b) => b.checked);
  const picked = boxes.filter((b) => b.checked).length;
  const count = $('#subCount');
  if (count) count.textContent = `${boxes.length} 条${picked ? ` · 已选 ${picked}` : ''}`;
}

/** 勾选了的字幕片段；没勾返回空数组 */
function subSelectedClips() {
  const tr = textTrack();
  if (!tr) return [];
  const ids = new Set([...document.querySelectorAll('#subList .subs-row')]
    .filter((r) => r.querySelector('.chk')?.checked)
    .map((r) => r.dataset.clipId));
  return ids.size ? tr.clips.filter((c) => ids.has(c.id)) : [];
}

/** 行内改字幕：点文字变输入框，Enter 存、Esc 取消 */
function subEdit(cue, field) {
  const row = document.querySelector(`#subList .subs-row[data-clip-id="${cue.clip.id}"]`);
  if (!row) return;
  const host = row.querySelector('.x');
  if (host.querySelector('textarea')) return;
  const current = field === 'text2' ? (cue.clip.text2 ?? '') : (cue.clip.text ?? '');
  const ta = document.createElement('textarea');
  ta.className = 'subs-edit';
  ta.rows = 2;
  ta.value = current;
  ta.placeholder = field === 'text2' ? '译文（显示在第二行）' : '字幕文字';
  host.replaceChildren(ta);
  ta.focus();
  ta.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    const next = ta.value.trim();
    if (!ok || next === current) { renderSubList(); return; }
    snapshot();
    if (field === 'text2') {
      if (next) cue.clip.text2 = next; else delete cue.clip.text2;
    } else {
      cue.clip.text = next;
    }
    renderAll();
    save();
    renderSubList();
  };
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  ta.addEventListener('blur', () => finish(true));
}

function subDeleteSelected() {
  const picked = subSelectedClips();
  if (!picked.length) { flash('先在左边勾几条字幕'); return; }
  const ids = new Set(picked.map((c) => c.id));
  snapshot();
  const tr = textTrack();
  tr.clips = tr.clips.filter((c) => !ids.has(c.id));
  renderAll();
  save();
  renderSubList();
  flash(`删掉 ${picked.length} 条字幕`);
}

/** 查找替换：有勾选就只改勾中的，没勾就是全表 */
function subReplaceAll() {
  const find = $('#subFind')?.value ?? '';
  if (!find) { flash('先填要查找的字'); return; }
  const to = $('#subReplace')?.value ?? '';
  const tr = textTrack();
  if (!tr) return;
  const picked = subSelectedClips();
  const targets = picked.length ? picked : tr.clips;
  snapshot();
  let n = 0;
  for (const c of targets) {
    let hit = false;
    if (typeof c.text === 'string' && c.text.includes(find)) {
      c.text = c.text.split(find).join(to).trim();
      hit = true;
    }
    if (typeof c.text2 === 'string' && c.text2.includes(find)) {
      c.text2 = c.text2.split(find).join(to).trim();
      hit = true;
    }
    if (hit) n += 1;
  }
  if (!n) { state.undo.pop(); flash(`没有字幕包含「${find}」`); return; }
  renderAll();
  save();
  renderSubList();
  flash(`改了 ${n} 条字幕`);
}

function replaceCaptions(cues) {
  const track = textTrack();
  if (!track) return;
  snapshot();
  track.clips = cues
    .filter((c) => c.text?.trim())
    .map((c, i) => ({
      id: uid('s'),
      kind: 'text',
      text: c.text.trim(),
      text2: (c.text2 ?? '').trim(),
      start: Math.round(Math.max(0, c.start) * 100) / 100,
      duration: Math.round(Math.max(0.3, c.end - c.start) * 100) / 100,
      ...(Array.isArray(c.words) && c.words.length >= 2 ? { words: c.words } : {}),
      size: 64,
      color: '#ffffff',
      y: 0.82,
      speed: 1,
      keys: [],
      volume: 1,
      transform: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
    }))
    .sort((a, b) => a.start - b.start);
  growDuration();
  renderAll();
  save();
  renderSubList();
}

async function importSrt(file) {
  const text = await file.text();
  const cues = parseSrt(text);
  if (!cues.length) {
    window.alert('没解析出字幕，检查一下是不是标准 SRT。');
    return;
  }
  if (captionCues().length && !window.confirm(`将用 ${cues.length} 条替换现有字幕，继续？`)) return;
  replaceCaptions(cues);
}

function exportSrt() {
  const cues = captionCues();
  if (!cues.length) {
    window.alert('没有字幕可导出。');
    return;
  }
  const blob = new Blob([buildSrt(cues)], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${state.project.name || '字幕'}.srt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function shiftSubs(delta) {
  const track = textTrack();
  if (!track || !track.clips.length) return;
  snapshot();
  for (const clip of track.clips) {
    clip.start = Math.round(Math.max(0, clip.start + delta) * 100) / 100;
  }
  track.clips.sort((a, b) => a.start - b.start);
  growDuration();
  renderAll();
  save();
  renderSubList();
}

function splitSentences(text) {
  return text
    .split(/[\n。！？!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function genFromText(text, per) {
  const parts = splitSentences(text);
  if (!parts.length) return;
  const track = textTrack();
  if (!track) return;
  snapshot();
  const cues = parts.map((p, i) => ({ start: state.time + i * per, end: state.time + (i + 1) * per, text: p }));
  const created = cues.map((c) => ({
    id: uid('s'),
    kind: 'text',
    text: c.text,
    start: Math.round(c.start * 100) / 100,
    duration: Math.round(per * 100) / 100,
    size: 64,
    color: '#ffffff',
    y: 0.82,
    speed: 1,
    keys: [],
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
  }));
  track.clips.push(...created);
  track.clips.sort((a, b) => a.start - b.start);
  growDuration();
  renderAll();
  save();
  renderSubList();
}

/** 识别：取视频轨上最新加的那段素材做人声识别 */
async function recognizeSubtitles() {
  const btn = $('#subAsr');
  const st = $('#subAsrState');
  const videoTracks = state.project.tracks.filter((t) => t.kind === 'video');
  const clip = videoTracks.flatMap((t) => t.clips).filter((c) => c.src).pop();
  if (!clip) {
    st.textContent = '没有可识别的视频片段';
    return;
  }
  const language = $('#subLang').value;
  const model = $('#subModel').value;
  btn.disabled = true;
  const t0 = Date.now();
  st.textContent = `识别中…（${model}，首次会下载模型）`;
  try {
    const wordMode = $('#subWordMode')?.value ?? 'line';
    const wantWords = wordMode === 'split' ? true : wordMode === 'karaoke' ? 'raw' : false;
    const r = await api('/api/asr/transcribe', { path: clip.src, language, model, words: wantWords });
    if (!r.ok) throw new Error(r.error ?? '识别失败');
    if (!r.cues?.length) {
      st.textContent = '没识别出人声';
      return;
    }
    const offset = clip.start - (clip.in ?? 0);
    const cues = r.cues.map((c) => ({
      start: Math.max(0, c.start + offset),
      end: Math.max(0.3, c.end + offset),
      text: c.text,
      // 整句高亮：把词的起止换算成相对这句字幕的偏移
      words: Array.isArray(c.words) && c.words.length >= 2
        ? c.words.map((w) => ({
            text: String(w.word ?? w.text ?? '').trim(),
            start: Math.max(0, (w.start ?? 0) - c.start),
            end: Math.max(0, (w.end ?? 0) - c.start),
          })).filter((w) => w.text)
        : undefined,
    }));
    if (captionCues().length && !window.confirm(`将用识别到的 ${cues.length} 条替换现有字幕，继续？`)) {
      st.textContent = '已取消';
      return;
    }
    replaceCaptions(cues);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    st.textContent = `识别到 ${cues.length} 条${wantWords ? '词' : ''} · ${secs}s · 语言 ${r.language ?? language}`;
  } catch (e) {
    st.textContent = `失败：${e.message}`;
  } finally {
    btn.disabled = false;
  }
}

// ── 模型管理 ────────────────────────────────────────
async function loadAsrModels() {
  const sel = $('#subModel');
  let data;
  try {
    data = await api('/api/asr/models');
  } catch {
    return;
  }
  const models = data.models ?? [];
  const installed = models.filter((m) => m.installed);

  const keep = sel.value;
  sel.innerHTML = '';
  for (const m of models) {
    const o = document.createElement('option');
    o.value = m.id;
    o.textContent = m.installed ? `${m.label}` : `${m.label}（未下载）`;
    o.disabled = !m.installed;
    sel.append(o);
  }
  if (installed.some((m) => m.id === keep)) sel.value = keep;
  else sel.value = installed.some((m) => m.id === 'base') ? 'base' : (installed[0]?.id ?? 'base');

  renderModelRows(models);
}

function renderModelRows(models) {
  const box = $('#asrModelList');
  box.innerHTML = '';
  for (const m of models) {
    const row = document.createElement('div');
    row.className = 'asr-model';
    row.innerHTML = `<b>${m.label}</b><span class="size">${m.sizeMB} MB</span>
      <div class="bar"><i></i></div><span class="state"></span>`;
    const bar = row.querySelector('.bar i');
    const state = row.querySelector('.state');

    if (m.installed) {
      state.textContent = m.bundled ? '随包自带' : '已下载';
      bar.style.width = '100%';
    } else {
      const btn = document.createElement('button');
      btn.className = 'ghost tiny';
      btn.textContent = '下载';
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        state.textContent = '下载中…';
        try {
          const { jobId } = await api('/api/asr/download', { model: m.id });
          for (;;) {
            await new Promise((r) => setTimeout(r, 800));
            const j = await api(`/api/asr/download?id=${jobId}`);
            bar.style.width = `${Math.round((j.progress ?? 0) * 100)}%`;
            state.textContent = `${Math.round((j.progress ?? 0) * 100)}%`;
            if (j.status !== 'running') {
              if (j.status === 'failed') {
                state.textContent = `失败：${String(j.error ?? '').slice(0, 60)}`;
                btn.disabled = false;
              } else {
                await loadAsrModels();
              }
              break;
            }
          }
        } catch (e) {
          state.textContent = `失败：${e.message}`;
          btn.disabled = false;
        }
      });
      state.append(btn);
    }
    box.append(row);
  }
}

// ── 出片 ────────────────────────────────────────────
/** 编码器选择：默认自动，记住上次选择 */
async function initCodecSelect() {
  const sel = $('#tlCodec');
  if (!sel) return;
  const saved = localStorage.getItem('aijian.codec') ?? 'cpu';
  sel.value = saved === 'auto' ? 'auto' : 'cpu';
  try {
    const info = await api('/api/export/codec');
    const opt = sel.querySelector('option[value="auto"]');
    if (info?.usable) {
      opt.textContent = `自动（${String(info.name).replace('h264_', '').toUpperCase()}）`;
    } else {
      opt.textContent = '自动（无硬件）';
      if (sel.value === 'auto') sel.value = 'cpu';
    }
  } catch { /* 拿不到就按默认 */ }
  sel.addEventListener('change', () => {
    localStorage.setItem('aijian.codec', sel.value);
    flash(sel.value === 'auto' ? '出片优先用显卡编码' : '出片用 CPU 编码');
  });
}

/** 导出前先确认画面设置：画幅 / 填充 / 字幕样式 */
/** 导出成功后，在片尾留一个「已出片」标记（同名只保留最新一条） */
function markExported(jobId) {
  const p = state.project;
  if (!p) return;
  const d = new Date();
  const pad = (x) => String(x).padStart(2, '0');
  p.markers = (p.markers ?? []).filter((m) => !String(m.label ?? '').startsWith('已出片'));
  p.markers.push({
    id: uid('m'),
    t: Math.round(Math.max(0, (p.duration ?? 0) - 0.06) * 100) / 100,
    label: `已出片 ${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
    jobId: jobId ?? undefined,
  });
  p.markers.sort((a, b) => a.t - b.t);
  renderRuler();
  renderMarkerList();
  renderMinimap();
  save();
  const mine = p.markers.find((m) => jobId && m.jobId === jobId) ?? p.markers[p.markers.length - 1];
  requestAnimationFrame(() => {
    const rows = [...document.querySelectorAll('#tlMarkerList .mk-row')];
    const row = rows.find((r) => (r.querySelector('.mk-time')?.textContent ?? '').startsWith('已出片'));
    if (!row) return;
    rows.forEach((r) => r.classList.remove('mk-just'));
    row.classList.add('mk-just');
    row.scrollIntoView({ block: 'nearest' });
  });
  if (mine) {
    setTime(mine.t);
    const scroller = $('#tlScroll');
    if (scroller) {
      scroller.scrollLeft = Math.max(0, mine.t * state.zoom - (scroller.clientWidth - LABEL_W) * 0.7);
      positionPlayhead();
      renderMinimap();
    }
  }
}

/** 工程体检：返回 [{ text, t }] */
function healthIssues() {
  const p = state.project;
  const out = [];
  if (!p) return out;
  for (const track of p.tracks) {
    const clips = [...(track.clips ?? [])].sort((a, b) => a.start - b.start);
    for (let i = 1; i < clips.length; i += 1) {
      const a = clips[i - 1];
      const b = clips[i];
      const gap = b.start - (a.start + a.duration);
      if (gap > 0.5) out.push({ text: `${track.name} 在 ${(a.start + a.duration).toFixed(2)}s 后有 ${gap.toFixed(2)}s 空隙`, t: a.start + a.duration });
      if (gap < -0.05) out.push({ text: `${track.name} 在 ${b.start.toFixed(2)}s 处重叠 ${(-gap).toFixed(2)}s`, t: b.start });
    }
    if (!clips.length) out.push({ text: `空轨：${track.name}`, t: 0 });
  }
  const audio = p.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips ?? []);
  const silent = audio.filter((c) => c.muted || (c.volume ?? 1) <= 0.001);
  for (const c of silent) out.push({ text: `「${c.label ?? '音频'}」被静音（${c.start.toFixed(1)}s 起）`, t: c.start });
  const texts = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips ?? []);
  for (const c of texts) {
    const chars = String(c.text ?? '').length;
    if (chars >= 12 && chars / Math.max(0.4, c.duration) > 11) out.push({ text: `字幕偏快：${String(c.text ?? '').slice(0, 10)}…（${c.start.toFixed(1)}s）`, t: c.start });
  }
  return out;
}

/** 导出前体检：空轨、字幕太快、音频被静音 */
function preflight() {
  const p = state.project;
  const issues = [];
  const empty = p.tracks.filter((t) => !(t.clips ?? []).length);
  if (empty.length) issues.push(`${empty.length} 条空轨（${empty.map((t) => t.name).slice(0, 3).join('、')}）`);
  const texts = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips ?? []);
  const fast = texts.filter((c) => {
    const chars = String(c.text ?? '').length;
    return chars >= 12 && chars / Math.max(0.4, c.duration) > 11;
  });
  if (fast.length) issues.push(`${fast.length} 条字幕偏快（超过 11 字/秒，最长一条 ${String(fast[0].text ?? '').slice(0, 10)}…）`);
  const audioClips = p.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips ?? []);
  const silent = audioClips.filter((c) => c.muted || (c.volume ?? 1) === 0);
  if (!audioClips.length) issues.push('整片没有音频');
  else if (silent.length) issues.push(`${silent.length} 段音频被静音或音量为 0`);
  const over = p.tracks.flatMap((t) => t.clips ?? []).filter((c) => c.start + c.duration > p.duration + 0.01);
  if (over.length) issues.push(`${over.length} 段超出工程时长`);
  return issues;
}

function openExportDialog() {
  const d = $('#exportDialog');
  if (!d) { exportVideo(); return; }
  $('#exAspect').value = state.project?.aspect ?? '';
  $('#exFit').value = state.project?.fit ?? 'contain';
  $('#exStyle').value = state.project?.captionStyle ?? 'plain';
  d.showModal();
  runPreflight();
}

/** 导出前体检：把问题列在对话框里，有硬错误就先不让导出 */
async function runPreflight() {
  const box = $('#exCheck');
  const start = $('#exStart');
  if (!box) return;
  box.innerHTML = '<p class="hint">正在体检…</p>';
  try {
    const r = await api('/api/projects/check', { project: state.project });
    const rows = [
      ...(r.errors ?? []).map((x) => ({ ...x, level: 'error' })),
      ...(r.warnings ?? []).map((x) => ({ ...x, level: 'warn' })),
      ...(r.hints ?? []).map((x) => ({ ...x, level: 'hint' })),
    ];
    if (!rows.length) {
      box.innerHTML = `<p class="ok-line">✓ 体检通过：${r.clips} 个片段 / ${r.tracks} 条轨 / ${Number(r.duration).toFixed(1)}s</p>`;
    } else {
      box.innerHTML = '';
      const head = document.createElement('p');
      head.className = 'hint';
      head.textContent = r.errors?.length
        ? `${r.errors.length} 个问题必须先修，${r.warnings?.length ?? 0} 个提醒`
        : `${r.warnings?.length ?? 0} 个提醒，${r.hints?.length ?? 0} 条提示`;
      box.append(head);
      const list = document.createElement('div');
      list.className = 'export-check-list';
      for (const row of rows) {
        const line = document.createElement('button');
        line.type = 'button';
        line.className = `export-check-row ${row.level}`;
        line.innerHTML = `<i></i><span>${escapeHtml(row.msg)}</span>`;
        if (row.clipId) {
          line.title = '点一下定位到这个片段';
          line.addEventListener('click', () => {
            state.selected = { trackId: row.trackId, clipId: row.clipId };
            state.extra.clear();
            renderAll();
            $('#exportDialog').close();
          });
        } else {
          line.disabled = true;
        }
        list.append(line);
      }
      box.append(list);
    }
    if (start) {
      const bad = (r.errors ?? []).length;
      start.disabled = bad > 0;
      start.textContent = bad > 0 ? `先修 ${bad} 个问题` : '开始导出';
    }
  } catch (e) {
    if (box) box.innerHTML = `<p class="hint">体检失败：${escapeHtml(e.message)}</p>`;
    if (start) { start.disabled = false; start.textContent = '开始导出'; }
  }
}

async function exportVideo() {
  if (state.exporting) return;
  state.exporting = true;
  const bar = $('#tlExportBar');
  const fill = $('#tlExportFill');
  const text = $('#tlExportText');
  const link = $('#tlExportLink');
  const revealBtn = $('#tlExportReveal');
  const cancelBtn = $('#tlExportCancel');
  bar.hidden = false;
  link.hidden = true;
  if (revealBtn) { revealBtn.hidden = true; revealBtn.onclick = null; revealBtn.textContent = '打开文件夹'; }
  fill.style.width = '0%';
  text.textContent = '导出中…';
  let jobId = null;
  if (cancelBtn) {
    cancelBtn.hidden = false;
    cancelBtn.disabled = false;
    cancelBtn.onclick = async () => {
      if (!jobId) return;
      cancelBtn.disabled = true;
      text.textContent = '正在取消…';
      try { await api('/api/export/cancel', { id: jobId }); } catch { /* 作业可能已经结束 */ }
    };
  }

  try {
    const codec = $('#tlCodec')?.value === 'auto' ? 'auto' : 'cpu';
    const started = await api('/api/export/start', { project: state.project, codec });
    jobId = started.jobId;
    for (;;) {
      await new Promise((r) => setTimeout(r, 450));
      const j = await api(`/api/export/job?id=${jobId}`);
      fill.style.width = `${Math.round((j.progress ?? 0) * 100)}%`;
      const fps = state.project?.fps ?? 30;
      const totalFrames = Math.max(1, Math.round((state.project?.duration ?? 0) * fps));
      text.textContent = j.status === 'done'
        ? '导出完成'
        : j.status === 'cancelled'
          ? '已取消'
          : j.status === 'failed'
            ? `导出失败：${String(j.error ?? '').slice(0, 160)}`
            : `导出中… ${Math.round((j.progress ?? 0) * 100)}% · ${Math.round((j.t ?? 0) * fps)}/${totalFrames} 帧`;
      if (j.status !== 'running') {
        if (j.status === 'done' && j.file) {
          link.href = j.file;
          link.hidden = false;
          if (revealBtn) {
            revealBtn.hidden = false;
            revealBtn.onclick = () => api('/api/export/reveal', { id: jobId })
              .catch((e) => flash('打开文件夹失败：' + e.message));
          }
          if ($('#exAutoOpen')?.checked) api('/api/export/reveal', { id: jobId }).catch(() => {});
          markExported(jobId);
          if (typeof j.duration === 'number' && state.project?.duration) {
            const diff = j.duration - state.project.duration;
            if (Math.abs(diff) > 0.3) {
              flash(`成片 ${j.duration.toFixed(1)}s · 工程 ${state.project.duration.toFixed(1)}s（差 ${diff.toFixed(1)}s，检查一下结尾）`);
            } else {
              flash(`导出完成 ${j.duration.toFixed(1)}s（与工程时长相符）`);
            }
          }
          if (j.path) {
            navigator.clipboard?.writeText(j.path).then(() => flash('成片路径已复制到剪贴板')).catch(() => {});
            const copyName = $('#tlExportCopyName');
            if (copyName) {
              const name = String(j.path).split(/[\\/]/).pop() ?? '';
              copyName.hidden = false;
              copyName.onclick = () => {
                navigator.clipboard?.writeText(name)
                  .then(() => {
                    const tip = $('#tlExportCopyTip');
                    if (tip) {
                      tip.textContent = `已复制 ${name}`;
                      tip.hidden = false;
                      clearTimeout(tip._t);
                      tip._t = setTimeout(() => { tip.hidden = true; }, 2400);
                    }
                    flash(`已复制文件名 ${name}`);
                  })
                  .catch(() => flash('复制失败'));
              };
            }
          }
        }
        break;
      }
    }
  } catch (e) {
    text.textContent = `导出失败：${e.message}`;
  } finally {
    state.exporting = false;
    if (cancelBtn) { cancelBtn.hidden = true; cancelBtn.onclick = null; }
    refreshProjects();   // 出片后工程卡片要标「已出片」
  }
}

// ── 事件 ────────────────────────────────────────────
function boot() {
  $('#tlNew')?.addEventListener('click', () => setProject(newProject()));
  $('#tlAspect')?.addEventListener('change', () => {
    snapshot();
    const v = $('#tlAspect').value;
    if (v) state.project.aspect = v; else delete state.project.aspect;
    renderAll();
    save();
    flash(v ? `画幅：${v}` : '画幅：跟随工程');
  });
  $('#tlFit')?.addEventListener('change', () => {
    snapshot();
    state.project.fit = $('#tlFit').value;
    renderAll();
    save();
    flash(`填充：${$('#tlFit').value === 'cover' ? '铺满裁切' : '留黑'}`);
  });

  $('#tlName').addEventListener('input', () => {
    if (state.project) { state.project.name = $('#tlName').value; save(); }
  });
  $('#tlAddMedia').addEventListener('click', addMedia);
  $('#tlCheckMedia')?.addEventListener('click', checkMissingMedia);
  // 拖放区：拖文件进来导入，点一下打开文件选择
  const drop = $('#tlDrop');
  if (drop) {
    drop.addEventListener('click', () => $('#tlFileInput')?.click());
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('on'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('on'));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      drop.classList.remove('on');
      if (e.dataTransfer?.files?.length) importLocalFiles([...e.dataTransfer.files]);
    });
  }
  // 更多：收起不常用工具
  $('#tlMore')?.addEventListener('click', () => document.body.classList.toggle('tools-on'));
  document.querySelectorAll('#tlSteps button').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#tlSteps button').forEach((x) => x.classList.toggle('on', x === b));
      const step = b.dataset.step;
      if (step === 'export') { $('#tlExport')?.click(); return; }
      if (step === 'ai' || step === 'insp') {
        document.querySelector(`.tl-assist-tabs button[data-assist="${step === 'ai' ? 'chat' : 'insp'}"]`)?.click();
        return;
      }
      document.querySelector('.tl-side')?.scrollTo({ top: 0, behavior: 'smooth' });
      $('#tlDrop')?.classList.add('pulse');
      setTimeout(() => $('#tlDrop')?.classList.remove('pulse'), 900);
    });
  });
  $('#tlLibraryOpen')?.addEventListener('click', openLibrary);
  // 左侧素材分类：音乐/音效/贴纸直接开素材库对应分类
  document.querySelectorAll('#assetTabs button').forEach((b) => {
    b.addEventListener('click', async () => {
      document.querySelectorAll('#assetTabs button').forEach((x) => x.classList.toggle('on', x === b));
      const tab = b.dataset.tab;
      if (tab === 'media') { $('#tlDrop')?.scrollIntoView({ block: 'nearest' }); return; }
      if (tab === 'text') { flash('在字幕轨左侧点「＋ 字幕」即可加一条文字'); return; }
      if (!state.library) await openLibrary(); else openLibrary();
      const label = { music: '音乐', sfx: '音效', sticker: '贴纸' }[tab];
      const btn = [...document.querySelectorAll('#libTabs .lib-tab')].find((x) => x.textContent.startsWith(label));
      btn?.click();
    });
  });
  $('#libClose')?.addEventListener('click', () => { $('#libPanel').hidden = true; if (libAudio) { libAudio.pause(); libAudio = null; } });
  $('#libSearch')?.addEventListener('input', () => renderLibList(true));
  $('#libRecentClear')?.addEventListener('click', () => {
    localStorage.removeItem(LIB_RECENT_KEY);
    if (state.libCat === 'recent') state.libCat = 'all';
    renderLibTabs();
    renderLibList(true);
    flash('最近使用记录已清空');
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#libPanel')?.hidden) { $('#libPanel').hidden = true; if (libAudio) { libAudio.pause(); libAudio = null; } }
  });
  $('#tlVersions')?.addEventListener('click', openVersions);
  $('#tlPickFile')?.addEventListener('click', () => $('#tlFileInput')?.click());
  $('#tlFileInput')?.addEventListener('change', (e) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (files.length) importLocalFiles(files);
  });
  // 整页都能接住从资源管理器拖进来的文件
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
  });
  window.addEventListener('drop', async (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    await importLocalFiles([...e.dataTransfer.files]);
  });
  $('#tlMediaPath').addEventListener('keydown', (e) => { if (e.key === 'Enter') addMedia(); });

  canvas.addEventListener('pointerdown', (e) => {
    if (!state.maskDraw) return;
    const r = canvas.getBoundingClientRect();
    const x = Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * 1000) / 1000;
    const y = Math.round(clamp((e.clientY - r.top) / r.height, 0, 1) * 1000) / 1000;
    state.maskDraw.points.push([x, y]);
    draw();
  });
  canvas.addEventListener('dblclick', () => { if (state.maskDraw) commitMaskDraw(); });
  window.addEventListener('keydown', (e) => {
    if (!state.maskDraw) return;
    if (e.key === 'Enter') { e.preventDefault(); commitMaskDraw(); }
    else if (e.key === 'Escape') { e.preventDefault(); cancelMaskDraw(); }
  });
  {
    const playBtn = $('#tlPlay');
    let holdTimer = null;
    let longPressed = false;
    let swallowClick = false;
    const startHold = () => {
      longPressed = false;
      if (holdTimer) clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        longPressed = true;
        playRate = 0.5;
        if (!state.playing) togglePlay();
        playBtn.classList.add('slow');
        renderTransport();
        flash('0.5× 慢放（松手恢复）');
      }, 400);
    };
    const endHold = () => {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      if (!longPressed) return;
      playRate = 1;
      playBtn.classList.remove('slow');
      renderTransport();
      swallowClick = true;
      flash('恢复 1×');
      setTimeout(() => { swallowClick = false; }, 80);
    };
    playBtn.addEventListener('pointerdown', startHold);
    playBtn.addEventListener('pointerup', endHold);
    playBtn.addEventListener('pointerleave', endHold);
    playBtn.addEventListener('click', () => {
      if (swallowClick) { swallowClick = false; return; }
      togglePlay();
    });
  }
  // 中键拖动 / Shift+滚轮：手动横向平移时间线（拖播放头到边缘也会自动滚）
  {
    const scroll = $('#tlScroll');
    let panning = null;
    scroll?.addEventListener('pointerdown', (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      panning = { x0: e.clientX, s0: scroll.scrollLeft };
      document.body.classList.add('tl-dragging');
      const move = (ev) => { if (panning) scroll.scrollLeft = panning.s0 - (ev.clientX - panning.x0); };
      const up = () => {
        panning = null;
        document.body.classList.remove('tl-dragging');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    scroll?.addEventListener('wheel', (e) => {
      // 触控板横向滑动用 deltaX；Shift+滚轮也横向
      const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
      if (!dx) return;
      e.preventDefault();
      scroll.scrollLeft += dx;
    }, { passive: false });
  }
  // 时间线空白处右键：加轨道 / 粘贴 / 跳片头片尾 / 加标记
  $('#tlTracks')?.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.tl-clip')) return;   // 片段有自己的菜单
    const lane = e.target.closest('.tl-lane');
    if (!lane && !e.target.closest('.tl-track')) return;
    e.preventDefault();
    const rect = lane?.getBoundingClientRect();
    openTimelineMenu(e, rect ? Math.max(0, (e.clientX - rect.left) / state.zoom) : null);
  });
  $('#tlRuler')?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const rect = $('#tlRuler').getBoundingClientRect();
    openTimelineMenu(e, Math.max(0, (e.clientX - rect.left) / state.zoom));
  });
  $('#tlTime')?.addEventListener('dblclick', () => setTime(0));
  $('#tlDur')?.addEventListener('dblclick', () => setTime(state.project?.duration ?? 0));
  $('#tlDelete').addEventListener('click', () => deleteSelected(false));
  $('#tlRipple').addEventListener('click', () => deleteSelected(true));
  $('#tlSplit').addEventListener('click', splitAtPlayhead);
  $('#tlMarker').addEventListener('click', addMarker);
  $('#tlTransition').addEventListener('click', addTransition);
  $('#tlUndo').addEventListener('click', undo);
  $('#tlRedo').addEventListener('click', redo);
  $('#tlZoomIn').addEventListener('click', () => setZoom(state.zoom * 1.4));
  $('#tlZoomOut').addEventListener('click', () => setZoom(state.zoom / 1.4));
  $('#tlZoomFit').addEventListener('click', fitZoom);
  // ? 打开快捷键面板
  document.querySelectorAll('[data-close-help]').forEach((b) => b.addEventListener('click', () => $('#helpDialog')?.close()));
  // 帮助面板里点一行就执行（边看边试）
  const recentKey = 'aijian.recentActs';
  const lastKey = 'aijian.actLast';
  const readRecent = () => {
    try { return JSON.parse(localStorage.getItem(recentKey) ?? '[]'); } catch { return []; }
  };
  const pushRecent = (text) => {
    const list = readRecent().filter((x) => x !== text);
    list.unshift(text);
    localStorage.setItem(recentKey, JSON.stringify(list.slice(0, 6)));
  };
  const countKey = 'aijian.actCounts';
  const readCounts = () => {
    try { return JSON.parse(localStorage.getItem(countKey) ?? '{}'); } catch { return {}; }
  };
  const bumpCount = (text) => {
    const counts = readCounts();
    counts[text] = (counts[text] ?? 0) + 1;
    localStorage.setItem(countKey, JSON.stringify(counts));
    const last = readLast();
    last[text] = Date.now();
    localStorage.setItem(lastKey, JSON.stringify(last));
    const times = readTimes();
    const arr = (times[text] ?? []).concat(Date.now()).slice(-8);
    times[text] = arr;
    localStorage.setItem(timesKey, JSON.stringify(times));
  };
  const timesKey = 'aijian.actTimes';
  const readTimes = () => {
    try { return JSON.parse(localStorage.getItem(timesKey) ?? '{}'); } catch { return {}; }
  };
  const readLast = () => {
    try { return JSON.parse(localStorage.getItem(lastKey) ?? '{}'); } catch { return {}; }
  };
  const ago = (ts) => {
    if (!ts) return '';
    const diff = Math.max(0, Date.now() - ts);
    const min = Math.floor(diff / 60000);
    if (min < 1) return '刚刚';
    if (min < 60) return `${min} 分钟前`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} 小时前`;
    return `${Math.floor(h / 24)} 天前`;
  };
  const renderFrequent = () => {
    const box = document.querySelector('#helpFrequent');
    if (!box) return;
    const counts = readCounts();
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    box.innerHTML = '';
    box.hidden = !top.length;
    if (!top.length) return;
    const head = document.createElement('b');
    head.textContent = '最常用';
    const wrap = document.createElement('div');
    wrap.className = 'help-recent-list';
    const last = readLast();
    const times = readTimes();
    const avgOf = (text) => {
      const arr = (times[text] ?? []).slice(-6);
      if (arr.length < 2) return '';
      const gaps = [];
      for (let i = 1; i < arr.length; i += 1) gaps.push(arr[i] - arr[i - 1]);
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const min = Math.round(avg / 60000);
      if (min < 1) return '均不到 1 分钟/次';
      if (min < 60) return `均 ${min} 分钟/次`;
      return `均 ${Math.round(min / 60)} 小时/次`;
    };
    for (const [text, num] of top) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'help-recent-chip help-freq-chip';
      const when = ago(last[text]);
      chip.textContent = when ? `${text} · ${num} · ${when}` : `${text} · ${num}`;
      const avg = avgOf(text);
      chip.title = [when ? `上次使用：${when}` : '', avg].filter(Boolean).join(' · ');
      chip.addEventListener('click', () => {
        const row = [...document.querySelectorAll('#helpDialog [data-act]')].find((el) => el.textContent.trim() === text);
        if (row) row.click();
      });
      wrap.append(chip);
    }
    box.append(head, wrap);
  };
  const syncResetLabel = () => {
    const resetBtn = document.querySelector('#helpResetCounts');
    if (!resetBtn) return;
    const num = Object.keys(readCounts()).length;
    resetBtn.textContent = num ? `重置统计 · ${num}` : '重置统计';
  };
  syncResetLabel();
  const usageBtn = document.querySelector('#helpUsage');
  if (usageBtn) {
    usageBtn.addEventListener('click', () => openUsageDialog());
  }
  const exportBtn = document.querySelector('#helpExportTxt');
  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      const hasStats = Object.keys(readCounts()).length > 0;
      let onlyCommon = false;
      let onlyToday = false;
      if (hasStats) {
        const pick = await window.askForm?.({
          title: '导出小抄',
          message: '要导哪些内容？',
          okText: '导出',
          fields: [{
            name: 'scope',
            label: '范围',
            type: 'select',
            value: 'all',
            options: [
              { value: 'all', label: '全部（含四栏快捷键）' },
              { value: 'common', label: '只导「最常用 / 最近用过」' },
              { value: 'today', label: '只导「今天用过的」' },
            ],
          }],
        });
        if (!pick) return;
        onlyCommon = pick.scope === 'common';
        onlyToday = pick.scope === 'today';
      }
      const lines = ['ai剪 快捷键小抄', ''];
      if (onlyToday) {
        const times = readTimes();
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        const today = Object.entries(times)
          .map(([k, arr]) => [k, (arr ?? []).filter((t) => t >= start.getTime()).length])
          .filter(([, num]) => num > 0)
          .sort((a, b) => b[1] - a[1]);
        lines.push(`【今天用过的（${today.reduce((s, [, num]) => s + num, 0)} 次）】`);
        if (!today.length) lines.push('  （今天还没有记录）');
        for (const [text, num] of today) lines.push(`  ${text} · ${num} 次`);
        lines.push('');
      }
      const freqChips = onlyToday ? [] : [...document.querySelectorAll('#helpFrequent .help-freq-chip')];
      if (freqChips.length) {
        lines.push('【最常用】');
        for (const c of freqChips) lines.push(`  ${c.textContent.trim()}`);
        lines.push('');
      }
      const recentChips = [...document.querySelectorAll('#helpRecent .help-recent-chip')];
      if (recentChips.length) {
        lines.push('【最近用过】');
        for (const c of recentChips) lines.push(`  ${c.textContent.trim()}`);
        lines.push('');
      }
      if (!onlyCommon && !onlyToday) {
        for (const sec of document.querySelectorAll('#helpDialog .help-sec')) {
          const title = sec.querySelector('b')?.textContent ?? '';
          lines.push(`【${title}】`);
          for (const row of sec.querySelectorAll('div')) lines.push(`  ${row.textContent.trim()}`);
          lines.push('');
        }
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'ai剪-快捷键小抄.txt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      flash('小抄已导出');
    });
  }
  const resetBtn = document.querySelector('#helpResetCounts');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      localStorage.removeItem(countKey);
      localStorage.removeItem(recentKey);
      localStorage.removeItem(lastKey);
      localStorage.removeItem(timesKey);
      renderFrequent();
      renderRecent();
      syncResetLabel();
      flash('统计已重置');
    });
  }
  document.addEventListener('aijian:help-open', () => {});
  renderFrequent();
  const renderRecent = () => {
    const box = document.querySelector('#helpRecent');
    if (!box) return;
    const list = readRecent();
    box.innerHTML = '';
    box.hidden = !list.length;
    if (!list.length) return;
    const head = document.createElement('b');
    head.textContent = '最近用过';
    const wrap = document.createElement('div');
    wrap.className = 'help-recent-list';
    for (const text of list) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'help-recent-chip';
      chip.textContent = text;
      chip.addEventListener('click', () => {
        const row = [...document.querySelectorAll('#helpDialog [data-act]')].find((el) => el.textContent.trim() === text);
        if (row) row.click();
      });
      wrap.append(chip);
    }
    box.append(head, wrap);
  };
  renderRecent();
  document.addEventListener('aijian:help-open', () => { syncResetLabel(); renderFrequent(); renderRecent(); });
  const helpActs = {
    play: () => { togglePlay(); },
    back: () => transportKey('j'),
    fwd: () => transportKey('l'),
    home: () => setTime(0),
    end: () => setTime(state.project?.duration ?? 0),
    split: () => splitAtPlayhead(),
    blade: () => { state.blade = !state.blade; renderTransport(); flash(state.blade ? '剃刀开' : '剃刀关'); },
    marker: () => addMarker(),
    undo: () => undo(),
    fit: () => fitZoom(),
    help: () => {},
    replace: () => { $('#helpDialog')?.close(); openSubsReplace(); },
  };
  // 帮助面板搜索过滤
  const helpSearch = document.querySelector('#helpSearch');
  if (helpSearch) {
    helpSearch.addEventListener('input', () => {
      const q = helpSearch.value.trim().toLowerCase();
      for (const sec of document.querySelectorAll('#helpDialog .help-sec')) {
        let shown = 0;
        for (const row of sec.querySelectorAll('div')) {
          const hit = !q || row.textContent.toLowerCase().includes(q);
          row.hidden = !hit;
          if (hit) shown += 1;
        }
        sec.hidden = shown === 0;
      }
    });
  }
  document.querySelectorAll('#helpDialog [data-act]').forEach((el) => {
    el.addEventListener('click', () => {
      const fn = helpActs[el.dataset.act];
      if (!fn) return;
      fn();
      if (el.dataset.act !== 'help') {
        pushRecent(el.textContent.trim());
        bumpCount(el.textContent.trim());
        renderFrequent();
        renderRecent();
        syncResetLabel();
        flash(`试了一下：${el.textContent.trim()}`);
      }
    });
  });
  $('#tlBlade').addEventListener('click', () => { state.blade = !state.blade; renderTransport(); });
  $('#tlSnap')?.addEventListener('click', () => { state.snap = !state.snap; renderTransport(); });
  // 导出前先确认画幅 / 填充 / 字幕样式（确认后才真正出片）
  $('#tlHealth')?.addEventListener('click', () => {
    const issues = healthIssues();
    const dlg = document.querySelector('#healthDialog');
    const body = document.querySelector('#healthBody');
    if (!dlg || !body) { flash(issues.length ? `工程有 ${issues.length} 项提示` : '工程没问题'); return; }
    body.innerHTML = '';
    if (!issues.length) {
      body.innerHTML = '<p class="hint">没发现问题：没有空隙/重叠，音频音量正常，字幕语速也在范围内。</p>';
    } else {
      for (const item of issues) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'health-row';
        row.textContent = item.text;
        row.addEventListener('click', () => {
          setTime(item.t);
          const scroller = $('#tlScroll');
          if (scroller) {
            scroller.scrollLeft = Math.max(0, item.t * state.zoom - (scroller.clientWidth - LABEL_W) * 0.4);
            positionPlayhead();
          }
          dlg.close();
        });
        body.append(row);
      }
    }
    dlg.querySelectorAll('[data-close-health]').forEach((b) => { b.onclick = () => dlg.close(); });
    dlg.showModal();
  });
  $('#tlExportChip')?.addEventListener('click', () => {
    api('/api/export/reveal', { folder: true }).then(() => flash('已打开导出文件夹')).catch(() => flash('打开文件夹失败'));
  });
  $('#tlExport').addEventListener('click', async () => {
    const issues = preflight();
    if (issues.length) {
      const go = await window.askConfirm?.(`导出前检查到 ${issues.length} 项：\n· ${issues.join('\n· ')}\n\n照样导出吗？`, { title: '导出前检查', okText: '照样导出', cancelText: '回去改' });
      if (go === false) return;
    }
    openExportDialog();
  });
  // 「出完自动打开文件夹」记在本地，下次打开还是上次的选择
  const autoOpen = $('#exAutoOpen');
  if (autoOpen) {
    autoOpen.checked = localStorage.getItem('aijian.autoOpen') === '1';
    autoOpen.addEventListener('change', () => localStorage.setItem('aijian.autoOpen', autoOpen.checked ? '1' : '0'));
  }
  $('#exCancel')?.addEventListener('click', () => $('#exportDialog').close());
  $('#exStart')?.addEventListener('click', () => {
    snapshot();
    const aspect = $('#exAspect').value;
    if (aspect) state.project.aspect = aspect; else delete state.project.aspect;
    const fit = $('#exFit').value;
    state.project.fit = fit;
    state.project.captionStyle = $('#exStyle').value;
    syncAspectControls();
    const styleSel = $('#subStyle');
    if (styleSel) styleSel.value = state.project.captionStyle;
    renderAll();
    save();

    // 勾了额外画幅就排队一起出；一个都没勾就走原来的单版本导出
    const extras = [...document.querySelectorAll('.exv:checked')].map((b) => b.value);
    const ratioOf = (w, h) => {
      const r = w / h;
      if (Math.abs(r - 16 / 9) < 0.03) return '16:9';
      if (Math.abs(r - 9 / 16) < 0.03) return '9:16';
      if (Math.abs(r - 1) < 0.03) return '1:1';
      if (Math.abs(r - 4 / 5) < 0.03) return '4:5';
      return 'src';
    };
    const baseAspect = aspect || ratioOf(state.project.width || 16, state.project.height || 9);
    const variants = [{ aspect: aspect || '', fit }];
    const seen = new Set([baseAspect]);
    for (const a of extras) {
      if (seen.has(a)) continue;   // 和原画幅一样就不重复出一遍
      seen.add(a);
      variants.push({ aspect: a, fit });
    }

    $('#exportDialog').close();
    if (variants.length > 1) batchExport(variants);
    else exportVideo();
  });
  initCodecSelect();
  $('#tlPack').addEventListener('click', packSequence);
  $('#tlExplode').addEventListener('click', explodeSequence);
  $('#tlGroup').addEventListener('click', groupSelection);
  $('#tlUngroup').addEventListener('click', ungroupSelection);
  $('#tlAuto').addEventListener('click', autoFilm);
  $('#tlMusic').addEventListener('click', autoMusic);
  $('#tlProxy').addEventListener('click', makeProxies);
  $('#tlBatch').addEventListener('click', () => {
    // 以前是 window.prompt（Electron 不支持，点了没反应）；现在走导出对话框里那排勾选
    const any = document.querySelector('.exv:checked');
    if (!any) document.querySelector('.exv[value="9:16"]')?.click();
    openExportDialog();
  });
  $('#tlAlbum').addEventListener('click', makeAlbum);
  $('#tlMeters').addEventListener('click', showMeters);

  // 字幕工作台
  $('#tlSubs').addEventListener('click', openSubs);
  $('#subClose').addEventListener('click', () => $('#subDialog').close());
  $('#subExport').addEventListener('click', exportSrt);
  $('#subAsr').addEventListener('click', recognizeSubtitles);
  $('#subModels').addEventListener('click', () => {
    const box = $('#asrModelList');
    box.hidden = !box.hidden;
  });
  $('#subShiftGo').addEventListener('click', () => {
    const delta = Number($('#subShift').value) || 0;
    if (!delta) return;
    shiftSubs(delta);
  });
  const styleSel = $('#subStyle');
  if (styleSel) {
    styleSel.value = state.project?.captionStyle ?? 'plain';
    styleSel.addEventListener('change', () => {
      snapshot();
      state.project.captionStyle = styleSel.value;
      renderAll();
      save();
      flash(`字幕样式：${styleSel.selectedOptions[0].textContent}`);
    });
  }
  $('#subGen').addEventListener('click', () => {
    const text = $('#subText').value;
    const per = Math.max(0.5, Number($('#subPer').value) || 3);
    if (!text.trim()) return;
    genFromText(text, per);
    $('#subText').value = '';
  });
  $('#subImport').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) importSrt(file);
    e.target.value = '';
  });
  // 字幕批量：全选 / 勾选联动 / 删除选中 / 查找替换
  $('#subAll')?.addEventListener('change', (e) => {
    for (const b of document.querySelectorAll('#subList .subs-row .chk')) b.checked = e.target.checked;
  });
  $('#subList')?.addEventListener('change', (e) => {
    if (e.target.classList?.contains('chk')) syncSubAll();
  });
  $('#subDelSel')?.addEventListener('click', subDeleteSelected);
  $('#subReplaceGo')?.addEventListener('click', subReplaceAll);

  $('#tlRuler').addEventListener('pointerdown', beginScrub);
  // 整条播放头竖线都能拖，不用非得抓标尺
  $('#tlPlayhead')?.addEventListener('pointerdown', beginScrub);
  $('#tlScroll').addEventListener('scroll', () => { positionPlayhead(); renderMinimap(); });
  // 迷你刻度条：点哪儿跳哪儿
  // 迷你条右键：音频闪避（duck）快捷开关
  $('#tlMinimap')?.addEventListener('contextmenu', (e) => {
    const p = state.project;
    if (!p) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const t = clamp(((e.clientX - rect.left) / rect.width) * p.duration, 0, p.duration);
    const audioClips = p.tracks.filter((x) => x.kind === 'audio').flatMap((x) => x.clips ?? []);
    const hit = audioClips.find((c) => t >= c.start && t <= c.start + c.duration) ?? null;
    const ducked = audioClips.filter((c) => c.duck);
    closeTrackMenu();
    const menu = document.createElement('div');
    menu.className = 'tl-menu';
    const item = (label, fn, cls = '') => {
      const b = document.createElement('button');
      b.textContent = label;
      if (cls) b.className = cls;
      b.addEventListener('click', () => { closeTrackMenu(); fn(); });
      menu.append(b);
      return b;
    };
    item(hit?.duck ? `关闭「${hit.label ?? '音频'}」的自动压低` : hit ? `开启「${hit.label ?? '音频'}」的自动压低` : '这里没有音频片段', () => {
      if (!hit) { flash('这里没有音频片段'); return; }
      snapshot();
      if (hit.duck) { delete hit.duck; hit.volume = 1; } else { hit.duck = true; hit.volume = Math.min(hit.volume ?? 1, 0.35); }
      renderAll();
      save();
      flash(hit.duck ? '已开启自动压低' : '已关闭自动压低');
    });
    if (hit) {
      item(`跳到这条的开头（${hit.start.toFixed(2)}s）`, () => {
        setTime(hit.start);
        const scroller = $('#tlScroll');
        if (scroller) {
          scroller.scrollLeft = Math.max(0, hit.start * state.zoom - (scroller.clientWidth - LABEL_W) * 0.3);
          positionPlayhead();
        }
      });
      item(`跳到这条的结尾（${(hit.start + hit.duration).toFixed(2)}s）`, () => {
        const end = hit.start + hit.duration;
        setTime(end);
        const scroller = $('#tlScroll');
        if (scroller) {
          scroller.scrollLeft = Math.max(0, end * state.zoom - (scroller.clientWidth - LABEL_W) * 0.7);
          positionPlayhead();
        }
      });
    }
    if (hit) {
      const bumpVol = (delta) => {
        snapshot();
        const next = Math.max(0, Math.min(1, Math.round(((hit.volume ?? 1) + delta) * 100) / 100));
        hit.volume = next;
        renderAll();
        save();
        flash(`${hit.label ?? '音频'} 音量 ${Math.round(next * 100)}%`);
      };
      const volNow = (hit.volume ?? 1);
      const plusItem = item(`音量 +10%（现在 ${Math.round(volNow * 100)}%）`, () => bumpVol(0.1));
      if (volNow >= 0.999) { plusItem.disabled = true; plusItem.title = '已经是 100%'; }
      const minusItem = item(`音量 −10%（现在 ${Math.round(volNow * 100)}%）`, () => bumpVol(-0.1));
      if (volNow <= 0.001) { minusItem.disabled = true; minusItem.title = '已经是 0%'; }
      item(hit.muted ? '取消静音这条' : '静音这条', () => {
        snapshot();
        if (hit.muted) delete hit.muted;
        else hit.muted = true;
        renderAll();
        save();
        flash(hit.muted ? `「${hit.label ?? '音频'}」已静音` : `「${hit.label ?? '音频'}」已取消静音`);
      });
      item(`在这里切开这条音频（${t.toFixed(2)}s）`, () => {
        const track = p.tracks.find((x) => (x.clips ?? []).includes(hit));
        if (!track) return;
        const right = splitClipAt(track, hit, t, { quiet: true });
        renderAll();
        save();
        flash(right ? `已切在 ${t.toFixed(2)}s` : '播放头不在这条音频的中间，切不了');
      });
    }
    if (hit) {
      const info = document.createElement('div');
      info.className = 'tl-menu-info';
      const vol = Math.round((hit.volume ?? 1) * 100);
      info.textContent = `${hit.label ?? '音频'} · 音量 ${vol}%${hit.muted ? ' · 已静音' : ''}${hit.duck ? ' · 自动压低开' : ''}`;
      menu.prepend(info);
    }
    item(`全部关闭自动压低（${ducked.length} 段）`, () => {
      if (!ducked.length) { flash('现在没有自动压低的片段'); return; }
      snapshot();
      for (const c of ducked) { delete c.duck; c.volume = 1; }
      renderAll();
      save();
      flash(`已关闭 ${ducked.length} 段的自动压低`);
    }, 'danger');
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(e.clientX, window.innerWidth - r.width - 8)}px`;
    menu.style.top = `${Math.min(e.clientY, window.innerHeight - r.height - 8)}px`;
  });

  $('#tlMinimap')?.addEventListener('pointerdown', (e) => {
    const p = state.project;
    if (!p) return;
    const bar = e.currentTarget;
    const rect = bar.getBoundingClientRect();
    const scroller = $('#tlScroll');
    if (!scroller) return;
    const viewW = scroller.clientWidth - LABEL_W;
    const contentW = Math.max(1, p.duration * state.zoom);

    // 抓住紫色视口块 → 平移（像滚动条）；没拖动就当成一次点击
    if (e.target.closest('.tl-mini-view')) {
      e.preventDefault();
      const grabX = e.clientX - (rect.left + (scroller.scrollLeft / contentW) * rect.width);
      const startX = e.clientX;
      let moved = false;
      const move = (ev) => {
        if (Math.abs(ev.clientX - startX) > 3) moved = true;
        if (!moved) return;
        const ratio = (ev.clientX - grabX - rect.left) / rect.width;
        scroller.scrollLeft = clamp(ratio * contentW, 0, Math.max(0, contentW - viewW));
        positionPlayhead();
      };
      const up = (ev) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        document.body.classList.remove('tl-dragging');
        if (moved) return;
        // 单击：按点到的位置跳，并且如果那里是被静音的音频段就取消静音
        const t = clamp(((ev.clientX - rect.left) / rect.width) * p.duration, 0, p.duration);
        const audioHits = p.tracks.filter((x) => x.kind === 'audio').flatMap((x) => x.clips ?? [])
          .filter((c) => t >= c.start && t <= c.start + c.duration);
        const audioHit = audioHits.find((c) => c.duck || c.muted || (c.volume ?? 1) < 0.35) ?? null;
        if (audioHit?.duck) { snapshot(); delete audioHit.duck; audioHit.volume = 1; renderAll(); save(); flash(`「${audioHit.label ?? '音频'}」已关闭自动压低（音量 100%）`); } else if (audioHit && (audioHit.muted || (audioHit.volume ?? 1) < 0.35)) {
          snapshot();
          const wasMuted = Boolean(audioHit.muted);
          delete audioHit.muted;
          audioHit.volume = 1;
          renderAll();
          save();
          flash(`「${audioHit.label ?? '音频'}」${wasMuted ? '已取消静音' : '音量恢复到 100%'}`);
        }
        setTime(t);
        renderMinimap();
      };
      document.body.classList.add('tl-dragging');
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      return;
    }

    // 空白处：按下就跳，拖动超过 6px 就按这一段缩放
    const timeAtX = (clientX) => clamp(((clientX - rect.left) / rect.width) * p.duration, 0, p.duration);

    // 按住 Alt：在迷你条上拖动等于拖播放头（不缩放）
    if (e.altKey) {
      e.preventDefault();
      const move = (ev) => setTime(timeAtX(ev.clientX));
      move(e);
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      return;
    }
    const t0 = timeAtX(e.clientX);
    const x0 = e.clientX;
    // 点到被静音 / 音量很低的音频段 → 一键恢复
    const audioHits = p.tracks.filter((x) => x.kind === 'audio').flatMap((x) => x.clips ?? [])
      .filter((c) => t0 >= c.start && t0 <= c.start + c.duration);
    const audioHit = audioHits.find((c) => c.duck || c.muted || (c.volume ?? 1) < 0.35) ?? null;
    if (audioHit?.duck) { snapshot(); delete audioHit.duck; audioHit.volume = 1; renderAll(); save(); flash(`「${audioHit.label ?? '音频'}」已关闭自动压低（音量 100%）`); } else if (audioHit && (audioHit.muted || (audioHit.volume ?? 1) < 0.35)) {
      snapshot();
      const wasMuted = Boolean(audioHit.muted);
      delete audioHit.muted;
      audioHit.volume = 1;
      renderAll();
      save();
      flash(`「${audioHit.label ?? '音频'}」${wasMuted ? '已取消静音' : '音量恢复到 100%'}`);
    }
    setTime(t0);
    scroller.scrollLeft = Math.max(0, t0 * state.zoom - viewW * 0.35);
    positionPlayhead();
    let zoomed = false;
    const move = (ev) => {
      if (Math.abs(ev.clientX - x0) < 6) return;
      zoomed = true;
      const t1 = timeAtX(ev.clientX);
      const a = Math.min(t0, t1);
      const b = Math.max(t0, t1);
      const span = Math.max(0.3, b - a);
      state.zoom = clamp(viewW / span, 1, MAX_ZOOM);
      renderAll();
      scroller.scrollLeft = Math.max(0, a * state.zoom - 20);
      positionPlayhead();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (zoomed) flash(`缩放到 ${(state.zoom).toFixed(0)} px/s`);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  window.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea')) return;
    if (document.querySelector('#view-timeline').hidden) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (e.altKey && !ctrl && (e.key.toLowerCase() === 'm' || e.key.toLowerCase() === 's')) {
      const sel = selectedClip();
      if (!sel) return;
      e.preventDefault();
      snapshot();
      const track = sel.track;
      if (e.key.toLowerCase() === 'm') {
        track.muted = !track.muted;
        flash(`「${track.name}」${track.muted ? '已静音' : '已取消静音'}`);
      } else {
        track.solo = !track.solo;
        flash(`「${track.name}」${track.solo ? '独奏' : '取消独奏'}`);
      }
      renderTracks();
      save();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'c') { e.preventDefault(); copySelection(); return; }
    if (ctrl && e.key.toLowerCase() === 'v') { e.preventDefault(); pasteClipboard(); return; }
    if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelection(); return; }
    if (e.shiftKey && (e.key === 'F' || e.key === 'f')) { e.preventDefault(); fitZoom(); return; }
    if (e.code === 'Home') { e.preventDefault(); setTime(0); return; }
    if (e.code === 'End') { e.preventDefault(); setTime(state.project?.duration ?? 0); return; }
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(e.shiftKey); }
    if (e.key === 's' || e.key === 'S') splitAtPlayhead();
    if (e.key === 'm' || e.key === 'M') addMarker();
    if (e.key === '?' || (e.shiftKey && (e.key === '/' || e.key === '？'))) {
      e.preventDefault();
      const dlg = document.querySelector('#helpDialog');
      if (dlg) {
        if (dlg.open) {
          dlg.close();
        } else {
          document.dispatchEvent(new CustomEvent('aijian:help-open'));
          dlg.showModal();
        }
      }
    }
    if (!ctrl && !e.altKey && (e.key === 'j' || e.key === 'J')) { e.preventDefault(); transportKey('j'); }
    if (!ctrl && !e.altKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); transportKey('k'); }
    if (!ctrl && !e.altKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); transportKey('l'); }
    if (!ctrl && (e.key === 'c' || e.key === 'C')) { state.blade = !state.blade; renderTransport(); }
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const d = e.key === 'ArrowLeft' ? -0.5 : 0.5;
      if (ctrl) applySlip(d); else applySlide(d);
    }
  });

  document.querySelector('.tab[data-view="timeline"]')?.addEventListener('click', () => {
    if (!state.project) setProject(newProject());
    refreshProjects();
    // 助手可能刚改过工程：切回来时同步一次
    api('/api/workspace')
      .then(({ activeProjectId }) => {
        if (activeProjectId && state.project?.id !== activeProjectId) {
          return api(`/api/projects/load?id=${encodeURIComponent(activeProjectId)}`)
            .then(({ project }) => { setProject(project); refreshProjects(); });
        }
        return null;
      })
      .catch(() => {});
    requestAnimationFrame(() => { renderAll(); positionPlayhead(); });
  });

  setInterval(() => { if (!state.playing) draw(); }, 240);

  if (!document.querySelector('#view-timeline').hidden) {
    setProject(newProject());
    refreshProjects();
    requestAnimationFrame(() => { renderAll(); positionPlayhead(); });
  }

  const bootHash = window.__initialHash || location.hash;
  const deep = bootHash.match(/^#timeline\/([\w-]+)(?:\/([\w-]+))?$/);
  if (deep) {
    api(`/api/projects/load?id=${encodeURIComponent(deep[1])}`)
      .then(({ project }) => {
        setProject(project);
        if (deep[2] === 'subs') {
          openSubs();
        } else if (deep[2]) {
          for (const track of project.tracks) {
            if (track.clips.some((c) => c.id === deep[2])) {
              state.selected = { trackId: track.id, clipId: deep[2] };
              break;
            }
          }
          renderAll();
        }
        refreshProjects();
      })
      .catch((e) => console.warn('载入工程失败', e.message));
  }
}

boot();






// ═══════════════════════════════════════════════════════════
// 预览声音 + 画面上直接点选/拖动（2026-12-05）
// ═══════════════════════════════════════════════════════════

// ── 预览声音：音频轨 + 视频片段自带的声音，跟着播放头走 ──
var previewAudio = new Map();   // clipId -> HTMLAudioElement

function audioUrlOf(src) {
  return `/api/media/stream?path=${encodeURIComponent(src)}`;
}

function stopPreviewAudio() {
  for (const el of previewAudio.values()) {
    try { el.pause(); el.removeAttribute('src'); } catch { /* 忽略 */ }
  }
  previewAudio.clear();
}

// ── 试听单个片段（不进入整条时间线的播放）──────────────
let auditionEl = null;
let auditionTimer = null;

function stopAudition() {
  if (auditionTimer) clearTimeout(auditionTimer);
  auditionTimer = null;
  if (auditionEl) {
    try { auditionEl.pause(); } catch { /* 忽略 */ }
    auditionEl = null;
  }
}

/** 从播放头（不在片段里就从片头）试听这一段，默认 5 秒；再点一次停止 */
function auditionClip(clip, seconds = 5) {
  if (!clip?.src) { flash('这段没有声音文件'); return; }
  if (auditionEl) { stopAudition(); flash('试听已停止'); return; }
  const t = state.time;
  const inside = t >= clip.start && t <= clip.start + clip.duration;
  const rel = inside ? t - clip.start : 0;
  const offset = Math.max(0, (clip.in ?? 0) + rel * (clip.speed ?? 1));
  const dur = Math.min(seconds, Math.max(0.2, clip.duration - rel));
  stopPreviewAudio();
  auditionEl = new Audio(audioUrlOf(clip.src));
  auditionEl.volume = clamp(clip.volume ?? 1, 0, 1);
  auditionEl.addEventListener('loadedmetadata', () => {
    try { auditionEl.currentTime = offset; } catch { /* 忽略 */ }
  }, { once: true });
  auditionEl.play().catch(() => flash('试听失败：本地音频没加载出来'));
  auditionTimer = setTimeout(stopAudition, dur * 1000);
  flash(`试听「${clip.label ?? '片段'}」${dur.toFixed(1)}s · 再点一次停`);
}

function previewVolumeOf(track, clip) {
  if (!track || !clip) return 0;
  if (track.muted || clip.muted) return 0;
  const anySolo = state.project.tracks.some((x) => x.solo);
  if (anySolo && !track.solo) return 0;
  return clamp(clip.volume ?? 1, 0, 1);
}

/** 当前时刻该出声的片段 */
function audibleAt(t) {
  const out = [];
  if (!state.project) return out;
  for (const track of state.project.tracks) {
    for (const clip of track.clips) {
      if (t < clip.start - 0.02 || t > clip.start + clip.duration) continue;
      if (track.kind === 'audio') { out.push({ track, clip }); continue; }
      if (clip.kind === 'video' && clip.src && !clip.muted) { out.push({ track, clip }); }
    }
  }
  return out;
}

function syncPreviewAudio(t, playing) {
  if (!previewAudio || !state.project) return;
  if (!playing) { stopPreviewAudio(); return; }
  const want = audibleAt(t);
  const keep = new Set(want.map((x) => x.clip.id));
  for (const [id, el] of [...previewAudio]) {
    if (!keep.has(id)) { try { el.pause(); } catch { /* 忽略 */ } previewAudio.delete(id); }
  }
  for (const { track, clip } of want) {
    const vol = previewVolumeOf(track, clip);
    const offset = Math.max(0, (clip.in ?? 0) + (t - clip.start) * (clip.speed ?? 1));
    let el = previewAudio.get(clip.id);
    if (!el) {
      if (vol <= 0 || !clip.src) continue;
      el = new Audio(audioUrlOf(clip.src));
      el.preload = 'auto';
      el.volume = vol;
      el.playbackRate = playRate;
      previewAudio.set(clip.id, el);
      try { el.currentTime = offset; } catch { /* 元数据还没到 */ }
      el.play().catch(() => { /* 用户没交互过就先静着 */ });
      el.addEventListener('loadedmetadata', () => {
        try { el.currentTime = Math.max(0, (clip.in ?? 0) + (state.time - clip.start)); } catch { /* 忽略 */ }
      }, { once: true });
      continue;
    }
    el.volume = vol;
    el.playbackRate = playRate;
    if (vol <= 0) { if (!el.paused) el.pause(); continue; }
    if (el.paused) {
      try { el.currentTime = offset; } catch { /* 忽略 */ }
      el.play().catch(() => { /* 忽略 */ });
    } else if (Math.abs(el.currentTime - offset) > 0.4) {
      try { el.currentTime = offset; } catch { /* 忽略 */ }
    }
  }
}

// ── 预览里点选 / 拖动 ─────────────────────────────────
function previewTextMetrics(clip, W, H) {
  const size = (clip.size ?? 64) * (H / 1080);
  const font = `600 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.save();
  ctx.font = font;
  const lines = wrapText(clip.text ?? '', W * 0.86);
  let w = 0;
  for (const ln of lines) w = Math.max(w, ctx.measureText(ln).width);
  ctx.restore();
  const lh = size * 1.3;
  const cx = (clip.x ?? 0.5) * W;
  const y = (clip.y ?? 0.82) * H;
  const top = y - size * 0.92;
  const height = (lines.length - 1) * lh + size * 1.32;
  return { x: cx - w / 2 - size * 0.2, y: top, w: w + size * 0.4, h: height, size, lines, cx, bottom: y };
}

function previewVideoBox(clip, W, H) {
  const tr = clip.transform ?? {};
  const s = clamp(tr.scale ?? 1, 0.05, 4);
  const w = W * s;
  const h = H * s;
  return { x: W / 2 - w / 2 + (tr.x ?? 0) * W, y: H / 2 - h / 2 + (tr.y ?? 0) * H, w, h };
}

/** 画面上这块片段实际占的矩形：画中画就是那个小框，其它按变换/字幕算 */
function previewBoxOf(clip, W, H) {
  const pip = pipRect(clip, W, H);
  if (pip) return { x: pip.x, y: pip.y, w: pip.w, h: pip.h, pip: true };
  return clip.kind === 'text' ? previewTextMetrics(clip, W, H) : previewVideoBox(clip, W, H);
}

function previewHitTest(x, y) {
  const p = state.project;
  if (!p) return null;
  const W = canvas.width;
  const H = canvas.height;
  const t = state.time;
  const live = (c) => t >= c.start - 0.01 && t <= c.start + c.duration;
  // 字幕在最上层
  for (const track of p.tracks.filter((tr) => tr.kind === 'text')) {
    for (const clip of track.clips) {
      if (!live(clip)) continue;
      const b = previewTextMetrics(clip, W, H);
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return { track, clip, box: b };
    }
  }
  // 视频轨：上层优先
  for (const track of p.tracks.filter((tr) => tr.kind === 'video')) {
    for (const clip of track.clips) {
      if (!live(clip) || !clip.src) continue;
      const b = previewBoxOf(clip, W, H);
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return { track, clip, box: b };
    }
  }
  return null;
}

/** 在画面上叠一个「当前选中」的虚线框 */
function drawPreviewSelection() {
  const sel = selectedClip();
  if (!sel) return;
  const W = canvas.width;
  const H = canvas.height;
  const t = state.time;
  const { clip } = sel;
  if (t < clip.start - 0.01 || t > clip.start + clip.duration) return;
  const b = previewBoxOf(clip, W, H);
  ctx.save();
  ctx.strokeStyle = 'rgba(108,92,255,0.95)';
  ctx.lineWidth = Math.max(2, W / 640);
  ctx.setLineDash([W / 120, W / 220]);
  ctx.strokeRect(b.x, b.y, b.w, b.h);
  ctx.setLineDash([]);
  // 四角小方块，暗示可以拖
  const s = Math.max(6, W / 200);
  ctx.fillStyle = 'rgba(108,92,255,0.95)';
  for (const [cx, cy] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) {
    ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
  }
  // 画中画标一下，免得和整帧拖动混淆
  if (b.pip) {
    const fs = Math.max(12, W / 68);
    ctx.font = `${fs}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    const label = '画中画 · 拖框移动 / 拖角缩放';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(12,12,20,.82)';
    ctx.fillRect(b.x, Math.max(0, b.y - fs * 1.7), tw + fs * 0.9, fs * 1.5);
    ctx.fillStyle = 'rgba(220,216,255,.95)';
    ctx.fillText(label, b.x + fs * 0.45, Math.max(fs, b.y - fs * 0.6));
  }
  ctx.restore();
}

let previewDrag = null;

function canvasPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - rect.left) * (canvas.width / Math.max(1, rect.width)),
    y: (ev.clientY - rect.top) * (canvas.height / Math.max(1, rect.height)),
  };
}

/** 画中画的四角把手：允许抓在框外一点，贴着画布边缘也抓得住 */
function pipCornerAt(rect, x, y, W) {
  if (!rect) return null;
  const s = Math.max(10, W / 150);
  const near = (px, py) => Math.abs(x - px) <= s && Math.abs(y - py) <= s;
  if (near(rect.x, rect.y)) return 'nw';
  if (near(rect.x + rect.w, rect.y)) return 'ne';
  if (near(rect.x, rect.y + rect.h)) return 'sw';
  if (near(rect.x + rect.w, rect.y + rect.h)) return 'se';
  return null;
}

/** 画中画的四边：拖边 = 裁切（角优先，边次之） */
function pipEdgeAt(rect, x, y, W) {
  if (!rect) return null;
  const s = Math.max(8, W / 220);
  const inX = x >= rect.x - s && x <= rect.x + rect.w + s;
  const inY = y >= rect.y - s && y <= rect.y + rect.h + s;
  if (!inX || !inY) return null;
  if (Math.abs(x - rect.x) <= s) return 'w';
  if (Math.abs(x - (rect.x + rect.w)) <= s) return 'e';
  if (Math.abs(y - rect.y) <= s) return 'n';
  if (Math.abs(y - (rect.y + rect.h)) <= s) return 's';
  return null;
}

/** 悬停时光标提示：画中画可移动 / 可缩放 / 可裁切 */
function updateCanvasCursor(x, y) {
  if (state.maskDraw) { canvas.style.cursor = 'crosshair'; return; }
  const W = canvas.width;
  const H = canvas.height;
  // 选中画中画的把手优先
  const sel = selectedClip();
  if (sel) {
    const pip = pipRect(sel.clip, W, H);
    const corner = pipCornerAt(pip, x, y, W);
    if (corner) { canvas.style.cursor = corner === 'ne' || corner === 'sw' ? 'nesw-resize' : 'nwse-resize'; return; }
    const edge = pipEdgeAt(pip, x, y, W);
    if (edge) { canvas.style.cursor = edge === 'n' || edge === 's' ? 'ns-resize' : 'ew-resize'; return; }
  }
  const hit = previewHitTest(x, y);
  if (!hit) { canvas.style.cursor = ''; return; }
  const pip = pipRect(hit.clip, W, H);
  if (!pip) { canvas.style.cursor = 'grab'; return; }
  const corner = pipCornerAt(pip, x, y, W);
  canvas.style.cursor = corner ? (corner === 'ne' || corner === 'sw' ? 'nesw-resize' : 'nwse-resize') : 'move';
}

canvas.addEventListener('pointerdown', (ev) => {
  if (state.maskDraw || !state.project) return;
  const { x, y } = canvasPoint(ev);
  const W = canvas.width;
  const H = canvas.height;

  // 1) 先判把手：选中的画中画，四角可以抓在框外一点点
  const sel = selectedClip();
  const selPip = sel ? pipRect(sel.clip, W, H) : null;
  const corner = pipCornerAt(selPip, x, y, W);
  if (sel && corner) {
    previewDrag = {
      clip: sel.clip, hit: { track: sel.track, clip: sel.clip },
      mode: 'pip-resize', corner,
      x0: x, y0: y, f0: { ...sel.clip.frame },
      moved: false,
    };
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* 忽略 */ }
    canvas.style.cursor = 'nwse-resize';
    ev.preventDefault();
    return;
  }
  // 1b) 选中画中画的四条边：拖动 = 裁掉那一侧的源画面（框跟着缩，画面不变形）
  const edge = sel && pipEdgeAt(selPip, x, y, W);
  if (sel && edge) {
    previewDrag = {
      clip: sel.clip, hit: { track: sel.track, clip: sel.clip },
      mode: 'pip-crop', edge, alt: ev.altKey,
      x0: x, y0: y, f0: { ...sel.clip.frame },
      c0: sel.clip.frame.crop ? { ...sel.clip.frame.crop } : { x: 0, y: 0, w: 1, h: 1 },
      moved: false,
    };
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* 忽略 */ }
    canvas.style.cursor = edge === 'n' || edge === 's' ? 'ns-resize' : 'ew-resize';
    ev.preventDefault();
    return;
  }

  // 2) 普通命中
  const hit = previewHitTest(x, y);
  if (!hit) {
    if (state.selected) { state.selected = null; renderTracks(); renderInspector(); draw(); }
    return;
  }
  state.selected = { trackId: hit.track.id, clipId: hit.clip.id };
  const clip = hit.clip;
  const pip = pipRect(clip, W, H);
  const mode = pip ? 'pip-move' : 'pan';
  previewDrag = {
    clip, hit, mode, corner: null,
    x0: x, y0: y,
    f0: clip.frame ? { ...clip.frame } : null,
    cx: clip.x ?? 0.5, cy: clip.y ?? 0.82,
    tx: clip.transform?.x ?? 0, ty: clip.transform?.y ?? 0,
    moved: false,
  };
  try { canvas.setPointerCapture(ev.pointerId); } catch { /* 忽略 */ }
  canvas.style.cursor = mode === 'pan' ? 'grabbing' : 'move';
  renderTracks();
  renderInspector();
  draw();
  ev.preventDefault();
});

canvas.addEventListener('pointermove', (ev) => {
  const { x, y } = canvasPoint(ev);
  if (!previewDrag) { updateCanvasCursor(x, y); return; }
  const dx = x - previewDrag.x0;
  const dy = y - previewDrag.y0;
  if (!previewDrag.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
  if (!previewDrag.moved) { snapshot(); previewDrag.moved = true; }
  const clip = previewDrag.clip;
  const W = canvas.width;
  const H = canvas.height;

  // 画中画：拖框改位置
  if (previewDrag.mode === 'pip-move' && previewDrag.f0) {
    const f = previewDrag.f0;
    clip.frame = {
      ...clip.frame,
      x: clamp(f.x + dx / W, 0, Math.max(0, 1 - f.width)),
      y: clamp(f.y + dy / H, 0, Math.max(0, 1 - f.height)),
    };
    draw();
    return;
  }
  // 画中画：拖角改大小（对角固定）
  if (previewDrag.mode === 'pip-resize' && previewDrag.f0) {
    const f = previewDrag.f0;
    const MIN = 0.05;
    let fx = f.x;
    let fy = f.y;
    let fw = f.width;
    let fh = f.height;
    if (previewDrag.corner.includes('e')) fw = clamp(f.width + dx / W, MIN, 1 - f.x);
    else {
      fw = clamp(f.width - dx / W, MIN, f.x + f.width);
      fx = f.x + f.width - fw;
    }
    if (previewDrag.corner.includes('s')) fh = clamp(f.height + dy / H, MIN, 1 - f.y);
    else {
      fh = clamp(f.height - dy / H, MIN, f.y + f.height);
      fy = f.y + f.height - fh;
    }
    clip.frame = { ...clip.frame, x: fx, y: fy, width: fw, height: fh };
    draw();
    return;
  }

  if (previewDrag.mode === 'pip-crop' && previewDrag.f0) {
    const f = previewDrag.f0;
    const c = previewDrag.c0;
    const MIN = 0.05;
    const edge = previewDrag.edge;
    let fx = f.x;
    let fy = f.y;
    let fw = f.width;
    let fh = f.height;
    let cx = c.x;
    let cy = c.y;
    let cw = c.w;
    let ch = c.h;

    if (edge === 'w' || edge === 'e') {
      const fromLeft = edge === 'w';
      let nfw = fromLeft ? f.width - dx / W : f.width + dx / W;
      nfw = clamp(nfw, MIN, fromLeft ? f.x + f.width : 1 - f.x);
      // 保持画面比例：框缩多少，可见的源画面也缩多少，所以画面不变形
      let nw = (nfw / Math.max(0.001, f.width)) * c.w;
      const maxW = 1 - c.x;
      if (nw > maxW) { nw = maxW; nfw = Math.max(MIN, (nw / Math.max(0.001, c.w)) * f.width); }
      nw = Math.max(0.02, nw);
      cw = nw;
      cx = clamp(fromLeft ? c.x + (c.w - nw) : c.x, 0, Math.max(0, 1 - nw));
      fx = fromLeft ? f.x + f.width - nfw : f.x;
      fw = nfw;
    } else if (edge === 'n' || edge === 's') {
      const fromTop = edge === 'n';
      let nfh = fromTop ? f.height - dy / H : f.height + dy / H;
      nfh = clamp(nfh, MIN, fromTop ? f.y + f.height : 1 - f.y);
      let nh = (nfh / Math.max(0.001, f.height)) * c.h;
      const maxH = 1 - c.y;
      if (nh > maxH) { nh = maxH; nfh = Math.max(MIN, (nh / Math.max(0.001, c.h)) * f.height); }
      nh = Math.max(0.02, nh);
      ch = nh;
      cy = clamp(fromTop ? c.y + (c.h - nh) : c.y, 0, Math.max(0, 1 - nh));
      fy = fromTop ? f.y + f.height - nfh : f.y;
      fh = nfh;
    }

    // 锁定比例：拖横边时高按比例跟着变（锚在顶边/左边），拖竖边反之
    if (localStorage.getItem('aijian.cropLock') === '1') {
      if (edge === 'w' || edge === 'e') {
        const ratio = c.h / Math.max(0.001, c.w);
        const nh = clamp(cw * ratio, 0.02, Math.max(0.02, 1 - c.y));
        ch = nh;
        cy = clamp(c.y, 0, Math.max(0, 1 - nh));
        if (!previewDrag.alt) fh = clamp(f.height * (nh / Math.max(0.001, c.h)), MIN, 1 - fy);
      } else {
        const ratio = c.w / Math.max(0.001, c.h);
        const nw2 = clamp(ch * ratio, 0.02, Math.max(0.02, 1 - c.x));
        cw = nw2;
        cx = clamp(c.x, 0, Math.max(0, 1 - nw2));
        if (!previewDrag.alt) fw = clamp(f.width * (nw2 / Math.max(0.001, c.w)), MIN, 1 - fx);
      }
    }
    // 按住 Alt = 只裁不缩：框不动，只改取源画面的一块（画面被放大填满）
    if (previewDrag.alt) { fx = f.x; fy = f.y; fw = f.width; fh = f.height; }
    const full = cx < 0.001 && cy < 0.001 && cw > 0.999 && ch > 0.999;
    const next = { ...clip.frame, x: fx, y: fy, width: fw, height: fh };
    if (full) delete next.crop;
    else next.crop = { x: cx, y: cy, w: cw, h: ch };
    clip.frame = next;
    draw();
    return;
  }

  if (clip.kind === 'text') {
    clip.x = clamp(previewDrag.cx + dx / canvas.width, 0.02, 0.98);
    clip.y = clamp(previewDrag.cy + dy / canvas.height, 0.05, 0.98);
  } else {
    clip.transform = clip.transform ?? { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 };
    clip.transform.x = clamp(previewDrag.tx + dx / canvas.width, -1, 1);
    clip.transform.y = clamp(previewDrag.ty + dy / canvas.height, -1, 1);
  }
  draw();
});

canvas.addEventListener('pointerup', () => {
  if (!previewDrag) return;
  const { moved, mode } = previewDrag;
  previewDrag = null;
  canvas.style.cursor = '';
  if (moved) {
    renderTracks();
    renderInspector();
    save();
    flash(mode === 'pip-crop'
      ? '画中画裁切已记进工程（拖边裁掉那一侧，拖角才是缩放）'
      : mode?.startsWith('pip')
        ? '画中画的位置/大小已记进工程，导出会跟着变'
        : '已在画面上移动：位置记进工程了，导出也会跟着变');
  }
});

window.addEventListener('pointerup', () => {
  if (previewDrag) {
    previewDrag = null;
    canvas.style.cursor = '';
  }
});

// 声音跟着暂停/停止走：切工程、初始化时先静音
stopPreviewAudio();

// 在 draw 之后叠选中框（不动原来的 draw）
const __drawBase = draw;
draw = function drawWithSelection() {
  __drawBase();
  drawPreviewSelection();
};
// 调试钩子：让自检脚本能看到预览音频的状态（不影响功能）
setTimeout(() => {
  if (!window.__aiJian) return;
  window.__aiJian.previewAudio = previewAudio;
  window.__aiJian.previewState = () => ({
    count: previewAudio.size,
    playing: [...previewAudio.values()].filter((a) => !a.paused).length,
    vols: [...previewAudio.values()].map((a) => Math.round(a.volume * 100)),
  });
}, 400);