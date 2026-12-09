export default async function driver(session, { evaluate, sleep }) {
  const click = async (sel) => {
    const p = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); if (!r.width) return null; return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    if (!p) return false;
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    return true;
  };
  await click('#tlExport');
  await sleep(700);
  // 体检确认（空轨）→ 照样导出
  const pre = await evaluate(`(() => { const d = document.querySelector('#askDialog'); return d?.open ? { msg: d.querySelector('#askMessage')?.textContent?.slice(0, 60), ok: d.querySelector('#askOk')?.textContent } : null; })()`);
  if (pre) { await click('#askDialog #askOk'); await sleep(700); }
  const dlg = await evaluate(`(() => { const d = document.querySelector('#exportDialog'); return { open: Boolean(d?.open), cancel: d?.querySelector('#exCancel')?.textContent }; })()`);
  await evaluate(`(() => { for (const v of ['16:9', '9:16']) { const c = document.querySelector('.exv[value="' + v + '"]'); if (c) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); } } return true; })()`);
  await sleep(300);
  await click('#exStart');
  let text = null;
  for (let i = 0; i < 90; i += 1) {
    text = await evaluate(`document.querySelector('#tlBatchOut')?.textContent ?? null`);
    if (text && (text.includes('完成') || text.includes('失败') || text.includes('取消'))) break;
    await sleep(1000);
  }
  return { pre, dlg, text };
}
