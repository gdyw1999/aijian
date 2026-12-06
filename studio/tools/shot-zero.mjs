// 0 秒对齐特写：刻度 00:00 应该正好压在第一个片段左边缘
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break;
    await sleep(100);
  }
  await evaluate(`(() => {
    const s = document.querySelector('#tlScroll');
    if (s) s.scrollLeft = 0;
    window.__aiJian?.setTime?.(0);
  })()`);
  await sleep(500);

  const rect = await evaluate(`(() => {
    const tl = document.querySelector('.tl-timeline');
    const r = tl.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), width: 780, height: 200 };
  })()`);

  const shot = await session.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 2 },
  });
  writeFileSync('E:/dsh/aijian-zero-align.png', Buffer.from(shot.data, 'base64'));

  const check = await evaluate(`(() => {
    const lane = document.querySelector('.tl-lane');
    const tick = document.querySelector('#tlRuler .tl-tick');
    const clip = lane?.querySelector('.tl-clip');
    const L = (el) => (el ? Math.round(el.getBoundingClientRect().left * 10) / 10 : null);
    return { lane: L(lane), tick0: L(tick), firstClip: L(clip), clipStart: window.__aiJian?.state ? null : undefined };
  })()`);
  return { rect, check };
}
