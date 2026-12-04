// 量滚动：两帧灰度图做垂直位移相关
import { readFileSync } from 'node:fs';

const [aPath, bPath, wStr, hStr, dtStr, maxStr] = process.argv.slice(2);
const W = Number(wStr);
const H = Number(hStr);
const dt = Number(dtStr);
const MAX = Number(maxStr ?? 80);

const a = readFileSync(aPath);
const b = readFileSync(bPath);
if (a.length !== W * H || b.length !== W * H) {
  console.error(`尺寸不符: ${a.length} / ${b.length} vs ${W * H}`);
  process.exit(1);
}

const x0 = Math.floor(W * 0.12);
const x1 = Math.floor(W * 0.88);

function score(shift) {
  let sum = 0;
  let n = 0;
  for (let y = 80; y < H - 80; y += 2) {
    const yb = y + shift;
    if (yb < 0 || yb >= H) continue;
    for (let x = x0; x < x1; x += 3) {
      sum += Math.abs(a[y * W + x] - b[yb * W + x]);
      n += 1;
    }
  }
  return n ? sum / n : Infinity;
}

let best = 0;
let bestScore = Infinity;
for (let s = -MAX; s <= MAX; s += 1) {
  const v = score(s);
  if (v < bestScore) { bestScore = v; best = s; }
}

console.log(JSON.stringify({
  shiftPx: best,
  dt,
  pxPerSec: Math.round((best / dt) * 10) / 10,
  meanAbsDiff: Math.round(bestScore * 100) / 100,
}, null, 2));
