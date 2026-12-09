export default async function driver(session, { evaluate, sleep }) {
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(500);
  const info = await evaluate(`(() => {
    const open = document.querySelector('#tlMarkerList .mk-open');
    if (!open) return null;
    const r = open.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), title: open.title, rows: document.querySelectorAll('#tlMarkerList .mk-row').length };
  })()`);
  let clicked = false;
  if (info) {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: info.x, y: info.y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: info.x, y: info.y, button: 'left', clickCount: 1 });
    clicked = true;
    await sleep(800);
  }
  const flashText = await evaluate(`document.querySelector('#tlTip')?.textContent ?? ''`);
  return { info, clicked, flashText };
}
