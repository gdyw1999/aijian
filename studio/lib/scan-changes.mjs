// 扫变化点：一小段灰度帧序列，逐帧比较，输出跳变时刻
import { readFileSync } from 'node:fs';

const [path, wStr, hStr, fpsStr] = process.argv.slice(2);
const W = Number(wStr);
const H = Number(hStr);
const fps = Number(fpsStr);
const buf = readFileSync(path);
const frameSize = W * H;
const count = Math.floor(buf.length / frameSize);

const diffs = [];
for (let i = 1; i < count; i += 1) {
  let sum = 0;
  const a = (i - 1) * frameSize;
  const b = i * frameSize;
  for (let p = 0; p < frameSize; p += 1) sum += Math.abs(buf[a + p] - buf[b + p]);
  diffs.push({ t: +(i / fps).toFixed(2), mae: +(sum / frameSize).toFixed(2) });
}

const spikes = diffs.filter((d) => d.mae > 3);
console.log(`帧数: ${count}  采样: ${fps}fps`);
console.log('跳变点（MAE>3）:');
for (const s of spikes) console.log(`  ${s.t}s  Δ${s.mae}`);
console.log('\n平稳段 MAE 中位数:', diffs.filter((d) => d.mae <= 3).sort((x, y) => x.mae - y.mae)[Math.floor(diffs.filter((d) => d.mae <= 3).length / 2)]?.mae);
