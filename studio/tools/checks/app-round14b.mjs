// 真实窗口：适配窗口（真能铺满）、播放跟随、标记拖动（播放头同位置也能拖）
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: 'http://127.0.0.1:7717/?bench=1#timeline/p-aijian-promo' });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(1600);
  const click = async (x, y, button = 'left') => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 });
  };
  const center = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);

  // 1) 适配窗口
  const fitBtn = await center('#tlZoomFit');
  await click(fitBtn.x, fitBtn.y);
  await sleep(700);
  const fit = await evaluate(`({ zoom: Math.round(window.__aiJian.state.zoom * 10) / 10, scrollW: document.querySelector('#tlScroll').scrollWidth, viewW: document.querySelector('#tlScroll').clientWidth })`);
  const fits = fit.scrollW <= fit.viewW + 2;

  // 2) 播放跟随：放大到 60px/s，播放头放到靠右再播放
  await evaluate(`(() => { let z = window.__aiJian.state.zoom; while (z < 55) { document.querySelector('#tlZoomIn').click(); z = window.__aiJian.state.zoom; } document.querySelector('#tlScroll').scrollLeft = 0; })()`);
  await sleep(600);
  const ruler = await evaluate(`(() => { const r = document.querySelector('#tlRuler').getBoundingClientRect(); return { y: Math.round(r.top + r.height / 2) }; })()`);
  const zoom = await evaluate(`Math.round(window.__aiJian.state.zoom)`);
  // 点右边缘附近，让播放头落在靠右
  await click(1330, ruler.y);
  await sleep(300);
  const beforePlay = await evaluate(`({ time: Math.round(window.__aiJian.state.time * 10) / 10, scroll: Math.round(document.querySelector('#tlScroll').scrollLeft) })`);
  const playBtn = await center('#tlPlay');
  await click(playBtn.x, playBtn.y);
  await sleep(2500);
  const duringPlay = await evaluate(`({ time: Math.round(window.__aiJian.state.time * 10) / 10, scroll: Math.round(document.querySelector('#tlScroll').scrollLeft), playing: window.__aiJian.state.playing })`);
  await click(playBtn.x, playBtn.y);
  await sleep(300);

  // 3) 标记拖动：新建在播放头处（正好和播放头重合）
  await evaluate(`(() => { document.querySelector('#tlScroll').scrollLeft = 0; })()`);
  await sleep(200);
  await click(200, ruler.y);
  await sleep(250);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77 });
  await sleep(400);
  const marker = await evaluate(`(() => { const m = document.querySelector('.tl-marker'); if (!m) return null; const r = m.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), t: Math.round((window.__aiJian.state.project.markers[0].t) * 100) / 100 }; })()`);
  let drag = null;
  if (marker) {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: marker.x, y: marker.y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: marker.x + 180, y: marker.y, button: 'left' });
    await sleep(250);
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: marker.x + 180, y: marker.y, button: 'left', clickCount: 1 });
    await sleep(400);
    drag = await evaluate(`(() => { const m = window.__aiJian.state.project.markers[0]; return m ? { t: Math.round(m.t * 100) / 100, label: m.label } : null; })()`);
  }
  // 清理标记
  await evaluate(`(() => { window.__aiJian.state.project.markers = []; return true; })()`);
  return { fit, fits, zoom, beforePlay, duringPlay, marker, drag };
}
