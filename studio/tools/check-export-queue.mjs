import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 1`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(1500);
  // 勾 16:9 + 9:16
  await evaluate(`(() => { const b = document.querySelector('.exv[value="16:9"]'); if (!b.checked) b.click(); const c = document.querySelector('.exv[value="9:16"]'); if (!c.checked) c.click(); })()`);
  await sleep(300);
  const picked = await evaluate(`[...document.querySelectorAll('.exv:checked')].map((b) => b.value)`);
  const startDisabled = await evaluate(`document.querySelector('#exStart').disabled`);
  if (startDisabled) return { error: '导出按钮被体检挡住', check: await evaluate(`document.querySelector('#exCheck').innerText`) };
  await evaluate(`document.querySelector('#exStart').click()`);

  let rows = [];
  for (let i = 0; i < 200; i += 1) {
    await sleep(1500);
    rows = await evaluate(`[...document.querySelectorAll('#tlBatchOut .row')].map((r) => r.innerText.replace(/\\s+/g, ' ').trim())`);
    if (rows.length && rows.every((r) => /下载|失败/.test(r))) break;
  }
  const bar = await evaluate(`({ text: document.querySelector('#tlExportText')?.textContent ?? '', hidden: document.querySelector('#tlExportBar')?.hidden ?? null })`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-export-queue.png', Buffer.from(shot.data, 'base64'));
  return { picked, rows, bar };
}
