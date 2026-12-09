import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  await sleep(600);
  const blank = await evaluate(`(() => {
    const lanes = [...document.querySelectorAll('.tl-lane')];
    for (const lane of lanes) {
      const r = lane.getBoundingClientRect();
      if (r.height < 8) continue;
      const y = Math.round(Math.min(innerHeight - 20, Math.max(10, r.top + r.height / 2)));
      for (let x = Math.round(Math.max(30, r.left + 20)); x < Math.min(innerWidth - 40, r.right); x += 40) {
        const el = document.elementFromPoint(x, y);
        if (el && el.classList?.contains('tl-lane')) return { x, y };
      }
    }
    return null;
  })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: blank.x, y: blank.y, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: blank.x, y: blank.y, button: 'right', clickCount: 1 });
  await sleep(400);
  const box = await evaluate(`(() => { const m = document.querySelector('.tl-menu'); const r = m.getBoundingClientRect(); return { x: Math.round(r.x) - 30, y: Math.round(r.y) - 30, w: Math.round(r.width) + 90, h: Math.round(r.height) + 60 }; })()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png', clip: { x: box.x, y: box.y, width: box.w, height: box.h, scale: 2 } });
  writeFileSync('E:/dsh/aijian-tl-menu.png', Buffer.from(shot.data, 'base64'));
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 30, y: 200, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 30, y: 200, button: 'left', clickCount: 1 });
  await sleep(200);
  return { box, closed: await evaluate(`document.querySelectorAll('.tl-menu').length`), tracks: await evaluate(`window.__aiJian.state.project.tracks.length`) };
}
