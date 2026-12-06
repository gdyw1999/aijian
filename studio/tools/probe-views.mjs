// 模板视图 / 剪辑台「模板」页签：借还面板之后两边都得能看
export default async function driver(session, { evaluate, sleep }) {
  await sleep(900);
  const onTemplates = /#templates/.test(await evaluate(`location.hash`));

  if (onTemplates) {
    return await evaluate(`(() => {
      const v = document.querySelector('#view-templates');
      const r = v?.getBoundingClientRect();
      return {
        view: 'templates',
        parent: v?.parentElement?.tagName,
        hidden: v?.hidden ?? null,
        rect: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null,
        cards: v?.querySelectorAll('.tpl-grid > *').length ?? 0,
        text: (v?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 80),
      };
    })()`);
  }

  // 剪辑台：点右栏「模板」页签
  return await evaluate(`(async () => {
    const tab = [...document.querySelectorAll('.tl-assist-tabs button')].find((b) => b.dataset.assist === 'tpl');
    if (!tab) return { view: 'timeline', error: '没有模板页签' };
    tab.click();
    await new Promise((r) => setTimeout(r, 400));
    const tpl = document.querySelector('#view-templates');
    const r = tpl?.getBoundingClientRect();
    return {
      view: 'timeline',
      hostHasTpl: Boolean(document.querySelector('#tlTplHost #view-templates')),
      hidden: tpl?.hidden ?? null,
      rect: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null,
      cards: tpl?.querySelectorAll('.tpl-grid > *').length ?? 0,
    };
  })()`);
}
