// electron-builder 打完包后补图标和版本信息。
// 原因：package.json 里 signAndEditExecutable=false（不签名），electron-builder 就不会调用
// rcedit 改 exe 资源，于是打包出来的 aiJian.exe 顶着 Electron 默认图标。
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const CANDIDATES = [
  process.env.RCEDIT_PATH,
  path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache', 'winCodeSign'),
];

function findRcedit() {
  for (const c of CANDIDATES.filter(Boolean)) {
    if (!fs.existsSync(c)) continue;
    if (c.toLowerCase().endsWith('.exe')) return c;
    for (const dir of fs.readdirSync(c)) {
      const p = path.join(c, dir, 'rcedit-x64.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  if (!fs.existsSync(exe)) return;
  const icon = path.join(__dirname, '..', 'build', 'icon.ico');
  const rcedit = findRcedit();
  if (!rcedit || !fs.existsSync(icon)) {
    console.warn('[after-pack] 跳过图标补写：找不到 rcedit 或 build/icon.ico');
    return;
  }
  const version = context.packager.appInfo.version;
  execFileSync(rcedit, [
    exe,
    '--set-icon', icon,
    '--set-version-string', 'ProductName', 'ai剪',
    '--set-version-string', 'FileDescription', 'ai剪 · 本地 AI 剪辑台',
    '--set-version-string', 'CompanyName', 'ai剪',
    '--set-version-string', 'LegalCopyright', 'MIT License',
    '--set-file-version', version,
    '--set-product-version', version,
  ], { stdio: 'ignore' });
  console.log('[after-pack] 图标与版本信息已写入', path.basename(exe));
};
