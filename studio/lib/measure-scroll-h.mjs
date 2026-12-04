// 水平位移相关：判断是不是横向流动字幕
import { readFileSync } from 'node:fs';

const [aPath, bPath, wStr, hStr, dtStr, maxStr] = process.argv.slice(2);
const W = Number(wStr);
const H = Number(hStr);
const dt = Number(dtStr);
const MAX = Number(maxStr ?? 80);

const a = readFileSync(aPath);
const b = readFileSync(bPath);

function score(shift) {
  let sum = 0;
  let n = 0;
  for (let y = 0; y < H; y += 2) {
    for (let x = Math.max(2, -shift); x < Math.min(W - 2, W - shift); x += 2) {
      sum += Math.abs(a[y * W + x] - b[y * W + x + shift]);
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

console.log(JSON.stringify({ shiftPx: best, dt, pxPerSec: Math.round((best / dt) * 10) / 10, mae: Math.round(bestScore * 100) / 100 }, null, 2));
