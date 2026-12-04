import * as P from './paths.mjs';
// 按时间点渲一帧（给助手"看一眼"，也方便我们自查）
import { spawn } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildExportArgs, flattenProject } from './export.mjs';
import { probeHasAudio } from './export.mjs';

const FFMPEG = P.FFMPEG;
const ROOT = P.EXPORT_ROOT;

const R = (n) => Math.round(n * 1000) / 1000;

/** 渲染一帧 PNG，返回文件路径 */
export async function renderFrame(project, t = 0, outDir = ROOT) {
  mkdirSync(outDir, { recursive: true });
  const flat = flattenProject(project);
  const duration = Math.max(0.5, flat.duration ?? 5);
  const at = Math.min(Math.max(0, Number(t) || 0), Math.max(0, duration - 0.05));
  const out = join(outDir, `frame-${flat.id}-${Math.round(at * 100) / 100}.png`);

  // 有音轨就一起探测，保持与出片一致的图结构
  const audioSources = new Set();
  for (const track of flat.tracks) {
    for (const clip of track.clips) if (clip.src) audioSources.add(clip.src);
  }
  const hasAudio = new Set();
  for (const src of audioSources) {
    if (await probeHasAudio(src)) hasAudio.add(src);
  }

  const workDir = join(outDir, `.frame-work-${Date.now().toString(36)}`);
  mkdirSync(workDir, { recursive: true });
  const { args } = buildExportArgs(flat, out, workDir, hasAudio, new Map(), { imageAt: at });

  return new Promise((resolve) => {
    const child = spawn(FFMPEG, args, { windowsHide: true });
    let err = '';
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => resolve({ ok: false, error: e.message }));
    child.on('close', (code) => {
      if (code === 0 && existsSync(out)) resolve({ ok: true, file: out, t: R(at) });
      else resolve({ ok: false, error: err.slice(-600) || `ffmpeg 退出码 ${code}` });
    });
  });
}
