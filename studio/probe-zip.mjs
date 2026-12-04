import { listEntries, extractEntries } from './lib/zip.mjs';
import { mkdirSync, rmSync } from 'node:fs';

const pkg = 'E:\\ai剪辑\\_motion-probe\\visual-art-d-brushwork-2.6.7.motion';
const names = listEntries(pkg);
console.log('entries:', names.length);
console.log(names.join('\n'));

const dest = 'E:\\ai剪辑\\studio\\.work\\ziptest';
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
const written = extractEntries(pkg, [
  '00-START-HERE.md',
  'assistant/guide.json',
  'assistant/motion.mjs',
  'assistant/BUILD.json',
], dest);
console.log('written:', written);
