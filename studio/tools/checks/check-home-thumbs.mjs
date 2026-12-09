import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  await sleep(2000);
  const thumbs = await evaluate(`(() => {
    const cards = [...document.querySelectorAll('#hsRecent .hs-project')];
    return { count: cards.length, imgs: cards.map((c) => { const im = c.querySelector('img.hs-project-thumb'); return { loaded: Boolean(im && im.naturalWidth > 0), h: im ? Math.round(im.getBoundingClientRect().height) : null }; }) };
  })()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-home-thumbs.png', Buffer.from(shot.data, 'base64'));
  return { thumbs };
}
