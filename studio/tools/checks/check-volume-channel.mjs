export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(1200);
  // 选中音频片段
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(500);
  await evaluate(`(() => { window.__aiJian.state.selected = { trackId: 't-a1', clipId: 'aa1' }; window.__aiJian.renderAll(); })()`);
  await sleep(700);
  // 切到音量通道
  const chans = await evaluate(`[...document.querySelectorAll('.key-curve select option')].map((o) => o.textContent)`);
  await evaluate(`(() => { const s = document.querySelector('.key-curve select'); s.value = 'volume'; s.dispatchEvent(new Event('change')); })()`);
  await sleep(700);
  const hint = await evaluate(`(() => {
    const cv = document.querySelector('.key-curve canvas');
    const r = cv.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), label: document.querySelector('.key-curve select')?.value };
  })()`);
  const btn = await evaluate(`[...document.querySelectorAll('.insp-keys-head button')].map((b) => b.textContent)`);
  await evaluate(`document.querySelectorAll('.insp-sec').forEach((d) => { d.open = true; })`);
  await sleep(400);
  await evaluate(`document.querySelector('.key-curve')?.scrollIntoView({ block: 'center' })`);
  await sleep(500);
  const hint2 = await evaluate(`(() => { const cv = document.querySelector('.key-curve canvas'); const r = cv.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
  // 双击曲线上 60% 处加一个音量点
  const px = Math.round(hint2.x + hint2.w * 0.6);
  const py = Math.round(hint2.y + hint2.h * 0.35);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 2 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 2 });
  await sleep(800);
  const keys = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.find((t) => t.id === 't-a1').clips[0]; return { volumeKeys: (c.volumeKeys ?? []).map((k) => ({ t: k.t, v: k.v })), keys: (c.keys ?? []).length }; })()`);
  // z 角标
  const zBadge = await evaluate(`(async () => {
    window.__aiJian.state.project.tracks.find((t) => t.id === 't-a1').clips[0].z = 3;
    window.__aiJian.renderAll();
    await new Promise((r) => setTimeout(r, 300));
    return document.querySelector('.tl-badge.zk')?.textContent ?? null;
  })()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync('E:/dsh/aijian-volume-channel.png', Buffer.from(shot.data, 'base64'));
  return { chans, hint: hint2, btn, keys, zBadge };
}
