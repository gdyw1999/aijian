// 截图用：把素材库填几条，再让 CDP 截图
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`!!(window.__aiJian?.state?.project?.tracks?.some(t => t.clips.length))`)) break;
    await sleep(100);
  }
  const info = await evaluate(`(() => {
    const s = window.__aiJian.state;
    const clips = s.project.tracks.flatMap(t => t.clips).filter(c => c.src);
    const uniq = [...new Set(clips.map(c => c.src))];
    uniq.forEach((p, i) => s.media.set(p, { info: { name: p.split(/[\\\\/]/).pop(), kind: 'video', duration: 6, width: 640, height: 360 }, el: null }));
    return { count: uniq.length };
  })()`);
  await evaluate(`window.__aiJian.renderMediaList(); window.__aiJian.renderAll();`);
  await sleep(1200);

  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/media-panel.png', Buffer.from(shot.data, 'base64'));
  return { ...info, saved: 'docs/media-panel.png' };
}

