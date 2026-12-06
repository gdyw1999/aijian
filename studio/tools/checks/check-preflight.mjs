import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 1`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`document.querySelector('#tlExport')?.click()`);
  for (let i = 0; i < 80; i += 1) {
    await sleep(200);
    const ready = await evaluate(`(() => { const b = document.querySelector('#exCheck'); return Boolean(b && b.innerText.trim()) && !/体检中/.test(b.innerText); })()`);
    if (ready) break;
  }
  const out = await evaluate(`(() => ({
    dialogOpen: document.querySelector('#exportDialog')?.open ?? false,
    text: document.querySelector('#exCheck')?.innerText ?? '',
    rows: [...document.querySelectorAll('.export-check-row')].map((r) => r.textContent.trim()).slice(0, 8),
    startDisabled: document.querySelector('#exStart')?.disabled ?? null,
    startText: document.querySelector('#exStart')?.textContent ?? '',
  }))()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(process.env.SHOT_PATH || 'E:/dsh/aijian-preflight.png', Buffer.from(shot.data, 'base64'));
  await evaluate(`document.querySelector('#exportDialog')?.close()`);
  return out;
}
