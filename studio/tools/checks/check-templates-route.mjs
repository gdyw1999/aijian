export default async function driver(session, { evaluate, sleep }) {
  await sleep(1600);
  return await evaluate(`(() => {
    const v = document.querySelector('#view-templates');
    const r = v?.getBoundingClientRect();
    return { hash: location.hash, hidden: v?.hidden, rect: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null, cards: v?.querySelectorAll('.tpl-grid > *').length, topbar: Boolean(document.querySelector('.topbar')) };
  })()`);
}
