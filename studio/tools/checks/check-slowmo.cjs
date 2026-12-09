import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  // ④ 素材区按钮高度
  const tabs = await evaluate(`[...document.querySelectorAll('#assetTabs button')].map((b) => Math.round(b.getBoundingClientRect().height))`);
  const libBtn = await evaluate(`(() => { const b = document.querySelector('#tlLibraryOpen'); const r = b.getBoundingClientRect(); return Math.round(r.height); })()`);
  // ② 长按播放键 → 0.5 倍速
  const beforeRate = await evaluate(`(() => { const c = document.querySelector('#tlPlay'); return { slow: c.classList.contains('slow'), playing: c.classList.contains('playing') }; })()`);
  const box = await evaluate(`(() => { const b = document.querySelector('#tlPlay'); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(700);
  const during = await evaluate(`({ slow: document.querySelector('#tlPlay').classList.contains('slow'), playing: document.querySelector('#tlPlay').classList.contains('playing'), tip: document.querySelector('#tlTip')?.textContent ?? '' })`);
  // 量一下 0.5× 实际速度：等 1 秒看走时
  const t0 = await evaluate(`window.__aiJian.state.time`);
  await sleep(1000);
  const t1 = await evaluate(`window.__aiJian.state.time`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(500);
  const after = await evaluate(`({ slow: document.querySelector('#tlPlay').classList.contains('slow'), playing: document.querySelector('#tlPlay').classList.contains('playing'), tip: document.querySelector('#tlTip')?.textContent ?? '' })`);
  await evaluate(`document.querySelector('#tlPlay').click()`);
  await sleep(300);
  return { tabs, libBtn, beforeRate, during, dt: Math.round((t1 - t0) * 100) / 100, after };
}
