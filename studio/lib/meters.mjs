// 混音电平：量出每条音轨的峰值和平均电平，给界面画电平条
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { FFMPEG, probeHasAudio } from './export.mjs';

/** 跑一次 volumedetect，拿一段素材的电平（dB） */
export function measureRange(src, start = 0, duration = 0) {
  return new Promise((resolve) => {
    if (!src || !existsSync(src)) return resolve({ ok: false, error: '文件不存在' });
    const args = ['-v', 'info', '-nostdin'];
    if (start > 0) args.push('-ss', String(start));
    args.push('-i', src);
    if (duration > 0) args.push('-t', String(duration));
    args.push('-af', 'volumedetect', '-f', 'null', '-');

    const child = spawn(FFMPEG, args, { windowsHide: true });
    let err = '';
    child.stderr.on('data', (b) => { err += b.toString(); });
    child.on('error', (e) => resolve({ ok: false, error: e.message }));
    child.on('close', () => {
      const max = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(err);
      const mean = /mean_volume:\s*(-?[\d.]+|-inf) dB/.exec(err);
      if (!max) return resolve({ ok: false, error: '没读到电平（可能没有音轨）' });
      const num = (s) => (s === '-inf' ? -99 : Number(s));
      resolve({ ok: true, peakDb: num(max[1]), meanDb: mean ? num(mean[1]) : -99 });
    });
  });
}

/** 一段音量（0–2）对应的 dB 变化 */
function volumeDb(volume) {
  const v = Number(volume ?? 1);
  return v > 0 ? 20 * Math.log10(v) : -99;
}

/**
 * 量整个工程的所有音轨
 * @param {object} project
 * @param {(msg:string)=>void} onProgress
 */
export async function measureProject(project, onProgress = () => {}) {
  const tracks = [];
  const audioTracks = project.tracks.filter((t) => t.kind === 'audio' || t.kind === 'video');
  let done = 0;
  const total = audioTracks.reduce((n, t) => n + t.clips.length, 0) || 1;

  for (const track of audioTracks) {
    const clips = [];
    for (const clip of track.clips) {
      if (clip.kind === 'text' || clip.kind === 'sequence') continue;
      if (clip.muted) { clips.push({ id: clip.id, label: clip.label ?? '', muted: true, peakDb: -99, meanDb: -99 }); continue; }
      onProgress(`${track.name} · ${clip.label ?? '片段'}`);
      const has = await probeHasAudio(clip.src).catch(() => false);
      if (!has) {
        clips.push({ id: clip.id, label: clip.label ?? '', noAudio: true, peakDb: -99, meanDb: -99 });
      } else {
        const r = await measureRange(clip.src, clip.in ?? 0, clip.duration + 0.05);
        const trim = volumeDb(clip.volume);
        clips.push({
          id: clip.id,
          label: clip.label ?? '',
          peakDb: r.ok ? Math.round((r.peakDb + trim) * 10) / 10 : -99,
          meanDb: r.ok ? Math.round((r.meanDb + trim) * 10) / 10 : -99,
          error: r.ok ? undefined : r.error,
        });
      }
      done += 1;
    }

    const live = clips.filter((c) => c.peakDb > -90);
    tracks.push({
      id: track.id,
      name: track.name ?? track.kind,
      kind: track.kind,
      clips,
      peakDb: live.length ? Math.max(...live.map((c) => c.peakDb)) : -99,
      meanDb: live.length ? Math.round((live.reduce((n, c) => n + c.meanDb, 0) / live.length) * 10) / 10 : -99,
    });
    onProgress(`${done}/${total}`);
  }

  // 整体估算：峰值取最大，平均按能量近似
  const all = tracks.flatMap((t) => t.clips.filter((c) => c.peakDb > -90));
  const master = {
    peakDb: all.length ? Math.max(...all.map((c) => c.peakDb)) : -99,
    meanDb: all.length ? Math.round((all.reduce((n, c) => n + c.meanDb, 0) / all.length) * 10) / 10 : -99,
    clips: all.length,
  };

  return { tracks, master };
}

/** dB 转 0–1 的显示高度（-60dB 到 0dB） */
export function dbToLevel(db) {
  if (!Number.isFinite(db) || db <= -60) return 0;
  return Math.max(0, Math.min(1, (db + 60) / 60));
}
