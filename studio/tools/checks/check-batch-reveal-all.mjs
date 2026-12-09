export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`(() => { const b = document.querySelector('.exv[value="9:16"]'); if (b && !b.checked) b.click(); document.querySelector('#tlExport').click(); })()`);
  await sleep(1200);
  await evaluate(`document.querySelector('#exStart').click()`);
  let state = null;
  for (let i = 0; i < 120; i += 1) {
    await sleep(1000);
    state = await evaluate(`(() => ({
      text: document.querySelector('#tlExportText')?.textContent ?? '',
      reveal: !(document.querySelector('#tlExportReveal')?.hidden ?? true),
      revealText: document.querySelector('#tlExportReveal')?.textContent ?? '',
      rows: [...document.querySelectorAll('#tlBatchOut .row')].map((r) => r.innerText.replace(/\\s+/g, ' ').trim()),
    }))()`);
    if (/完成|失败|取消/.test(state.text)) break;
  }
  const folder = await evaluate(`(async () => {
    const r = await fetch('/api/export/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder: true }) });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, path: j.path ?? null, error: j.error ?? null };
  })()`);
  return { state, folder };
}
