import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`(() => { const b = document.querySelector('.exv[value="9:16"]'); if (b && !b.checked) b.click(); document.querySelector('#tlExport').click(); })()`);
  await sleep(2500);
  const state = await evaluate(`({ checked: [...document.querySelectorAll('.exv:checked')].map((b) => b.value), start: document.querySelector('#exStart')?.textContent, disabled: document.querySelector('#exStart')?.disabled })`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-export-dialog.png', Buffer.from(shot.data, 'base64'));
  await evaluate(`document.querySelector('#exportDialog')?.close()`);
  return state;
}
