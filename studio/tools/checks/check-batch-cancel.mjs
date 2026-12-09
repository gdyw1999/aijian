export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`(() => { const b = document.querySelector('.exv[value="9:16"]'); if (b && !b.checked) b.click(); document.querySelector('#tlExport').click(); })()`);
  await sleep(1200);
  if (await evaluate(`document.querySelector('#exStart')?.disabled`)) return { error: '体检挡住', check: await evaluate(`document.querySelector('#exCheck')?.innerText`) };
  await evaluate(`document.querySelector('#exStart').click()`);
  await sleep(6000);
  const during = await evaluate(`(() => ({ text: document.querySelector('#tlExportText')?.textContent ?? '', cancel: !(document.querySelector('#tlExportCancel')?.hidden ?? true) }))()`);
  await evaluate(`document.querySelector('#tlExportCancel')?.click()`);
  let after = null;
  for (let i = 0; i < 40; i += 1) {
    await sleep(700);
    after = await evaluate(`(() => ({ text: document.querySelector('#tlExportText')?.textContent ?? '', cancel: !(document.querySelector('#tlExportCancel')?.hidden ?? true), rows: [...document.querySelectorAll('#tlBatchOut .row')].map((r) => r.innerText.replace(/\\s+/g, ' ').trim()) }))()`);
    if (/取消|失败|完成/.test(after.text)) break;
  }
  return { during, after };
}
