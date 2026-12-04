// 多版本出片：一次排队导出多个画幅
import { join } from 'node:path';
import { EXPORT_ROOT, runExport } from './export.mjs';
import { withAspect } from './project.mjs';
import { readJob, saveJob } from './jobs.mjs';

export const batchJobs = new Map();

/**
 * 开一个导出批次（不等待，后台顺序执行）
 * @param {object} project 归一化过的工程
 * @param {Array<{aspect?:string, fit?:string}>} variants
 */
export async function startBatchExport(project, variants = []) {
  const list = Array.isArray(variants) && variants.length
    ? variants
    : [{ aspect: project.aspect ?? '16:9', fit: project.fit ?? 'contain' }];

  const batch = {
    id: `b-${Date.now().toString(36)}`,
    status: 'running',
    projectId: project.id,
    variants: list.map((v) => ({
      aspect: v.aspect ?? '',
      fit: v.fit === 'cover' ? 'cover' : 'contain',
      status: 'waiting',
      file: null,
      error: null,
    })),
  };
  batchJobs.set(batch.id, batch);
  saveJob('batch', batch);

  (async () => {
    for (const v of batch.variants) {
      v.status = 'running';
      saveJob('batch', batch);
      try {
        const variant = withAspect(project, v.aspect || undefined, v.fit);
        const out = join(EXPORT_ROOT, `${project.id}-${(v.aspect || 'src').replace(':', 'x')}-${Date.now().toString(36)}.mp4`);
        const r = await runExport(variant, out, () => {});
        if (r.ok) { v.status = 'done'; v.file = out; } else { v.status = 'failed'; v.error = r.error; }
      } catch (e) {
        v.status = 'failed';
        v.error = e.message;
      }
    }
    batch.status = batch.variants.every((v) => v.status === 'done') ? 'done'
      : batch.variants.some((v) => v.status === 'done') ? 'partial' : 'failed';
    saveJob('batch', batch);
  })();

  return { ok: true, batchId: batch.id, count: batch.variants.length };
}

export function getBatch(id) {
  return batchJobs.get(id) ?? readJob('batch', id) ?? null;
}
