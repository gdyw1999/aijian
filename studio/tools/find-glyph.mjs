#!/usr/bin/env node
/**
 * find-glyph — 在一组照片里找同一个字（模板匹配，带尺度搜索）
 *
 *   node tools/find-glyph.mjs <seedImage> --box x,y,w,h <target1> <target2> ...
 *        [--scales 0.75,0.85,1,1.15,1.3] [--coarse 4]
 *
 * 输出每个目标里匹配到的 位置 + 尺度 + 得分（归一化互相关，1 最好）。
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';

const BIN = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin';
const FFMPEG = process.env.FFMPEG ?? join(BIN, 'ffmpeg.exe');
const TMP = process.env.TMP ?? 'C:\\Users\\QL0423\\AppData\\Local\\Temp';

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true });
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString() }));
  });
}

/** 取灰度原始像素，可选裁剪/缩放 */
async function gray(file, { crop = null, scale = 1 } = {}) {
  const filters = [];
  if (crop) filters.push(`crop=${crop[2]}:${crop[3]}:${crop[0]}:${crop[1]}`);
  if (scale !== 1) filters.push(`scale=iw/${scale}:ih/${scale}`);
  const args = ['-v', 'error', '-i', file];
  if (filters.length) args.push('-vf', filters.join(','));
  args.push('-f', 'rawvideo', '-pix_fmt', 'gray', '-');
  const r = await run(FFMPEG, args);
  if (r.code !== 0) throw new Error(r.stderr.slice(-300));
  return r.stdout;
}

/** 图片尺寸 */
async function size(file) {
  const r = await run(FFMPEG.replace('ffmpeg.exe', 'ffprobe.exe'), [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file,
  ]);
  const [w, h] = r.stdout.toString().trim().split(',').map(Number);
  return { w, h };
}

function nccAt(target, tw, th, tpl, x0, y0) {
  let sumT = 0; let sumT2 = 0;
  for (let i = 0; i < tpl.length; i += 1) { sumT += tpl[i]; sumT2 += tpl[i] * tpl[i]; }
  const n = tpl.length;
  const meanT = sumT / n;
  const varT = sumT2 / n - meanT * meanT;
  if (varT <= 1e-6) return { score: -1, mean: 0, var: 0 };

  let sumI = 0; let sumI2 = 0; let sumIT = 0;
  for (let y = 0; y < th; y += 1) {
    for (let x = 0; x < tw; x += 1) {
      const ti = y * tw + x;
      const v = target[(y0 + y) * target.__w + (x0 + x)];
      sumI += v; sumI2 += v * v; sumIT += v * tpl[ti];
    }
  }
  const meanI = sumI / n;
  const varI = sumI2 / n - meanI * meanI;
  if (varI <= 1e-6) return { score: -1, mean: meanI, var: varI };
  const cov = sumIT / n - meanI * meanT;
  return { score: cov / Math.sqrt(varI * varT), mean: meanI, var: varI };
}

/** 把 raw 包进带 __w 的对象，便于按行访问 */
const wrap = (buf, w) => { buf.__w = w; return buf; };

async function main() {
  const argv = process.argv.slice(2);
  const seed = argv[0];
  const boxIdx = argv.indexOf('--box');
  const box = argv[boxIdx + 1].split(',').map(Number);
  const scalesIdx = argv.indexOf('--scales');
  const scales = (scalesIdx > 0 ? argv[scalesIdx + 1] : '0.75,0.85,0.95,1,1.1,1.2,1.3').split(',').map(Number);
  const coarseIdx = argv.indexOf('--coarse');
  const coarse = Number(coarseIdx > 0 ? argv[coarseIdx + 1] : 4);

  const reserved = [0, boxIdx, boxIdx + 1, scalesIdx, coarseIdx];
  if (scalesIdx > 0) reserved.push(scalesIdx + 1);
  if (coarseIdx > 0) reserved.push(coarseIdx + 1);
  const targets = argv.filter((_, i) => !reserved.includes(i));

  mkdirSync(join(TMP, 'find-glyph'), { recursive: true });

  // 1. 整张裁出模板（原始分辨率）
  const tplFull = await gray(seed, { crop: box });
  const tplW = box[2];
  const tplH = box[3];

  const results = [];
  for (const file of targets) {
    const { w, h } = await size(file);

    let best = { score: -1 };

    for (const s of scales) {
      // 模板按尺度缩放后，再和整图一同降采样 coarse 倍搜索
      const tw = Math.round((tplW * s) / coarse);
      const th = Math.round((tplH * s) / coarse);
      if (tw < 4 || th < 4) continue;

      const tplBuf = await gray(seed, {
        crop: box,
        scale: 1, // 先取原尺寸
      });
      // 用 ffmpeg 缩放模板
      const back = await run(FFMPEG, [
        '-v', 'error', '-i', seed,
        '-vf', `crop=${box[2]}:${box[3]}:${box[0]}:${box[1]},scale=${tw}:${th}`,
        '-f', 'rawvideo', '-pix_fmt', 'gray', '-',
      ]);
      const tpl = back.stdout;
      if (tpl.length !== tw * th) continue;

      const imgBuf = await gray(file, { scale: coarse });
      let iw = Math.round(w / coarse);
      if (iw < 1) continue;
      // ffmpeg 的 scale=iw/N 取整方式与本地的 round 可能差 1，按实际长度反推高度
      let ih = Math.floor(imgBuf.length / iw);
      if (ih < th) {
        iw = Math.max(1, iw - 1);
        ih = Math.floor(imgBuf.length / iw);
      }
      if (ih < th || iw < tw) continue;
      const img = wrap(imgBuf, iw);

      let localBest = { score: -1 };
      const step = 1;
      for (let y = 0; y + th <= ih; y += step) {
        for (let x = 0; x + tw <= iw; x += step) {
          const r = nccAt(img, tw, th, tpl, x, y);
          if (r.score > localBest.score) localBest = { score: r.score, x, y, s };
        }
      }
      if (localBest.score > best.score) best = localBest;
      void tplFull;
    }

    if (best.score < 0) {
      results.push({ file, found: false });
      continue;
    }

    // 粗定位换算回原图坐标
    const cx = Math.round(best.x * coarse);
    const cy = Math.round(best.y * coarse);
    const cw = Math.round(tplW * best.s);
    const ch = Math.round(tplH * best.s);

    results.push({
      file, found: true,
      scale: best.s,
      score: +best.score.toFixed(3),
      box: [cx, cy, cw, ch],
      center: [cx + Math.round(cw / 2), cy + Math.round(ch / 2)],
    });
  }

  console.log(JSON.stringify({ seed, seedBox: box, results }, null, 2));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
