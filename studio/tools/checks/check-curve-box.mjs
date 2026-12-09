export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(1000);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(400);
  await evaluate(`(() => { const p = window.__aiJian.state.project; const c = p.tracks.flatMap((t) => t.clips)[0]; window.__aiJian.state.selected = { trackId: 't-v1', clipId: c.id }; window.__aiJian.renderAll(); })()`);
  await sleep(500);
  await evaluate(`document.querySelectorAll('.insp-sec').forEach((d) => { d.open = true; })`);
  await sleep(300);
  await evaluate(`document.querySelector('.key-curve')?.scrollIntoView({ block: 'center' })`);
  await sleep(500);
  const cv = await evaluate(`(() => { const c = document.querySelector('.key-curve canvas'); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  // Shift+拖一个覆盖左边两个点的框（x 8%..35%，y 上到下）
  const x1 = Math.round(cv.x + cv.w * 0.08);
  const x2 = Math.round(cv.x + cv.w * 0.35);
  const y1 = Math.round(cv.y + cv.h * 0.1);
  const y2 = Math.round(cv.y + cv.h * 0.9);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1, modifiers: 8 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x2, y: y2, button: 'left', modifiers: 8 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1, modifiers: 8 });
  await sleep(700);
  const afterSelect = await evaluate(`(() => { const b = [...document.querySelectorAll('.key-curve-head button')].find((x) => /删除选中/.test(x.textContent)); return { btn: b?.textContent ?? null, hidden: b?.hidden ?? true }; })()`);
  await evaluate(`(() => { const b = [...document.querySelectorAll('.key-curve-head button')].find((x) => /删除选中/.test(x.textContent)); b?.click(); })()`);
  await sleep(800);
  const afterDelete = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0]; return { keys: (c.keys ?? []).map((k) => k.t), btnHidden: [...document.querySelectorAll('.key-curve-head button')].find((x) => /删除选中/.test(x.textContent))?.hidden ?? true }; })()`);
  return { afterSelect, afterDelete };
}
