import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: `http://127.0.0.1:7717/?bench=1&t=${Date.now()}#timeline/p-aijian-promo` });
  for (let i = 0; i < 60; i += 1) { await sleep(300); if (await evaluate(`Boolean(window.__aiJian)`).catch(() => false)) break; }
  await sleep(2000);
  const b = await evaluate(`(() => { const el = document.querySelector('#tlSubs'); const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: b.x, y: b.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1 });
  await sleep(900);
  const info = await evaluate(`(() => {
    const d = document.querySelector('#subDialog');
    const rows = d.querySelectorAll('.sub-row, .subs-row, tr').length;
    const head = d.querySelector('.subs-head')?.textContent?.trim();
    return { open: Boolean(d?.open), rows, head, count: d.querySelector('#subCount')?.textContent };
  })()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-subs.png', Buffer.from(shot.data, 'base64'));
  await evaluate(`document.querySelector('#subDialog')?.close(); true`);
  return info;
}
