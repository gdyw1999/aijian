export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(700);
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(1200);
  if (await evaluate(`document.querySelector('#exStart')?.disabled`)) return { error: '体检挡住', check: await evaluate(`document.querySelector('#exCheck')?.innerText`) };
  await evaluate(`document.querySelector('#exStart').click()`);
  let state = null;
  for (let i = 0; i < 80; i += 1) {
    await sleep(800);
    state = await evaluate(`(() => ({ text: document.querySelector('#tlExportText')?.textContent ?? '', link: !(document.querySelector('#tlExportLink')?.hidden ?? true), href: document.querySelector('#tlExportLink')?.getAttribute('href') ?? '', cancelShown: !(document.querySelector('#tlExportCancel')?.hidden ?? true) }))()`);
    if (/完成|失败/.test(state.text)) break;
  }
  return state;
}
