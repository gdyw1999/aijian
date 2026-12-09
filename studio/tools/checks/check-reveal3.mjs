export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(1200);
  await evaluate(`document.querySelector('#exStart').click()`);
  let state = null;
  for (let i = 0; i < 60; i += 1) {
    await sleep(800);
    state = await evaluate(`(() => ({ text: document.querySelector('#tlExportText')?.textContent ?? '', href: document.querySelector('#tlExportLink')?.getAttribute('href') ?? '', reveal: !(document.querySelector('#tlExportReveal')?.hidden ?? true) }))()`);
    if (/完成|失败/.test(state.text)) break;
  }
  const id = (state.href.match(/id=([^&]+)/) ?? [])[1] ?? '';
  const res = await evaluate(`(async () => {
    const r = await fetch('/api/export/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: ${JSON.stringify('__ID__')} }) });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, path: j.path ?? null, error: j.error ?? null };
  })()`.replace('__ID__', id));
  const clicked = await evaluate(`(async () => { const b = document.querySelector('#tlExportReveal'); if (!b || b.hidden) return 'no button'; b.click(); await new Promise((r) => setTimeout(r, 800)); return 'clicked'; })()`);
  return { state, id, res, clicked };
}
