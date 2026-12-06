export default async function driver(session, { evaluate, sleep }) {
  const dbl = async (x, y) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 2 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 2 });
    await sleep(300);
  };
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; })()`);
  const type = async (text) => {
    await session.send('Input.insertText', { text });
    await sleep(120);
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await sleep(400);
  };
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break; await sleep(150); }
  await sleep(700);

  // 轨道名
  const label = await rect('#tlTracks .tl-track:nth-child(3) .tl-track-label span');
  await dbl(label.cx, label.cy);
  const hasInput = await evaluate(`Boolean(document.querySelector('#tlTracks .tl-track:nth-child(3) .tl-inline-edit'))`);
  await type('主画面');
  const trackName = await evaluate(`document.querySelector('#tlTracks .tl-track:nth-child(3) .tl-track-label span')?.textContent?.trim()`);

  // 片段名
  const clip = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  await dbl(clip.cx, clip.cy);
  const hasClipInput = await evaluate(`Boolean(document.querySelector('#tlTracks .tl-track:nth-child(3) .tl-clip .tl-inline-edit'))`);
  await type('开场镜头');
  const clipName = await evaluate(`document.querySelector('#tlTracks .tl-track:nth-child(3) .tl-clip .tl-clip-name')?.textContent?.trim()`);
  const undoDepth = await evaluate(`window.__aiJian.state.undo.length`);
  return { hasInput, trackName, hasClipInput, clipName, undoDepth };
}
