import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; })()`);
  const dbl = async (x, y) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 2 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 2 });
    await sleep(450);
  };
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break; await sleep(150); }
  await sleep(700);
  const clip = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: clip.cx, y: clip.cy, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clip.cx, y: clip.cy, button: 'left', clickCount: 1 });
  await sleep(400);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(400);
  await evaluate(`document.querySelector('.key-canvas')?.scrollIntoView({ block: 'center' })`);
  await sleep(400);

  // 三次加点，每次重新量画布位置（每次加点都会重绘属性面板）
  const spots = [[0.18, 0.72], [0.5, 0.3], [0.82, 0.55]];
  for (const [fx, fy] of spots) {
    const cv = await rect('.key-canvas');
    if (!cv) return { error: '没有曲线画布' };
    await dbl(cv.x + cv.w * fx, cv.y + cv.h * fy);
  }
  const afterAdd = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.find((t) => t.id === 't-v3').clips[0]; return { keys: c.keys.length, values: [...c.keys].sort((a, b) => a.t - b.t).map((k) => ({ t: k.t, op: Math.round((k.opacity ?? 1) * 100) / 100 })) }; })()`);
  await evaluate(`document.querySelector('.key-canvas')?.scrollIntoView({ block: 'center' })`);
  await sleep(300);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-keycurve.png', Buffer.from(shot.data, 'base64'));
  return { afterAdd, undoDepth: await evaluate(`window.__aiJian.state.undo.length`) };
}
