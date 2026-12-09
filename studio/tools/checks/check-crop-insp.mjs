export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break; await sleep(150); }
  await sleep(800);
  await evaluate(`(() => { window.__aiJian.state.selected = { trackId: 't-v1', clipId: 'halves' }; window.__aiJian.renderAll(); })()`);
  await sleep(700);
  const text = await evaluate(`document.querySelector('#tlInspBody')?.innerText ?? ''`);
  return { text: text.slice(0, 700) };
}
