export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(700);
  await evaluate(`(() => { window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); window.addEventListener('unhandledrejection', (e) => window.__errs.push('rej: ' + String(e.reason))); })()`);
  await evaluate(`(() => { const b = document.querySelector('.exv[value="9:16"]'); if (b && !b.checked) b.click(); document.querySelector('#tlExport').click(); })()`);
  await sleep(1200);
  await evaluate(`document.querySelector('#exStart').click()`);
  await sleep(6000);
  const before = await evaluate(`document.querySelector('#tlExportText')?.textContent`);
  await evaluate(`document.querySelector('#tlExportCancel')?.click()`);
  const seq = [];
  for (let i = 0; i < 16; i += 1) {
    await sleep(700);
    seq.push(await evaluate(`document.querySelector('#tlExportText')?.textContent ?? ''`));
  }
  const errs = await evaluate(`window.__errs`);
  return { before, seq, errs };
}
