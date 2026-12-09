// 预览里拖画中画的边 = 裁切：框跟着缩、画面不变形、crop 记进工程
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break;
    await sleep(150);
  }
  await sleep(1200);
  const pixel = (fx, fy) => evaluate(`(() => {
    const c = document.querySelector('#tlCanvas');
    const d = c.getContext('2d').getImageData(Math.round(c.width * ${fx}), Math.round(c.height * ${fy}), 1, 1).data;
    return { r: d[0], g: d[1], b: d[2] };
  })()`);
  const name = (p) => (p.r > 150 && p.g < 100 && p.b < 100 ? 'red' : p.b > 150 && p.r < 100 ? 'blue' : `rgb(${p.r},${p.g},${p.b})`);
  const canvasBox = await evaluate(`(() => { const r = document.querySelector('#tlCanvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);

  // 1) 点框内选中
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(canvasBox.x + canvasBox.w * 0.3), y: Math.round(canvasBox.y + canvasBox.h * 0.3), button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(canvasBox.x + canvasBox.w * 0.3), y: Math.round(canvasBox.y + canvasBox.h * 0.3), button: 'left', clickCount: 1 });
  await sleep(600);
  const selected = await evaluate(`window.__aiJian.state.selected?.clipId ?? null`);
  const before = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0]; return { frame: c.frame, crop: c.frame.crop ?? null }; })()`);
  const beforePix = name(await pixel(0.2, 0.3));

  // 2) 拖左边：从 x=0.1 拖到 x=0.3（+0.2 画布宽）
  const yEdge = Math.round(canvasBox.y + canvasBox.h * 0.3);
  const xStart = Math.round(canvasBox.x + canvasBox.w * 0.1);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xStart, y: yEdge });
  await sleep(200);
  const cursor = await evaluate(`document.querySelector('#tlCanvas').style.cursor`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: xStart, y: yEdge, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xStart + 40, y: yEdge, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(canvasBox.x + canvasBox.w * 0.3), y: yEdge, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(canvasBox.x + canvasBox.w * 0.3), y: yEdge, button: 'left', clickCount: 1 });
  await sleep(800);
  const after = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0]; return { frame: c.frame, crop: c.frame.crop ?? null, sel: window.__aiJian.state.selected?.clipId ?? null }; })()`);
  const afterPix = name(await pixel(0.35, 0.3));

  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-crop-drag.png', Buffer.from(shot.data, 'base64'));
  return { selected, cursor, before, beforePix, after, afterPix };
}
