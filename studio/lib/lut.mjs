import * as P from './paths.mjs';
// LUT：解析 .cube 文件，给预览和校验用（出片由 ffmpeg lut3d 完成）
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

export const LUT_DIRS = [
  P.LUTS_DIR,
  'C:\\Program Files\\Adobe',
];

/**
 * 解析 .cube（1D 或 3D）
 * @returns {{ok:true,size:number,domain:[number,number],data:Float32Array,title:string,kind:'3d'|'1d'}|{ok:false,error:string}}
 */
export function parseCube(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: '空文件' };
  let size = 0;
  let title = '';
  let domainMin = 0;
  let domainMax = 1;
  const values = [];
  let is1d = false;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const upper = line.toUpperCase();
    if (upper.startsWith('TITLE')) {
      title = line.replace(/^TITLE\s*/i, '').replace(/^"|"$/g, '').trim();
      continue;
    }
    if (upper.startsWith('LUT_3D_SIZE')) {
      size = Number(line.split(/\s+/)[1]);
      continue;
    }
    if (upper.startsWith('LUT_1D_SIZE')) {
      size = Number(line.split(/\s+/)[1]);
      is1d = true;
      continue;
    }
    if (upper.startsWith('DOMAIN_MIN')) {
      const p = line.split(/\s+/).slice(1).map(Number);
      if (p.every(Number.isFinite)) domainMin = p[0];
      continue;
    }
    if (upper.startsWith('DOMAIN_MAX')) {
      const p = line.split(/\s+/).slice(1).map(Number);
      if (p.every(Number.isFinite)) domainMax = p[0];
      continue;
    }
    if (/^[-\d.]+/.test(line)) {
      const p = line.split(/\s+/).map(Number);
      if (p.length >= 3 && p.slice(0, 3).every(Number.isFinite)) values.push(p[0], p[1], p[2]);
    }
  }

  if (!size || size < 2) return { ok: false, error: '没有 LUT_3D_SIZE / LUT_1D_SIZE' };
  if (is1d) return { ok: false, error: '1D LUT 不支持（请用 3D .cube）' };
  const need = size * size * size * 3;
  if (values.length !== need) {
    return { ok: false, error: `数据行数不对：要 ${need / 3} 行，实际 ${values.length / 3} 行` };
  }
  return {
    ok: true,
    size,
    domain: [domainMin || 0, domainMax || 1],
    data: Float32Array.from(values),
    title: title || '',
    kind: '3d',
  };
}

/** 校验一个 LUT 文件 */
export function checkLut(filePath) {
  if (!filePath) return { ok: false, error: '没有路径' };
  if (!existsSync(filePath)) return { ok: false, error: '文件不存在' };
  if (extname(filePath).toLowerCase() !== '.cube') return { ok: false, error: '只支持 .cube' };
  try {
    const r = parseCube(readFileSync(filePath, 'utf8'));
    if (!r.ok) return r;
    return { ok: true, path: filePath, name: filePath.split(/[\\/]/).pop(), title: r.title, size: r.size };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** 列出某个目录里的 .cube */
export function listLuts(dir) {
  if (!dir || !existsSync(dir)) return [];
  try {
    return readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.cube'))
      .map((f) => ({ name: f, path: join(dir, f), size: statSync(join(dir, f)).size }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** 三线性采样（测试与预览服务端用） */
export function sampleLut(lut, r, g, b) {
  if (!lut?.ok) return [r, g, b];
  const n = lut.size;
  const [dmin, dmax] = lut.domain;
  const span = dmax - dmin || 1;
  const clamp01 = (v) => Math.max(0, Math.min(1, (v - dmin) / span));
  const x = clamp01(r) * (n - 1);
  const y = clamp01(g) * (n - 1);
  const z = clamp01(b) * (n - 1);
  const x0 = Math.floor(x); const y0 = Math.floor(y); const z0 = Math.floor(z);
  const x1 = Math.min(n - 1, x0 + 1); const y1 = Math.min(n - 1, y0 + 1); const z1 = Math.min(n - 1, z0 + 1);
  const fx = x - x0; const fy = y - y0; const fz = z - z0;
  const at = (ix, iy, iz) => {
    const i = ((iz * n + iy) * n + ix) * 3;
    return [lut.data[i], lut.data[i + 1], lut.data[i + 2]];
  };
  const lerp = (a, b2, t) => a + (b2 - a) * t;
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c += 1) {
    const c000 = at(x0, y0, z0)[c]; const c100 = at(x1, y0, z0)[c];
    const c010 = at(x0, y1, z0)[c]; const c110 = at(x1, y1, z0)[c];
    const c001 = at(x0, y0, z1)[c]; const c101 = at(x1, y0, z1)[c];
    const c011 = at(x0, y1, z1)[c]; const c111 = at(x1, y1, z1)[c];
    const x00 = lerp(c000, c100, fx); const x10 = lerp(c010, c110, fx);
    const x01 = lerp(c001, c101, fx); const x11 = lerp(c011, c111, fx);
    out[c] = lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
  }
  return out;
}
