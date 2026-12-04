// 截图用：打开素材库面板，停在「滤镜」分类
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`!!(window.__aiJian?.state?.project)`)) break;
    await sleep(100);
  }
  await evaluate(`document.querySelector('#tlLibraryOpen')?.click()`);
  await sleep(1500);
  await evaluate(`(() => {
    const tab = [...document.querySelectorAll('#libTabs .lib-tab')].find(b => b.textContent.startsWith('滤镜'));
    tab?.click();
  })()`);
  await sleep(1200);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/library-panel.png', Buffer.from(shot.data, 'base64'));
  return { saved: 'docs/library-panel.png' };
}
