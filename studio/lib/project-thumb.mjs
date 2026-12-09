// 工程列表的首帧缩略图：渲染一帧 → 缩到 320 宽 → 存 .runtime/thumbs/<id>.png
// 工程文件比缩略图新的时候自动重做，所以改完工程回到列表就能看到新画面
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { FFMPEG, PROJECT_ROOT, THUMBS_DIR } from './paths.mjs';
import { loadProject } from './project.mjs';
import { renderFrame } from './preview.mjs';

const inflight = new Map();

/** 挑一个「有画面」的时间点：最早的非音频片段往里走一点 */
function thumbTime(project) {
  let best = null;
  for (const track of project.tracks ?? []) {
    if (track.kind === 'audio') continue;
    for (const clip of track.clips ?? []) {
      if (clip.kind === 'audio') continue;
      if (best === null || (clip.start ?? 0) < best) best = clip.start ?? 0;
    }
  }
  const base = best ?? 0;
  return Math.max(0.2, base + 0.8);
}

function scaleTo(src, out, width) {
  return new Promise((resolve) => {
    const child = spawn(FFMPEG, [
      '-y', '-v', 'error', '-i', src,
      '-vf', `scale=${width}:-2`, '-frames:v', '1', out,
    ], { windowsHide: true });
    let err = '';
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => resolve({ ok: false, error: e.message }));
    child.on('close', (code) => {
      if (code === 0 && existsSync(out)) resolve({ ok: true });
      else resolve({ ok: false, error: err.slice(-400) || `ffmpeg 退出码 ${code}` });
    });
  });
}

/**
 * 取工程缩略图（PNG Buffer）
 * @returns {Promise<{ok:true, buf:Buffer}|{ok:false, error:string}>}
 */
export async function projectThumb(id) {
  const key = String(id);
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    const project = loadProject(key);
    if (!project) return { ok: false, error: '工程不存在' };
    const file = join(THUMBS_DIR, `${key}.png`);
    const src = join(PROJECT_ROOT, `${key}.json`);
    mkdirSync(THUMBS_DIR, { recursive: true });
    const fresh = existsSync(file) && existsSync(src) && statSync(file).mtimeMs >= statSync(src).mtimeMs;
    if (!fresh) {
      const r = await renderFrame(project, thumbTime(project));
      if (!r.ok) return { ok: false, error: r.error };
      const scaled = await scaleTo(r.file, file, 320);
      try { unlinkSync(r.file); } catch { /* 临时帧删不掉就算了 */ }
      if (!scaled.ok) return { ok: false, error: scaled.error };
    }
    return { ok: true, buf: readFileSync(file) };
  })();
  inflight.set(key, job);
  try {
    return await job;
  } finally {
    inflight.delete(key);
  }
}
