import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`document.querySelector('#tlLibraryOpen')?.click()`);
  for (let i = 0; i < 60; i += 1) { await sleep(300); if (await evaluate(`document.querySelectorAll('#libList .lib-card').length > 0`)) break; }
  await sleep(600);
  const first = await evaluate(`(() => ({
    cards: document.querySelectorAll('#libList .lib-card').length,
    more: document.querySelector('.lib-more')?.textContent ?? null,
    count: document.querySelector('#libCount')?.textContent ?? '',
  }))()`);
  // 点「再显示」
  await evaluate(`document.querySelector('.lib-more')?.click()`);
  await sleep(800);
  const afterMore = await evaluate(`({ cards: document.querySelectorAll('#libList .lib-card').length, more: document.querySelector('.lib-more')?.textContent ?? null })`);

  // 悬停第一张音乐卡，等波形
  const box = await evaluate(`(() => { const c = document.querySelector('#libList .lib-card'); const r = c.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
  await sleep(2500);
  const wave = await evaluate(`({ canvases: document.querySelectorAll('#libList canvas.lib-wave').length, iconStill: document.querySelectorAll('#libList .lib-icon').length })`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-library-wave.png', Buffer.from(shot.data, 'base64'));
  return { first, afterMore, wave };
}
