// 属性面板分组验收：结构 + 真实高度 + 收起/展开 + 截图
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break;
    await sleep(100);
  }

  // 选一个视频片段，并切到「属性」页
  const picked = await evaluate(`(() => {
    const aj = window.__aiJian;
    if (!aj) return { error: '需要 ?bench=1' };
    const st = aj.state;
    const tr = st.project.tracks.find((t) => t.kind === 'video' && t.clips.length);
    st.selected = { trackId: tr.id, clipId: tr.clips[0].id };
    aj.renderAll();
    const tab = document.querySelector('[data-assist="insp"]');
    if (tab) tab.click();
    return { track: tr.id, clip: tr.clips[0].id };
  })()`);
  await sleep(600);

  const before = await evaluate(`(() => ({
    secs: [...document.querySelectorAll('.insp-sec')].map((d) => ({
      title: d.querySelector('summary')?.firstChild?.textContent,
      open: d.open,
      rows: d.querySelectorAll('.insp-row').length,
      h: Math.round(d.getBoundingClientRect().height),
    })),
    bodyH: Math.round(document.querySelector('#tlInspBody').getBoundingClientRect().height),
  }))()`);

  // 收起三个块，看高度是不是真的塌下去
  const after = await evaluate(`(async () => {
    const secs = [...document.querySelectorAll('.insp-sec')];
    for (const d of secs.slice(2, 5)) {
      d.querySelector('summary').click();
      await new Promise((r) => setTimeout(r, 60));
    }
    await new Promise((r) => setTimeout(r, 250));
    return {
      open: secs.map((d) => d.open),
      h: secs.map((d) => Math.round(d.getBoundingClientRect().height)),
      sumH: Math.round(document.querySelector('#tlInspBody').getBoundingClientRect().height),
      stored: JSON.parse(localStorage.getItem('aijian.inspOpen') || '{}'),
    };
  })()`);

  // 重新渲染一次，确认收起状态没被重绘冲掉
  const rerender = await evaluate(`(async () => {
    window.__aiJian.renderAll();
    await new Promise((r) => setTimeout(r, 300));
    const secs = [...document.querySelectorAll('.insp-sec')];
    return { open: secs.map((d) => d.open), h: secs.map((d) => Math.round(d.getBoundingClientRect().height)) };
  })()`);

  const shot = await session.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 990, y: 60, width: 400, height: 830, scale: 2 },
  });
  writeFileSync('E:/dsh/aijian-inspector.png', Buffer.from(shot.data, 'base64'));
  return { picked, before, after, rerender };
}
