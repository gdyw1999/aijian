export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(700);
  await evaluate(`(() => { const b = document.querySelector('.exv[value="9:16"]'); if (b && !b.checked) b.click(); document.querySelector('#tlExport').click(); })()`);
  await sleep(1200);
  await evaluate(`document.querySelector('#exStart').click()`);
  await sleep(2500);
  const probe = await evaluate(`(() => {
    const b = document.querySelector('#tlExportCancel');
    return { onclick: typeof b?.onclick, disabled: b?.disabled, hidden: b?.hidden, text: document.querySelector('#tlExportText')?.textContent };
  })()`);
  // 直接调用 onclick 看它做了什么
  const called = await evaluate(`(async () => {
    const b = document.querySelector('#tlExportCancel');
    try { await b.onclick(); } catch (e) { return 'ERR ' + e.message; }
    return 'called';
  })()`);
  await sleep(2000);
  const after = await evaluate(`({ text: document.querySelector('#tlExportText')?.textContent, rows: [...document.querySelectorAll('#tlBatchOut .row')].map((r) => r.innerText.replace(/\\s+/g, ' ').trim()) })`);
  return { probe, called, after };
}
