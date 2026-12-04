import * as P from './paths.mjs';
// 代理（proxy）：大素材生成一份低分辨率拷贝，预览用它、出片用原片
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FFMPEG = P.FFMPEG;

export const PROXY_DIR = P.PROXIES_DIR;
export const DEFAULT_PROXY_HEIGHT = 720;

/** 超过这个像素数才值得做代理（约等于 1080p） */
const PROXY_THRESHOLD = 1920 * 1080 * 1.2;

/** 一个素材对应一个固定路径，重复生成会命中缓存 */
export function proxyPathFor(src, height = DEFAULT_PROXY_HEIGHT) {
  const h = createHash('sha1').update(String(src)).digest('hex').slice(0, 12);
  return join(PROXY_DIR, `${h}-h${height}.mp4`);
}

/** 素材该不该做代理 */
export function shouldProxy(info) {
  if (!info?.width || !info?.height) return false;
  return info.width * info.height > PROXY_THRESHOLD;
}

/** 代理是否已就绪且比原片新 */
export function proxyReady(src, height = DEFAULT_PROXY_HEIGHT) {
  const p = proxyPathFor(src, height);
  if (!existsSync(p)) return false;
  try {
    return statSync(p).mtimeMs >= statSync(src).mtimeMs;
  } catch {
    return true;
  }
}

/**
 * 生成代理；已就绪直接返回（cached: true）
 * @returns {Promise<{ok:boolean, path?:string, cached?:boolean, error?:string}>}
 */
export function makeProxy(src, { height = DEFAULT_PROXY_HEIGHT } = {}) {
  if (!src || !existsSync(src)) return Promise.resolve({ ok: false, error: '素材不存在' });
  const out = proxyPathFor(src, height);
  if (proxyReady(src, height)) return Promise.resolve({ ok: true, path: out, cached: true });

  mkdirSync(PROXY_DIR, { recursive: true });
  const args = [
    '-hide_banner', '-v', 'error', '-y',
    '-i', src,
    '-vf', `scale=-2:${height}:flags=bicubic`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
    '-c:a', 'aac', '-b:a', '96k',
    '-movflags', '+faststart',
    out,
  ];

  return new Promise((resolve) => {
    const child = spawn(FFMPEG, args, { windowsHide: true });
    let err = '';
    child.stderr.on('data', (d) => { err = (err + d.toString()).slice(-2000); });
    child.on('error', (e) => resolve({ ok: false, error: e.message }));
    child.on('close', (code) => {
      if (code === 0 && existsSync(out)) resolve({ ok: true, path: out, cached: false });
      else resolve({ ok: false, error: err.slice(-500) || `ffmpeg 退出码 ${code}` });
    });
  });
}
