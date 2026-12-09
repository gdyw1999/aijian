import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(300);
  await evaluate(`(() => { const p = window.__aiJian.state.project; const c = p.tracks.flatMap((t) => t.clips).find((x) => x.kind === 'image'); window.__aiJian.state.selected = { trackId: 't-v1', clipId: c.id }; window.__aiJian.renderAll(); })()`);
  await sleep(600);
  await evaluate(`document.querySelectorAll('.insp-sec').forEach((d) => { d.open = true; })`);
  await sleep(300);
  await evaluate(`document.querySelector('.key-curve')?.scrollIntoView({ block: 'center' })`);
  await sleep(500);
  const cv = await evaluate(`(() => { const c = document.querySelector('.key-curve canvas'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  // 框选前两个点
  const x1 = Math.round(cv.x + cv.w * 0.08), x2 = Math.round(cv.x + cv.w * 0.36);
  const y1 = Math.round(cv.y + cv.h * 0.1), y2 = Math.round(cv.y + cv.h * 0.95);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1, modifiers: 8 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x2, y: y2, button: 'left', modifiers: 8 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1, modifiers: 8 });
  await sleep(400);
  // 拖第一个点，拖到一半截图（不松手）
  const hitPos = await evaluate(`(() => {
    const c = document.querySelector('.key-curve canvas');
    const r = c.getBoundingClientRect();
    const clip = window.__aiJian.state.project.tracks.flatMap((t) => t.clips).find((x) => x.kind === 'image');
    const k = [...clip.keys].sort((a, b) => a.t - b.t)[0];
    const W = 236, H = 116, PAD = 10;
    const x = PAD + (k.t / clip.duration) * (W - PAD * 2);
    const y = H - PAD - k.opacity * (H - PAD * 2);
    return { x: Math.round(r.left + x * (r.width / W)), y: Math.round(r.top + y * (r.height / H)) };
  })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: hitPos.x, y: hitPos.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hitPos.x + 18, y: hitPos.y - 14, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hitPos.x + 30, y: hitPos.y - 22, button: 'left' });
  await sleep(400);
  const s = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-curve-hint.png', Buffer.from(s.data, 'base64'));
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: hitPos.x + 30, y: hitPos.y - 22, button: 'left', clickCount: 1 });
  await sleep(500);

  // Alt+M / Alt+S：选中音频片段后切换轨道静音/独奏
  await evaluate(`(() => { const p = window.__aiJian.state.project; const c = p.tracks.find((t) => t.id === 't-a1').clips[0]; window.__aiJian.state.selected = { trackId: 't-a1', clipId: c.id }; window.__aiJian.renderAll(); })()`);
  await sleep(400);
  const muteBefore = await evaluate(`window.__aiJian.state.project.tracks.find((t) => t.id === 't-a1').muted`);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77, modifiers: 1 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77, modifiers: 1 });
  await sleep(500);
  const muteAfter = await evaluate(`({ muted: window.__aiJian.state.project.tracks.find((t) => t.id === 't-a1').muted, tip: document.querySelector('#tlTip')?.textContent ?? '' })`);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 's', code: 'KeyS', windowsVirtualKeyCode: 83, modifiers: 1 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 's', code: 'KeyS', windowsVirtualKeyCode: 83, modifiers: 1 });
  await sleep(500);
  const soloAfter = await evaluate(`({ solo: window.__aiJian.state.project.tracks.find((t) => t.id === 't-a1').solo, tip: document.querySelector('#tlTip')?.textContent ?? '' })`);
  const titles = await evaluate(`(() => { const m = document.querySelector('.tl-track-mute'); const s = document.querySelector('.tl-track-solo'); return { m: m?.title, s: s?.title }; })()`);
  return { muteBefore, muteAfter, soloAfter, titles };
}
