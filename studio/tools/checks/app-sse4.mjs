export default async function driver(session, { evaluate, sleep }) {
  const step1 = await evaluate(`(() => { const b = document.querySelector('#tlExport'); if (!b) return 'no btn'; b.click(); return { text: b.textContent, hidden: b.hidden }; })()`);
  await sleep(1200);
  const s2 = await evaluate(`({ exportOpen: Boolean(document.querySelector('#exportDialog')?.open), askOpen: Boolean(document.querySelector('#askDialog')?.open) })`);
  if (s2.askOpen) {
    await evaluate(`document.querySelector('#askDialog #askOk')?.click(); true`);
    await sleep(900);
  }
  const s3 = await evaluate(`({ exportOpen: Boolean(document.querySelector('#exportDialog')?.open) })`);
  if (!s3.exportOpen) return { step1, s2, s3, note: 'dialog never opened' };
  await evaluate(`(() => { for (const v of ['16:9', '9:16']) { const c = document.querySelector('.exv[value="' + v + '"]'); if (c) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); } } return true; })()`);
  await sleep(400);
  await evaluate(`document.querySelector('#exStart')?.click(); true`);
  let text = null;
  for (let i = 0; i < 100; i += 1) {
    text = await evaluate(`document.querySelector('#tlBatchOut')?.textContent ?? null`);
    if (text && (text.includes('完成') || text.includes('失败') || text.includes('取消'))) break;
    await sleep(1000);
  }
  const reveal = await evaluate(`({ hidden: document.querySelector('#tlBatchReveal')?.hidden ?? null, label: document.querySelector('#tlBatchReveal')?.textContent ?? null })`);
  return { step1, s2, s3, text, reveal };
}
