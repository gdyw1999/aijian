// 三项修复验收：左栏画幅控件已删 / 播放头整条线可拖 / 打赏码无名字
import { writeFileSync } from 'node:fs';

function mouse(session, type, x, y, extra = {}) {
  return session.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1, ...extra,
  });
}

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 150; i += 1) {
    if (await evaluate(`Boolean(window.__aiJian?.state?.project?.tracks?.length)`)) break;
    await sleep(100);
  }
  await sleep(800);

  const out = {};
  // 1) 左栏不该再有画幅 / 填充
  out.leftPanel = await evaluate(`(() => ({
    aspect: Boolean(document.querySelector('#tlAspect')),
    fit: Boolean(document.querySelector('#tlFit')),
    aspectBox: Boolean(document.querySelector('.tl-aspect')),
  }))()`);

  // 2) 播放头竖线：在线中间（不在标尺上）按下拖动
  const geo = await evaluate(`(() => {
    const head = document.querySelector('#tlPlayhead');
    const ruler = document.querySelector('#tlRuler');
    const h = head.getBoundingClientRect();
    const r = ruler.getBoundingClientRect();
    return { x: h.left, top: h.top, height: h.height, rulerLeft: r.left, zoom: window.__aiJian.state.zoom, time: window.__aiJian.state.time };
  })()`);
  const y = Math.round(geo.top + geo.height * 0.6);   // 轨道区域，不在标尺上
  await mouse(session, 'mouseMoved', Math.round(geo.x), y, { buttons: 0 });
  await mouse(session, 'mousePressed', Math.round(geo.x), y);
  await sleep(120);
  const dx = 160;
  await mouse(session, 'mouseMoved', Math.round(geo.x) + dx, y);
  await sleep(150);
  out.dragResult = await evaluate(`(() => ({
    time: window.__aiJian.state.time,
    dragging: document.body.classList.contains('tl-dragging'),
  }))()`);
  await mouse(session, 'mouseReleased', Math.round(geo.x) + dx, y);
  await sleep(200);
  out.expected = Number(((geo.x + dx - geo.rulerLeft) / geo.zoom).toFixed(2));
  out.beforeTime = geo.time;
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/editor-playhead.png', Buffer.from(shot.data, 'base64'));

  // 3) 打赏页：二维码换成无名字的 png
  await evaluate(`document.querySelector('.hs-nav-btn[data-page="donate"]').click()`);
  await sleep(700);
  out.donate = await evaluate(`(() => {
    const img = document.querySelector('#hsDonate .hs-qr');
    return { src: img?.getAttribute('src'), loaded: Boolean(img?.naturalWidth), w: img?.naturalWidth, h: img?.naturalHeight,
      pageVisible: !document.querySelector('#hsDonate').hidden };
  })()`);
  const shot2 = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/home-donate.png', Buffer.from(shot2.data, 'base64'));
  return out;
}
