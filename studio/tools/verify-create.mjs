// 验收「开始创作」的分支：问模板 or 空白；空白要能直接进剪辑台
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`Boolean(window.__home)`)) break;
    await sleep(100);
  }
  await sleep(600);

  const out = {};
  out.nav = await evaluate(`[...document.querySelectorAll('.hs-nav-btn span')].map(s => s.textContent)`);

  await evaluate(`document.querySelector('#hsCreate').click()`);
  await sleep(500);
  out.dialog = await evaluate(`(() => {
    const d = document.querySelector('#hsCreateDialog');
    return {
      open: Boolean(d?.open),
      choices: [...document.querySelectorAll('#hsCreateDialog .hs-choice b')].map((b) => b.textContent),
    };
  })()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/create-choice.png', Buffer.from(shot.data, 'base64'));

  await evaluate(`document.querySelector('#hsPickBlank').click()`);

  let editor = null;
  for (let i = 0; i < 100; i += 1) {
    await sleep(400);
    try {
      editor = await evaluate(`(() => {
        const view = document.querySelector('#view-timeline');
        if (!view || view.hidden) return null;
        return {
          hash: location.hash,
          tracks: document.querySelectorAll('#tlTracks .tl-track').length,
          name: document.querySelector('#tlName')?.value ?? '',
        };
      })()`);
    } catch { /* 导航中 */ }
    if (editor && editor.tracks > 0) break;
  }
  out.editor = editor;
  const shot2 = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/create-blank.png', Buffer.from(shot2.data, 'base64'));
  return out;
}
