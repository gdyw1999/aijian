// 输入对话框：askText / askForm 能弹、能填、能取回值、取消返回 null
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`Boolean(window.askForm)`)) break;
    await sleep(150);
  }
  await sleep(600);

  // 1) askText：默认值 + 回车确认
  await evaluate(`(() => { window.__r1 = undefined; window.askText('测试标题', '默认值').then((v) => { window.__r1 = v; }); })()`);
  await sleep(400);
  const d1 = await evaluate(`(() => { const d = document.querySelector('#askDialog'); return { open: d?.open ?? false, title: d?.querySelector('#askTitle')?.textContent, msg: d?.querySelector('#askMessage')?.textContent, value: d?.querySelector('input')?.value, focused: document.activeElement?.tagName }; })()`);
  await session.send('Input.insertText', { text: '改过的值' });
  await sleep(120);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(400);
  const r1 = await evaluate(`({ value: window.__r1, open: document.querySelector('#askDialog')?.open })`);

  // 2) askForm：多字段 + 取消
  await evaluate(`(() => {
    window.__r2 = undefined;
    window.askForm({
      title: '相册参数',
      message: '四件事一次问完',
      fields: [
        { name: 'folder', label: '图片文件夹', value: 'D:\\\\photos' },
        { name: 'each', label: '每张秒数', type: 'number', value: '3' },
        { name: 'how', label: '怎么切', type: 'select', value: '2', options: [{ value: '1', label: '按语音' }, { value: '2', label: '按镜头' }] },
        { name: 'music', label: '配乐（可留空）', placeholder: '可留空' },
      ],
    }).then((v) => { window.__r2 = v; });
  })()`);
  await sleep(400);
  const d2 = await evaluate(`(() => { const d = document.querySelector('#askDialog'); return { open: d?.open, fields: d?.querySelectorAll('.ask-field').length, types: [...d.querySelectorAll('.ask-field input, .ask-field select')].map((x) => x.type || x.tagName.toLowerCase()) }; })()`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-ask-dialog.png', Buffer.from(shot.data, 'base64'));
  // 取消
  await evaluate(`document.querySelector('#askCancel').click()`);
  await sleep(300);
  const r2 = await evaluate(`({ value: window.__r2, open: document.querySelector('#askDialog')?.open })`);

  // 3) 确定：改一个字段再看回传
  await evaluate(`(() => {
    window.__r3 = undefined;
    window.askForm({ title: '测试', fields: [{ name: 'a', label: '甲', value: '1' }, { name: 'b', label: '乙', value: 'x' }] }).then((v) => { window.__r3 = v; });
  })()`);
  await sleep(350);
  await evaluate(`(() => { const d = document.querySelector('#askDialog'); const ins = d.querySelectorAll('.ask-field input'); ins[1].value = 'y'; d.querySelector('#askOk').click(); })()`);
  await sleep(300);
  const r3 = await evaluate(`window.__r3`);

  return { d1, r1, d2, r2, r3 };
}
