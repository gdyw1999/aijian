import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(700);
  await evaluate(`(() => { const b = document.querySelector('.exv[value="9:16"]'); if (b && !b.checked) b.click(); document.querySelector('#tlExport').click(); })()`);
  await sleep(1200);
  await evaluate(`document.querySelector('#exStart').click()`);
  await sleep(10000);
  const text = await evaluate(`document.querySelector('#tlExportText')?.textContent`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-batch-eta.png', Buffer.from(shot.data, 'base64'));
  await evaluate(`document.querySelector('#tlExportCancel')?.click()`);
  for (let i = 0; i < 30; i += 1) { await sleep(600); const s = await evaluate(`document.querySelector('#tlExportText')?.textContent ?? ''`); if (/取消|完成|失败/.test(s)) break; }
  return { text };
}
