export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(1000);
  const geo = await evaluate(`(() => {
    const s = document.querySelector('#tlScroll');
    const r = s.getBoundingClientRect();
    const clip = document.querySelector('.tl-clip[data-clip-id="c1"]');
    const cr = clip.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), cx: Math.round(cr.x + 40), cy: Math.round(cr.y + cr.height / 2), scroll: Math.round(s.scrollLeft), maxScroll: Math.round(s.scrollWidth - s.clientWidth) };
  })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.cx, y: geo.cy, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.right - 8, y: geo.cy, button: 'left' });
  const t0 = await evaluate(`({ scroll: Math.round(document.querySelector('#tlScroll').scrollLeft), start: window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0].start, fade: document.querySelector('#tlEdgeR')?.classList.contains('on') })`);
  await sleep(1500);
  const t1 = await evaluate(`({ scroll: Math.round(document.querySelector('#tlScroll').scrollLeft), start: Math.round(window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0].start * 100) / 100, fade: document.querySelector('#tlEdgeR')?.classList.contains('on') })`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: geo.right - 8, y: geo.cy, button: 'left', clickCount: 1 });
  await sleep(500);
  const afterFade = await evaluate(`document.querySelector('#tlEdgeR')?.classList.contains('on')`);
  const pos = await evaluate(`document.querySelector('#tlPos')?.textContent`);
  // 撤销恢复
  await evaluate(`window.__aiJian.undo?.()`);
  await sleep(400);
  const restored = await evaluate(`Math.round(window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0].start * 100) / 100`);
  // Home / End
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
  await sleep(300);
  const home = await evaluate(`window.__aiJian.state.time`);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
  await sleep(300);
  const end = await evaluate(`Math.round(window.__aiJian.state.time * 10) / 10`);
  return { geo, t0, t1, afterFade, pos, restored, home, end };
}
