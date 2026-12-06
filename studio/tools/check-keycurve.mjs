import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; })()`);
  const dbl = async (x, y) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 2 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 2 });
    await sleep(350);
  };
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break; await sleep(150); }
  await sleep(700);

  // 选一个视频片段，切到属性页
  const clip = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: clip.cx, y: clip.cy, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clip.cx, y: clip.cy, button: 'left', clickCount: 1 });
  await sleep(400);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(500);

  await evaluate(`document.querySelector('.key-canvas')?.scrollIntoView({ block: 'center' })`);
  await sleep(500);
  const cv = await rect('.key-canvas');
  if (!cv) return { error: '没有曲线画布' };

  // 在画布上点三个位置加点
  await dbl(cv.x + cv.w * 0.2, cv.y + cv.h * 0.7);
  await dbl(cv.x + cv.w * 0.5, cv.y + cv.h * 0.35);
  await dbl(cv.x + cv.w * 0.8, cv.y + cv.h * 0.6);
  const afterAdd = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.find((t) => t.id === 't-v3').clips[0]; return { keys: c.keys?.length ?? 0, values: (c.keys ?? []).map((k) => ({ t: k.t, op: k.opacity })) }; })()`);

  const shot1 = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-keycurve.png', Buffer.from(shot1.data, 'base64'));

  // 拖第一个点往上（改数值）
  const first = await evaluate(`(() => {
    const c = window.__aiJian.state.project.tracks.find((t) => t.id === 't-v3').clips[0];
    const k = [...c.keys].sort((a, b) => a.t - b.t)[0];
    const cv = document.querySelector('.key-canvas').getBoundingClientRect();
    const W = 236, H = 116, PAD = 10;
    const dur = Math.max(0.1, c.duration);
    const x = cv.x + (PAD + (k.t / dur) * (W - PAD * 2)) / W * cv.width;
    const y = cv.y + (H - PAD - Math.min(1, Math.max(0, k.opacity ?? 1)) * (H - PAD * 2)) / H * cv.height;
    return { x: Math.round(x), y: Math.round(y), t: k.t, op: k.opacity };
  })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: first.x, y: first.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: first.x, y: first.y - 20, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: first.x, y: first.y - 20, button: 'left', clickCount: 1 });
  await sleep(500);
  const afterDrag = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.find((t) => t.id === 't-v3').clips[0]; return { keys: c.keys.length, values: [...c.keys].sort((a, b) => a.t - b.t).map((k) => ({ t: k.t, op: k.opacity })) }; })()`);

  // 右键删一个点
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: first.x, y: first.y - 20, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: first.x, y: first.y - 20, button: 'right', clickCount: 1 });
  await sleep(500);
  const afterDelete = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.find((t) => t.id === 't-v3').clips[0]; return { keys: c.keys.length }; })()`);

  return { afterAdd, afterDrag, afterDelete, undoDepth: await evaluate(`window.__aiJian.state.undo.length`) };
}
