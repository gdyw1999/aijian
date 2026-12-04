// 首页截图 + 基本检查
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`Boolean(window.__home)`)) break;
    await sleep(100);
  }
  await sleep(600);
  const out = {};
  out.home = await evaluate(`(() => ({
    onHome: document.body.classList.contains('on-home'),
    shell: !document.querySelector('#homeShell').hidden,
    rail: document.querySelectorAll('.hs-nav-btn').length,
    create: Boolean(document.querySelector('#hsCreate')),
    recent: document.querySelectorAll('.hs-project').length,
    topbar: getComputedStyle(document.querySelector('.topbar')).display,
  }))()`);
  let shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/home.png', Buffer.from(shot.data, 'base64'));

  await evaluate(`document.querySelector('.hs-nav-btn[data-page="settings"]').click()`);
  await sleep(800);
  out.settings = await evaluate(`(() => ({
    page: !document.querySelector('#hsSettings').hidden,
    folds: document.querySelectorAll('#hsSettings details').length,
    providers: document.querySelectorAll('#hsProviders .hs-provider').length,
    hasMep: document.querySelector('#hsMep').textContent.includes('ai剪'),
  }))()`);
  shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/home-settings.png', Buffer.from(shot.data, 'base64'));

  await evaluate(`document.querySelector('.hs-nav-btn[data-page="market"]').click()`);
  await sleep(400);
  out.market = await evaluate(`(() => ({
    page: !document.querySelector('#hsMarket').hidden,
    url: document.querySelector('#hsMotiongitUrl').textContent.trim(),
  }))()`);

  await evaluate(`document.querySelector('.hs-nav-btn[data-page="donate"]').click()`);
  await sleep(400);
  out.donate = await evaluate(`(() => ({
    page: !document.querySelector('#hsDonate').hidden,
    qr: document.querySelector('.hs-qr')?.getAttribute('src'),
    note: document.querySelector('.hs-donate-note')?.textContent.includes('完全免费'),
  }))()`);
  shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/home-donate.png', Buffer.from(shot.data, 'base64'));
  return out;
}
