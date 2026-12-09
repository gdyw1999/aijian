// 真实窗口：Shift 加速的边缘滚动、横向滚轮、帧号、空白处右键菜单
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
  const read = () => evaluate(`({ scroll: Math.round(document.querySelector('#tlScroll').scrollLeft), pos: document.querySelector('#tlPos')?.textContent })`);

  // 1) 普通速度 1 秒
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.left + 300, y: geo.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.right - 4, y: geo.y, button: 'left' });
  await sleep(1000);
  const normal = await read();
  // 2) Shift 加速 1 秒
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.right - 4, y: geo.y, button: 'left', modifiers: 8 });
  const beforeShift = await read();
  await sleep(1000);
  const shifted = await read();
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: geo.right - 4, y: geo.y, button: 'left', clickCount: 1 });
  await sleep(200);

  // 3) 横向滚轮（deltaX）
  const beforeWheel = await read();
  await session.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: geo.left + 400, y: geo.y, deltaX: -180, deltaY: 0 });
  await sleep(300);
  const afterWheel = await read();

  // 4) 空白处右键菜单
  const blank = await evaluate(`(() => {
    // 在视口里找一个真正空白的轨道位置（不落在片段上）
    const lanes = [...document.querySelectorAll('.tl-lane')];
    for (const lane of lanes) {
      const r = lane.getBoundingClientRect();
      if (r.height < 8) continue;
      const y = Math.round(Math.min(innerHeight - 20, Math.max(10, r.top + r.height / 2)));
      for (let x = Math.round(Math.max(30, r.left + 20)); x < Math.min(innerWidth - 40, r.right); x += 40) {
        const el = document.elementFromPoint(x, y);
        if (el && el.classList?.contains('tl-lane')) return { x, y };
      }
    }
    return null;
  })()`);
  if (!blank) return { geo, normal, shifted, beforeWheel, afterWheel, menu: 'no blank spot' };
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: blank.x, y: blank.y, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: blank.x, y: blank.y, button: 'right', clickCount: 1 });
  await sleep(300);
  const menu = await evaluate(`(() => {
    const m = document.querySelector('.tl-menu');
    if (!m) return null;
    return { labels: [...m.querySelectorAll('button')].map((b) => b.textContent), box: (() => { const b = m.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; })() };
  })()`);
  // 点「加一条视频轨」，看轨道数变化，再撤销
  const beforeTracks = await evaluate(`window.__aiJian.state.project.tracks.length`);
  if (menu) {
    const idx = menu.labels.findIndex((l) => l.includes('视频轨'));
    const btn = await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')][${idx}]; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
    await sleep(500);
  }
  const afterTracks = await evaluate(`window.__aiJian.state.project.tracks.length`);
  const closed = await evaluate(`Boolean(document.querySelector('.tl-menu'))`);
  const added = await evaluate(`(() => { const t = window.__aiJian.state.project.tracks[0]; return { name: t?.name, kind: t?.kind, clips: t?.clips?.length }; })()`);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
  await sleep(500);
  const restored = await evaluate(`window.__aiJian.state.project.tracks.length`);
  return { geo, normal, beforeShift, shifted, beforeWheel, afterWheel, menu, blank, beforeTracks, afterTracks, added, closed, restored };
}
