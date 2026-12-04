// 转场时长的计算（纯函数，浏览器和测试共用）
export const MIN_TRANS = 0.1;

/** 前一段最多能拉到多长（受源素材长度限制） */
export function maxPrevDuration(prev) {
  if (!prev) return 0;
  if (prev.kind === 'text' || prev.kind === 'image' || prev.kind === 'sequence') return Infinity;
  const srcDur = Number(prev.srcDuration);
  if (!Number.isFinite(srcDur) || srcDur <= 0) return Infinity;
  return Math.max(0, srcDur - (prev.in ?? 0));
}

/**
 * 拖转场边缘后，算新的转场时长和前一段时长
 * 转场窗口 = [clip.start, clip.start + duration]，前一段必须盖住这段（prev.end >= 它）
 * @param {object} p
 * @param {number} p.duration 当前转场时长
 * @param {number} p.delta 拖动量（秒，正=更长）
 * @param {object} p.clip 后一段
 * @param {object} p.prev 前一段
 * @returns {{duration:number, prevDuration:number, clamped:boolean}}
 */
export function adjustTransition({ duration, delta, clip, prev }) {
  const gap = Math.max(0, clip.start - prev.start);      // 前一段必须先存在
  const maxByClip = Math.max(MIN_TRANS, clip.duration * 0.9);
  const maxByPrev = Math.max(MIN_TRANS, Math.min(maxPrevDuration(prev) - gap, clip.start + maxByClip - prev.start));
  const maxD = Math.min(maxByClip, maxByPrev);
  const want = duration + delta;
  const d = Math.max(MIN_TRANS, Math.min(maxD, Math.round(want * 100) / 100));
  const prevDuration = Math.max(MIN_TRANS, Math.round((clip.start + d - prev.start) * 100) / 100);
  return {
    duration: d,
    prevDuration,
    clamped: Math.abs(d - want) > 0.001,
    max: maxD,
  };
}

/** 转场在时间线上的像素宽度（至少 6px 方便点中） */
export function transitionWidth(duration, zoom) {
  return Math.max(6, Math.round(duration * zoom));
}
