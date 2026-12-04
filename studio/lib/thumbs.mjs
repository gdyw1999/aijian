import * as P from './paths.mjs';
// 缩略图与素材入库：缩略图按源文件+时间缓存
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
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
