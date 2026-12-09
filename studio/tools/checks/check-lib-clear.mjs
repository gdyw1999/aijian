export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  // 先塞两条最近记录
  await evaluate(`(async () => {
    const r = await fetch('/api/library');
    const j = await r.json();
    const items = (j.items ?? []).slice(0, 2).map((x, i) => ({ id: x.id, name: x.name, cat: x.cat, at: Date.now() - i * 1000 }));
    localStorage.setItem('aijian.libRecent', JSON.stringify(items));
  })()`);
  await evaluate(`document.querySelector('#tlLibraryOpen')?.click()`);
  await sleep(1500);
  for (let i = 0; i < 40; i += 1) { await sleep(300); if (await evaluate(`document.querySelectorAll('#libList .lib-card').length > 0`)) break; }
  const before = await evaluate(`(() => ({
    tabs: [...document.querySelectorAll('#libTabs button')].map((b) => b.textContent),
    clearShown: !(document.querySelector('#libRecentClear')?.hidden ?? true),
  }))()`);
  await evaluate(`document.querySelector('#libRecentClear')?.click()`);
  await sleep(700);
  const after = await evaluate(`(() => ({
    tabs: [...document.querySelectorAll('#libTabs button')].map((b) => b.textContent),
    clearShown: !(document.querySelector('#libRecentClear')?.hidden ?? true),
    stored: localStorage.getItem('aijian.libRecent'),
    count: document.querySelector('#libCount')?.textContent,
  }))()`);
  return { before, after };
}
