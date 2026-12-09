import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  await sleep(2000);
  const home = await evaluate(`(() => {
    const nav = [...document.querySelectorAll('.hs-nav-btn')].map((b) => { const r = b.getBoundingClientRect(); return { text: b.innerText.trim(), h: Math.round(r.height), w: Math.round(r.width) }; });
    const alt = document.querySelector('.hs-alt-card');
    const ar = alt?.getBoundingClientRect();
    return { nav, alt: ar ? { h: Math.round(ar.height), w: Math.round(ar.width) } : null };
  })()`);
  const s1 = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-home-nav.png', Buffer.from(s1.data, 'base64'));
  return home;
}
