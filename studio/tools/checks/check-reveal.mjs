export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(1200);
  const hasCheck = await evaluate(`Boolean(document.querySelector('#exAutoOpen'))`);
  await evaluate(`(() => { const c = document.querySelector('#exAutoOpen'); if (c) { c.checked = true; c.dispatchEvent(new Event('change')); } })()`);
  await evaluate(`document.querySelector('#exStart').click()`);
  let state = null;
  for (let i = 0; i < 60; i += 1) {
    await sleep(800);
    state = await evaluate(`(() => ({
      text: document.querySelector('#tlExportText')?.textContent ?? '',
      link: !(document.querySelector('#tlExportLink')?.hidden ?? true),
      reveal: !(document.querySelector('#tlExportReveal')?.hidden ?? true),
      href: document.querySelector('#tlExportLink')?.getAttribute('href') ?? '',
    }))()`);
    if (/完成|失败/.test(state.text)) break;
  }
  await sleep(1500);
  const revealVisible = await evaluate(`!(document.querySelector('#tlExportReveal')?.hidden ?? true)`);
  const res = await evaluate(`(async () => {
    const href = document.querySelector('#tlExportLink')?.getAttribute('href') ?? '';
    const name = decodeURIComponent(href.split('file=')[1] ?? '');
    const r = await fetch('/api/export/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file: name }) });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, path: j.path ?? null, error: j.error ?? null };
  })()`);
  const stored = await evaluate(`localStorage.getItem('aijian.autoOpen')`);
  return { hasCheck, state, revealVisible, res, stored };
}
