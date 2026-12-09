import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  const shots = {};
  const grab = async (name) => { const s = await session.send('Page.captureScreenshot', { format: 'png' }); writeFileSync('E:/dsh/' + name, Buffer.from(s.data, 'base64')); };

  // 1) 导出对话框（含出完自动打开文件夹 + 多版本）
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(1500);
  await grab('aijian-export-autoopen.png');
  await evaluate(`document.querySelector('#exportDialog').close()`);
  await sleep(300);

  // 2) 素材库最近使用
  await evaluate(`(() => { const panel = document.querySelector('#libPanel'); if (panel?.hidden) document.querySelector('#tlLibraryOpen')?.click(); })()`);
  for (let i = 0; i < 40; i += 1) { await sleep(300); if (await evaluate(`document.querySelectorAll('#libList .lib-card').length > 0`)) break; }
  await evaluate(`(() => {
    const cards = [...document.querySelectorAll('#libList .lib-card')];
    const m = cards.find((c) => c.className.includes('lib-music'));
    [...(m?.querySelectorAll('button') ?? [])].find((b) => /加入时间线/.test(b.textContent))?.click();
  })()`);
  await sleep(1200);
  await evaluate(`(() => { const b = [...document.querySelectorAll('#libTabs button')].find((x) => /最近/.test(x.textContent)); b?.click(); })()`);
  await sleep(600);
  await grab('aijian-lib-recent.png');
  await evaluate(`document.querySelector('#libClose')?.click()`);

  // 3) 曲线框选（选中两个点）
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(300);
  await evaluate(`(() => { const p = window.__aiJian.state.project; const c = p.tracks.flatMap((t) => t.clips)[0]; window.__aiJian.state.selected = { trackId: 't-v1', clipId: c.id }; window.__aiJian.renderAll(); })()`);
  await sleep(500);
  await evaluate(`document.querySelectorAll('.insp-sec').forEach((d) => { d.open = true; })`);
  await sleep(300);
  await evaluate(`document.querySelector('.key-curve')?.scrollIntoView({ block: 'center' })`);
  await sleep(500);
  const cv = await evaluate(`(() => { const c = document.querySelector('.key-curve canvas'); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const x1 = Math.round(cv.x + cv.w * 0.08), x2 = Math.round(cv.x + cv.w * 0.42);
  const y1 = Math.round(cv.y + cv.h * 0.1), y2 = Math.round(cv.y + cv.h * 0.9);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1, modifiers: 8 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x2, y: y2, button: 'left', modifiers: 8 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1, modifiers: 8 });
  await sleep(600);
  await grab('aijian-curve-box.png');
  const btn = await evaluate(`[...document.querySelectorAll('.key-curve-head button')].map((b) => b.textContent)`);
  return { btn };
}
