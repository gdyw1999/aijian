export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(1200);
  const dom = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('#tlProjects .tl-project')];
    return rows.map((r) => ({ html: r.innerHTML.slice(0, 260) }));
  })()`);
  const fetched = await evaluate(`(async () => {
    const r = await fetch('/api/projects/thumb?id=p-aijian-promo');
    const b = await r.blob();
    return { status: r.status, type: r.headers.get('content-type'), size: b.size };
  })()`);
  const imgTest = await evaluate(`(async () => {
    const im = new Image();
    im.src = '/api/projects/thumb?id=p-aijian-promo';
    await new Promise((res) => { im.onload = res; im.onerror = res; });
    return { w: im.naturalWidth, h: im.naturalHeight };
  })()`);
  return { dom, fetched, imgTest };
}
