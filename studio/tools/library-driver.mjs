// 素材库面板：打开、加音乐、加贴纸、套滤镜
function mouse(session, type, x, y, extra = {}) {
  return session.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1, ...extra,
  });
}
async function clickAt(session, x, y) {
  await mouse(session, 'mouseMoved', x, y, { buttons: 0 });
  await mouse(session, 'mousePressed', x, y);
  await mouse(session, 'mouseReleased', x, y);
  await new Promise((r) => setTimeout(r, 150));
}

export default async function driver(session, { evaluate, sleep }) {
  const ready = `!!(window.__aiJian?.state?.project?.tracks?.some(t => t.clips.length))`;
  for (let i = 0; i < 150; i += 1) {
    if (await evaluate(ready)) break;
    await sleep(100);
  }
  if (!(await evaluate(ready))) return { error: '工程没加载' };

  const out = {};
  // 1) 打开素材库
  await evaluate(`document.querySelector('#tlLibraryOpen').click()`);
  await sleep(1200);
  out.opened = await evaluate(`(() => {
    const p = document.querySelector('#libPanel');
    return { visible: p && !p.hidden, cards: document.querySelectorAll('#libList .lib-card').length,
      tabs: document.querySelectorAll('#libTabs .lib-tab').length };
  })()`);

  // 2) 音乐分类 → 第一张卡加入时间线
  out.music = await evaluate(`(() => {
    const tab = [...document.querySelectorAll('#libTabs .lib-tab')].find(b => b.textContent.startsWith('音乐'));
    tab?.click();
    return true;
  })()`);
  await sleep(300);
  out.musicAdd = await evaluate(`(() => {
    const card = document.querySelector('#libList .lib-card');
    if (!card) return { ok: false };
    const name = card.querySelector('.lib-name')?.textContent;
    const btn = [...card.querySelectorAll('button')].find(b => b.textContent.includes('加入'));
    btn?.click();
    return { ok: Boolean(btn), name };
  })()`);
  await sleep(400);
  out.audioClips = await evaluate(`(() => {
    const s = window.__aiJian.state.project;
    const audio = s.tracks.filter(t => t.kind === 'audio').flatMap(t => t.clips);
    return { n: audio.length, label: audio[audio.length - 1]?.label, dur: audio[audio.length - 1]?.duration };
  })()`);

  // 3) 贴纸分类 → 加入
  await evaluate(`(() => {
    const tab = [...document.querySelectorAll('#libTabs .lib-tab')].find(b => b.textContent.startsWith('贴纸'));
    tab?.click();
  })()`);
  await sleep(300);
  out.stickerAdd = await evaluate(`(() => {
    const card = document.querySelector('#libList .lib-card');
    if (!card) return { ok: false };
    const name = card.querySelector('.lib-name')?.textContent;
    const btn = [...card.querySelectorAll('button')].find(b => b.textContent.includes('加入'));
    btn?.click();
    return { ok: Boolean(btn), name };
  })()`);
  await sleep(400);
  out.imageClips = await evaluate(`(() => {
    const s = window.__aiJian.state.project;
    const imgs = s.tracks.flatMap(t => t.clips).filter(c => c.kind === 'image');
    const last = imgs[imgs.length - 1];
    return { n: imgs.length, label: last?.label, scale: last?.transform?.scale };
  })()`);

  // 4) 选中视频片段 → 套滤镜
  const rect = await evaluate(`(() => {
    const el = document.querySelector('.tl-clip[data-clip-id="v"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  out.hasVideoClip = Boolean(rect);
  if (rect) {
    await clickAt(session, rect.x, rect.y);
    await sleep(200);
    out.selected = await evaluate(`(() => {
      const s = window.__aiJian.state;
      const el = document.querySelector('.tl-clip[data-clip-id="v"]');
      return { selected: s.selected, rect: el ? (() => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })() : null };
    })()`);
    await evaluate(`(() => {
      const tab = [...document.querySelectorAll('#libTabs .lib-tab')].find(b => b.textContent.startsWith('滤镜'));
      tab?.click();
    })()`);
    await sleep(300);
    out.lutApply = await evaluate(`(() => {
      const card = document.querySelector('#libList .lib-card');
      if (!card) return { ok: false };
      const name = card.querySelector('.lib-name')?.textContent;
      const targetId = window.__aiJian.state.selected?.clipId;
      const btn = [...card.querySelectorAll('button')].find(b => b.textContent.includes('套'));
      btn?.click();
      const clip = window.__aiJian.state.project.tracks.flatMap(t => t.clips).find(c => c.id === targetId);
      return { ok: Boolean(btn), name, targetId, lut: clip?.grade?.lut ?? null, hasPoster: Boolean(card.querySelector('img')) };
    })()`);
  }

  await evaluate(`document.querySelector('#libClose').click()`);
  out.closed = await evaluate(`document.querySelector('#libPanel').hidden`);
  return out;
}
