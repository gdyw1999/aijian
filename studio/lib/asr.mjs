import * as P from './paths.mjs';
// 本地语音识别：faster-whisper（CPU，int8），不联网、不上传素材
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNTIME = join(HERE, '..', '.runtime', 'asr');
const PYTHON = join(RUNTIME, 'Scripts', 'python.exe');
const SCRIPT = join(HERE, 'asr_transcribe.py');
const FFMPEG = P.FFMPEG;
const WORK = join(HERE, '..', '.runtime', 'work');
export const MODEL_DIR = join(HERE, '..', '.runtime', 'whisper-models');

/** 随包自带的默认模型；其余按需下载 */
export const DEFAULT_MODEL = 'base';
export const MODELS = [
  { id: 'tiny', label: 'tiny', sizeMB: 75, note: '最快，质量一般' },
  { id: 'base', label: 'base', sizeMB: 139, note: '默认，随安装自带', bundled: true },
  { id: 'small', label: 'small', sizeMB: 462, note: '中文明显更好' },
  { id: 'medium', label: 'medium', sizeMB: 1450, note: '最准，最慢' },
];

let urlCache = null;

/** 向 whisper 本身要下载地址，避免自己写死容易过期的 URL */
function modelUrls() {
  if (urlCache) return Promise.resolve(urlCache);
  return new Promise((resolve) => {
    const child = spawn(PYTHON, ['-c', 'import whisper,json;print(json.dumps(whisper._MODELS))'], { windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.on('error', () => resolve({}));
    child.on('close', () => {
      try {
        urlCache = JSON.parse(out.trim().split(/\r?\n/).pop());
      } catch {
        urlCache = {};
      }
      resolve(urlCache);
    });
  });
}

export function modelPath(id) {
  return join(MODEL_DIR, `${id}.pt`);
}

export function listModels() {
  return MODELS.map((m) => ({
    ...m,
    installed: existsSync(modelPath(m.id)),
    path: modelPath(m.id),
  }));
}

/** 下载模型：写 .part 再改名，进度按字节回调 */
export async function downloadModel(id, onProgress) {
  const urls = await modelUrls();
  const url = urls[id];
  if (!url) throw new Error(`没有 ${id} 的下载地址`);
  if (!existsSync(PYTHON)) throw new Error('识别环境未安装');
  mkdirSync(MODEL_DIR, { recursive: true });

  const dest = modelPath(id);
  const part = `${dest}.part`;
  const https = await import('node:https');

  return new Promise((resolve, reject) => {
    const go = (target) => {
      https.get(target, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          go(res.headers.location);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`下载失败 HTTP ${res.statusCode}`));
          return;
        }
        const total = Number(res.headers['content-length'] ?? 0);
        let got = 0;
        const out = createWriteStream(part);
        res.on('data', (chunk) => {
          got += chunk.length;
          if (total) onProgress?.(Math.min(1, got / total), got, total);
        });
        res.pipe(out);
        out.on('finish', () => {
          out.close(() => {
            renameSync(part, dest);
            resolve(dest);
          });
        });
        out.on('error', reject);
      }).on('error', reject);
    };
    go(url);
  });
}

/** 模型是否已经在本地缓存里（hf-mirror 下载） */
export function asrStatus() {
  const modelDir = process.env.HF_HOME || join(process.env.LOCALAPPDATA ?? '', 'huggingface');
  return {
    installed: existsSync(PYTHON),
    python: PYTHON,
    script: existsSync(SCRIPT),
    cacheHome: modelDir,
  };
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { windowsHide: true, env: { ...process.env, ...opts.env } });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err = (err + d.toString()).slice(-4000); });
    child.on('error', (e) => resolve({ ok: false, code: -1, out, err: e.message }));
    child.on('close', (code) => resolve({ ok: code === 0, code, out, err }));
  });
}

/** 抽 16k 单声道 wav，whisper 只吃这个最稳 */
async function extractAudio(src, outWav) {
  const r = await run(FFMPEG, [
    '-y', '-v', 'error', '-i', src, '-vn', '-ac', '1', '-ar', '16000', '-f', 'wav', outWav,
  ]);
  if (!r.ok || !existsSync(outWav)) throw new Error(`抽音频失败：${r.err.slice(-300)}`);
  return outWav;
}

/**
 * 一条字幕太长就按标点切开，时间按字数比例分配
 * whisper 有时把整段并成一条，直接当字幕会一屏糊满
 */
function splitCues(cues, maxChars = 16) {
  const out = [];
  for (const cue of cues) {
    const text = cue.text.trim();
    // 有词级时间戳就整句保留，切开会丢掉词
    if (cue.words?.length) { out.push({ ...cue, text }); continue; }
    if (text.length <= maxChars) {
      out.push({ ...cue, text });
      continue;
    }
    const parts = text
      .split(/(?<=[。！？!?；;，,])/)
      .map((s) => s.trim())
      .filter(Boolean);
    const chunks = [];
    let buf = '';
    for (const part of parts) {
      if ((buf + part).length > maxChars && buf) {
        chunks.push(buf);
        buf = part;
      } else {
        buf += part;
      }
    }
    if (buf) chunks.push(buf);
    if (chunks.length <= 1) {
      out.push({ ...cue, text });
      continue;
    }
    const total = chunks.reduce((n, c) => n + c.length, 0) || 1;
    const span = Math.max(0.3, cue.end - cue.start);
    let t = cue.start;
    for (const chunk of chunks) {
      const dur = (chunk.length / total) * span;
      out.push({
        start: Math.round(t * 100) / 100,
        end: Math.round((t + dur) * 100) / 100,
        text: chunk,
      });
      t += dur;
    }
  }
  return out;
}

/**
 * 转录一个媒体文件，返回 [{start,end,text}]
 * @param {string} src 媒体路径
 * @param {{language?:string, model?:string}} opts
 */
export async function transcribe(src, { language = 'zh', model = 'small' } = {}) {
  if (!existsSync(PYTHON)) throw new Error('还没装本地识别环境（.runtime/asr 不存在）');
  if (!existsSync(src)) throw new Error('素材不存在');

  mkdirSync(WORK, { recursive: true });
  const wav = join(WORK, `asr-${Date.now()}.wav`);
  try {
    await extractAudio(src, wav);
    const r = await run(PYTHON, [SCRIPT, model, wav, language], {
      env: {
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
        WHISPER_CACHE: MODEL_DIR,
        HF_ENDPOINT: process.env.HF_ENDPOINT ?? 'https://hf-mirror.com',
        HF_HUB_DISABLE_TELEMETRY: '1',
      },
    });
    if (!r.ok) throw new Error(`识别失败：${(r.err || r.out).slice(-600)}`);

    const last = r.out.trim().split(/\r?\n/).filter(Boolean).pop() ?? '{}';
    const data = JSON.parse(last);
    return {
      ok: true,
      language: data.language,
      duration: data.duration,
      cues: splitCues((data.cues ?? []).filter((c) => c.text?.trim())),
      model,
    };
  } finally {
    rmSync(wav, { force: true });
  }
}
