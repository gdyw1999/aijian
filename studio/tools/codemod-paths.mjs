// 一次性 codemod：把写死的 E:\ai剪辑 路径换成 lib/paths.mjs 的常量
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const STUDIO = 'E:\\ai剪辑\\studio';
const LIB = join(STUDIO, 'lib');

const MAP = [
  [String.raw`'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe'`, 'P.FFMPEG'],
  [String.raw`'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffprobe.exe'`, 'P.FFPROBE'],
  [String.raw`'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin'`, 'P.FFMPEG_BIN_DIR'],
  [String.raw`'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\node\\bin'`, 'P.NODE_BIN'],
  [String.raw`'C:\\Users\\QL0423\\AppData\\Local\\ADuDir\\npm-runtime\\bin'`, 'P.NPM_BIN'],
  [String.raw`'C:\\Users\\QL0423\\AppData\\Local\\ADuDir\\home-v2\\templates'`, 'P.ADUDIR_TEMPLATES'],
  [String.raw`'E:\\ai剪辑\\studio\\.runtime\\audio\\Scripts\\python.exe'`, 'P.AUDIO_PY'],
  [String.raw`'E:\\ai剪辑\\studio\\.runtime\\jobs'`, 'P.JOBS_DIR'],
  [String.raw`'E:\\ai剪辑\\studio\\.runtime\\proxies'`, 'P.PROXIES_DIR'],
  [String.raw`'E:\\ai剪辑\\studio\\.runtime\\thumbs'`, 'P.THUMBS_DIR'],
  [String.raw`'E:\\ai剪辑\\studio\\.runtime\\imports'`, 'P.IMPORT_DIR'],
  [String.raw`'E:\\ai剪辑\\studio\\.runtime\\versions'`, 'P.VERSIONS_DIR'],
  [String.raw`'E:\\ai剪辑\\studio\\.runtime\\masks'`, 'P.MASKS_DIR'],
  [String.raw`'E:\\ai剪辑\\studio\\assets\\library'`, 'P.LIBRARY_DIR'],
  [String.raw`'E:\\ai剪辑\\studio\\presets'`, 'P.PRESETS_DIR'],
  [String.raw`'E:\\ai剪辑\\studio\\luts'`, 'P.LUTS_DIR'],
  [String.raw`'E:\\ai剪辑\\.runtime\\templates'`, 'P.TEMPLATES_DIR'],
  [String.raw`'E:\\ai剪辑\\exports'`, 'P.EXPORT_ROOT'],
  [String.raw`'E:\\ai剪辑\\projects'`, 'P.PROJECT_ROOT'],
  [String.raw`'C:\\Users\\QL0423\\Downloads'`, 'P.USER_DOWNLOADS'],
  [String.raw`'E:\\_Downloads'`, 'P.EXTRA_DOWNLOADS'],
  [String.raw`'E:\\ai剪辑'`, 'P.APP_ROOT'],
];

const targets = [
  ...readdirSync(LIB).filter((f) => f.endsWith('.mjs') && f !== 'paths.mjs').map((f) => join(LIB, f)),
  join(STUDIO, 'server.mjs'),
];

let changed = 0;
const touched = [];
for (const file of targets) {
  let src = readFileSync(file, 'utf8');
  const before = src;
  for (const [from, to] of MAP) src = src.split(from).join(to);
  if (src === before) continue;
  const rel = file.startsWith(LIB + '\\') ? './paths.mjs' : './lib/paths.mjs';
  if (!src.includes("from './paths.mjs'") && !src.includes("from './lib/paths.mjs'")) {
    src = `import * as P from '${rel}';\n` + src;
  }
  writeFileSync(file, src, 'utf8');
  changed += 1;
  touched.push(basename(file));
}

console.log('changed files:', changed);
console.log(touched.join(', '));
