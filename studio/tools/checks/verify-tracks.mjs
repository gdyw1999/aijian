// 验三件事：轨道拉高 / 跨轨拖动 / 右键菜单+锁定
import { writeFileSync } from 'node:fs';

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function driver(session, { evaluate, sleep }) {
  const mouse = async (type, x, y, extra = {}) => {
    await session.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
  };

  // 等工程加载
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-track').length >= 3 && document.querySelectorAll('.tl-clip').length >= 3`)) break;
    await sleep(150);
  }
  await sleep(600);

  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; })()`);

  const before = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('#tlTracks .tl-track')];
    return rows.map((r) => ({
      id: r.dataset.trackId,
      name: r.querySelector('.tl-track-label span')?.textContent?.trim(),
      h: Math.round(r.getBoundingClientRect().height),
      clips: r.querySelectorAll('.tl-clip').length,
      varH: r.style.getPropertyValue('--tl-track-h'),
    }));
  })()`);

  // ── 1) 拉高「视频 1」这条轨 ──────────────────
  const grip = await rect(`#tlTracks .tl-track:nth-child(3) .tl-track-grip`);
  await mouse('mouseMoved', grip.cx, grip.cy, { button: 'none' });
  await mouse('mousePressed', grip.cx, grip.cy);
  await mouse('mouseMoved', grip.cx, grip.cy + 26);
  await mouse('mouseMoved', grip.cx, grip.cy + 62);
  await sleep(120);
  const duringResize = await evaluate(`(() => {
    const row = document.querySelector('#tlTracks .tl-track:nth-child(3)');
    const clip = row.querySelector('.tl-clip');
    const strip = row.querySelector('.tl-clip-thumbs');
    return {
      rowH: Math.round(row.getBoundingClientRect().height),
      clipH: Math.round(clip.getBoundingClientRect().height),
      stripH: strip ? Math.round(strip.getBoundingClientRect().height) : null,
      varH: row.style.getPropertyValue('--tl-track-h'),
    };
  })()`);
  await mouse('mouseReleased', grip.cx, grip.cy + 62);
  await sleep(700);

  const afterResize = await evaluate(`(() => {
    const row = document.querySelector('#tlTracks .tl-track:nth-child(3)');
    const clip = row.querySelector('.tl-clip');
    return {
      rowH: Math.round(row.getBoundingClientRect().height),
      clipH: Math.round(clip.getBoundingClientRect().height),
      varH: row.style.getPropertyValue('--tl-track-h'),
      stripBg: row.querySelector('.tl-clip-thumbs')?.style.backgroundImage?.match(/w=(\\d+)/)?.[1] ?? null,
    };
  })()`);

  const shot1 = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-track-height.png', Buffer.from(shot1.data, 'base64'));

  // ── 2) 把「视频 1」的片段拖到「视频 2」 ──────────
  const clipRect = await rect(`#tlTracks .tl-track:nth-child(3) .tl-clip`);
  const targetRow = await rect(`#tlTracks .tl-track:nth-child(2)`);
  await mouse('mouseMoved', clipRect.x + 24, clipRect.cy, { button: 'none' });
  await mouse('mousePressed', clipRect.x + 24, clipRect.cy);
  await mouse('mouseMoved', clipRect.x + 40, clipRect.cy - 10);
  await mouse('mouseMoved', clipRect.x + 60, targetRow.cy);
  await sleep(200);
  const duringDrag = await evaluate(`(() => ({
    dragging: document.querySelectorAll('.tl-clip-dragging').length,
    dropTargets: [...document.querySelectorAll('.tl-track.drop-target')].map((r) => r.dataset.trackId),
    opacity: (() => { const c = document.querySelector('.tl-clip-dragging'); return c ? getComputedStyle(c).opacity : null; })(),
  }))()`);
  const shot2 = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-drag-ghost.png', Buffer.from(shot2.data, 'base64'));

  await mouse('mouseReleased', clipRect.x + 60, targetRow.cy);
  await sleep(700);
  const afterDrop = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('#tlTracks .tl-track')];
    return {
      perTrack: rows.map((r) => ({ id: r.dataset.trackId, clips: r.querySelectorAll('.tl-clip').length })),
      flash: document.querySelector('#tlTip')?.textContent ?? '',
      leftover: document.querySelectorAll('.tl-clip-dragging, .drop-target').length,
    };
  })()`);

  // ── 3) 右键菜单 + 锁定 ────────────────────
  const label = await rect(`#tlTracks .tl-track:nth-child(2) .tl-track-label`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: label.cx, y: label.cy, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: label.cx, y: label.cy, button: 'right', clickCount: 1 });
  await sleep(350);
  const menu = await evaluate(`(() => {
    const m = document.querySelector('.tl-menu');
    return { open: Boolean(m), items: m ? [...m.querySelectorAll('button')].map((b) => b.textContent) : [] };
  })()`);
  const shot3 = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-track-menu.png', Buffer.from(shot3.data, 'base64'));

  // 点「锁定轨道」
  await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => /锁定/.test(x.textContent)); b?.click(); return Boolean(b); })()`);
  await sleep(500);
  const afterLock = await evaluate(`(() => ({
    lockedRows: [...document.querySelectorAll('.tl-track.locked')].map((r) => r.dataset.trackId),
    lockIcon: Boolean(document.querySelector('.tl-track.locked .tl-lock')),
  }))()`);

  // 锁住后再拖：应该拖不动
  const lockedClip = await rect(`#tlTracks .tl-track.locked .tl-clip`);
  if (lockedClip) {
    await mouse('mouseMoved', lockedClip.x + 30, lockedClip.cy, { button: 'none' });
    await mouse('mousePressed', lockedClip.x + 30, lockedClip.cy);
    await mouse('mouseMoved', lockedClip.x + 120, lockedClip.cy);
    await sleep(150);
    await mouse('mouseReleased', lockedClip.x + 120, lockedClip.cy);
    await sleep(400);
  }
  const afterLockedDrag = await evaluate(`(() => ({
    flash: document.querySelector('#tlTip')?.textContent ?? '',
    dragging: document.querySelectorAll('.tl-clip-dragging').length,
  }))()`);

  return { before, duringResize, afterResize, duringDrag, afterDrop, menu, afterLock, afterLockedDrag };
}
