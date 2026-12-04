// 剪辑界面截图与布局检查
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 150; i += 1) {
    if (await evaluate(`Boolean(window.__aiJian?.state?.project?.tracks?.length)`)) break;
    await sleep(100);
  }
  await sleep(900);
  const out = await evaluate(`(() => {
    const view = document.querySelector('#view-timeline');
    const tl = document.querySelector('.tl-timeline');
    const chat = document.querySelector('#tlChatHost .chat');
    const insp = document.querySelector('#tlInspHost .tl-inspector');
    const r = (el) => el ? el.getBoundingClientRect() : null;
    return {
      viewVisible: !view.hidden,
      homeHidden: document.querySelector('#homeShell')?.hidden,
      tabsDisplay: document.querySelector('.tabs') ? getComputedStyle(document.querySelector('.tabs')).display : 'removed',
      tlParent: tl?.parentElement?.id || tl?.parentElement?.className,
      chatMoved: Boolean(chat),
      inspMoved: Boolean(insp),
      grid: getComputedStyle(view).gridTemplateColumns,
      widths: { side: Math.round(r(document.querySelector('.tl-side'))?.width || 0), main: Math.round(r(document.querySelector('.tl-main'))?.width || 0), assist: Math.round(r(document.querySelector('#tlAssist'))?.width || 0), timeline: Math.round(r(tl)?.width || 0) },
      timelineBottom: Math.round(r(tl)?.bottom || 0),
      viewportH: window.innerHeight,
    };
  })()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/editor.png', Buffer.from(shot.data, 'base64'));
  return out;
}
