// 随包的 Python：venv 的 pyvenv.cfg 里 home 写的是绝对路径，换台机器就失效。
// 每次启动把它改到随包的 runtime/python310（开发机上是 E:\Python310 时也能正常工作）。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './paths.mjs';

export const PYTHON_BASE = join(P.STUDIO_DIR, 'runtime', 'python310');

export function ensurePythonHome() {
  if (!existsSync(join(PYTHON_BASE, 'python.exe'))) {
    return { ok: false, reason: '没有随包 Python', base: PYTHON_BASE };
  }
  const fixed = [];
  for (const name of ['asr', 'audio']) {
    const cfg = join(P.RUNTIME_DIR, name, 'pyvenv.cfg');
    if (!existsSync(cfg)) continue;
    const before = readFileSync(cfg, 'utf8');
    const after = before.replace(/^home\s*=.*$/m, `home = ${PYTHON_BASE}`);
    if (after !== before) {
      writeFileSync(cfg, after, 'utf8');
      fixed.push(name);
    }
  }
  return { ok: true, base: PYTHON_BASE, fixed };
}
