export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  const href = await evaluate(`document.querySelector('#tlExportLink')?.getAttribute('href') ?? ''`);
  const id = (href.match(/id=([^&]+)/) ?? [])[1] ?? '';
  const res = await evaluate(`(async () => {
    const r = await fetch('/api/export/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: ${JSON.stringify(id)} }) });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, path: j.path ?? null, error: j.error ?? null };
  })()`);
  // 也点一下按钮本身
  const clicked = await evaluate(`(async () => { const b = document.querySelector('#tlExportReveal'); if (!b || b.hidden) return 'no button'; b.click(); await new Promise((r) => setTimeout(r, 600)); return 'clicked'; })()`);
  return { href, res, clicked };
}
