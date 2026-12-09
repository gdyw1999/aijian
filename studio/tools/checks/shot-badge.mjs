import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  await evaluate(`(() => { const d = [...document.querySelectorAll('details.tl-fold')].find((x) => /工程列表/.test(x.querySelector('summary')?.textContent ?? '')); if (d) d.open = true; })()`);
  await sleep(800);
  const s = await session.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 60, width: 330, height: 460, scale: 2 } });
  writeFileSync('E:/dsh/aijian-project-badge.png', Buffer.from(s.data, 'base64'));
  return await evaluate(`[...document.querySelectorAll('.tl-project-out')].map((b) => b.textContent)`);
}
