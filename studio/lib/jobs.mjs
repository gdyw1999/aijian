import * as P from './paths.mjs';
// 作业持久化：服务重启后仍能看到历史和已出好的成片
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const JOBS_DIR = P.JOBS_DIR;
const MAX_JOBS = 60;

function ensureDir() {
  mkdirSync(JOBS_DIR, { recursive: true });
}

const fileFor = (kind, id) => join(JOBS_DIR, `${kind}-${id}.json`);

/** 存一条作业（覆盖写） */
export function saveJob(kind, job) {
  ensureDir();
  const data = { kind, ...job, savedAt: new Date().toISOString() };
  try {
    writeFileSync(fileFor(kind, job.id), JSON.stringify(data, null, 2), 'utf8');
  } catch {
    /* 写盘失败不影响出片 */
  }
  pruneJobs(kind);
  return data;
}

/** 只保留最近 MAX_JOBS 条 */
function pruneJobs(kind) {
  try {
    const files = readdirSync(JOBS_DIR)
      .filter((f) => f.startsWith(`${kind}-`) && f.endsWith('.json'))
      .map((f) => ({ f, mtime: Number(f.replace(/^.*?-/, '').replace('.json', '')) || 0 }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const old of files.slice(MAX_JOBS)) unlinkSync(join(JOBS_DIR, old.f));
  } catch {
    /* 清理失败无所谓 */
  }
}

export function readJob(kind, id) {
  const f = fileFor(kind, id);
  if (!existsSync(f)) return null;
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

export function listJobs(kind) {
  ensureDir();
  const out = [];
  for (const f of readdirSync(JOBS_DIR)) {
    if (!f.startsWith(`${kind}-`) || !f.endsWith('.json')) continue;
    try {
      out.push(JSON.parse(readFileSync(join(JOBS_DIR, f), 'utf8')));
    } catch {
      /* 跳过坏文件 */
    }
  }
  return out.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}

/**
 * 启动时把上次还在 running 的作业标成 interrupted（它们的进程已经没了）
 * @returns {number} 被改标的条数
 */
export function markInterrupted(kind) {
  let changed = 0;
  for (const job of listJobs(kind)) {
    if (job.status !== 'running') continue;
    if (job.file && existsSync(job.file)) {
      job.status = 'done';
      job.progress = 1;
    } else {
      job.status = 'interrupted';
      job.error = job.error ?? '服务重启，这次导出中断了';
    }
    saveJob(kind, job);
    changed += 1;
  }
  return changed;
}
