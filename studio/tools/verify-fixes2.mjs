// 验收：工程删除 / 编辑工具能收能展 / 工具条可横向滚 / 撤销常驻
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`Boolean(window.__home)`)) break;
    await sleep(100);
  }
  await sleep(600);

  const out = {};
  const before = await evaluate(`document.querySelectorAll('.hs-project').length`);

  // 建一个空白工程
  await evaluate(`document.querySelector('#hsCreate').click()`);
  await sleep(300);
  await evaluate(`document.querySelector('#hsPickBlank').click()`);
  let editor = null;
  for (let i = 0; i < 100; i += 1) {
    await sleep(400);
    try {
      editor = await evaluate(`(() => {
        const v = document.querySelector('#view-timeline');
        if (!v || v.hidden) return null;
        return { hash: location.hash, tracks: document.querySelectorAll('#tlTracks .tl-track').length };
      })()`);
    } catch { /* 导航中 */ }
    if (editor && editor.tracks > 0) break;
  }
  out.editor = editor;
  const newId = (editor?.hash ?? '').replace('#timeline/', '');

  // 撤销常驻 + 编辑工具能收能展 + 工具条可滚
  out.undoVisible = await evaluate(`(() => {
    const b = document.querySelector('#tlUndo');
    return b ? getComputedStyle(b).display !== 'none' : false;
  })()`);
  out.toggle = await evaluate(`(() => {
    const more = document.querySelector('#tlMore');
    more.click();
    const on = document.body.classList.contains('tools-on');
    const bar = document.querySelector('.tl-transport');
    const scrollable = bar.scrollWidth > bar.clientWidth + 2;
    const undoStill = getComputedStyle(document.querySelector('#tlUndo')).display !== 'none';
    more.click();
    const off = !document.body.classList.contains('tools-on');
    return { on, off, scrollable, undoStill, sw: bar.scrollWidth, cw: bar.clientWidth };
  })()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/toolbar.png', Buffer.from(shot.data, 'base64'));

  // 回首页删掉刚建的工程（把 confirm 换成直接同意）
  await evaluate(`location.hash = '#home'; location.reload();`);
  await sleep(2500);
  for (let i = 0; i < 60; i += 1) {
    if (await evaluate(`Boolean(window.__home)`)) break;
    await sleep(200);
  }
  await sleep(600);
  await evaluate(`window.confirm = () => true`);
  out.del = await evaluate(`(async () => {
    const cards = [...document.querySelectorAll('.hs-project')];
    const card = cards.find((c) => (c.querySelector('b')?.textContent ?? '') === '未命名工程');
    if (!card) return { ok: false, reason: '没找到卡片' };
    const btn = card.querySelector('.hs-project-del');
    btn?.click();
    return { ok: Boolean(btn), before: cards.length };
  })()`);
  await sleep(1200);
  out.after = await evaluate(`document.querySelectorAll('.hs-project').length`);
  out.before = before;
  out.newId = newId;
  return out;
}
