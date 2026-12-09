// 多版本出片：一次排队导出多个画幅（带进度、剩余时间估算、暂停/继续）
import { join } from 'node:path';
import { EXPORT_ROOT, cancelExportRun, runExport } from './export.mjs';
import { withAspect } from './project.mjs';
import { readJob, saveJob } from './jobs.mjs';

export const batchJobs = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    paused: false,
    currentJobId: null,
    projectId: project.id,
    duration: project.duration,
    fps: project.fps ?? 30,
    startedAt: Date.now(),
    variants: list.map((v) => ({
      aspect: v.aspect ?? '',
      fit: v.fit === 'cover' ? 'cover' : 'contain',
      status: 'waiting',
      progress: 0,
      t: 0,
      seconds: null,     // 这一版实际花了多久
      file: null,
      error: null,
    })),
  };
  batchJobs.set(batch.id, batch);
  saveJob('batch', batch);

  (async () => {
    for (const v of batch.variants) {
      // 暂停：这一版开始之前停住，等继续
      while (batch.paused && !batch.cancelRequested) await sleep(400);
      if (batch.cancelRequested) { v.status = 'cancelled'; continue; }
      v.status = 'running';
      v.startedAt = Date.now();
      batch.currentJobId = `${batch.id}:${v.aspect || 'src'}`;
      saveJob('batch', batch);
      let lastSave = 0;
      try {
        const variant = withAspect(project, v.aspect || undefined, v.fit);
        const out = join(EXPORT_ROOT, `${project.id}-${(v.aspect || 'src').replace(':', 'x')}-${Date.now().toString(36)}.mp4`);
        const r = await runExport(variant, out, (p, t) => {
          v.progress = p;
          v.t = t;
          if (Date.now() - lastSave > 1500) { lastSave = Date.now(); saveJob('batch', batch); }
        }, { jobId: batch.currentJobId });
        if (r.ok) { v.status = 'done'; v.file = out; v.progress = 1; }
        else if (r.cancelled) { v.status = 'cancelled'; v.error = '已取消'; }
        else { v.status = 'failed'; v.error = r.error; }
      } catch (e) {
        v.status = 'failed';
        v.error = e.message;
      }
      v.seconds = Math.round((Date.now() - v.startedAt) / 100) / 10;
      batch.currentJobId = null;
      saveJob('batch', batch);
    }
    const all = batch.variants;
    batch.status = all.every((v) => v.status === 'done') ? 'done'
      : all.some((v) => v.status === 'done') ? 'partial'
        : batch.cancelRequested ? 'cancelled' : 'failed';
    batch.endedAt = Date.now();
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

/** 暂停 / 继续排队（当前正在编码的那一版会跑完，不会中断） */
export function pauseBatch(id, paused) {
  const batch = batchJobs.get(id) ?? readJob('batch', id);
  if (!batch) return false;
  batch.paused = Boolean(paused);
  saveJob('batch', batch);
  if (batchJobs.has(id)) batchJobs.set(id, batch);
  return true;
}

/** 剩余时间估算（秒）：按已完成/进行中的比例反推 */
export function batchEta(batch) {
  if (!batch) return null;
  const vs = batch.variants ?? [];
  const finished = vs.filter((v) => v.status === 'done' || v.status === 'failed' || v.status === 'cancelled');
  const running = vs.find((v) => v.status === 'running');
  const doneFrac = (finished.length + (running?.progress ?? 0)) / Math.max(1, vs.length);
  if (doneFrac < 0.03) return null;
  const elapsed = (Date.now() - (batch.startedAt ?? Date.now())) / 1000;
  return Math.max(0, elapsed / doneFrac - elapsed);
}

export function getBatch(id) {
  return batchJobs.get(id) ?? readJob('batch', id) ?? null;
}
