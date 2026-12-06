export default async function driver(session, { evaluate, sleep }) {
  const mouse = async (type, x, y, extra = {}) => session.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-track').length >= 3`)) break; await sleep(150); }
  await evaluate(`document.querySelector('#tlTracks .tl-track:nth-child(3)')?.scrollIntoView({ block: 'center' })`);
  await sleep(400);
  const h = () => evaluate(`(() => { const r = document.querySelector('#tlTracks .tl-track:nth-child(3)'); return { row: Math.round(r.getBoundingClientRect().height), var: r.style.getPropertyValue('--tl-track-h') }; })()`);
  const before = await h();
  const grip = await evaluate(`(() => { const g = document.querySelector('#tlTracks .tl-track:nth-child(3) .tl-track-grip').getBoundingClientRect(); return { cx: Math.round(g.x + g.width / 2), cy: Math.round(g.y + g.height / 2), inView: g.y > 0 && g.y < innerHeight }; })()`);
  if (grip.inView) {
    await mouse('mouseMoved', grip.cx, grip.cy, { button: 'none' });
    await mouse('mousePressed', grip.cx, grip.cy);
    await mouse('mouseMoved', grip.cx, grip.cy - 30);
    await mouse('mouseReleased', grip.cx, grip.cy - 30);
    await sleep(500);
  }
  const after = await h();
  await evaluate(`document.querySelector('#tlUndo').click()`);
  await sleep(500);
  const undone = await h();
  return { before, after, undone, grip };
}
