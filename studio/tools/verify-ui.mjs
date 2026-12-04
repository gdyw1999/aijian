// 界面改版验收：顶栏 / 模板页签 / 工程折叠 / 导出弹窗 / 时间线
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 150; i += 1) {
    if (await evaluate(`Boolean(window.__aiJian?.state?.project?.tracks?.length)`)) break;
    await sleep(100);
  }
  await sleep(900);

  const out = {};
  out.boot = await evaluate(`(() => {
    const tb = document.querySelector('.topbar');
    const pick = document.querySelector('#modelPick');
    return {
      timelineTracks: document.querySelectorAll('#tlTracks .tl-track').length,
      topbarChildren: [...tb.children].map((el) => el.id || el.className || el.tagName),
      brandName: document.querySelector('.brand-name')?.textContent,
      sub: document.querySelector('.brand .sub')?.textContent ?? null,
      settingsBtn: Boolean(document.querySelector('#openSettings')),
      modelPick: pick ? { value: pick.value, options: [...pick.options].map((o) => o.textContent) } : null,
      status: document.querySelector('#status')?.textContent,
      projectFoldClosed: document.querySelector('.tl-fold')?.open === false,
      presetUi: Boolean(document.querySelector('#presetList')),
      tabs: [...document.querySelectorAll('.tl-assist-tabs button')].map((b) => b.textContent),
    };
  })()`);

  // 模板页签
  await evaluate(`document.querySelector('.tl-assist-tabs button[data-assist="tpl"]').click()`);
  await sleep(1200);
  out.tplTab = await evaluate(`(() => ({
    hostVisible: !document.querySelector('#tlTplHost').hidden,
    viewHidden: document.querySelector('#view-templates')?.hidden,
    insideHost: document.querySelector('#view-templates')?.parentElement?.id,
    listed: document.querySelectorAll('#tplList .tpl-item, #tplList button, #tplList .tpl-card').length,
    listText: (document.querySelector('#tplList')?.textContent ?? '').replace(/\\s+/g, ' ').slice(0, 110),
  }))()`);
  let shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/editor-tpl.png', Buffer.from(shot.data, 'base64'));

  // 回到属性页签
  await evaluate(`document.querySelector('.tl-assist-tabs button[data-assist="insp"]').click()`);
  await sleep(300);
  out.inspTab = await evaluate(`(() => ({
    inspVisible: !document.querySelector('#tlInspHost').hidden,
    chatHidden: document.querySelector('#tlChatHost').hidden,
  }))()`);

  // 导出弹窗
  await evaluate(`document.querySelector('.tl-assist-tabs button[data-assist="chat"]').click()`);
  await evaluate(`document.querySelector('#tlExport').click()`);
  await sleep(400);
  out.exportDialog = await evaluate(`(() => {
    const d = document.querySelector('#exportDialog');
    return {
      open: d?.open ?? false,
      aspect: document.querySelector('#exAspect')?.value,
      fit: document.querySelector('#exFit')?.value,
      style: document.querySelector('#exStyle')?.value,
    };
  })()`);
  shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/editor-export.png', Buffer.from(shot.data, 'base64'));
  await evaluate(`document.querySelector('#exCancel').click()`);
  await sleep(250);
  out.exportClosed = await evaluate(`!document.querySelector('#exportDialog').open`);

  return out;
}
