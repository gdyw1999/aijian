export default async function driver(session, { evaluate, sleep }) {
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; })()`);
  const clipState = () => evaluate(`(() => { const t = window.__aiJian.state.project.tracks.find((x) => x.id === 't-a1'); const c = t.clips[0]; return { keys: (c.volumeKeys ?? []).map((k) => ({ t: k.t, v: k.v })), sel: window.__aiJian.state.selected?.clipId ?? null }; })()`);
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 2`)) break; await sleep(150); }
  await sleep(1200);

  await evaluate(`document.querySelector('#tlTracks .tl-track:nth-child(4) .tl-clip')?.scrollIntoView({ block: 'center' })`);
  await sleep(600);
  const clip = await rect('#tlTracks .tl-track:nth-child(4) .tl-clip');
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: clip.cx, y: clip.cy, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clip.cx, y: clip.cy, button: 'left', clickCount: 1 });
  await sleep(800);
  const selected = await evaluate(`window.__aiJian.state.selected?.clipId ?? null`);
  const wave = await rect('#tlTracks .tl-track:nth-child(4) .tl-wave');

  // 双击加一个音量点（波形 60% 处）
  const px = Math.round(wave.x + wave.w * 0.6);
  const py = Math.round(wave.y + wave.h * 0.45);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 2 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 2 });
  await sleep(700);
  const afterAdd = await clipState();

  // 拖这个点往上（增大音量）
  const target = await evaluate(`(() => {
    const t = window.__aiJian.state.project.tracks.find((x) => x.id === 't-a1');
    const c = t.clips[0];
    const k = c.volumeKeys[0];
    const cv = document.querySelector('#tlTracks .tl-track:nth-child(4) .tl-wave');
    const r = cv.getBoundingClientRect();
    return {
      x: Math.round(r.x + (k.t / c.duration) * r.width),
      y: Math.round(r.y + (1 - k.v / 2) * r.height),
    };
  })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: target.x, y: target.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: target.x + 10, y: target.y - 14, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: target.x + 10, y: target.y - 14, button: 'left', clickCount: 1 });
  await sleep(700);
  const afterDrag = await clipState();

  // 右键删点
  const target2 = await evaluate(`(() => {
    const t = window.__aiJian.state.project.tracks.find((x) => x.id === 't-a1');
    const c = t.clips[0];
    const k = c.volumeKeys[0];
    const cv = document.querySelector('#tlTracks .tl-track:nth-child(4) .tl-wave');
    const r = cv.getBoundingClientRect();
    return { x: Math.round(r.x + (k.t / c.duration) * r.width), y: Math.round(r.y + (1 - k.v / 2) * r.height) };
  })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: target2.x, y: target2.y, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: target2.x, y: target2.y, button: 'right', clickCount: 1 });
  await sleep(700);
  const afterDelete = await clipState();

  // 片段菜单里的「试听这一段」
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: clip.cx, y: clip.cy, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clip.cx, y: clip.cy, button: 'right', clickCount: 1 });
  await sleep(500);
  const menuItems = await evaluate(`[...document.querySelectorAll('.tl-menu button')].map((b) => b.textContent)`);
  await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => /试听/.test(x.textContent)); b?.click(); return Boolean(b); })()`);
  await sleep(600);
  const audition = await evaluate(`document.querySelector('#tlTip')?.textContent ?? ''`);

  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  const fs2 = await import('node:fs');
  fs2.writeFileSync('E:/dsh/aijian-audio-envelope.png', Buffer.from(shot.data, 'base64'));
  return { selected, wave, afterAdd, afterDrag, afterDelete, menuItems, audition };
}
