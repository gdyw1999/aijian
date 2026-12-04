// 验收「参考片剪同款」入口：首页卡片 → 参考片页 → 切进时间线 → 进剪辑台
import { writeFileSync } from 'node:fs';

const SAMPLE = process.env.AIJIAN_SAMPLE || 'C:\\Users\\QL0423\\AppData\\Local\\Temp\\aijian-export-test.mp4';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`Boolean(window.__home)`)) break;
    await sleep(100);
  }
  await sleep(600);

  const out = {};
  out.entry = await evaluate(`(() => {
    const el = document.querySelector('#hsReference');
    return { exists: Boolean(el), text: el?.textContent?.replace(/\\s+/g, ' ').trim() };
  })()`);

  await evaluate(`document.querySelector('#hsReference').click()`);
  await sleep(900);
  out.referenceView = await evaluate(`(() => ({
    visible: !document.querySelector('#view-reference').hidden,
    homeHidden: document.querySelector('#homeShell').hidden,
    onHome: document.body.classList.contains('on-home'),
    timelineBtn: document.querySelector('#refTimeline')?.textContent,
  }))()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/reference.png', Buffer.from(shot.data, 'base64'));

  await evaluate(`(() => {
    const el = document.querySelector('#refPath');
    el.value = ${JSON.stringify(SAMPLE)};
    el.dispatchEvent(new Event('input'));
  })()`);
  await evaluate(`document.querySelector('#refTimeline').click()`);

  // 会 reload 进剪辑台，等轨道出来
  let editor = null;
  for (let i = 0; i < 120; i += 1) {
    await sleep(400);
    try {
      editor = await evaluate(`(() => {
        const view = document.querySelector('#view-timeline');
        if (!view || view.hidden) return null;
        return {
          hash: location.hash,
          tracks: document.querySelectorAll('#tlTracks .tl-track').length,
          clips: document.querySelectorAll('.tl-clip').length,
          name: document.querySelector('#tlName')?.value ?? '',
        };
      })()`);
    } catch { /* 正在导航 */ }
    if (editor && editor.tracks > 0) break;
  }
  out.editor = editor;
  const shot2 = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/reference-timeline.png', Buffer.from(shot2.data, 'base64'));
  return out;
}
