// 标记列表：切到「属性」标签后点时间跳转、点 × 删除
export default async function driver(session, { evaluate, sleep }) {
  const click = async (x, y) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const center = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) }; })()`);

  const tab = await evaluate(`(() => { const t = document.querySelector('[data-assist="insp"]'); return t ? t.outerHTML.slice(0, 80) : [...document.querySelectorAll('[data-assist]')].map((x) => x.dataset.assist); })()`);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(600);
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    p.markers = [{ id: 'm1', t: 4, label: '00:04.00' }, { id: 'm2', t: 12, label: '00:12.00' }];
    window.__aiJian.renderAll();
  })()`);
  await sleep(500);
  const box = await evaluate(`(() => { const b = document.querySelector('#tlMarkerList'); if (!b) return null; const r = b.getBoundingClientRect(); return { hidden: b.hidden, w: Math.round(r.width), h: Math.round(r.height), times: [...b.querySelectorAll('.mk-time')].map((x) => x.textContent) }; })()`);
  const first = await center('#tlMarkerList .mk-time');
  await evaluate(`window.__aiJian.state.time = 40; true`);
  if (first) await click(first.x, first.y);
  await sleep(350);
  const jumped = await evaluate(`Math.round(window.__aiJian.state.time * 100) / 100`);
  const del = await center('#tlMarkerList .mk-del');
  if (del) await click(del.x, del.y);
  await sleep(450);
  const afterDel = await evaluate(`({ count: window.__aiJian.state.project.markers.length, times: [...document.querySelectorAll('#tlMarkerList .mk-time')].map((x) => x.textContent), hidden: document.querySelector('#tlMarkerList')?.hidden })`);
  await evaluate(`(() => { window.__aiJian.state.project.markers = []; window.__aiJian.renderAll(); return true; })()`);
  return { tab, box, first, jumped, del, afterDel };
}
