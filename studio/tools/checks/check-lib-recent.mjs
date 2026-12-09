export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  await evaluate(`localStorage.removeItem('aijian.libRecent')`);
  await evaluate(`document.querySelector('#tlLibraryOpen')?.click()`);
  for (let i = 0; i < 60; i += 1) { await sleep(300); if (await evaluate(`document.querySelectorAll('#libList .lib-card').length > 0`)) break; }
  const tabsBefore = await evaluate(`[...document.querySelectorAll('#libTabs button')].map((b) => b.textContent)`);
  // 加入两条素材到时间线（音乐 + 贴纸）
  const added = await evaluate(`(() => {
    const cards = [...document.querySelectorAll('#libList .lib-card')];
    const music = cards.find((c) => c.className.includes('lib-music'));
    const sticker = cards.find((c) => c.className.includes('lib-sticker'));
    const clickAdd = (card) => { const b = [...card.querySelectorAll('button')].find((x) => /加入时间线/.test(x.textContent)); b?.click(); return Boolean(b); };
    return { music: music ? clickAdd(music) : 'no music card', sticker: sticker ? clickAdd(sticker) : 'no sticker card' };
  })()`);
  await sleep(1200);
  const stored = await evaluate(`JSON.parse(localStorage.getItem('aijian.libRecent') ?? '[]').map((x) => ({ id: x.id, name: x.name, cat: x.cat }))`);
  const tabsAfter = await evaluate(`[...document.querySelectorAll('#libTabs button')].map((b) => b.textContent)`);
  // 切到最近
  await evaluate(`(() => { const b = [...document.querySelectorAll('#libTabs button')].find((x) => /最近/.test(x.textContent)); b?.click(); })()`);
  await sleep(600);
  const recentView = await evaluate(`({ count: document.querySelector('#libCount')?.textContent, cards: [...document.querySelectorAll('#libList .lib-card .lib-name')].map((n) => n.textContent) })`);
  return { tabsBefore, added, stored, tabsAfter, recentView };
}
