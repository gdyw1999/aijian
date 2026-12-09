// 多版本出片：一次排队导出多个画幅
import { join } from 'node:path';
import { EXPORT_ROOT, cancelExportRun, runExport } from './export.mjs';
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
    cancelRequested: false,
    currentJobId: null,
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
      if (batch.cancelRequested) { v.status = 'cancelled'; continue; }
      v.status = 'running';
      batch.currentJobId = `${batch.id}:${v.aspect || 'src'}`;
      saveJob('batch', batch);
      try {
        const variant = withAspect(project, v.aspect || undefined, v.fit);
        const out = join(EXPORT_ROOT, `${project.id}-${(v.aspect || 'src').replace(':', 'x')}-${Date.now().toString(36)}.mp4`);
        const r = await runExport(variant, out, () => {}, { jobId: batch.currentJobId });
        if (r.ok) { v.status = 'done'; v.file = out; }
        else if (r.cancelled) { v.status = 'cancelled'; v.error = '已取消'; }
        else { v.status = 'failed'; v.error = r.error; }
      } catch (e) {
        v.status = 'failed';
        v.error = e.message;
      }
      batch.currentJobId = null;
      saveJob('batch', batch);
    }
    const all = batch.variants;
    batch.status = all.every((v) => v.status === 'done') ? 'done'
      : all.some((v) => v.status === 'done') ? 'partial'
        : batch.cancelRequested ? 'cancelled' : 'failed';
    saveJob('batch', batch);
  })();

  return { ok: true, batchId: batch.id, count: batch.variants.length };
}

/** 取消一个批次：停掉当前那版，后面的都记 cancelled */
export function cancelBatch(id) {
  const batch = batchJobs.get(id) ?? readJob('batch', id);
  if (!batch) return false;
  batch.cancelRequested = true;
  if (batch.currentJobId) cancelExportRun(batch.currentJobId);
  for (const v of batch.variants ?? []) {
    if (v.status === 'waiting') v.status = 'cancelled';
  }
  saveJob('batch', batch);
  if (batchJobs.has(id)) batchJobs.set(id, batch);
  return true;
}

export function getBatch(id) {
  return batchJobs.get(id) ?? readJob('batch', id) ?? null;
}
