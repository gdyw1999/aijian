export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  const before = await evaluate(`({ hidden: document.querySelector('#tlRate')?.hidden ?? null, text: document.querySelector('#tlRate')?.textContent ?? '' })`);
  const box = await evaluate(`(() => { const b = document.querySelector('#tlPlay'); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(700);
  const during = await evaluate(`({ hidden: document.querySelector('#tlRate')?.hidden ?? null, text: document.querySelector('#tlRate')?.textContent ?? '' })`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(500);
  const after = await evaluate(`({ hidden: document.querySelector('#tlRate')?.hidden ?? null, text: document.querySelector('#tlRate')?.textContent ?? '' })`);
  await evaluate(`document.querySelector('#tlPlay').click()`);
  await sleep(200);
  return { before, during, after };
}
