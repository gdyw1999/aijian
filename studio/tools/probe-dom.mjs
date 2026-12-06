export default async function driver(session, { evaluate, sleep }) {
  await sleep(1200);
  return await evaluate(`(() => {
    const path = (el) => { const p = []; let n = el; while (n && n !== document.body && p.length < 6) { p.unshift(n.id ? '#' + n.id : (n.className ? '.' + String(n.className).split(' ')[0] : n.tagName)); n = n.parentElement; } return p.join(' < '); };
    const pick = ['#view-chat', '#view-templates', '#view-reference', '#view-timeline', '#tlChatHost', '#tlTplHost', '#homeShell'];
    const out = {};
    for (const sel of pick) { const el = document.querySelector(sel); out[sel] = el ? { path: path(el), hidden: el.hidden, rect: (() => { const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })() } : null; }
    const chat = document.querySelector('.chat');
    out['.chat'] = chat ? { path: path(chat), hidden: chat.hidden, count: document.querySelectorAll('.chat').length } : null;
    out.scripts = [...document.scripts].map((s) => (s.src.split('/').pop() || 'inline')).slice(0, 12);
    return out;
  })()`);
}
