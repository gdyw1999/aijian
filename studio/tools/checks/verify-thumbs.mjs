// 检查时间线片段缩略帧带是否真的渲染出来，并量一遍胶片带的出图耗时
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  const t0 = Date.now();
  for (let i = 0; i < 300; i += 1) {
    if (await evaluate(`Boolean(window.__aiJian?.state?.project?.tracks?.length)`)) break;
    await sleep(100);
  }
  const loadMs = Date.now() - t0;
  await sleep(1200);

  // 等所有胶片带图片都刷完（最多 40 秒），顺便量服务端出图耗时
  const probe = await evaluate(`(async () => {
    const urls = [...new Set([...document.querySelectorAll('.tl-clip-thumbs')]
      .map((el) => (getComputedStyle(el).backgroundImage.match(/url\\("?(.*?)"?\\)/) || [])[1])
      .filter(Boolean))];
    const t0 = Date.now();
    const results = await Promise.all(urls.map((u) => new Promise((resolve) => {
      const im = new Image();
      const started = Date.now();
      im.onload = () => resolve({ ok: true, ms: Date.now() - started, w: im.naturalWidth, h: im.naturalHeight });
      im.onerror = () => resolve({ ok: false, ms: Date.now() - started });
      im.src = u;
    })));
    return {
      uniqueUrls: urls.length,
      allMs: Date.now() - t0,
      loaded: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      sizes: [...new Set(results.filter((r) => r.ok).map((r) => r.w + 'x' + r.h))].slice(0, 6),
      slowestMs: Math.max(0, ...results.map((r) => r.ms)),
    };
  })()`);

  const info = await evaluate(`(() => {
    const strips = [...document.querySelectorAll('.tl-clip-thumbs')];
    const sample = strips[0];
    const r = sample ? sample.getBoundingClientRect() : null;
    const clip = sample ? sample.closest('.tl-clip') : null;
    const cr = clip ? clip.getBoundingClientRect() : null;
    return {
      clips: document.querySelectorAll('.tl-clip').length,
      strips: strips.length,
      legacyTiles: document.querySelectorAll('.tl-clip-thumbs .tl-thumb-tile').length,
      stripRect: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null,
      clipRect: cr ? { w: Math.round(cr.width), h: Math.round(cr.height) } : null,
      opacity: sample ? getComputedStyle(sample).opacity : null,
      bgSize: sample ? getComputedStyle(sample).backgroundSize : null,
      bgRepeat: sample ? getComputedStyle(sample).backgroundRepeat : null,
      clipBg: clip ? getComputedStyle(clip).backgroundColor : null,
    };
  })()`);

  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-thumbs-verify.png', Buffer.from(shot.data, 'base64'));
  return { loadMs, probe, info };
}
