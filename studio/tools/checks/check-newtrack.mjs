import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2), bottom: Math.round(r.bottom) }; })()`);
  const tracks = () => evaluate(`(() => [...document.querySelectorAll('#tlTracks .tl-track')].map((r) => ({ id: r.dataset.trackId, name: r.querySelector('.tl-track-label span')?.textContent?.trim(), clips: r.querySelectorAll('.tl-clip').length })))()`);
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break; await sleep(150); }
  await sleep(700);
  const before = await tracks();

  const clip = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  const last = await rect('#tlTracks .tl-track:last-child');
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: clip.cx, y: clip.cy, button: 'none' });
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: clip.cx, y: clip.cy, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: clip.cx + 20, y: clip.cy + 20, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: clip.cx + 20, y: last.bottom + 20, button: 'left' });
  await sleep(300);
  const hint = await evaluate(`(() => { const h = document.querySelector('.tl-newtrack-hint'); return h ? { text: h.textContent, visible: h.getBoundingClientRect().height > 0 } : null; })()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-newtrack-hint.png', Buffer.from(shot.data, 'base64'));

  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clip.cx + 20, y: last.bottom + 20, button: 'left', clickCount: 1 });
  await sleep(700);
  const after = await tracks();
  await evaluate(`document.querySelector('#tlUndo').click()`);
  await sleep(500);
  const undone = await tracks();
  return { before, hint, after, undone };
}
