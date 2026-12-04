import * as P from './paths.mjs';
// 模板流水线：.motion 包 → 参数 → 预览 → 成片
// 全程只用包自带的官方助手（assistant/motion.mjs），不碰受保护内容。
//
// 关于「不同模板命令不一样」：.motion 的每个模板自带一个适配器，接受的参数各不相同
// （有的认 --language，有的 plan 要位置参数，有的要 --params；prepare 的 --plan 有的收目录、
// 有的只收 plan.json；preview 的 --out 必须是新目录）。这里不假设形状，按候选尝试，
// 被 UNKNOWN_ARGUMENT / UNEXPECTED_ARGUMENT / ARGUMENT_VALUE_REQUIRED 拒绝就换下一组。
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync,
} from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { extractEntries } from './zip.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const WORK_ROOT = join(HERE, '..', '.work');

const NODE_BIN = P.NODE_BIN;
const NPM_BIN = P.NPM_BIN;

const BOOTSTRAP = [
  '00-START-HERE.md',
  'README.md',
  'assistant/guide.json',
  'assistant/motion.mjs',
  'assistant/BUILD.json',
  'assistant/THIRD-PARTY-NOTICES.txt',
];

const SCAN_DIRS = [
  P.USER_DOWNLOADS,
  P.EXTRA_DOWNLOADS,
  P.ADUDIR_TEMPLATES,
  P.APP_ROOT,
];

/** 每步的进度区间与预估耗时（秒），用于给条子一个诚实的估计 */
export const STEP_PROGRESS = {
  new: { base: 4, span: 8, expect: 3, label: '建实例' },
  setup: { base: 12, span: 22, expect: 80, label: '运行依赖' },
  plan: { base: 34, span: 16, expect: 12, label: '编排' },
  'approve-plan': { base: 50, span: 4, expect: 0.3, label: '签收方案' },
  prepare: { base: 54, span: 14, expect: 6, label: '准备工程' },
  preview: { base: 68, span: 17, expect: 14, label: '预览' },
  'approve-preview': { base: 85, span: 3, expect: 0.3, label: '签收预览' },
  render: { base: 88, span: 11, expect: 480, label: '出片' },
};

export function listPackages() {
  const found = [];
  for (const dir of SCAN_DIRS) {
    walk(dir, 2, (file) => {
      if (extname(file).toLowerCase() !== '.motion') return;
      const st = statSync(file);
      found.push({
        path: file,
        name: basename(file, '.motion'),
        sizeMB: Math.round((st.size / 1024 / 1024) * 10) / 10,
        mtime: st.mtimeMs,
      });
    });
  }
  found.sort((a, b) => b.mtime - a.mtime);
  return found.slice(0, 40);
}

function walk(dir, depth, onFile) {
  if (depth < 0) return;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, depth - 1, onFile);
    else if (e.isFile()) onFile(full);
  }
}

const sessions = new Map();
export const getSession = (id) => sessions.get(id) ?? null;

function envForChild() {
  return { ...process.env, PATH: `${NODE_BIN};${NPM_BIN};${process.env.PATH ?? ''}` };
}

/** 跑助手命令；逐行回调，用于把进度喂给界面 */
function runNode(scriptPath, args, cwd, onLine) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd,
      env: envForChild(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let carry = '';

    const feed = (chunk, isErr) => {
      const text = chunk.toString('utf8');
      if (isErr) stderr += text; else stdout += text;
      carry += text;
      const lines = carry.split(/\r?\n/);
      carry = lines.pop() ?? '';
      for (const line of lines) {
        const t = line.trim();
        if (t && onLine) onLine(t, isErr);
      }
    };

    child.stdout.on('data', (d) => feed(d, false));
    child.stderr.on('data', (d) => feed(d, true));
    child.on('error', (e) => resolve({ ok: false, code: -1, stdout, stderr: stderr + e.message }));
    child.on('close', (code) => {
      if (carry.trim() && onLine) onLine(carry.trim(), true);
      resolve({ ok: code === 0, code, stdout, stderr });
    });
  });
}

function parseJson(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try { return JSON.parse(trimmed); } catch { /* 继续 */ }
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().startsWith('{'));
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try { return JSON.parse(lines[i]); } catch { /* 继续 */ }
  }
  return null;
}

/**
 * 适配器拒绝“参数形状”时的表现不统一：Node 适配器抛 UNKNOWN_ARGUMENT / UNEXPECTED_ARGUMENT，
 * Python 适配器（argparse）打印 unrecognized arguments / the following arguments are required。
 * 业务错误（PARAMS_INVALID 等）不能当成形状问题，否则会把真错误吞掉。
 */
const SHAPE_REJECT = /UNKNOWN_ARGUMENT|UNEXPECTED_ARGUMENT|ARGUMENT_VALUE_REQUIRED|DUPLICATE_ARGUMENT|unrecognized arguments|the following arguments are required|invalid choice:/;

/**
 * 按候选形状依次尝试。每个候选是一个返回参数数组的闭包，
 * 这样每次重试都能用全新的输出目录（有的模板要求目录不存在）。
 *
 * 每个形状还会再派生出“带 --language zh”的变体：有的模板把它当必需参数，
 * 有的模板直接拒收未知参数。先试不带（多数模板），被拒再试带。
 */
async function runWithShapes(helper, helperDir, shapes, onLine) {
  let last = null;
  const tried = [];
  for (const make of shapes) {
    const base = make();
    for (const extra of [[], ['--language', 'zh']]) {
      const args = [...base, ...extra];
      last = await runNode(helper, args, helperDir, onLine);
      const text = `${last.stderr}\n${last.stdout}`;
      const rejected = SHAPE_REJECT.test(text);
      tried.push({ args: args.join(' '), rejected });
      if (!rejected) return { ...last, tried };
      onLine?.(`该模板不接受这组参数，换一组重试${extra.length ? '（去掉 --language）' : '（加上 --language）'}`);
    }
  }
  return { ...last, tried };
}

function stamp() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** 打开一个包：取官方助手、读身份、参数表与示例预设 */
export async function openPackage(pkgPath, onLine) {
  if (!existsSync(pkgPath)) throw new Error(`找不到文件：${pkgPath}`);

  const id = createHash('sha1').update(pkgPath).digest('hex').slice(0, 12);
  const dir = join(WORK_ROOT, id);
  const helperDir = join(dir, 'helper');
  const helper = join(helperDir, 'assistant', 'motion.mjs');

  onLine?.('解包：取出官方助手与说明');
  if (!existsSync(helper)) {
    mkdirSync(helperDir, { recursive: true });
    extractEntries(pkgPath, BOOTSTRAP, helperDir);
  }
  if (!existsSync(helper)) throw new Error('包里没有可用的 assistant/motion.mjs，可能不是 .motion 包');

  onLine?.('读身份（只读检查）');
  const inspect = parseJson((await runNode(helper, ['inspect', pkgPath, '--json'], helperDir, onLine)).stdout) ?? {};

  onLine?.('读参数表');
  let schema = null;
  for (const doc of ['locales/zh/params.schema.json', 'params.schema.json']) {
    const out = await runNode(helper, ['read', pkgPath, doc], helperDir, onLine);
    const parsed = parseJson(out.stdout);
    if (parsed?.content) { schema = parsed.content; break; }
  }

  onLine?.('读示例参数');
  let preset = null;
  const presetOut = await runNode(helper, ['read', pkgPath, 'presets/demo.json'], helperDir, onLine);
  const parsedPreset = parseJson(presetOut.stdout);
  if (parsedPreset?.content) preset = parsedPreset.content;

  const session = {
    id,
    pkgPath,
    name: basename(pkgPath, '.motion'),
    dir,
    helperDir,
    helper,
    identity: inspect,
    schema,
    preset,
    instance: null,
    planDir: null,
    projectDir: null,
    inputsDir: join(dir, 'inputs'),
    paramsPath: join(dir, 'params.json'),
    log: [],
  };
  sessions.set(id, session);
  return publicView(session);
}

export function publicView(session) {
  return {
    id: session.id,
    name: session.name,
    pkgPath: session.pkgPath,
    identity: session.identity,
    schema: session.schema,
    preset: session.preset,
    hasInstance: Boolean(session.instance),
    hasParams: existsSync(session.paramsPath),
    log: session.log.slice(-40),
  };
}

function record(session, step, ok, detail) {
  session.log.push({ step, ok, at: Date.now(), detail: String(detail ?? '').slice(0, 2000) });
}

export function saveParams(session, params) {
  mkdirSync(session.inputsDir, { recursive: true });
  mkdirSync(join(session.inputsDir, 'assets'), { recursive: true });
  writeFileSync(session.paramsPath, JSON.stringify(params, null, 2), 'utf8');
  record(session, 'params', true, `已保存 ${Object.keys(params.content ?? {}).length} 个字段`);
  return session.paramsPath;
}

export function savePhoto(session, filename, buffer) {
  const safe = (filename || 'photo.jpg').replace(/[^\w.\-]/g, '_');
  const dir = join(session.inputsDir, 'assets');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, safe), buffer);
  record(session, 'photo', true, safe);
  return { file: safe, src: `../assets/${safe}` };
}

/** 汇总一次运行的结果：退出码 + JSON 里的 ok 字段 */
function verdict(out) {
  const data = parseJson(out.stdout);
  const ok = out.ok && (data ? data.ok !== false : true);
  return { ok, data, detail: (out.stderr || out.stdout || '').slice(-1500) };
}

export async function runStep(session, step, onEvent) {
  const { helper, helperDir, pkgPath } = session;
  const inst = session.instance?.instanceDirectory;
  const emit = (text) => onEvent?.({ type: 'line', text });
  const line = (l) => emit(l);

  const needInstance = () => {
    if (!inst) throw new Error('还没建实例，先跑 new');
    return inst;
  };

  switch (step) {
    case 'new': {
      const out = await runNode(helper, ['new', pkgPath], helperDir, line);
      const data = parseJson(out.stdout);
      if (!data?.instanceDirectory) {
        record(session, 'new', false, out.stderr || out.stdout);
        return { ok: false, message: '建实例失败', detail: (out.stderr || out.stdout).slice(-1500) };
      }
      session.instance = data;
      record(session, 'new', true, data.instanceDirectory);
      emit(`实例：${data.instanceDirectory}`);
      return { ok: true, message: '实例已建', detail: data.instanceDirectory };
    }

    case 'setup': {
      needInstance();
      const out = await runWithShapes(helper, helperDir, [
        () => ['run', pkgPath, '--instance', inst, 'setup'],
      ], line);
      const { ok, data, detail } = verdict(out);
      record(session, 'setup', ok, ok ? '依赖就绪' : detail);
      return { ok, message: ok ? '运行依赖就绪' : 'setup 失败', detail, shapes: out.tried };
    }

    case 'plan': {
      needInstance();
      if (!existsSync(session.paramsPath)) return { ok: false, message: '先填参数并保存' };
      const out = await runWithShapes(helper, helperDir, [
        () => {
          session.planDir = join(inst, `plan-${stamp()}`);
          return ['run', pkgPath, '--instance', inst, 'plan',
            '--params', session.paramsPath, '--inputs', session.inputsDir, '--out', session.planDir];
        },
        () => {
          session.planDir = join(inst, `plan-${stamp()}`);
          return ['run', pkgPath, '--instance', inst, 'plan',
            session.paramsPath, '--out', session.planDir, '--inputs', session.inputsDir];
        },
      ], line);
      const { ok, data, detail } = verdict(out);
      record(session, 'plan', ok, ok ? String(session.planDir) : detail);
      return {
        ok,
        message: ok ? '方案就绪' : '编排失败',
        detail,
        plan: data,
        shapes: out.tried,
      };
    }

    case 'approve-plan': {
      needInstance();
      const file = join(session.planDir ?? join(inst, 'plan'), 'review.json');
      if (!existsSync(file)) {
        // 有的模板没有“方案签收”这一步，直接放行
        record(session, 'approve-plan', true, '该模板无 review.json，跳过');
        return { ok: true, message: '该模板无需签收方案' };
      }
      const review = JSON.parse(readFileSync(file, 'utf8'));
      review.reviewed = true;
      writeFileSync(file, JSON.stringify(review, null, 2), 'utf8');
      record(session, 'approve-plan', true, '已签收方案');
      return { ok: true, message: '方案已签收' };
    }

    case 'prepare': {
      needInstance();
      const planDir = session.planDir ?? join(inst, 'plan');
      const planFile = join(planDir, 'plan.json');
      const out = await runWithShapes(helper, helperDir, [
        () => {
          session.projectDir = join(inst, `project-${stamp()}`);
          return ['run', pkgPath, '--instance', inst, 'prepare',
            '--plan', existsSync(planFile) ? planFile : planDir, '--out', session.projectDir];
        },
        () => {
          session.projectDir = join(inst, `project-${stamp()}`);
          return ['run', pkgPath, '--instance', inst, 'prepare', '@vault',
            '--plan', planDir, '--out', session.projectDir];
        },
      ], line);
      const { ok, detail } = verdict(out);
      record(session, 'prepare', ok, ok ? String(session.projectDir) : detail);
      return { ok, message: ok ? '工程已就绪' : '准备失败', detail, shapes: out.tried };
    }

    case 'preview': {
      needInstance();
      const previewDir = join(inst, `preview-${stamp()}`);
      const out = await runWithShapes(helper, helperDir, [
        () => ['run', pkgPath, '--instance', inst, 'preview', '--out', previewDir],
        () => ['run', pkgPath, '--instance', inst, 'preview', session.projectDir ?? inst],
      ], line);
      const { ok, data, detail } = verdict(out);
      if (!ok) {
        record(session, 'preview', false, detail);
        return { ok: false, message: '预览失败', detail, shapes: out.tried };
      }
      // 把帧收进工程目录，UI 才取得到
      const stills = collectStills(data, previewDir, session);
      record(session, 'preview', stills.length > 0, `${stills.length} 帧`);
      return { ok: true, message: stills.length ? `预览帧已出 ${stills.length} 张` : '预览完成', stills, shapes: out.tried };
    }

    case 'approve-preview': {
      needInstance();
      const base = session.projectDir ?? join(inst, 'project');
      const file = join(base, 'preview.json');
      if (!existsSync(file)) {
        record(session, 'approve-preview', true, '该模板无 preview.json，跳过');
        return { ok: true, message: '该模板无需签收预览' };
      }
      const preview = JSON.parse(readFileSync(file, 'utf8'));
      preview.reviewed = true;
      writeFileSync(file, JSON.stringify(preview, null, 2), 'utf8');
      record(session, 'approve-preview', true, '已签收预览');
      return { ok: true, message: '预览已签收' };
    }

    case 'render': {
      needInstance();
      const outPath = join(inst, 'video.mp4');
      rmSync(outPath, { force: true });
      const out = await runWithShapes(helper, helperDir, [
        () => ['run', pkgPath, '--instance', inst, 'render', '--out', outPath],
        () => ['run', pkgPath, '--instance', inst, 'render', session.projectDir ?? inst, '--out', outPath],
      ], line);
      const { ok, data, detail } = verdict(out);
      // 有的模板把成片写在别处：找到 mp4 就统一拷到实例的 video.mp4
      let produced = null;
      if (existsSync(outPath)) produced = outPath;
      else {
        const found = findFile(inst, (f) => f.toLowerCase().endsWith('.mp4'), 3);
        if (found) { copyFileSync(found, outPath); produced = outPath; }
      }
      const bytes = produced ? statSync(produced).size : 0;
      const done = Boolean(produced);
      record(session, 'render', done, done ? produced : detail);
      return {
        ok: done,
        message: done ? `成片已出：${Math.round(bytes / 1024 / 1024)} MB` : '出片失败',
        detail,
        video: done ? produced : null,
        shapes: out.tried,
      };
    }

    default:
      return { ok: false, message: `未知步骤：${step}` };
  }
}

/** 从不同模板的预览回执里提取图片，并复制到工程目录的 stills/ */
function collectStills(data, previewDir, session) {
  const base = session.projectDir ?? previewDir;
  const stillsDir = join(base, 'stills');
  mkdirSync(stillsDir, { recursive: true });

  const found = [];
  if (Array.isArray(data?.files)) for (const f of data.files) if (f?.file) found.push(f.file);
  if (data?.images && typeof data.images === 'object') for (const k of Object.keys(data.images)) found.push(join(base, k));
  if (!found.length && existsSync(previewDir)) {
    for (const name of readdirSync(previewDir)) if (/\.(png|jpg|jpeg)$/i.test(name)) found.push(join(previewDir, name));
  }

  const out = [];
  for (const src of found) {
    if (!existsSync(src)) continue;
    const name = basename(src);
    const dest = join(stillsDir, name);
    try { copyFileSync(src, dest); out.push(`stills/${name}`); } catch { /* 跳过 */ }
  }
  return out;
}

function findFile(dir, pred, depth) {
  if (depth < 0 || !existsSync(dir)) return null;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isFile() && pred(full)) return full;
    if (e.isDirectory()) {
      const hit = findFile(full, pred, depth - 1);
      if (hit) return hit;
    }
  }
  return null;
}

export function dropSession(id) {
  const s = sessions.get(id);
  if (!s) return false;
  sessions.delete(id);
  if (s.dir.startsWith(WORK_ROOT)) rmSync(s.dir, { recursive: true, force: true });
  return true;
}
