import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 5`)) break; await sleep(150); }
  await sleep(700);
  await evaluate(`document.querySelector('#tlSubs').click()`);
  await sleep(600);

  const rows = await evaluate(`(() => ({
    open: document.querySelector('#subDialog')?.open ?? false,
    rows: document.querySelectorAll('#subList .subs-row').length,
    hasCheckbox: Boolean(document.querySelector('#subList .chk')),
    firstText: document.querySelector('#subList .subs-row .x')?.textContent?.trim() ?? '',
    hasBatchBar: Boolean(document.querySelector('#subAdd') || document.querySelector('#subAll')),
  }))()`);

  // 行内改第一条
  await evaluate(`document.querySelector('#subList .subs-row .x').click()`);
  await sleep(300);
  const hasEditor = await evaluate(`Boolean(document.querySelector('#subList .subs-edit'))`);
  await session.send('Input.insertText', { text: '改过的第一条' });
  await sleep(150);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(500);
  const afterEdit = await evaluate(`window.__aiJian.state.project.tracks.find((t) => t.kind === 'text').clips[0].text`);

  // 勾两条 + 删除选中
  await evaluate(`(() => { const bs = [...document.querySelectorAll('#subList .subs-row .chk')]; bs[2].click(); bs[3].click(); })()`);
  await sleep(200);
  const checked = await evaluate(`document.querySelectorAll('#subList .subs-row .chk:checked').length`);
  await evaluate(`document.querySelector('#subDelSel').click()`);
  await sleep(500);
  const afterDel = await evaluate(`({ rows: document.querySelectorAll('#subList .subs-row').length, clips: window.__aiJian.state.project.tracks.find((t) => t.kind === 'text').clips.length })`);

  // 查找替换
  await evaluate(`(() => { document.querySelector('#subFind').value = '测试'; document.querySelector('#subReplace').value = '样片'; document.querySelector('#subReplaceGo').click(); })()`);
  await sleep(500);
  const afterReplace = await evaluate(`window.__aiJian.state.project.tracks.find((t) => t.kind === 'text').clips.map((c) => c.text)`);

  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-subs-batch.png', Buffer.from(shot.data, 'base64'));
  return { rows, hasEditor, afterEdit, checked, afterDel, afterReplace };
}
