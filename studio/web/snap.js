// 时间线上的吸附：纯函数，浏览器和测试共用
/**
 * 在候选点里挑最近的一个
 * @param {number} value
 * @param {number[]} candidates
 * @param {number} tolerance 容差（秒）
 * @returns {{value:number, snapped:boolean, target:number|null}}
 */
export function pickSnap(value, candidates, tolerance) {
  let best = value;
  let bestD = tolerance;
  let target = null;
  for (const c of candidates) {
    if (!Number.isFinite(c)) continue;
    const d = Math.abs(c - value);
    if (d < bestD) {
      bestD = d;
      best = c;
      target = c;
    }
  }
  return { value: best, snapped: target !== null, target };
}

/** 吸附到固定间隔（秒），比如 0.5s / 1s 网格 */
export function snapToGrid(value, step, tolerance) {
  if (!step || step <= 0) return { value, snapped: false, target: null };
  const nearest = Math.round(value / step) * step;
  const d = Math.abs(nearest - value);
  if (d <= tolerance) return { value: nearest, snapped: true, target: nearest };
  return { value, snapped: false, target: null };
}

/**
 * 先贴剪辑点（强吸附），没有再贴网格（弱吸附）
 * @param {object} opts
 */
export function resolveSnap({
  value, candidates = [], tolerance = 0.1, gridStep = 0,
}) {
  const edge = pickSnap(value, candidates, tolerance);
  if (edge.snapped) return { ...edge, kind: 'edge' };
  if (gridStep > 0) {
    const grid = snapToGrid(value, gridStep, tolerance * 0.6);
    if (grid.snapped) return { ...grid, kind: 'grid' };
  }
  return { value, snapped: false, target: null, kind: null };
}

/** 收集吸附候选点：0 / 播放头 / 标记 / 所有片段两端 */
export function collectSnapTargets(project, { playhead = 0, ignoreClipId = '' } = {}) {
  const out = [0, playhead];
  for (const m of project?.markers ?? []) {
    if (Number.isFinite(m.t)) out.push(m.t);
  }
  for (const track of project?.tracks ?? []) {
    for (const clip of track.clips ?? []) {
      if (clip.id === ignoreClipId) continue;
      out.push(clip.start, clip.start + clip.duration);
    }
  }
  return out;
}
