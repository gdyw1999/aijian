export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  await evaluate(`document.querySelector('#tlLibraryOpen')?.click()`);
  for (let i = 0; i < 40; i += 1) { await sleep(300); if (await evaluate(`document.querySelectorAll('#libList .lib-card').length > 0`)) break; }
  const search = async (q) => {
    await evaluate(`(() => { const s = document.querySelector('#libSearch'); s.value = ${JSON.stringify(q)}; s.dispatchEvent(new Event('input')); })()`);
    await sleep(400);
    return await evaluate(`({ count: document.querySelector('#libCount')?.textContent, names: [...document.querySelectorAll('#libList .lib-card .lib-name')].map((n) => n.textContent).slice(0, 3) })`);
  };
  const jdyg = await search('jdyg');
  const jiadian = await search('jiadian');
  await evaluate(`(() => { const s = document.querySelector('#libSearch'); s.value = ''; s.dispatchEvent(new Event('input')); document.querySelector('#libClose')?.click(); })()`);
  await sleep(300);
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(1200);
  await evaluate(`document.querySelector('#exStart').click()`);
  let text = '';
  for (let i = 0; i < 90; i += 1) {
    await sleep(800);
    text = await evaluate(`document.querySelector('#tlExportText')?.textContent ?? ''`);
    if (/完成|失败|取消/.test(text)) break;
  }
  const api = await evaluate(`(async () => { const r = await fetch('/api/projects'); const j = await r.json(); return (j.projects ?? []).filter((p) => p.id === 'p-ex').map((p) => ({ id: p.id, lastExportAt: p.lastExportAt })); })()`);
  await sleep(500);
  const badge = await evaluate(`(() => { const rows = [...document.querySelectorAll('#tlProjects .tl-project')]; return rows.map((r) => ({ name: r.querySelector('b')?.textContent, out: r.querySelector('.tl-project-out')?.textContent ?? null })); })()`);
  return { jdyg, jiadian, text, api, badge };
}
