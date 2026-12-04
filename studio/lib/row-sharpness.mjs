// 对每帧统计"行锐度"（水平梯度均值），找出清晰带所在的 y 区间
import { readFileSync } from 'node:fs';

const [, ...files] = process.argv;
const W = 576;
const H = 928;

for (const file of files) {
  const buf = readFileSync(file);
  if (buf.length !== W * H) { console.log(file, 'size mismatch', buf.length); continue; }

  const rows = [];
  for (let y = 0; y < H; y += 4) {
    let sum = 0;
    for (let x = 1; x < W - 1; x += 2) {
      const i = y * W + x;
      sum += Math.abs(buf[i + 1] - buf[i - 1]);
    }
    rows.push({ y, v: sum / ((W - 2) / 2) });
  }

  const sorted = [...rows].sort((a, b) => b.v - a.v);
  const top = sorted.slice(0, 12).map((r) => r.y).sort((a, b) => a - b);
  const peak = sorted[0];

  // 锐度最高的连续区段
  const lo = top[0];
  const hi = top[top.length - 1];

  console.log(`${file.split(/[\\/]/).pop()}: 峰值 y=${peak.y} (${peak.v.toFixed(1)})  锐区 ${lo}–${hi}`);
}
