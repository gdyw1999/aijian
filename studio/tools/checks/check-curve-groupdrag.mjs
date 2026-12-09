export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(1000);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(300);
  await evaluate(`(() => { const p = window.__aiJian.state.project; const c = p.tracks.flatMap((t) => t.clips)[0]; window.__aiJian.state.selected = { trackId: 't-v1', clipId: c.id }; window.__aiJian.renderAll(); })()`);
  await sleep(600);
  await evaluate(`document.querySelectorAll('.insp-sec').forEach((d) => { d.open = true; })`);
  await sleep(300);
  await evaluate(`document.querySelector('.key-curve')?.scrollIntoView({ block: 'center' })`);
  await sleep(500);
  const cv = await evaluate(`(() => { const c = document.querySelector('.key-curve canvas'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const before = await evaluate(`window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0].keys.map((k) => ({ t: k.t, o: k.opacity }))`);
  // Shift 框选左边两个点
  const x1 = Math.round(cv.x + cv.w * 0.08), x2 = Math.round(cv.x + cv.w * 0.36);
  const y1 = Math.round(cv.y + cv.h * 0.1), y2 = Math.round(cv.y + cv.h * 0.95);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1, modifiers: 8 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x2, y: y2, button: 'left', modifiers: 8 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1, modifiers: 8 });
  await sleep(500);
  const sel = await evaluate(`[...document.querySelectorAll('.key-curve-head button')].find((b) => /删除选中/.test(b.textContent))?.textContent ?? null`);
  // 找到第一个选中点在屏幕上的位置：从数据算
  const hitPos = await evaluate(`(() => {
    const c = document.querySelector('.key-curve canvas');
    const r = c.getBoundingClientRect();
    const clip = window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0];
    const k = [...clip.keys].sort((a, b) => a.t - b.t)[0];
    const W = 236, H = 116, PAD = 10;
    const x = PAD + (k.t / clip.duration) * (W - PAD * 2);
    const y = H - PAD - ((k.opacity - 0) / 1) * (H - PAD * 2);
    return { x: Math.round(r.left + x * (r.width / W)), y: Math.round(r.top + y * (r.height / H)) };
  })()`);
  // 拖这个点：往右 30px、往上 20px
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: hitPos.x, y: hitPos.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hitPos.x + 15, y: hitPos.y - 10, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hitPos.x + 30, y: hitPos.y - 20, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: hitPos.x + 30, y: hitPos.y - 20, button: 'left', clickCount: 1 });
  await sleep(800);
  const after = await evaluate(`window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0].keys.map((k) => ({ t: k.t, o: k.opacity }))`);
  return { sel, before, after };
}
