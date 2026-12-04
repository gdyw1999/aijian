// 从 OpenFilm Community 抓精选素材进 ai剪 的内置素材库
// 用法：node tools/fetch-library.mjs [--only music,sfx,stickers,lut] [--force]
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = 'E:\\ai剪辑\\studio\\assets\\library';
const WORK = 'E:\\ai剪辑\\studio\\.work';
const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const BASE = 'https://openfilm.dev/library/community/v2';
const BLOB = 'https://openfilm.dev/library/community/v1/blobs/';

const args = process.argv.slice(2);
const onlyArg = args.find((a) => a.startsWith('--only'));
const ONLY = onlyArg ? new Set((onlyArg.split('=')[1] ?? args[args.indexOf(onlyArg) + 1] ?? '').split(',')) : null;
const FORCE = args.includes('--force');
const want = (cat) => !ONLY || ONLY.has(cat);

mkdirSync(ROOT, { recursive: true });
mkdirSync(WORK, { recursive: true });

// 1) 目录（本地有缓存就用缓存，避免反复请求）
let catalog;
let shards;
const cacheFile = join(WORK, 'of-catalog.json');
if (existsSync(cacheFile) && !FORCE) {
  const raw = JSON.parse(readFileSync(cacheFile, 'utf8'));
  catalog = raw.catalog;
  shards = new Map(raw.shards);
  console.log('用缓存的目录 ·', catalog.packs.length, 'packs');
} else {
  const getJson = async (url) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`${url} → ${r.status}`);
    return JSON.parse(await r.text());
  };
  catalog = await getJson(`${BASE}/catalog.json`);
  shards = new Map();
  for (const p of catalog.packs) {
    if (!shards.has(p.shard.sha256)) shards.set(p.shard.sha256, await getJson(`${BASE}/shards/${p.shard.sha256}.json`));
  }
  writeFileSync(cacheFile, JSON.stringify({ catalog, shards: [...shards.entries()] }), 'utf8');
  console.log('重新抓了目录 ·', catalog.packs.length, 'packs');
}

const items = [];
for (const p of catalog.packs) {
  for (const it of shards.get(p.shard.sha256).items) {
    items.push({ ...it, pack: p.id, packLicense: p.license });
  }
}
const inPack = (pack, cat) => items.filter((i) => i.pack === pack && i.id.startsWith(cat + '/'));
const spread = (list, n) => {
  if (n >= list.length) return list.slice();
  const step = list.length / n;
  return Array.from({ length: n }, (_, i) => list[Math.floor(i * step)]);
};
const slug = (id) => id.split('/').slice(1).join('-').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 60);
const audioFile = (item) => Object.keys(item.files).find((k) => /\.(mp3|m4a|wav)$/.test(k));
const pngFile = (item) => Object.keys(item.files).find((k) => /\.png$/.test(k) && k.startsWith('files/'));
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

// 2) 下载（并发 6，校验 sha）
const downloaded = new Map();
async function download(rel, target) {
  if (downloaded.has(rel)) {
    // 同一个 blob 可能被多个条目共用：复制一份到各自的目标路径
    const from = downloaded.get(rel);
    if (from !== target && !existsSync(target)) {
      mkdirSync(join(target, '..'), { recursive: true });
      copyFileSync(from, target);
    }
    return target;
  }
  if (!FORCE && existsSync(target) && statSync(target).size > 0) {
    downloaded.set(rel, target);
    return target;
  }
  mkdirSync(join(target, '..'), { recursive: true });
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const r = await fetch(BLOB + rel, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (sha256(buf) !== rel) throw new Error('sha256 校验失败');
      writeFileSync(target, buf);
      downloaded.set(rel, target);
      return target;
    } catch (e) {
      lastErr = e;
      await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
    }
  }
  throw new Error(`下载失败 ${rel.slice(0, 12)}…: ${lastErr?.message}`);
}

async function pool(tasks, size = 6) {
  let i = 0;
  const out = [];
  const workers = Array.from({ length: size }, async () => {
    for (;;) {
      const at = i++;
      if (at >= tasks.length) return;
      out[at] = await tasks[at]();
    }
  });
  await Promise.all(workers);
  return out;
}

// 3) 选品
const selected = { music: [], sfx: [], stickers: [], lut: [] };
if (want('music')) {
  selected.music = [
    ...spread(inPack('riverisbuilding/music', 'music'), 16),
    ...spread(inPack('openfilm/music-everyday', 'music'), 40),
    ...spread(inPack('openfilm/music-film', 'music'), 40),
  ];
}
if (want('sfx')) {
  selected.sfx = [
    ...spread(inPack('openfilm/sounds-editing', 'sound'), 150),
    ...spread(inPack('openfilm/sounds-foley', 'sound'), 150),
    ...spread(inPack('openfilm/sounds-nature', 'sound'), 150),
    ...inPack('riverisbuilding/sounds', 'sound'),
    ...spread(inPack('ganda/ganda-hiphop-sounds-and-effects', 'sound'), 30),
  ];
}
if (want('stickers')) {
  const emoji = inPack('openfilm/emoji', 'sticker')
    .filter((i) => pngFile(i) && i.w === 256)
    .sort((a, b) => a.id.localeCompare(b.id));
  selected.stickers = spread(emoji, 200);
}
if (want('lut')) selected.lut = items.filter((i) => i.id.startsWith('filter/'));

console.log('选品：音乐', selected.music.length, '· 音效', selected.sfx.length, '· 贴纸', selected.stickers.length, '· 滤镜', selected.lut.length);

const manifestPath = join(ROOT, 'manifest.json');
const existingManifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null;
const manifest = {
  version: 1,
  source: 'OpenFilm Community（openfilm.dev）',
  homepage: 'https://github.com/openfilm/openfilm',
  generatedAt: new Date().toISOString(),
  note: '音乐、音效、贴纸、滤镜来自 OpenFilm 社区素材库，逐项标注许可与出处；滤镜按其 color grade 转成 .cube。',
  items: ONLY && existingManifest ? existingManifest.items.filter((it) => !ONLY.has(it.cat)) : [],
};

// 4) 音乐 / 音效
async function grabAudio(list, cat) {
  const outDir = join(ROOT, cat);
  mkdirSync(outDir, { recursive: true });
  const tasks = list.map((item) => async () => {
    const key = audioFile(item);
    if (!key) return null;
    const ext = key.split('.').pop();
    const file = `${slug(item.id)}.${ext}`;
    const rel = item.files[key].sha256;
    await download(rel, join(outDir, file));
    return {
      id: `lib-${cat}-${slug(item.id)}`,
      cat,
      name: item.name?.['zh-CN'] ?? item.name?.en ?? item.id,
      nameEn: item.name?.en ?? '',
      tags: item.tags ?? [],
      by: item.by,
      license: item.license ?? item.packLicense ?? 'CC0-1.0',
      source: `openfilm.dev · ${item.pack} · ${item.id}`,
      durationMs: item.durationMs,
      file: `${cat}/${file}`,
      bytes: item.files[key].bytes,
    };
  });
  const got = (await pool(tasks, 6)).filter(Boolean);
  manifest.items.push(...got);
  console.log(cat, '下载完成:', got.length, '个');
}

if (selected.music.length) await grabAudio(selected.music, 'music');
if (selected.sfx.length) await grabAudio(selected.sfx, 'sfx');

// 5) 贴纸（emoji 自带透明 PNG，直接用）
if (selected.stickers.length) {
  const outDir = join(ROOT, 'stickers');
  mkdirSync(outDir, { recursive: true });
  const tasks = selected.stickers.map((item) => async () => {
    const key = pngFile(item);
    if (!key) return null;
    const file = `${slug(item.id)}.png`;
    await download(item.files[key].sha256, join(outDir, file));
    return {
      id: `lib-sticker-${slug(item.id)}`,
      cat: 'sticker',
      name: item.name?.['zh-CN'] ?? item.name?.en ?? item.id,
      nameEn: item.name?.en ?? '',
      tags: item.tags ?? [],
      by: item.by,
      license: item.license ?? item.packLicense ?? 'CC0-1.0',
      source: `openfilm.dev · ${item.pack} · ${item.id}`,
      durationMs: 0,
      w: item.w ?? 256,
      h: item.h ?? 256,
      file: `stickers/${file}`,
      bytes: item.files[key].bytes,
    };
  });
  const got = (await pool(tasks, 6)).filter(Boolean);
  manifest.items.push(...got);
  console.log('stickers 下载完成:', got.length, '个');
}

// 6) 滤镜 → .cube + 预览图
if (selected.lut.length) {
  const lutDir = join(ROOT, 'lut');
  const posterDir = join(ROOT, 'samples');
  mkdirSync(lutDir, { recursive: true });
  mkdirSync(posterDir, { recursive: true });

  const SAMPLE = join(posterDir, '_sample.jpg');
  if (!existsSync(SAMPLE)) {
    spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=480x270:d=1',
      '-frames:v', '1', '-q:v', '3', SAMPLE]);
  }

  // grade → 查找表：先混色矩阵，再饱和度，再逐通道曲线（和 openfilm 的 SVG 滤镜同序）
  const CURVE_N = 17;
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const at = (table, x) => {
    if (!table?.length) return x;
    if (table.length === 1) return table[0];
    const p = clamp01(x) * (table.length - 1);
    const i = Math.min(table.length - 2, Math.floor(p));
    return table[i] + (table[i + 1] - table[i]) * (p - i);
  };
  const channelFn = (grade, own) => (x) => at(own, at(grade.all, x));
  const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  function buildCube(grade, size = 17) {
    const mix = Array.isArray(grade.mix) && grade.mix.length === 12 ? grade.mix : null;
    const sat = typeof grade.sat === 'number' ? grade.sat : 1;
    // SVG feColorMatrix saturate 用的亮度系数
    const LR = 0.213; const LG = 0.715; const LB = 0.072;
    const fr = channelFn(grade, grade.r);
    const fg = channelFn(grade, grade.g);
    const fb = channelFn(grade, grade.b);
    const lines = [
      `TITLE "ai剪 · OpenFilm filter"`,
      `LUT_3D_SIZE ${size}`,
      'DOMAIN_MIN 0.0 0.0 0.0',
      'DOMAIN_MAX 1.0 1.0 1.0',
    ];
    for (let bi = 0; bi < size; bi += 1) {
      for (let gi = 0; gi < size; gi += 1) {
        for (let ri = 0; ri < size; ri += 1) {
          let r = ri / (size - 1);
          let g = gi / (size - 1);
          let b = bi / (size - 1);
          if (mix) {
            const nr = clamp01(mix[0] * r + mix[1] * g + mix[2] * b + mix[3]);
            const ng = clamp01(mix[4] * r + mix[5] * g + mix[6] * b + mix[7]);
            const nb = clamp01(mix[8] * r + mix[9] * g + mix[10] * b + mix[11]);
            r = nr; g = ng; b = nb;
          }
          if (sat !== 1) {
            const l = LR * r + LG * g + LB * b;
            r = clamp01(l + sat * (r - l));
            g = clamp01(l + sat * (g - l));
            b = clamp01(l + sat * (b - l));
          }
          lines.push(`${fr(r).toFixed(4)} ${fg(g).toFixed(4)} ${fb(b).toFixed(4)}`);
        }
      }
    }
    return `${lines.join('\n')}\n`;
  }

  for (const f of selected.lut) {
    const name = slug(f.id);
    const cubePath = join(lutDir, `${name}.cube`);
    writeFileSync(cubePath, buildCube(f.grade, CURVE_N), 'utf8');
    const posterRel = `samples/${name}.jpg`;
    const posterPath = join(ROOT, posterRel);
    const sampleKey = Object.keys(f.files).find((k) => k.endsWith('sample.jpg'));
    if (FORCE || !existsSync(posterPath)) {
      if (sampleKey) {
        await download(f.files[sampleKey].sha256, posterPath);
      } else {
        const r = spawnSync(FFMPEG, ['-y', '-v', 'error', '-i', SAMPLE,
          '-vf', `lut3d=file='${cubePath.replace(/\\/g, '/').replace(/:/g, '\\:')}'`,
          '-frames:v', '1', '-q:v', '4', posterPath]);
        if (r.status !== 0) console.warn('预览图生成失败:', f.id, String(r.stderr).slice(0, 120));
      }
    }
    manifest.items.push({
      id: `lib-lut-${name}`,
      cat: 'lut',
      name: f.name?.['zh-CN'] ?? f.name?.en ?? f.id,
      nameEn: f.name?.en ?? '',
      tags: f.tags ?? [],
      by: f.by,
      license: f.license ?? f.packLicense ?? 'CC0-1.0',
      source: `openfilm.dev · ${f.pack} · ${f.id}`,
      durationMs: 0,
      file: `lut/${name}.cube`,
      poster: posterRel,
      lutSize: CURVE_N,
      grade: f.grade,
    });
  }
  console.log('lut 生成完成:', selected.lut.length, '个');
}

// 7) 写 manifest 与出处
manifest.counts = manifest.items.reduce((acc, it) => ({ ...acc, [it.cat]: (acc[it.cat] ?? 0) + 1 }), {});
manifest.totalBytes = manifest.items.reduce((n, it) => n + (it.bytes ?? 0), 0);
writeFileSync(join(ROOT, 'manifest.json'), JSON.stringify(manifest, null, 1), 'utf8');

const packs = new Map();
for (const it of manifest.items) {
  const pack = it.source.split(' · ')[1] ?? 'unknown';
  const cur = packs.get(pack) ?? { n: 0, license: it.license };
  packs.set(pack, { n: cur.n + 1, license: it.license });
}
const credits = [
  '# 内置素材出处',
  '',
  '本目录的素材来自 [OpenFilm](https://github.com/openfilm/openfilm) 的社区素材库（openfilm.dev），',
  '由 `tools/fetch-library.mjs` 抓取并筛选。每项在 `manifest.json` 里都有 `license` 与 `source`。',
  '',
  '| pack | 数量 | 许可 |',
  '| --- | --- | --- |',
  ...[...packs.entries()].sort().map(([pack, v]) => `| ${pack} | ${v.n} | ${v.license} |`),
  '',
  '所有素材均为 CC0-1.0 / MIT（OpenFilm 仅收录这类许可）。',
  '',
];
writeFileSync(join(ROOT, 'CREDITS.md'), credits.join('\n'), 'utf8');

console.log('\n完成：', manifest.items.length, '项 ·', (manifest.totalBytes / 1e6).toFixed(1), 'MB（仅音频/贴纸，不含生成的 LUT）');
console.log('清单：', join(ROOT, 'manifest.json'));

