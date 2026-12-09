// 打包脚本（本机没装 npm，用 node.exe 直接跑本文件即可）：
//   node desktop/scripts/build-local.mjs
// 走 electron-builder 的 API 而不是 CLI —— CLI 在「electron 当 node 用」的环境下 yargs 会解析错位。
// 产物落在 desktop/dist/（ai剪-Setup-<版本>.exe 与 ai剪-便携版-<版本>.exe）。
import { build, Platform, Arch } from 'electron-builder';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

const targets = Platform.WINDOWS.createTarget(['nsis', 'portable'], Arch.x64);
const started = Date.now();
await build({ targets, projectDir: here });
console.log(`打包完成，用时 ${Math.round((Date.now() - started) / 1000)}s`);
