export default async function driver(session, { evaluate, sleep }) {
  const errors = [];
  session.on?.('Runtime.exceptionThrown', (p) => errors.push(p.description ?? 'err'));
  await session.send('Page.navigate', { url: `http://127.0.0.1:7717/?bench=1&t=${Date.now()}#timeline/p-sse` });
  for (let i = 0; i < 60; i += 1) { await sleep(300); if (await evaluate(`Boolean(window.__aiJian)`).catch(() => false)) break; }
  await sleep(1800);
  const click = async (sel) => {
    const p = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); if (!r.width) return null; return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    if (!p) return false;
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    return true;
  };
  await click('#tlExport');
  await sleep(800);
  const dlg = await evaluate(`(() => { const d = document.querySelector('#exportDialog'); return { open: Boolean(d?.open) }; })()`);
  // 勾两个比例
  await evaluate(`(() => { for (const v of ['16:9', '9:16']) { const c = document.querySelector('.exv[value="' + v + '"]'); if (c) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); } } return true; })()`);
  await sleep(300);
  await click('#exStart');
  await sleep(1500);
  let text = null;
  for (let i = 0; i < 90; i += 1) {
    text = await evaluate(`document.querySelector('#tlBatchOut')?.textContent ?? null`);
    if (text && (text.includes('完成') || text.includes('失败') || text.includes('取消'))) break;
    await sleep(1000);
  }
  const final = await evaluate(`({ text: document.querySelector('#tlBatchOut')?.textContent ?? null, reveal: document.querySelector('#tlBatchReveal')?.hidden ?? null })`);
  return { dlg, text, final, errors };
}
