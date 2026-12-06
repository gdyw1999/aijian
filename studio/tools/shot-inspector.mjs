// 属性面板分组：整窗截图（收起大部分分组，看看能露出多少「骨架」）
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break;
    await sleep(100);
  }
  await evaluate(`(() => {
    const aj = window.__aiJian;
    const st = aj.state;
    const tr = st.project.tracks.find((t) => t.kind === 'video' && t.clips.length);
    st.selected = { trackId: tr.id, clipId: tr.clips[0].id };
    localStorage.removeItem('aijian.inspOpen');
    aj.renderAll();
    document.querySelector('[data-assist="insp"]')?.click();
    return true;
  })()`);
  await sleep(500);

  const state = await evaluate(`(async () => {
    const secs = [...document.querySelectorAll('.insp-sec')];
    for (const d of secs.slice(2)) {
      d.querySelector('summary').click();
      await new Promise((r) => setTimeout(r, 40));
    }
    await new Promise((r) => setTimeout(r, 250));
    return {
      titles: secs.map((d) => d.querySelector('summary').firstChild.textContent + (d.open ? ' ▾' : ' ▸')),
      panelH: Math.round(document.querySelector('#tlInspBody').getBoundingClientRect().height),
    };
  })()`);

  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-inspector-full.png', Buffer.from(shot.data, 'base64'));
  return state;
}
