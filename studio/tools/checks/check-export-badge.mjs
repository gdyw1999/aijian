export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  const before = await evaluate(`(() => { const r = [...document.querySelectorAll('#tlProjects .tl-project')].find((x) => /拼音/.test(x.textContent)); return { out: r?.querySelector('.tl-project-out')?.textContent ?? null }; })()`);
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(1200);
  await evaluate(`document.querySelector('#exStart').click()`);
  let text = '';
  for (let i = 0; i < 90; i += 1) {
    await sleep(800);
    text = await evaluate(`document.querySelector('#tlExportText')?.textContent ?? ''`);
    if (/完成|失败|取消/.test(text)) break;
  }
  await sleep(1200);
  const rows = await evaluate(`(() => [...document.querySelectorAll('#tlProjects .tl-project')].map((r) => ({ name: r.querySelector('b')?.textContent, out: r.querySelector('.tl-project-out')?.textContent ?? null })))()`);
  return { before, text, rows };
}
