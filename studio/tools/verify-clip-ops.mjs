// 片段右键菜单 / 复制粘贴 / 批量操作 / 多选删除
import { writeFileSync } from 'node:fs';

export default async function driver(session, { evaluate, sleep }) {
  const mouse = async (x, y, modifiers = 0, button = 'left') => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1, modifiers });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1, modifiers });
  };
  const key = async (k, code, vk, modifiers = 0) => {
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers });
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
  };
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; })()`);
  const counts = () => evaluate(`(() => [...document.querySelectorAll('#tlTracks .tl-track')].map((r) => ({ id: r.dataset.trackId, clips: r.querySelectorAll('.tl-clip').length, starts: [...r.querySelectorAll('.tl-clip')].map((c) => c.style.left) })))()`);

  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break;
    await sleep(150);
  }
  await sleep(700);

  const base = await counts();

  // ── 1) 片段右键菜单 ─────────────────────
  const clip = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: clip.cx, y: clip.cy, button: 'right', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clip.cx, y: clip.cy, button: 'right', clickCount: 1 });
  await sleep(400);
  const menu = await evaluate(`(() => { const m = document.querySelector('.tl-menu'); return { open: Boolean(m), items: m ? [...m.querySelectorAll('button')].map((b) => b.textContent) : [] }; })()`);
  const shotMenu = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-clip-menu.png', Buffer.from(shotMenu.data, 'base64'));

  // ── 2) 复制一份 ─────────────────────────
  await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => /复制一份/.test(x.textContent)); b?.click(); return Boolean(b); })()`);
  await sleep(600);
  const afterDup = await counts();

  // ── 3) Ctrl+C / 播放头 10s / Ctrl+V ──────
  await evaluate(`window.__aiJian?.setTime?.(10)`);
  await sleep(200);
  const selClip = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  await mouse(selClip.cx, selClip.cy);
  await sleep(250);
  await key('c', 'KeyC', 67, 2);
  await sleep(300);
  await key('v', 'KeyV', 86, 2);
  await sleep(600);
  const afterPaste = await evaluate(`(() => {
    const row = document.querySelector('#tlTracks .tl-track:nth-child(3)');
    const clips = [...row.querySelectorAll('.tl-clip')];
    return {
      count: clips.length,
      starts: clips.map((c) => Math.round(parseFloat(c.style.left) || 0)),
      selectedText: document.querySelector('#tlInspBody')?.innerText?.slice(0, 40) ?? '',
    };
  })()`);

  // ── 4) Shift 多选 + Delete ──────────────
  const a = await rect('#tlTracks .tl-track:nth-child(3) .tl-clip');
  const all = await evaluate(`(() => [...document.querySelectorAll('#tlTracks .tl-track:nth-child(3) .tl-clip')].map((c) => { const r = c.getBoundingClientRect(); return { cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; }))()`);
  await mouse(all[0].cx, all[0].cy);
  await sleep(200);
  await mouse(all[1].cx, all[1].cy, 8);
  await sleep(300);
  const multiSel = await evaluate(`document.querySelectorAll('.tl-clip.on, .tl-clip.extra').length`);
  await key('Delete', 'Delete', 46);
  await sleep(600);
  const afterDelete = await counts();

  return { base, menu, afterDup, afterPaste, multiSel, afterDelete };
}
