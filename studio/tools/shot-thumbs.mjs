// 截一张时间线特写（含缩略帧带），用于肉眼验收
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  const t0 = Date.now();
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip-thumbs').length > 0`)) break;
    await sleep(100);
  }
  const waitMs = Date.now() - t0;

  // 等所有胶片带图真正解码完
  const images = await evaluate(`(async () => {
    const urls = [...new Set([...document.querySelectorAll('.tl-clip-thumbs')]
      .map((el) => (getComputedStyle(el).backgroundImage.match(/url\\("?(.*?)"?\\)/) || [])[1])
      .filter(Boolean))];
    const res = await Promise.all(urls.map((u) => new Promise((resolve) => {
      const im = new Image();
      im.onload = () => resolve({ ok: true, w: im.naturalWidth, h: im.naturalHeight });
      im.onerror = () => resolve({ ok: false });
      im.src = u;
    })));
    return { urls: urls.length, ok: res.filter((r) => r.ok).length, sizes: [...new Set(res.filter((r) => r.ok).map((r) => r.w + 'x' + r.h))] };
  })()`);

  await sleep(400);

  // 把时间线滚进视野，并取它的矩形做特写
  const rect = await evaluate(`(() => {
    const tl = document.querySelector('.tl-timeline') || document.querySelector('#tlScroll');
    tl.scrollIntoView({ block: 'end' });
    const r = tl.getBoundingClientRect();
    return { x: Math.max(0, Math.round(r.x)), y: Math.max(0, Math.round(r.y)), width: Math.round(r.width), height: Math.round(r.height) };
  })()`);
  await sleep(300);

  const shot = await session.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: rect.x, y: rect.y, width: Math.min(rect.width, 1400), height: Math.min(rect.height, 400), scale: 2 },
  });
  writeFileSync('E:/dsh/aijian-thumbs-footage.png', Buffer.from(shot.data, 'base64'));
  return { waitMs, images, rect };
}
