import * as P from './paths.mjs';
// 缩略图与素材入库：缩略图按源文件+时间缓存
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { FFMPEG } from './export.mjs';

export const THUMB_DIR = P.THUMBS_DIR;
export const IMPORT_DIR = P.IMPORT_DIR;

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);

function ensure(dir) {
  mkdirSync(dir, { recursive: true });
}

/**
 * 生成（或复用）一张缩略图
 * @param {string} src 素材路径
 * @param {{t?:number, width?:number}} opts
 * @returns {{ok:true, path:string, cached:boolean}|{ok:false, error:string}}
 */
export function makeThumb(src, { t = 1, width = 240 } = {}) {
  if (!src || !existsSync(src)) return { ok: false, error: '素材不存在' };
  ensure(THUMB_DIR);
  const isImage = IMAGE_EXT.has(extname(src).toLowerCase());
  const w = Math.max(48, Math.min(640, Math.round(width) || 240));
  const at = isImage ? 0 : Math.max(0, Number(t) || 0);
  const key = createHash('sha1').update(`${src}|${statSync(src).mtimeMs}|${at.toFixed(2)}|${w}`).digest('hex').slice(0, 16);
  const out = join(THUMB_DIR, `${key}.jpg`);
  if (existsSync(out)) return { ok: true, path: out, cached: true };

  const args = ['-y', '-v', 'error'];
  if (!isImage) args.push('-ss', at.toFixed(2));
  args.push('-i', src, '-frames:v', '1', '-vf', `scale=${w}:-2`, '-q:v', '4', out);
  const r = spawnSync(FFMPEG, args, { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  if (r.status !== 0 || !existsSync(out)) {
    return { ok: false, error: (r.stderr ?? '').slice(-200) || '生成失败' };
  }
  return { ok: true, path: out, cached: false };
}

/**
 * 生成（或复用）一条缩略帧胶片带：一次 ffmpeg 把 N 帧平铺成一张长图
 * @param {string} src 素材路径
 * @param {{t?:number, dur?:number, n?:number, width?:number}} opts
 * @returns {{ok:true, path:string, cached:boolean}|{ok:false, error:string}}
 */
export function makeFilmstrip(src, { t = 0, dur = 0, n = 4, width = 160 } = {}) {
  if (!src || !existsSync(src)) return { ok: false, error: '素材不存在' };
  ensure(THUMB_DIR);
  const isImage = IMAGE_EXT.has(extname(src).toLowerCase());
  const cols = Math.max(1, Math.min(12, Math.round(Number(n) || 4)));
  const w = Math.max(48, Math.min(320, Math.round(Number(width) || 160)));
  const start = Math.max(0, Number(t) || 0);
  const length = Math.max(0.2, Number(dur) || 0);
  const key = createHash('sha1').update(`${src}|${statSync(src).mtimeMs}|${start.toFixed(2)}|${length.toFixed(2)}|${cols}|${w}`).digest('hex').slice(0, 16);
  const out = join(THUMB_DIR, `${key}-strip.jpg`);
  if (existsSync(out)) return { ok: true, path: out, cached: true };

  const args = ['-y', '-v', 'error'];
  if (isImage) {
    args.push('-i', src, '-vf', `scale=${w}:-2`, '-frames:v', '1', '-q:v', '5', out);
  } else {
    // fps 稍微多给一点（(cols+0.5)/时长），保证 tile 能收满一整条 N 帧
    const fps = ((cols + 0.5) / length).toFixed(4);
    args.push('-ss', start.toFixed(2), '-t', length.toFixed(2), '-i', src,
      '-vf', `fps=${fps},scale=${w}:-2,tile=${cols}x1`, '-frames:v', '1', '-q:v', '5', out);
  }
  const r = spawnSync(FFMPEG, args, { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  if (r.status !== 0 || !existsSync(out)) {
    return { ok: false, error: (r.stderr ?? '').slice(-200) || '生成失败' };
  }
  return { ok: true, path: out, cached: false };
}

// 并发闸：时间线一屏可能同时要几十条胶片带，别把机器打满
let stripBusy = 0;
const stripQueue = [];
const stripInflight = new Map();

function withSlot(fn) {
  return new Promise((resolve) => {
    const run = () => {
      stripBusy += 1;
      Promise.resolve()
        .then(fn)
        .then(resolve, () => resolve({ ok: false, error: '生成失败' }))
        .finally(() => {
          stripBusy -= 1;
          const next = stripQueue.shift();
          if (next) next();
        });
    };
    if (stripBusy < 4) run();
    else stripQueue.push(run);
  });
}

/**
 * 异步版胶片带：不阻塞 HTTP 服务（同步 ffmpeg 会把整个服务卡住）
 * 同一个 key 被并发请求时只生成一次
 */
export function makeFilmstripAsync(src, opts = {}) {
  const { t = 0, dur = 0, n = 6, width = 160 } = opts;
  if (!src || !existsSync(src)) return Promise.resolve({ ok: false, error: '素材不存在' });
  ensure(THUMB_DIR);
  const isImage = IMAGE_EXT.has(extname(src).toLowerCase());
  const cols = Math.max(1, Math.min(12, Math.round(Number(n) || 6)));
  const w = Math.max(48, Math.min(320, Math.round(Number(width) || 160)));
  const start = Math.max(0, Number(t) || 0);
  const length = Math.max(0.2, Number(dur) || 0);
  const key = createHash('sha1').update(`${src}|${statSync(src).mtimeMs}|${start.toFixed(2)}|${length.toFixed(2)}|${cols}|${w}`).digest('hex').slice(0, 16);
  const out = join(THUMB_DIR, `${key}-strip.jpg`);
  if (existsSync(out)) return Promise.resolve({ ok: true, path: out, cached: true });
  const running = stripInflight.get(key);
  if (running) return running;

  const args = ['-y', '-v', 'error'];
  if (isImage) {
    args.push('-i', src, '-vf', `scale=${w}:-2`, '-frames:v', '1', '-q:v', '5', out);
  } else {
    const fps = ((cols + 0.5) / length).toFixed(4);
    args.push('-ss', start.toFixed(2), '-t', length.toFixed(2), '-i', src,
      '-vf', `fps=${fps},scale=${w}:-2,tile=${cols}x1`, '-frames:v', '1', '-q:v', '5', out);
  }

  const job = withSlot(() => new Promise((resolve) => {
    const child = spawn(FFMPEG, args, { windowsHide: true });
    let err = '';
    child.stderr.on('data', (d) => { err = (err + d.toString()).slice(-2000); });
    child.on('error', (e) => resolve({ ok: false, error: e.message }));
    child.on('close', (code) => {
      if (code === 0 && existsSync(out)) resolve({ ok: true, path: out, cached: false });
      else resolve({ ok: false, error: err.slice(-200) || '生成失败' });
    });
  })).finally(() => stripInflight.delete(key));
  stripInflight.set(key, job);
  return job;
}

/** 保存浏览器传来的文件（拖拽/选择导入用） */
export function saveImport(filename, buffer) {
  if (!buffer?.length) return { ok: false, error: '空文件' };
  ensure(IMPORT_DIR);
  const safe = String(filename || 'import.bin').replace(/[\\/:*?"<>|]/g, '_').slice(-80);
  const stamp = Date.now().toString(36);
  const out = join(IMPORT_DIR, `${stamp}-${safe}`);
  try {
    writeFileSync(out, buffer);
    return { ok: true, path: out, name: safe, size: buffer.length };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** 统计导入目录占用 */
export function importStats() {
  if (!existsSync(IMPORT_DIR)) return { count: 0, bytes: 0 };
  let bytes = 0;
  let count = 0;
  for (const f of readdirSync(IMPORT_DIR)) {
    try {
      bytes += statSync(join(IMPORT_DIR, f)).size;
      count += 1;
    } catch { /* 跳过 */ }
  }
  return { count, bytes };
}
