export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  await evaluate(`localStorage.removeItem('aijian.libRecent')`);
  await evaluate(`document.querySelector('#tlLibraryOpen')?.click()`);
  for (let i = 0; i < 60; i += 1) { await sleep(300); if (await evaluate(`document.querySelectorAll('#libList .lib-card').length > 0`)) break; }
  const tabsBefore = await evaluate(`[...document.querySelectorAll('#libTabs button')].map((b) => b.textContent)`);
  const added = await evaluate(`(() => {
    const cards = [...document.querySelectorAll('#libList .lib-card')];
    const pick = (cls) => cards.find((c) => c.className.includes(cls));
    const clickAdd = (card) => { const b = [...card.querySelectorAll('button')].find((x) => /加入时间线/.test(x.textContent)); b?.click(); return b ? b.textContent : null; };
    const m = pick('lib-music'); const s = pick('lib-sticker');
    return { music: m ? clickAdd(m) : null, sticker: s ? clickAdd(s) : null };
  })()`);
  await sleep(1500);
  const stored = await evaluate(`JSON.parse(localStorage.getItem('aijian.libRecent') ?? '[]').map((x) => ({ name: x.name, cat: x.cat }))`);
  const tabsAfter = await evaluate(`[...document.querySelectorAll('#libTabs button')].map((b) => b.textContent)`);
  await evaluate(`(() => { const b = [...document.querySelectorAll('#libTabs button')].find((x) => /最近/.test(x.textContent)); b?.click(); })()`);
  await sleep(700);
  const recentView = await evaluate(`({ count: document.querySelector('#libCount')?.textContent, names: [...document.querySelectorAll('#libList .lib-card .lib-name')].map((n) => n.textContent).slice(0, 10) })`);
  return { tabsBefore, added, stored, tabsAfter, recentView };
}
