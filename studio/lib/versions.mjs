import * as P from './paths.mjs';
// 工程版本历史：每次保存留一份快照，能回滚
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const VERSIONS_DIR = P.VERSIONS_DIR;
const KEEP = 30;

function dirFor(projectId) {
  const safe = String(projectId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_');
  return join(VERSIONS_DIR, safe);
}

/** 存一版快照 */
export function saveVersion(projectId, project, label = '自动保存') {
  if (!projectId || !project) return { ok: false, error: '缺少工程' };
  const dir = dirFor(projectId);
  mkdirSync(dir, { recursive: true });
  // 毫秒内连续保存会撞名，加一小段随机后缀
  const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + Math.random().toString(36).slice(2, 6);
  const file = join(dir, `${stamp}.json`);
  const meta = {
    at: new Date().toISOString(),
    label: String(label).slice(0, 40),
    clips: (project.tracks ?? []).reduce((n, t) => n + (t.clips?.length ?? 0), 0),
    duration: project.duration ?? 0,
    width: project.width,
    height: project.height,
  };
  try {
    writeFileSync(file, JSON.stringify({ meta, project }, null, 1), 'utf8');
  } catch (e) {
    return { ok: false, error: e.message };
  }
  pruneVersions(projectId);
  return { ok: true, id: stamp, ...meta };
}

/** 只保留最近 KEEP 份 */
export function pruneVersions(projectId) {
  const dir = dirFor(projectId);
  if (!existsSync(dir)) return 0;
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  let removed = 0;
  for (const old of files.slice(0, Math.max(0, files.length - KEEP))) {
    try { rmSync(join(dir, old), { force: true }); removed += 1; } catch { /* 跳过 */ }
  }
  return removed;
}

/** 列出快照（新的在前） */
export function listVersions(projectId, limit = 30) {
  const dir = dirFor(projectId);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    try {
      const raw = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      out.push({
        id: f.replace(/\.json$/, ''),
        at: raw.meta?.at ?? '',
        label: raw.meta?.label ?? '',
        clips: raw.meta?.clips ?? 0,
        duration: raw.meta?.duration ?? 0,
        size: statSync(join(dir, f)).size,
      });
    } catch { /* 跳过坏文件 */ }
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit);
}

/** 读一版快照的工程内容 */
export function readVersion(projectId, versionId) {
  if (!/^[\w.:-]+$/.test(String(versionId)) || String(versionId).includes('..')) return null;
  const file = join(dirFor(projectId), `${versionId}.json`);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')).project ?? null;
  } catch {
    return null;
  }
}

/** 删掉某版 */
export function dropVersion(projectId, versionId) {
  const file = join(dirFor(projectId), `${versionId}.json`);
  if (!existsSync(file)) return false;
  rmSync(file, { force: true });
  return true;
}

