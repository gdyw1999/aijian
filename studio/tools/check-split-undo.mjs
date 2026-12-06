export default async function driver(session, { evaluate, sleep }) {
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; })()`);
  const count = () => evaluate(`document.querySelectorAll('#tlTracks .tl-track:nth-child(3) .tl-clip').length`);
  const menuClick = (re) => evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => new RegExp(${JSON.stringify(re)}).test(x.textContent)); b?.click(); return Boolean(b); })()`);
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break; await sleep(150); }
  await sleep(700);
  await evaluate(`window.__aiJian?.setTime?.(2)`);
  await sleep(200);
  const c0 = await count();
  const r = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.cx, y: r.cy, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.cx, y: r.cy, button: 'right', clickCount: 1 });
  await sleep(350);
  const label = await evaluate(`document.querySelector('.tl-menu button')?.textContent`);
  await menuClick('拆分');
  await sleep(500);
  const c1 = await count();
  await evaluate(`document.querySelector('#tlUndo').click()`);
  await sleep(500);
  const c2 = await count();
  return { c0, label, c1, c2, undoDepth: await evaluate(`window.__aiJian?.state?.undo?.length ?? null`) };
}
