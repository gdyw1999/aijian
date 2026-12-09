// 导出可取消：开导出 → 等进度走起来 → 点取消 → 状态变已取消、半截文件被删
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break;
    await sleep(150);
  }
  await sleep(800);
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(1200);
  const disabled = await evaluate(`document.querySelector('#exStart')?.disabled`);
  if (disabled) return { error: '体检挡住了导出', check: await evaluate(`document.querySelector('#exCheck')?.innerText`) };
  await evaluate(`document.querySelector('#exStart').click()`);
  await sleep(3500);

  const during = await evaluate(`(() => ({
    text: document.querySelector('#tlExportText')?.textContent ?? '',
    cancelShown: !(document.querySelector('#tlExportCancel')?.hidden ?? true),
    fill: document.querySelector('#tlExportFill')?.style.width ?? '',
  }))()`);
  await evaluate(`document.querySelector('#tlExportCancel')?.click()`);
  let after = null;
  for (let i = 0; i < 40; i += 1) {
    await sleep(600);
    after = await evaluate(`(() => ({
      text: document.querySelector('#tlExportText')?.textContent ?? '',
      cancelShown: !(document.querySelector('#tlExportCancel')?.hidden ?? true),
    }))()`);
    if (/已取消|失败|完成/.test(after.text)) break;
  }
  const history = await evaluate(`(async () => {
    const r = await fetch('/api/export/history');
    const j = await r.json();
    return (j.jobs ?? []).slice(0, 3).map((x) => ({ id: x.id, status: x.status, hasFile: x.hasFile }));
  })()`);
  return { during, after, history };
}
