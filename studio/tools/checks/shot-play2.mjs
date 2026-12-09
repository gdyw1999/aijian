import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(800);
  const box = await evaluate(`(() => { const b = document.querySelector('#tlPlay'); const r = b.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
  const s1 = await session.send('Page.captureScreenshot', { format: 'png', clip: { x: box.x - 8, y: box.y - 8, width: box.w + 16, height: box.h + 16, scale: 4 } });
  writeFileSync('E:/dsh/aijian-play-btn.png', Buffer.from(s1.data, 'base64'));
  await evaluate(`document.querySelector('#tlPlay').click()`);
  await sleep(900);
  const s2 = await session.send('Page.captureScreenshot', { format: 'png', clip: { x: box.x - 8, y: box.y - 8, width: box.w + 16, height: box.h + 16, scale: 4 } });
  writeFileSync('E:/dsh/aijian-pause-btn.png', Buffer.from(s2.data, 'base64'));
  await evaluate(`document.querySelector('#tlPlay').click()`);
  await sleep(300);
  return { box, playing: await evaluate(`document.querySelector('#tlPlay').classList.contains('playing')`) };
}
