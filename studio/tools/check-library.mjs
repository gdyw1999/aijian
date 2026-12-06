import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`document.querySelector('#tlLibraryOpen')?.click()`);
  await sleep(2500);
  const open = await evaluate(`(() => ({
    hidden: document.querySelector('#libPanel')?.hidden ?? null,
    count: document.querySelector('#libCount')?.textContent ?? '',
    cards: document.querySelectorAll('#libList .lib-card').length,
    withImg: document.querySelectorAll('#libList .lib-card img').length,
    cats: [...document.querySelectorAll('#libTabs button')].map((b) => b.textContent),
    sample: [...document.querySelectorAll('#libList .lib-card')].slice(0, 3).map((c) => c.innerText.replace(/\\s+/g, ' ').trim()),
  }))()`);
  // 搜索
  await evaluate(`(() => { const s = document.querySelector('#libSearch'); s.value = '雨'; s.dispatchEvent(new Event('input')); })()`);
  await sleep(400);
  const afterSearch = await evaluate(`({ count: document.querySelector('#libCount')?.textContent, cards: document.querySelectorAll('#libList .lib-card').length })`);
  await evaluate(`(() => { const s = document.querySelector('#libSearch'); s.value = ''; s.dispatchEvent(new Event('input')); })()`);
  await sleep(300);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-library.png', Buffer.from(shot.data, 'base64'));
  return { open, afterSearch };
}
