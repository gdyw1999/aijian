export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(1000);
  const play = await evaluate(`(() => { const b = document.querySelector('#tlPlay'); const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), pos: document.querySelector('#tlPos')?.textContent ?? null, posBox: (() => { const p = document.querySelector('#tlPos'); const q = p.getBoundingClientRect(); return { x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.width) }; })() }; })()`);
  const geo = await evaluate(`(() => { const s = document.querySelector('#tlScroll'); const r = s.getBoundingClientRect(); const ruler = document.querySelector('#tlRuler').getBoundingClientRect(); return { right: Math.round(r.right), left: Math.round(r.left), y: Math.round(ruler.top + ruler.height / 2) }; })()`);
  // 刻度尺拖动到右边缘
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(geo.left + 200), y: geo.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.right - 10, y: geo.y, button: 'left' });
  await sleep(1200);
  const pan1 = await evaluate(`({ scroll: Math.round(document.querySelector('#tlScroll').scrollLeft), time: Math.round(window.__aiJian.state.time * 10) / 10, pos: document.querySelector('#tlPos')?.textContent })`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: geo.right - 10, y: geo.y, button: 'left', clickCount: 1 });
  // Shift+滚轮
  await session.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(geo.left + 300), y: geo.y, deltaX: 0, deltaY: 200, modifiers: 8 });
  await sleep(400);
  const wheel = await evaluate(`Math.round(document.querySelector('#tlScroll').scrollLeft)`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png', clip: { x: 320, y: 580, width: 690, height: 120, scale: 2 } });
  const { writeFileSync } = await import('node:fs');
  writeFileSync('E:/dsh/aijian-playbar.png', Buffer.from(shot.data, 'base64'));
  return { play, pan1, wheel };
}
