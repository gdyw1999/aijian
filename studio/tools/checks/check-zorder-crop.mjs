// 画中画层级（谁压谁）+ 裁切：直接采画布像素来验
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break;
    await sleep(150);
  }
  await sleep(900);
  await evaluate(`window.__aiJian?.setTime?.(2)`);
  await sleep(600);

  const pixel = (fx, fy) => evaluate(`(() => {
    const c = document.querySelector('#tlCanvas');
    const g = c.getContext('2d');
    const d = g.getImageData(Math.round(c.width * ${fx}), Math.round(c.height * ${fy}), 1, 1).data;
    return { r: d[0], g: d[1], b: d[2] };
  })()`);
  const name = (p) => (p.r > 150 && p.g < 100 && p.b < 100 ? 'red' : p.b > 150 && p.r < 100 ? 'blue' : `rgb(${p.r},${p.g},${p.b})`);

  // 1) 默认：blue z=1 压在 red 上面
  const topBefore = name(await pixel(0.35, 0.3));

  // 2) 时间线上右键 red（在「视频 1」那一行，另一条轨上的 blue 不挡它）→ 置顶
  const redClip = await evaluate(`(() => {
    const c = document.querySelector('#tlTracks .tl-clip[data-clip-id="red"]');
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + 20), y: Math.round(r.y + r.height / 2) };
  })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: redClip.x, y: redClip.y, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: redClip.x, y: redClip.y, button: 'right', clickCount: 1 });
  await sleep(500);
  const menu = await evaluate(`[...document.querySelectorAll('.tl-menu button')].map((b) => b.textContent)`);
  await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.trim() === '置顶'); b?.click(); return Boolean(b); })()`);
  await sleep(800);
  const topAfter = name(await pixel(0.35, 0.3));
  const zAfter = await evaluate(`window.__aiJian.state.project.tracks.flatMap((t) => t.clips).map((c) => ({ id: c.id, z: c.z ?? 0 }))`);

  // 3) 裁切：6 秒后 halves 才出现，框内偏左 25% 采样；不裁是红，裁掉左半只剩蓝
  await evaluate(`window.__aiJian.setTime(7)`);
  await sleep(600);
  const sample = [0.55 + 0.3 * 0.25, 0.7];
  const cropBefore = name(await pixel(sample[0], sample[1]));
  await evaluate(`(() => {
    const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips).find((x) => x.id === 'halves');
    c.frame = { ...c.frame, crop: { x: 0.5, y: 0, w: 0.5, h: 1 } };
    window.__aiJian.renderAll();
  })()`);
  await sleep(800);
  const cropAfter = name(await pixel(sample[0], sample[1]));

  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-zorder-crop.png', Buffer.from(shot.data, 'base64'));
  return { topBefore, menu: menu.filter((m) => /层|顶|底/.test(m)), topAfter, zAfter, cropBefore, cropAfter };
}
