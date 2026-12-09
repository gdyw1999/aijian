export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(1000);
  await evaluate(`localStorage.setItem('aijian.cropLock', '1')`);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(300);
  await evaluate(`(() => { const p = window.__aiJian.state.project; const c = p.tracks.flatMap((t) => t.clips)[0]; window.__aiJian.state.selected = { trackId: 't-v1', clipId: c.id }; window.__aiJian.renderAll(); })()`);
  await sleep(700);
  const box = await evaluate(`(() => { const r = document.querySelector('#tlCanvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const before = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0]; return { frame: { ...c.frame }, crop: { ...c.frame.crop } }; })()`);
  // 拖右边往左 0.1 画布宽
  const yE = Math.round(box.y + box.h * 0.3);
  const xR = Math.round(box.x + box.w * 0.5);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xR, y: yE });
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: xR, y: yE, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xR - 40, y: yE, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(box.x + box.w * 0.4), y: yE, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(box.x + box.w * 0.4), y: yE, button: 'left', clickCount: 1 });
  await sleep(800);
  const after = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0]; return { frame: { ...c.frame }, crop: { ...c.frame.crop } }; })()`);
  return { before, after };
}
