// 时间线上的纯函数操作（不碰 DOM，方便直接在 Node 里测）
// 片段模型：{ start, in, duration, speed, srcDuration? }

const MIN = 0.1;

/** 这段最多还能往前/往后借多少源素材 */
export function slipRange(clip, srcDuration) {
  const speed = clip.speed || 1;
  const need = clip.duration * speed;
  const total = srcDuration ?? clip.srcDuration ?? 0;
  return { min: -(clip.in ?? 0), max: Math.max(0, total - need - (clip.in ?? 0)) };
}

/**
 * 滑移：只挪内容，不动时间线位置
 * @returns {{ok:boolean, delta?:number, reason?:string}} 实际生效的偏移
 */
export function slip(clip, delta, srcDuration) {
  const { min, max } = slipRange(clip, srcDuration);
  const applied = Math.max(min, Math.min(max, delta));
  if (Math.abs(applied) < 1e-6) {
    return { ok: false, reason: '没有可再借的素材了' };
  }
  clip.in = Math.round(((clip.in ?? 0) + applied) * 1000) / 1000;
  return { ok: true, delta: applied };
}

/**
 * 滑动：这段在时间轴上左右移动，左右邻居各自让步，总长度不变
 * 右移 d：前段延长 d，后段头裁 d（后段 start+=d, in+=d, duration-=d）
 */
export function slide(track, clip, delta) {
  const i = track.clips.indexOf(clip);
  if (i < 0) return { ok: false, reason: '片段不在轨道上' };
  const prev = track.clips[i - 1];
  const next = track.clips[i + 1];
  if (!prev || !next) return { ok: false, reason: '滑动需要左右都有片段' };

  const d = Math.round(delta * 1000) / 1000;
  if (Math.abs(d) < 1e-6) return { ok: false, reason: '偏移太小' };

  if (d > 0) {
    // 前段要能延长 d（前提是它有素材可借）
    const prevRange = slipRange(prev, prev.srcDuration);
    if (d > prevRange.max + 1e-6) return { ok: false, reason: '前段没有多余素材可延长' };
    if (next.duration - d < MIN) return { ok: false, reason: '后段太短，挪不动' };
  } else {
    const back = -d;
    if (prev.duration - back < MIN) return { ok: false, reason: '前段太短，挪不动' };
    const nextRange = slipRange(next, next.srcDuration);
    if (back > nextRange.min * -1 + 1e-6) return { ok: false, reason: '后段没有多余素材可回借' };
  }

  clip.start = Math.round((clip.start + d) * 1000) / 1000;
  if (d > 0) {
    prev.duration = Math.round((prev.duration + d) * 1000) / 1000;
    next.start = Math.round((next.start + d) * 1000) / 1000;
    next.in = Math.round(((next.in ?? 0) + d) * 1000) / 1000;
    next.duration = Math.round((next.duration - d) * 1000) / 1000;
  } else {
    const back = -d;
    prev.duration = Math.round((prev.duration - back) * 1000) / 1000;
    next.start = Math.round((next.start + d) * 1000) / 1000;
    next.in = Math.max(0, Math.round(((next.in ?? 0) + d) * 1000) / 1000);
    next.duration = Math.round((next.duration + back) * 1000) / 1000;
  }
  return { ok: true, delta: d };
}
