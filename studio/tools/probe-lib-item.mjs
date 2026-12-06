export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 80; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await evaluate(`document.querySelector('#tlLibraryOpen')?.click()`);
  await sleep(2000);
  return await evaluate(`(() => { const it = (window.__aiJian?.state?.library?.items ?? [])[0]; return it ? { keys: Object.keys(it), path: it.path, cat: it.cat, name: it.name, hasFile: undefined } : null; })()`);
}
