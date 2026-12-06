// 画中画直拖：框内拖动改位置、拖右下角改大小
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  const cvRect = async () => evaluate(`(() => { const r = document.querySelector('#tlCanvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const frame = () => evaluate(`(() => { const t = window.__aiJian.state.project.tracks.find((x) => x.id === 't-v2'); const c = t.clips[0]; return { ...c.frame, sel: window.__aiJian.state.selected?.clipId ?? null }; })()`);

  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 2`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`window.__aiJian?.setTime?.(2)`);
  await sleep(300);

  const r = await cvRect();
  const toClient = (nx, ny) => ({ x: Math.round(r.x + nx * r.w), y: Math.round(r.y + ny * r.h) });
  const before = await frame();

  // 1) 点画中画中心选中
  const center = toClient(before.x + before.width / 2, before.y + before.height / 2);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: center.x, y: center.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: center.x, y: center.y, button: 'left', clickCount: 1 });
  await sleep(400);
  const selected = await evaluate(`window.__aiJian.state.selected?.clipId ?? null`);

  // 2) 框内往左上拖 80px
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: center.x, y: center.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: center.x - 80, y: center.y - 30, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: center.x - 80, y: center.y - 30, button: 'left', clickCount: 1 });
  await sleep(500);
  const afterMove = await frame();

  // 3) 拖右下角放大
  const br = toClient(afterMove.x + afterMove.width, afterMove.y + afterMove.height);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: br.x, y: br.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: br.x + 70, y: br.y + 40, button: 'left' });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: br.x + 70, y: br.y + 40, button: 'left', clickCount: 1 });
  await sleep(600);
  const afterResize = await frame();

  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-pip-drag.png', Buffer.from(shot.data, 'base64'));
  return { before, selected, afterMove, afterResize, undoDepth: await evaluate(`window.__aiJian.state.undo.length`) };
}
