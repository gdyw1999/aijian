export default async function driver(session, { evaluate, sleep }) {
  const mouse = async (type, x, y, extra = {}) => session.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break; await sleep(150); }
  await sleep(600);
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; })()`);
  const before = await evaluate(`(() => { const c = document.querySelector('#tlTracks .tl-track:nth-child(3) .tl-clip'); return { left: Math.round(c.getBoundingClientRect().left), w: Math.round(c.getBoundingClientRect().width) }; })()`);
  const c = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  await mouse('mouseMoved', c.x + 40, c.cy, { button: 'none' });
  await mouse('mousePressed', c.x + 40, c.cy);
  await mouse('mouseMoved', c.x + 100, c.cy);
  await mouse('mouseReleased', c.x + 100, c.cy);
  await sleep(500);
  const after = await evaluate(`(() => { const c = document.querySelector('#tlTracks .tl-track:nth-child(3) .tl-clip'); return { left: Math.round(c.getBoundingClientRect().left), w: Math.round(c.getBoundingClientRect().width), tracks: [...document.querySelectorAll('#tlTracks .tl-track')].map((r) => r.querySelectorAll('.tl-clip').length) }; })()`);
  // 撤销一次，确认回到原位
  await evaluate(`document.querySelector('#tlUndo')?.click()`);
  await sleep(400);
  const undone = await evaluate(`(() => { const c = document.querySelector('#tlTracks .tl-track:nth-child(3) .tl-clip'); return c ? Math.round(c.getBoundingClientRect().left) : null; })()`);
  return { before, after, undone };
}

