// 真实窗口：左右边缘都能滚 + 拖片段也能滚
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: 'http://127.0.0.1:7717/?bench=1#timeline/p-aijian-promo' });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(1800);
  const geo = await evaluate(`(() => {
    const s = document.querySelector('#tlScroll');
    const r = s.getBoundingClientRect();
    const ruler = document.querySelector('#tlRuler').getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), y: Math.round((ruler.top + ruler.bottom) / 2) };
  })()`);
  const read = () => evaluate(`({ scroll: Math.round(document.querySelector('#tlScroll').scrollLeft), time: Math.round((window.__aiJian?.state?.time ?? -1) * 10) / 10 })`);

  // 右
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.left + 300, y: geo.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.right - 4, y: geo.y, button: 'left' });
  await sleep(1200);
  const right1 = await read();
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: geo.right - 4, y: geo.y, button: 'left', clickCount: 1 });
  await sleep(200);

  // 左
  const head = await evaluate(`(() => { const h = document.querySelector('#tlPlayhead').getBoundingClientRect(); return { x: Math.round(h.left + h.width / 2), y: GeoY } })()`.replace('GeoY', String(geo.y))).catch(() => null);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.left + 600, y: geo.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.left + 4, y: geo.y, button: 'left' });
  await sleep(1200);
  const left1 = await read();
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: geo.left + 4, y: geo.y, button: 'left', clickCount: 1 });
  return { geo, right1, left1 };
}
