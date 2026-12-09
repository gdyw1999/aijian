export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: `http://127.0.0.1:7717/?bench=1&t=${Date.now()}#timeline/p-splittest` });
  for (let i = 0; i < 60; i += 1) { await sleep(300); const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0); if (n > 0) break; }
  await sleep(1500);
  const marker = await evaluate(`(() => {
    window.__aiJian.markExported();
    const p = window.__aiJian.state.project;
    const m = (p.markers ?? []).filter((x) => String(x.label).startsWith('已出片'));
    return { count: m.length, t: m[0]?.t, label: m[0]?.label, dur: Math.round(p.duration * 10) / 10, ticks: document.querySelectorAll('.tl-marker').length, miniMarks: document.querySelectorAll('.tl-mini-mark').length };
  })()`);
  return { marker, preflight: await evaluate(`window.__aiJian.preflight()`) };
}
