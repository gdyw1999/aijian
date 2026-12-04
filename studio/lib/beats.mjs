import * as P from './paths.mjs';
// 节拍检测：优先用 librosa（频谱起音，准）+ 能量法兜底（不依赖 Python）
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FFMPEG = P.FFMPEG;
const HERE = dirname(fileURLToPath(import.meta.url));
const PY_SCRIPT = join(HERE, 'beats.py');
const VENV_PY = P.AUDIO_PY;

const R = (n) => Math.round(n * 1000) / 1000;

/** 找可用的 Python：优先随包 venv，其次本机 python */
export function findPython() {
  if (existsSync(VENV_PY)) return VENV_PY;
  return 'python';
}

/** Python 环境是否就绪（能 import librosa） */
export async function audioStatus() {
  const python = findPython();
  if (!existsSync(python) && python !== 'python') {
    return { ok: false, python: null, reason: '没有 Python 环境' };
  }
  return new Promise((resolve) => {
    const child = spawn(python, ['-c', 'import librosa, soundfile; print(librosa.__version__)'], {
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', () => resolve({ ok: false, python, reason: 'Python 启动失败' }));
    child.on('close', (code) => {
      if (code === 0) resolve({ ok: true, python, version: out.trim(), engine: 'librosa' });
      else resolve({ ok: false, python, reason: (err || out).split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 200) });
    });
  });
}

/** 用 librosa 做精确节拍分析 */
export async function detectBeatsPrecise(src) {
  const python = findPython();
  return new Promise((resolve) => {
    const child = spawn(python, [PY_SCRIPT, src], {
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', () => resolve({ ok: false, error: 'Python 启动失败' }));
    child.on('close', () => {
      const last = out.trim().split(/\r?\n/).filter(Boolean).pop() ?? '';
      try {
        const data = JSON.parse(last);
        if (!data.ok) return resolve({ ok: false, error: data.error ?? '分析失败' });
        return resolve({
          ok: true,
          engine: data.engine ?? 'librosa',
          version: data.version,
          duration: data.duration,
          tempo: data.tempo,
          beats: data.beats ?? [],
          onsets: data.onsets ?? [],
        });
      } catch {
        resolve({ ok: false, error: (err || out).split('\n').filter(Boolean).slice(-3).join(' ').slice(0, 300) || '没有输出' });
      }
    });
  });
}

/** 解码成单声道浮点 PCM（默认 16kHz，够做包络） */
export function decodePcm(src, sampleRate = 16000) {
  const args = ['-hide_banner', '-v', 'error', '-i', src, '-ac', '1', '-ar', String(sampleRate), '-f', 's16le', '-'];
  return new Promise((resolve) => {
    const child = spawn(FFMPEG, args, { windowsHide: true });
    const chunks = [];
    child.stdout.on('data', (d) => chunks.push(d));
    child.on('error', () => resolve({ ok: false, error: 'ffmpeg 不可用' }));
    child.on('close', () => {
      const buf = Buffer.concat(chunks);
      if (!buf.length) return resolve({ ok: false, error: '没有音频数据' });
      const samples = new Float32Array(buf.length / 2);
      for (let i = 0; i < samples.length; i += 1) samples[i] = buf.readInt16LE(i * 2) / 32768;
      resolve({ ok: true, samples, sampleRate });
    });
  });
}

/**
 * 从 PCM 找拍点
 * @param {Float32Array} samples
 * @param {number} sampleRate
 * @param {object} opt  hopMs 包络帧长、minGap 两拍最小间隔、sensitivity 灵敏度倍数
 */
export function detectBeats(samples, sampleRate, { hopMs = 20, minGap = 0.22, sensitivity = 1.6 } = {}) {
  const hop = Math.max(1, Math.round((sampleRate * hopMs) / 1000));
  const frames = Math.floor(samples.length / hop);
  if (frames < 4) return { ok: false, error: '音频太短' };

  // 每帧能量（RMS）
  const energy = new Float32Array(frames);
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    const base = f * hop;
    for (let i = 0; i < hop; i += 1) sum += samples[base + i] ** 2;
    energy[f] = Math.sqrt(sum / hop);
  }

  // 起音强度 = 当前帧能量相对前几帧均值的增量（正向）
  const onset = new Float32Array(frames);
  const back = 5;
  for (let f = back; f < frames; f += 1) {
    let avg = 0;
    for (let k = 1; k <= back; k += 1) avg += energy[f - k];
    avg /= back;
    onset[f] = Math.max(0, energy[f] - avg);
  }

  const mean = onset.reduce((n, v) => n + v, 0) / Math.max(1, onset.length);
  const avgEnergy = energy.reduce((n, v) => n + v, 0) / frames;
  // 静音/近静音：没有可用的起音信息，直接返回空，别把 0 当成峰
  if (mean < 1e-6 || avgEnergy < 1e-4) {
    return { ok: true, beats: [], frames, avgEnergy };
  }
  const threshold = mean * sensitivity;

  const beats = [];
  let last = -Infinity;
  for (let f = 1; f < frames - 1; f += 1) {
    if (onset[f] <= 0 || onset[f] < threshold) continue;
    if (onset[f] < onset[f - 1] || onset[f] < onset[f + 1]) continue;  // 只取局部峰
    const t = (f * hopMs) / 1000;
    if (t - last < minGap) continue;
    beats.push(R(t));
    last = t;
  }

  return { ok: true, beats, frames, avgEnergy };
}

/** 由拍点估 BPM（中位间隔） */
export function estimateBpm(beats) {
  if (!Array.isArray(beats) || beats.length < 4) return null;
  const gaps = [];
  for (let i = 1; i < beats.length; i += 1) gaps.push(beats[i] - beats[i - 1]);
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  if (!median) return null;
  return Math.round(60 / median);
}
