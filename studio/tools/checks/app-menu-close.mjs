export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: 'http://127.0.0.1:7717/?bench=1#timeline/p-aijian-promo' });
  for (let i = 0; i < 60; i += 1) { await sleep(300); const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0); if (n > 0) break; }
  await sleep(1500);
  const blank = await evaluate(`(() => {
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
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: blank.x, y: blank.y, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: blank.x, y: blank.y, button: 'right', clickCount: 1 });
  await sleep(300);
  const menus1 = await evaluate(`document.querySelectorAll('.tl-menu').length`);
  const btn = await evaluate(`(() => { const b = document.querySelector('.tl-menu button'); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), label: b.textContent }; })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
  await sleep(400);
  const after = await evaluate(`({ menus: document.querySelectorAll('.tl-menu').length, tracks: window.__aiJian.state.project.tracks.length, html: document.querySelector('.tl-menu')?.outerHTML.slice(0, 120) ?? null })`);
  // 清理：撤销
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
  await sleep(300);
  return { blank, menus1, btn, after, tracks: await evaluate(`window.__aiJian.state.project.tracks.length`) };
}
