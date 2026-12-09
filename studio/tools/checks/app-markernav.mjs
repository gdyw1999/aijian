// 临时工程：标记上一个/下一个 + 按时间排序 + 迷你刻度条
export default async function driver(session, { evaluate, sleep }) {
  await sleep(800);
  const click = async (x, y) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(400);
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    p.markers = [{ id: 'a', t: 20, label: 'm2' }, { id: 'b', t: 4, label: 'm1' }, { id: 'c', t: 60, label: 'm3' }];
    window.__aiJian.state.time = 21;
    window.__aiJian.renderAll();
  })()`);
  await sleep(400);
  const buttons = await evaluate(`(() => { const h = document.querySelector('#tlMarkerList .mk-head'); return h ? [...h.querySelectorAll('button')].map((b) => b.textContent) : null; })()`);
  const btn = async (label) => evaluate(`(() => { const b = [...document.querySelectorAll('#tlMarkerList .mk-head button')].find((x) => x.textContent === ${JSON.stringify(label)}); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  const prev = await btn('◀');
  if (prev) await click(prev.x, prev.y);
  await sleep(350);
  const afterPrev = await evaluate(`Math.round(window.__aiJian.state.time * 100) / 100`);
  const next = await btn('▶');
  if (next) await click(next.x, next.y);
  await sleep(350);
  const afterNext = await evaluate(`Math.round(window.__aiJian.state.time * 100) / 100`);
  const sort = await btn('⇅');
  if (sort) await click(sort.x, sort.y);
  await sleep(400);
  const sorted = await evaluate(`window.__aiJian.state.project.markers.map((m) => m.t)`);
  const mini = await evaluate(`(() => {
    const bar = document.querySelector('#tlMinimap');
    const r = bar.getBoundingClientRect();
    const marks = [...bar.querySelectorAll('.tl-mini-mark')].map((m) => Math.round(m.getBoundingClientRect().x - r.x));
    return { w: Math.round(r.width), marks, tracks: bar.querySelectorAll('.tl-mini-view').length };
  })()`);
  await evaluate(`(() => { window.__aiJian.state.project.markers = []; window.__aiJian.renderAll(); return true; })()`);
  return { buttons, afterPrev, afterNext, sorted, mini };
}
