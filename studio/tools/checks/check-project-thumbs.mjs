import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(1200);
  await evaluate(`(() => { const d = [...document.querySelectorAll('details.tl-fold')].find((x) => /工程列表/.test(x.querySelector('summary')?.textContent ?? '')); if (d) d.open = true; })()`);
  await sleep(400);
  let info = null;
  for (let i = 0; i < 40; i += 1) {
    info = await evaluate(`(() => {
      const rows = [...document.querySelectorAll('#tlProjects .tl-project')];
      return {
        rows: rows.length,
        thumbs: rows.map((r) => {
          const img = r.querySelector('img.tl-project-thumb');
          return { name: r.querySelector('b')?.textContent, loaded: Boolean(img && img.naturalWidth > 0), w: img?.naturalWidth ?? 0 };
        }),
      };
    })()`);
    if (info.thumbs.length && info.thumbs.filter((t) => t.loaded).length >= info.thumbs.length - 1) break;
    await sleep(800);
  }
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-project-thumbs.png', Buffer.from(shot.data, 'base64'));
  return info;
}
