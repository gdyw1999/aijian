#!/usr/bin/env node
/** 裁掉图片四周的黑边：算墨迹包围盒，用 ffmpeg 裁出来 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const BIN = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin';
const FFMPEG = process.env.FFMPEG ?? join(BIN, 'ffmpeg.exe');

const run = (args) => new Promise((res, rej) => {
  const c = spawn(FFMPEG, args, { windowsHide: true });
  const out = []; const err = [];
  c.stdout.on('data', (d) => out.push(d));
  c.stderr.on('data', (d) => err.push(d));
  c.on('error', rej);
  c.on('close', (code) => res({ code, out: Buffer.concat(out), err: Buffer.concat(err).toString() }));
});

async function dims(file) {
  const r = await run(['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  return r.out;
}

const [, , file, out, ...rest] = process.argv;
const threshold = Number(rest[0] ?? 70);
const pad = Number(rest[1] ?? 8);

// 先用 ffprobe 取尺寸
const probe = spawn(FFMPEG.replace('ffmpeg.exe', 'ffprobe.exe'), [
  '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file,
]);
let buf = '';
probe.stdout.on('data', (d) => { buf += d.toString(); });
await new Promise((r) => probe.on('close', r));
const [w, h] = buf.trim().split(',').map(Number);

const { out: raw } = await run(['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
if (raw.length !== w * h) throw new Error(`尺寸不符 ${raw.length} vs ${w * h}`);

let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
for (let y = 0; y < h; y += 1) {
  for (let x = 0; x < w; x += 1) {
    if (raw[y * w + x] > threshold) {
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
}
if (x1 < 0) throw new Error('全黑');

const cx = Math.max(0, x0 - pad);
const cy = Math.max(0, y0 - pad);
const cw = Math.min(w - cx, x1 - x0 + 1 + pad * 2);
const ch = Math.min(h - cy, y1 - y0 + 1 + pad * 2);

await run(['-y', '-v', 'error', '-i', file, '-vf', `crop=${cw}:${ch}:${cx}:${cy}`, out]);
console.log(JSON.stringify({ file, out, crop: [cx, cy, cw, ch], src: [w, h] }, null, 2));
