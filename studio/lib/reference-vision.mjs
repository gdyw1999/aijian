// 参考片第 ④ 层：抽帧 → 多模态模型看画面 → 每镜头的「画面描述」。
// 只把缩小的关键帧发出去，成本可控；失败就退回纯文本方案。
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chat } from './providers.mjs';

const FFMPEG = process.env.AIJIAN_FFMPEG || 'ffmpeg';

export function runFfmpeg(args, timeoutMs = 60_000) {
  return new Promise((resolve, reject) => {
    execFile(FFMPEG, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).slice(0, 300)));
      else resolve(stdout);
    });
  });
}

/** 每个镜头抽一张关键帧（开头 +15%，避开转场的第一帧） */
export async function sampleShotFrames(video, shots, { max = 12, width = 640 } = {}) {
  const dir = await fs.mkdtemp(join(tmpdir(), 'aijian-frames-'));
  const picked = [];
  const list = shots.slice(0, max);
  for (let i = 0; i < list.length; i += 1) {
    const s = list[i];
    const at = Math.max(0, Number(s.start) + Math.min(0.5, Number(s.duration) * 0.15));
    const out = join(dir, `shot-${String(i + 1).padStart(2, '0')}.jpg`);
    try {
      await runFfmpeg(['-y', '-v', 'error', '-ss', at.toFixed(2), '-i', video, '-frames:v', '1',
        '-vf', `scale=${width}:-2`, '-q:v', '4', out]);
      const buf = await fs.readFile(out);
      picked.push({ index: i, at, b64: buf.toString('base64') });
    } catch { /* 这一帧取不出来就跳过 */ }
  }
  return { dir, frames: picked };
}

const PROMPT = `这些图是同一支视频里按时间顺序抽的关键帧。请逐张描述，只输出 JSON 数组，不要解释、不要代码块外的文字。
每项字段：{"index": 序号（从 1 开始）,"subject": "画面主体，10 字内","shotSize": "景别：特写/近景/中景/全景/屏幕录制/纯文字卡","text": "画面里出现的文字，没有就空字符串","tone": "色调，如冷暗紫/亮白/暖橙"}`;

function parseArray(text) {
  const raw = String(text ?? '');
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : raw;
  const start = body.indexOf('[');
  const end = body.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error('模型没有返回 JSON 数组');
  const arr = JSON.parse(body.slice(start, end + 1));
  return Array.isArray(arr) ? arr : [];
}

/** 一批图一次请求，返回 [{index, subject, shotSize, text, tone}] */
export async function describeFrames(providerId, frames, { batch = 4, maxTokens = 3000 } = {}) {
  const out = [];
  for (let i = 0; i < frames.length; i += batch) {
    const chunk = frames.slice(i, i + batch);
    const content = [{ type: 'text', text: `${PROMPT}\n这 ${chunk.length} 张图的序号是 ${chunk.map((f) => f.index + 1).join('、')}。` }];
    for (const f of chunk) {
      content.push({ type: 'text', text: `第 ${f.index + 1} 张：` });
      content.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${f.b64}` } });
    }
    const turn = await chat(providerId, [{ role: 'user', content }], null, { maxTokens });
    const rows = parseArray(turn.text);
    for (const r of rows) {
      out.push({
        index: Number(r.index ?? 0) - 1,
        subject: String(r.subject ?? ''),
        shotSize: String(r.shotSize ?? ''),
        text: String(r.text ?? ''),
        tone: String(r.tone ?? ''),
      });
    }
  }
  return out;
}

/** 抽帧 + 看画面，一步到位；任何一步失败都返回 error，不影响纯文本方案 */
export async function analyzeFrames(providerId, { path, shots, max = 12 }) {
  let dir = null;
  try {
    const sampled = await sampleShotFrames(path, shots, { max });
    dir = sampled.dir;
    if (!sampled.frames.length) return { descriptions: [], error: '抽不出帧' };
    const descriptions = await describeFrames(providerId, sampled.frames);
    return { descriptions, error: null };
  } catch (e) {
    return { descriptions: [], error: e.message };
  } finally {
    if (dir) fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
