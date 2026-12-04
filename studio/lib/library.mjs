import * as P from './paths.mjs';
// 内置素材库：读 assets/library/manifest.json（音乐 / 音效 / 贴纸 / 滤镜）
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

export const LIBRARY_DIR = P.LIBRARY_DIR;
const MANIFEST = join(LIBRARY_DIR, 'manifest.json');
export const LIBRARY_CATS = ['music', 'sfx', 'sticker', 'lut'];
export const CAT_LABELS = { music: '音乐', sfx: '音效', sticker: '贴纸', lut: '滤镜' };

let cache = null;

/** 读清单；变了就重读（抓素材脚本会重写） */
export function libraryManifest() {
  if (!existsSync(MANIFEST)) return { version: 1, items: [], counts: {}, source: '', totalBytes: 0 };
  const mtime = statSync(MANIFEST).mtimeMs;
  if (cache && cache.mtime === mtime) return cache.data;
  const data = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  cache = { mtime, data };
  return data;
}

/** 清掉缓存（测试用） */
export function resetLibraryCache() {
  cache = null;
}

/** 某个条目文件在本机的绝对路径；不在库里就返回 null（挡 ../ 之类） */
export function libraryFile(item, key = 'file') {
  const rel = item?.[key];
  if (!rel || typeof rel !== 'string' || isAbsolute(rel)) return null;
  const at = resolve(LIBRARY_DIR, rel);
  const back = relative(LIBRARY_DIR, at);
  if (!back || back === '..' || back.startsWith('..') || isAbsolute(back)) return null;
  return existsSync(at) && statSync(at).isFile() ? at : null;
}

/** 列表（可按分类 / 关键词过滤） */
export function listLibrary({ cat = 'all', q = '', limit = 2000 } = {}) {
  const { items } = libraryManifest();
  const needle = String(q ?? '').trim().toLowerCase();
  const out = [];
  for (const item of items) {
    if (cat && cat !== 'all' && item.cat !== cat) continue;
    if (needle) {
      const hay = `${item.name ?? ''} ${item.nameEn ?? ''} ${(item.tags ?? []).join(' ')} ${item.by ?? ''}`.toLowerCase();
      if (!hay.includes(needle)) continue;
    }
    const file = libraryFile(item, 'file');
    if (!file) continue;
    out.push({
      id: item.id,
      cat: item.cat,
      name: item.name,
      nameEn: item.nameEn ?? '',
      tags: item.tags ?? [],
      by: item.by ?? '',
      license: item.license ?? '',
      source: item.source ?? '',
      durationMs: item.durationMs ?? 0,
      w: item.w ?? 0,
      h: item.h ?? 0,
      lutSize: item.lutSize ?? 0,
      file: item.file,
      path: file,
      poster: item.poster ? libraryFile(item, 'poster') : null,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** 按 id 取一条 */
export function libraryItem(id) {
  return libraryManifest().items.find((it) => it.id === id) ?? null;
}

/** 概览：各分类数量与体积 */
export function libraryStats() {
  const m = libraryManifest();
  const counts = {};
  const bytes = {};
  for (const it of m.items) {
    counts[it.cat] = (counts[it.cat] ?? 0) + 1;
    bytes[it.cat] = (bytes[it.cat] ?? 0) + (it.bytes ?? 0);
  }
  return { source: m.source ?? '', homepage: m.homepage ?? '', generatedAt: m.generatedAt ?? '', counts, bytes, totalBytes: m.totalBytes ?? 0 };
}
