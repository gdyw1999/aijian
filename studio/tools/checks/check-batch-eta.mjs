// 多版本：进度/剩余时间/暂停排队；单版：帧数进度
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break;
    await sleep(150);
  }
  await sleep(800);
  const read = () => evaluate(`(() => ({
    text: document.querySelector('#tlExportText')?.textContent ?? '',
    pause: document.querySelector('#tlExportPause')?.textContent ?? '',
    pauseHidden: document.querySelector('#tlExportPause')?.hidden ?? true,
    fill: document.querySelector('#tlExportFill')?.style.width ?? '',
    rows: [...document.querySelectorAll('#tlBatchOut .row')].map((r) => r.innerText.replace(/\\s+/g, ' ').trim()),
  }))()`);

  // 1) 单版导出：帧数
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(1200);
  await evaluate(`document.querySelector('#exStart').click()`);
  await sleep(3000);
  const single = await read();
  await evaluate(`document.querySelector('#tlExportCancel')?.click()`);
  for (let i = 0; i < 20; i += 1) { await sleep(500); const s = await read(); if (/已取消|完成|失败/.test(s.text)) break; }

  // 2) 多版本：剩余时间 + 暂停/继续
  await evaluate(`(() => { const b = document.querySelector('.exv[value="9:16"]'); if (b && !b.checked) b.click(); document.querySelector('#tlExport').click(); })()`);
  await sleep(1200);
  await evaluate(`document.querySelector('#exStart').click()`);
  await sleep(9000);
  const running = await read();
  await evaluate(`document.querySelector('#tlExportPause')?.click()`);
  await sleep(1500);
  const pausedState = await read();
  await sleep(2500);
  const pausedText = await read();
  await evaluate(`document.querySelector('#tlExportPause')?.click()`);
  await sleep(2000);
  const resumed = await read();
  await evaluate(`document.querySelector('#tlExportCancel')?.click()`);
  let done = null;
  for (let i = 0; i < 30; i += 1) { await sleep(700); done = await read(); if (/取消|失败|完成/.test(done.text)) break; }
  return { single, running, pausedState, pausedText, resumed, done };
}
