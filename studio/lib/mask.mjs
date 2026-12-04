import * as P from './paths.mjs';
// 蒙版：生成一张灰度遮罩 PNG，出片时用 alphamerge 抠出来
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const FFMPEG = P.FFMPEG;

const f = (n) => Number(n.toFixed(4));

/** 位置表达式：按关键帧插值（geq 里的 T 是秒） */
function trackExpr(track, key, fallback) {
  if (!Array.isArray(track) || track.length < 2) return String(fallback);
  const pts = track.slice().sort((a, b) => a.t - b.t);
  let expr = String(pts[pts.length - 1][key]);
  for (let i = pts.length - 1; i > 0; i -= 1) {
    const a = pts[i - 1]; const b = pts[i];
    const span = (b.t - a.t) || 1;
    expr = `if(lt(T,${f(b.t)}),${f(a[key])}+(${f(b[key])}-${f(a[key])})*(T-${f(a.t)})/${f(span)},${expr})`;
  }
  return expr;
}

/** 圆形 / 矩形蒙版的 geq 亮度表达式，带羽化 */
function maskExpr(mask, W, H) {
  const feather = Math.max(0.001, mask.feather ?? 0.2);
  const tracked = Array.isArray(mask.track) && mask.track.length >= 2;
  if (mask.type === 'circle') {
    const cx = tracked ? `(${trackExpr(mask.track, 'x', mask.x ?? 0.5)})*${W}` : (mask.x ?? 0.5) * W;
    const cy = tracked ? `(${trackExpr(mask.track, 'y', mask.y ?? 0.5)})*${H}` : (mask.y ?? 0.5) * H;
    const R = Math.max(4, (mask.w ?? 0.5) * W / 2);
    const inner = R * (1 - Math.min(0.95, feather));
    // 跟踪时 cx/cy 是表达式串，不能再走 f()
    const cxS = tracked ? cx : String(f(cx));
    const cyS = tracked ? cy : String(f(cy));
    const dist = `sqrt((X-(${cxS}))*(X-(${cxS}))+(Y-(${cyS}))*(Y-(${cyS})))`;
    return `clip(255*(${f(R)}-${dist})/${f(R - inner)},0,255)`;
  }
  // 矩形
  const cx = tracked ? `(${trackExpr(mask.track, 'x', mask.x ?? 0.5)})*${W}` : (mask.x ?? 0.5) * W;
  const cy = tracked ? `(${trackExpr(mask.track, 'y', mask.y ?? 0.5)})*${H}` : (mask.y ?? 0.5) * H;
  const hw = Math.max(4, (mask.w ?? 1) * W / 2);
  const hh = Math.max(4, (mask.h ?? 1) * H / 2);
  const fp = Math.max(2, feather * Math.min(hw, hh));
  const rcx = tracked ? cx : String(f(cx));
  const rcy = tracked ? cy : String(f(cy));
  const dx = `max(0,abs(X-(${rcx}))-${f(hw)})`;
  const dy = `max(0,abs(Y-(${rcy}))-${f(hh)})`;
  return `clip(255*(${f(fp)}-sqrt((${dx})*(${dx})+(${dy})*(${dy})))/${f(fp)},0,255)`;
}

/**
 * 生成遮罩 PNG。返回绝对路径；失败返回 null（出片时按无蒙版处理）。
 */
export function generateMask(clip, W, H, outDir) {
  const mask = clip.mask;
  if (!mask || mask.type === 'none') return Promise.resolve(null);

  const file = join(outDir, `mask-${clip.id}.png`);
  if (existsSync(file)) return Promise.resolve(file);

  const expr = maskExpr(mask, W, H);
  return new Promise((resolve) => {
    const child = spawn(FFMPEG, [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:d=1`,
      '-vf', `format=gray,geq=lum='${expr}'`,
      '-frames:v', '1', file,
    ], { windowsHide: true });
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code === 0 && existsSync(file) ? file : null));
  });
}


/**
 * 位置跟踪的蒙版：生成一段灰度视频（geq 里用 T 让中心随时间移动）
 * @returns {Promise<string|null>} 视频路径
 */
export function generateTrackedMask(clip, W, H, outDir, fps = 30) {
  const mask = clip.mask;
  if (!mask || mask.type === 'none') return Promise.resolve(null);
  if (!Array.isArray(mask.track) || mask.track.length < 2) return Promise.resolve(null);
  const file = join(outDir, `mask-anim-${clip.id}.mp4`);
  if (existsSync(file)) return Promise.resolve(file);
  const expr = maskExpr(mask, W, H);
  const dur = Math.max(0.2, clip.duration + 0.05);
  return new Promise((resolve) => {
    const child = spawn(FFMPEG, [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:d=${f(dur)}:r=${fps}`,
      '-vf', `format=gray,geq=lum='${expr}'`,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'gray', file,
    ], { windowsHide: true });
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code === 0 && existsSync(file) ? file : null));
  });
}

