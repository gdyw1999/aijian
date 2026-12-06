export default async function driver(session, { evaluate, sleep }) {
  const snap = `(() => {
    const v = document.querySelector('#view-templates');
    const c = document.querySelector('#view-chat');
    const t = document.querySelector('#view-timeline');
    const shell = document.querySelector('#homeShell');
    return {
      hash: location.hash,
      tpl: { hidden: v?.hidden ?? null, parent: v?.parentElement?.id || v?.parentElement?.tagName, style: v?.getAttribute('style') },
      chat: { hidden: c?.hidden ?? null, parent: c?.parentElement?.id || c?.parentElement?.tagName },
      tlHidden: t?.hidden ?? null,
      shellHidden: shell?.hidden ?? null,
      onHome: document.body.classList.contains('on-home'),
    };
  })()`;
  const out = [];
  out.push({ at: 'init', s: await evaluate(snap) });
  await sleep(1000);
  out.push({ at: '1s', s: await evaluate(snap) });
  await sleep(1500);
  out.push({ at: '2.5s', s: await evaluate(snap) });
  return out;
}
