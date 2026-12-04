// 把 256x256 的 PNG 包成 Windows .ico（ICO 允许直接内嵌 PNG）
import { readFileSync, writeFileSync } from 'node:fs';

const src = process.argv[2];
const out = process.argv[3];
const png = readFileSync(src);

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(1, 4); // count

const entry = Buffer.alloc(16);
entry.writeUInt8(0, 0);  // width 256
entry.writeUInt8(0, 1);  // height 256
entry.writeUInt8(0, 2);  // palette
entry.writeUInt8(0, 3);  // reserved
entry.writeUInt16LE(1, 4);   // planes
entry.writeUInt16LE(32, 6);  // bit count
entry.writeUInt32LE(png.length, 8);
entry.writeUInt32LE(22, 12); // offset

writeFileSync(out, Buffer.concat([header, entry, png]));
console.log('ico written', out, png.length + 22, 'bytes');
