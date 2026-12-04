// 诊断首页布局与设置加载
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`Boolean(window.__home)`)) break;
    await sleep(100);
  }
  await sleep(400);
  const out = {};
  out.layout = await evaluate(`(() => {
    const main = document.querySelector('.hs-main');
    const page = document.querySelector('#hsHome');
    const create = document.querySelector('#hsCreate');
    const box = (el) => el ? { w: Math.round(el.getBoundingClientRect().width), disp: getComputedStyle(el).display, flex: getComputedStyle(el).flex, ws: getComputedStyle(el).width } : null;
    return { main: box(main), page: box(page), create: box(create) };
  })()`);
  await evaluate(`window.__home.page('settings')`);
  await sleep(1200);
  out.settings = await evaluate(`(() => ({
    mep: (document.querySelector('#hsMep')?.textContent || '').slice(0, 40),
    providers: document.querySelector('#hsProviders')?.innerHTML?.slice(0, 80),
    foldW: Math.round(document.querySelector('.hs-fold')?.getBoundingClientRect().width || 0),
  }))()`);
  // 直接试一次 state
  out.state = await evaluate(`fetch('/api/state').then(r => r.json()).then(j => ({ n: j.providers.length })).catch(e => ({ err: String(e) }))`);
  return out;
}
