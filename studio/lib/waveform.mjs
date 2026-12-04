import * as P from './paths.mjs';
// 音频波形：ffmpeg 解码成 s16 单声道 → 归一化峰值数组
import { spawn } from 'node:child_process';

const FFMPEG = P.FFMPEG;
const cache = new Map();

/**
 * @param {string} src 源文件
 * @param {number} buckets 目标峰值个数
 * @param {number} start 从源的哪一秒开始
 * @param {number} duration 取多长
 */
export function waveform(src, buckets = 600, start = 0, duration = 0) {
  const key = `${src}|${buckets}|${start}|${duration}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key));

  return new Promise((resolve) => {
    const args = ['-v', 'error', '-ss', String(start)];
    if (duration > 0) args.push('-t', String(duration));
    args.push('-i', src, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-');

    const child = spawn(FFMPEG, args, { windowsHide: true });
    const chunks = [];
    let bytes = 0;
    child.stdout.on('data', (d) => { chunks.push(d); bytes += d.length; });
    child.on('error', () => resolve({ ok: false, error: 'ffmpeg 不可用' }));
    child.on('close', () => {
      if (!bytes) return resolve({ ok: false, error: '没有音频数据' });
      const pcm = Buffer.concat(chunks);
      const samples = Math.floor(pcm.length / 2);
      const per = Math.max(1, Math.floor(samples / buckets));
      const peaks = [];
      for (let b = 0; b < buckets; b += 1) {
        const from = b * per;
        const to = Math.min(samples, from + per);
        let peak = 0;
        for (let i = from; i < to; i += 1) {
          const v = Math.abs(pcm.readInt16LE(i * 2));
          if (v > peak) peak = v;
        }
        peaks.push(Math.round((peak / 32768) * 100) / 100);
      }
      const result = { ok: true, peaks, buckets };
      cache.set(key, result);
      if (cache.size > 200) cache.delete(cache.keys().next().value);
      resolve(result);
    });
  });
}
