export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(1200);
  const box = await evaluate(`(() => { const r = document.querySelector('#tlCanvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const px = (fx, fy) => evaluate(`(() => { const c = document.querySelector('#tlCanvas'); const d = c.getContext('2d').getImageData(Math.round(c.width * ${fx}), Math.round(c.height * ${fy}), 1, 1).data; return { r: d[0], g: d[1], b: d[2] }; })()`);
  const nm = (p) => (p.r > 150 && p.g < 100 && p.b < 100 ? 'red' : p.b > 150 && p.r < 100 ? 'blue' : `rgb(${p.r},${p.g},${p.b})`);
  // 选中
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(box.x + box.w * 0.3), y: Math.round(box.y + box.h * 0.3), button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(box.x + box.w * 0.3), y: Math.round(box.y + box.h * 0.3), button: 'left', clickCount: 1 });
  await sleep(600);
  const before = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0]; return { frame: { ...c.frame }, crop: c.frame.crop ?? null }; })()`);
  // Alt + 拖左边 0.2
  const yE = Math.round(box.y + box.h * 0.3);
  const x0 = Math.round(box.x + box.w * 0.1);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: yE, modifiers: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: yE, button: 'left', clickCount: 1, modifiers: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(box.x + box.w * 0.2), y: yE, button: 'left', modifiers: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(box.x + box.w * 0.3), y: yE, button: 'left', modifiers: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(box.x + box.w * 0.3), y: yE, button: 'left', clickCount: 1, modifiers: 1 });
  await sleep(800);
  const after = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0]; return { frame: { ...c.frame }, crop: c.frame.crop ?? null }; })()`);
  const afterPix = nm(await px(0.3, 0.3));
  return { before, after, afterPix };
}
