export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(700);
  const read = () => evaluate(`(() => { const d = document.querySelector('#askDialog'); return d?.open ? { title: d.querySelector('#askTitle').textContent, fields: [...d.querySelectorAll('.ask-field > span')].map((s) => s.textContent), values: [...d.querySelectorAll('.ask-field input, .ask-field select')].map((x) => x.value) } : null; })()`);
  const out = {};
  for (const [name, sel] of [['配乐', '#tlMusic'], ['一键成片', '#tlAuto'], ['相册', '#tlAlbum']]) {
    await evaluate(`document.querySelector('${sel}')?.click()`);
    await sleep(500);
    out[name] = await read();
    await evaluate(`document.querySelector('#askCancel')?.click()`);
    await sleep(300);
  }
  out.presetBtn = await evaluate(`Boolean(document.querySelector('#tlPreset'))`);
  return out;
}
