import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(300);
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    for (const tr of p.tracks) {
      for (const c of tr.clips) {
        if (c.kind === 'image' || c.kind === 'video') {
          window.__aiJian.state.selected = { trackId: tr.id, clipId: c.id };
          window.__aiJian.renderAll();
          return tr.id + '/' + c.id;
        }
      }
    }
    return null;
  })()`);
  await sleep(600);
  await evaluate(`document.querySelectorAll('.insp-sec').forEach((d) => { d.open = true; })`);
  await sleep(300);
  await evaluate(`document.querySelector('.key-curve')?.scrollIntoView({ block: 'center' })`);
  await sleep(500);
  const cv = await evaluate(`(() => { const c = document.querySelector('.key-curve canvas'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  if (!cv) return { error: 'no curve' };
  const x1 = Math.round(cv.x + cv.w * 0.08), x2 = Math.round(cv.x + cv.w * 0.42);
  const y1 = Math.round(cv.y + cv.h * 0.1), y2 = Math.round(cv.y + cv.h * 0.9);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1, modifiers: 8 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x2, y: y2, button: 'left', modifiers: 8 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1, modifiers: 8 });
  await sleep(600);
  const s = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-curve-box.png', Buffer.from(s.data, 'base64'));
  const btn = await evaluate(`[...document.querySelectorAll('.key-curve-head button')].map((b) => b.textContent)`);
  return { cv, btn };
}
