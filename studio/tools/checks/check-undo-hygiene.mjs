export default async function driver(session, { evaluate, sleep }) {
  const mouse = async (x, y, mods = 0, button = 'left') => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1, modifiers: mods });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1, modifiers: mods });
  };
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2), left: Math.round(r.x) }; })()`);
  const depth = () => evaluate(`window.__aiJian.state.undo.length`);
  const clipState = () => evaluate(`(() => { const c = document.querySelector('#tlTracks .tl-track:nth-child(3) .tl-clip'); return { left: Math.round(c.getBoundingClientRect().left), n: document.querySelectorAll('#tlTracks .tl-track:nth-child(3) .tl-clip').length }; })()`);
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break; await sleep(150); }
  await sleep(700);

  const d0 = await depth();
  const c = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  // 1) 只点一下（不拖）
  await mouse(c.cx, c.cy);
  await sleep(300);
  const afterClick = { depth: await depth(), clip: await clipState() };

  // 2) 右键（不拖），菜单开着时也不该动片段
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.cx, y: c.cy, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.cx, y: c.cy, button: 'right', clickCount: 1 });
  await sleep(350);
  const afterRight = { depth: await depth(), clip: await clipState(), menu: await evaluate(`Boolean(document.querySelector('.tl-menu'))`) };
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(200);

  // 3) 真拖一下：撤销栈 +1，片段位移
  const c2 = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c2.cx, y: c2.cy, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c2.cx + 60, y: c2.cy, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c2.cx + 60, y: c2.cy, button: 'left', clickCount: 1 });
  await sleep(500);
  const afterDrag = { depth: await depth(), clip: await clipState() };
  await evaluate(`document.querySelector('#tlUndo').click()`);
  await sleep(400);
  const afterUndo = { depth: await depth(), clip: await clipState() };
  return { d0, afterClick, afterRight, afterDrag, afterUndo };
}
