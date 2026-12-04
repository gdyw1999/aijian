import * as P from './paths.mjs';
// 静音检测：找出「有人在说话」的区间，用来智能切片、去停顿
import { spawn } from 'node:child_process';

const FFMPEG = P.FFMPEG;

const R = (n) => Math.round(n * 1000) / 1000;

/**
 * 跑 silencedetect，返回说话区间 [{start,end}]
 * @param {string} src
 * @param {object} opt  noiseDb 噪声门限（-30 比较稳）、minSilence 多长算停顿、pad 两端留白
 */
export async function detectSpeech(src, { noiseDb = -30, minSilence = 0.45, pad = 0.06, duration = 0 } = {}) {
  const args = ['-hide_banner', '-v', 'info', '-i', src, '-map', '0:a?', '-af',
    `silencedetect=noise=${noiseDb}dB:d=${minSilence}`, '-f', 'null', '-'];

  const { log, total } = await new Promise((resolve) => {
    const child = spawn(FFMPEG, args, { windowsHide: true });
    let buf = '';
    child.stderr.on('data', (d) => { buf += d.toString(); });
    child.on('error', () => resolve({ log: '', total: 0 }));
    child.on('close', () => {
      const m = buf.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
      const dur = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
      resolve({ log: buf, total: dur });
    });
  });

  const dur = Number(duration) || total;
  if (!log) return { ok: false, error: '读不出音频信息' };

  const silences = [];
  let open = null;
  for (const line of log.split('\n')) {
    const a = line.match(/silence_start:\s*(-?[\d.]+)/);
    if (a) { open = Math.max(0, Number(a[1])); continue; }
    const b = line.match(/silence_end:\s*(-?[\d.]+)/);
    if (b && open !== null) {
      silences.push({ start: open, end: Number(b[1]) });
      open = null;
    }
  }
  if (open !== null && dur > 0) silences.push({ start: open, end: dur });

  // 静音之外就是说话
  const speech = [];
  let cursor = 0;
  for (const s of silences.sort((x, y) => x.start - y.start)) {
    if (s.start - cursor > 0.15) speech.push({ start: cursor, end: s.start });
    cursor = Math.max(cursor, s.end);
  }
  if (dur - cursor > 0.15) speech.push({ start: cursor, end: dur });

  const padded = speech.map((s) => ({
    start: R(Math.max(0, s.start - pad)),
    end: R(Math.min(dur || s.end + pad, s.end + pad)),
  }));

  return {
    ok: true,
    duration: R(dur),
    silences: silences.map((s) => ({ start: R(s.start), end: R(s.end) })),
    speech: padded,
    saved: R(silences.reduce((n, s) => n + (s.end - s.start), 0)),
  };
}

/**
 * 镜头检测：按画面统计量突变找切点，返回镜头区间 [{start,end}]
 * 用 signalstats 采样（scene/scdet 在这个构建里对纯色切换会判 0）
 */
export async function detectShots(src, { threshold = 30, minShot = 0.6, duration = 0, fps = 10 } = {}) {
  const args = ['-hide_banner', '-v', 'error', '-i', src,
    '-vf', `fps=${fps},signalstats,metadata=print:file=-`, '-an', '-f', 'null', '-'];

  const log = await new Promise((resolve) => {
    const child = spawn(FFMPEG, args, { windowsHide: true });
    let buf = '';
    child.stdout.on('data', (d) => { buf += d.toString(); });
    child.on('error', () => resolve(''));
    child.on('close', () => resolve(buf));
  });

  if (!log.trim()) return { ok: false, error: '读不到画面统计' };

  const frames = [];
  let cur = null;
  for (const line of log.split('\n')) {
    const t = line.match(/pts_time:([\d.]+)/);
    if (t) { cur = { t: Number(t[1]), y: 0, u: 0, v: 0 }; frames.push(cur); continue; }
    if (!cur) continue;
    const y = line.match(/YAVG=([\d.]+)/);
    if (y) { cur.y = Number(y[1]); continue; }
    const u = line.match(/UAVG=([\d.]+)/);
    if (u) { cur.u = Number(u[1]); continue; }
    const v = line.match(/VAVG=([\d.]+)/);
    if (v) cur.v = Number(v[1]);
  }
  if (frames.length < 2) return { ok: false, error: '采样点太少' };

  const end = Number(duration) || frames[frames.length - 1].t + 1 / fps;
  const cuts = [];
  for (let i = 1; i < frames.length; i += 1) {
    const a = frames[i - 1];
    const b = frames[i];
    const delta = Math.abs(b.y - a.y) + Math.abs(b.u - a.u) + Math.abs(b.v - a.v);
    if (delta >= threshold) cuts.push(R(a.t + 1 / fps));
  }

  const shots = [];
  let cursor = 0;
  for (const cut of cuts) {
    if (cut - cursor < minShot) continue;
    shots.push({ start: R(cursor), end: R(cut) });
    cursor = cut;
  }
  if (end - cursor > 0.15) shots.push({ start: R(cursor), end: R(end) });

  return { ok: true, duration: R(end), cuts, shots, samples: frames.length };
}

/**
 * 把说话（或镜头）区间整理成片段：太长的切开，太短的丢掉
 * @returns [{start,end}] 在源里的区间
 */
export function planCuts(speech, { maxClip = 8, minClip = 0.6, target = 0 } = {}) {
  const out = [];
  for (const seg of speech) {
    const len = seg.end - seg.start;
    if (len < minClip) continue;
    const parts = Math.max(1, Math.ceil(len / maxClip));
    const step = len / parts;
    for (let i = 0; i < parts; i += 1) {
      out.push({ start: R(seg.start + step * i), end: R(seg.start + step * (i + 1)) });
    }
  }
  if (!target || !out.length) return out;

  // 目标时长更短：按比例只保留前面的部分
  const totalLen = out.reduce((n, c) => n + (c.end - c.start), 0);
  if (totalLen <= target) return out;
  const keep = [];
  let acc = 0;
  for (const c of out) {
    const len = c.end - c.start;
    if (acc + len <= target) { keep.push(c); acc += len; continue; }
    const rest = R(target - acc);
    if (rest >= minClip) keep.push({ start: c.start, end: R(c.start + rest) });
    break;
  }
  return keep;
}
