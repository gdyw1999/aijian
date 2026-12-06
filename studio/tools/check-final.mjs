// 最终检查：用户自己的工程里，轨道高度/刻度/胶片带/菜单把手都在，且默认外观没变
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break;
    await sleep(150);
  }
  await sleep(1500);

  const info = await evaluate(`(() => {
    const clip = document.querySelector('#tlTracks .tl-clip.video');
    const row = document.querySelector('#tlTracks .tl-track');
    const lane = document.querySelector('.tl-lane');
    const tick = document.querySelector('#tlRuler .tl-tick');
    return {
      clips: document.querySelectorAll('.tl-clip').length,
      strips: document.querySelectorAll('.tl-clip-thumbs').length,
      rowH: Math.round(row.getBoundingClientRect().height),
      clipH: clip ? Math.round(clip.getBoundingClientRect().height) : null,
      zeroDelta: tick && lane ? Math.round((tick.getBoundingClientRect().left - lane.getBoundingClientRect().left) * 10) / 10 : null,
      menus: document.querySelectorAll('.tl-menu').length,
      grips: document.querySelectorAll('.tl-track-grip').length,
      locked: document.querySelectorAll('.tl-track.locked').length,
    };
  })()`);

  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-final-check.png', Buffer.from(shot.data, 'base64'));
  return info;
}
