// 拖动播放头到视口边缘时，时间线自动滚动
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break;
    await sleep(150);
  }
  await sleep(1200);
  const geo = await evaluate(`(() => {
    const s = document.querySelector('#tlScroll');
    const r = s.getBoundingClientRect();
    const head = document.querySelector('#tlPlayhead');
    const hr = head.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), h: Math.round(r.height), headX: Math.round(hr.left + hr.width / 2), headTop: Math.round(hr.top), scrollLeft: Math.round(s.scrollLeft) };
  })()`);
  // 按住播放头（在它的把手顶部）
  const grabY = geo.headTop + 20;
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.headX, y: grabY, button: 'left', clickCount: 1 });
  await sleep(200);
  // 拖到右边缘内 10px
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.right - 10, y: grabY, button: 'left' });
  const t1 = await evaluate(`({ time: Math.round(window.__aiJian.state.time * 100) / 100, scroll: Math.round(document.querySelector('#tlScroll').scrollLeft) })`);
  await sleep(1200);
  const t2 = await evaluate(`({ time: Math.round(window.__aiJian.state.time * 100) / 100, scroll: Math.round(document.querySelector('#tlScroll').scrollLeft) })`);
  await sleep(1200);
  const t3 = await evaluate(`({ time: Math.round(window.__aiJian.state.time * 100) / 100, scroll: Math.round(document.querySelector('#tlScroll').scrollLeft) })`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: geo.right - 10, y: grabY, button: 'left', clickCount: 1 });
  await sleep(300);
  // 再拖回左边缘
  const head2 = await evaluate(`(() => { const h = document.querySelector('#tlPlayhead'); const r = h.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 20) }; })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: head2.x, y: head2.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.left + 10, y: head2.y, button: 'left' });
  await sleep(1200);
  const l1 = await evaluate(`({ time: Math.round(window.__aiJian.state.time * 100) / 100, scroll: Math.round(document.querySelector('#tlScroll').scrollLeft) })`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: geo.left + 10, y: head2.y, button: 'left', clickCount: 1 });
  return { geo, atEdge: t1, after1s: t2, after2s: t3, left: l1 };
}
