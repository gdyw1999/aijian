// 装 Python 音频分析环境（librosa）。随包安装时执行一次即可；重复执行是安全的。
// 用法: node tools/setup-audio.mjs [--force]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'E:\\ai剪辑\\studio';
const VENV = join(ROOT, '.runtime', 'audio');
const VENV_PY = join(VENV, 'Scripts', 'python.exe');
const MIRROR = 'https://pypi.tuna.tsinghua.edu.cn/simple';

function findBasePython() {
  const candidates = [
    process.env.AIJIAN_PYTHON,
    'E:\\Python310\\python.exe',
    'python',
  ].filter(Boolean);
  for (const p of candidates) {
    const r = spawnSync(p, ['--version'], { encoding: 'utf8', windowsHide: true });
    if (r.status === 0) return p;
  }
  return null;
}

const force = process.argv.includes('--force');

if (existsSync(VENV_PY) && !force) {
  const check = spawnSync(VENV_PY, ['-c', 'import librosa; print(librosa.__version__)'], { encoding: 'utf8', windowsHide: true });
  if (check.status === 0) {
    console.log(`已经装好了（librosa ${check.stdout.trim()}）`);
    process.exit(0);
  }
}

const base = findBasePython();
if (!base) {
  console.error('找不到 Python。装一个 Python 3.9+ 再跑这个脚本，或者设置 AIJIAN_PYTHON 指向 python.exe');
  process.exit(1);
}

if (!existsSync(VENV_PY)) {
  console.log(`用 ${base} 建虚拟环境：${VENV}`);
  mkdirSync(join(ROOT, '.runtime'), { recursive: true });
  const r = spawnSync(base, ['-m', 'venv', VENV], { stdio: 'inherit', windowsHide: true });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

console.log('安装 librosa + soundfile（第一次要几百 MB，耐心等）…');
const pip = spawnSync(VENV_PY, ['-m', 'pip', 'install', '--index-url', MIRROR, 'librosa', 'soundfile'], {
  stdio: 'inherit',
  windowsHide: true,
});
if (pip.status !== 0) {
  console.error('安装失败。可以手动跑：');
  console.error(`  ${VENV_PY} -m pip install --index-url ${MIRROR} librosa soundfile`);
  process.exit(pip.status ?? 1);
}

const verify = spawnSync(VENV_PY, ['-c', 'import librosa; print(librosa.__version__)'], { encoding: 'utf8', windowsHide: true });
if (verify.status === 0) {
  console.log(`装好了：librosa ${verify.stdout.trim()}`);
} else {
  console.error('装完但 import 失败：', verify.stderr?.slice(0, 400));
  process.exit(1);
}
