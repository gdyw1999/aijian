import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  const grab = async (name) => { const s = await session.send('Page.captureScreenshot', { format: 'png' }); writeFileSync('E:/dsh/' + name, Buffer.from(s.data, 'base64')); };
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(1500);
  await grab('aijian-export-autoopen.png');
  await evaluate(`document.querySelector('#exportDialog').close()`);
  await sleep(300);
  await evaluate(`(() => { const panel = document.querySelector('#libPanel'); if (panel?.hidden) document.querySelector('#tlLibraryOpen')?.click(); })()`);
  for (let i = 0; i < 40; i += 1) { await sleep(300); if (await evaluate(`document.querySelectorAll('#libList .lib-card').length > 0`)) break; }
  await evaluate(`(() => {
    const cards = [...document.querySelectorAll('#libList .lib-card')];
    const m = cards.find((c) => c.className.includes('lib-music'));
    [...(m?.querySelectorAll('button') ?? [])].find((b) => /加入时间线/.test(b.textContent))?.click();
  })()`);
  await sleep(1200);
  await evaluate(`(() => { const b = [...document.querySelectorAll('#libTabs button')].find((x) => /最近/.test(x.textContent)); b?.click(); })()`);
  await sleep(600);
  await grab('aijian-lib-recent.png');
  return { ok: true };
}
