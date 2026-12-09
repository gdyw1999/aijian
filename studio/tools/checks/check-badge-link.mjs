export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  await evaluate(`(() => { const d = [...document.querySelectorAll('details.tl-fold')].find((x) => /工程列表/.test(x.querySelector('summary')?.textContent ?? '')); if (d) d.open = true; })()`);
  await sleep(900);
  const rows = await evaluate(`[...document.querySelectorAll('#tlProjects .tl-project')].map((r) => ({
    name: r.querySelector('b')?.textContent,
    out: r.querySelector('.tl-project-out')?.textContent ?? null,
    href: r.querySelector('.tl-project-out')?.getAttribute('href') ?? null,
    title: r.querySelector('.tl-project-out')?.title ?? null,
  }))`);
  const api = await evaluate(`(async () => { const r = await fetch('/api/projects'); const j = await r.json(); return (j.projects ?? []).map((p) => ({ id: p.id, exports: p.exports ?? 0, latest: p.lastExportFile ?? null })).filter((p) => p.exports > 0); })()`);
  return { rows, api };
}
