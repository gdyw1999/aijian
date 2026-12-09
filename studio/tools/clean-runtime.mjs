// 清理 .runtime 里的临时残留：孤儿缩略图、过期作业日志
// 用法：node tools/clean-runtime.mjs [--dry]
import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_ROOT, THUMBS_DIR, JOBS_DIR } from '../lib/paths.mjs';

const dry = process.argv.includes('--dry');
const projectIds = new Set(
  readdirSync(PROJECT_ROOT).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')),
);

const removed = { thumbs: 0, jobs: 0 };
const freed = { bytes: 0 };

function kill(dir, keep) {
  let n = 0;
  let bytes = 0;
  let files = [];
  try { files = readdirSync(dir); } catch { return { n, bytes }; }
  for (const f of files) {
    const full = join(dir, f);
    let st;
    try { st = statSync(full); } catch { continue; }
    if (!st.isFile()) continue;
    if (keep(f, st)) continue;
    n += 1;
    bytes += st.size;
    if (!dry) { try { unlinkSync(full); } catch { /* ignore */ } }
  }
  return { n, bytes };
}

// 1) 缩略图：文件名形如 <projectId>-<hash>.png，工程没了就是孤儿
const thumbs = kill(THUMBS_DIR, (f) => {
  const base = f.replace(/\.(png|jpg|webp)$/i, '');
  for (const id of projectIds) if (base === id || base.startsWith(`${id}-`) || base.startsWith(`${id}_`)) return true;
  return false;
});
removed.thumbs = thumbs.n;
freed.bytes += thumbs.bytes;

// 2) 作业日志：7 天前的删掉（现场的作业状态在内存里，历史日志只是留档）
const cutoff = Date.now() - 7 * 86400000;
const jobs = kill(JOBS_DIR, (_f, st) => st.mtimeMs >= cutoff);
removed.jobs = jobs.n;
freed.bytes += jobs.bytes;

console.log(`工程 ${projectIds.size} 个 · 缩略图清理 ${removed.thumbs} 个 · 作业日志清理 ${removed.jobs} 个 · 释放 ${(freed.bytes / 1024 / 1024).toFixed(1)} MB${dry ? '（演练，没真删）' : ''}`);
