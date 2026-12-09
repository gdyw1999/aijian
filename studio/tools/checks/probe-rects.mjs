export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  return await evaluate(`(() => {
    const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.left), r: Math.round(b.right), y: Math.round(b.top), w: Math.round(b.width) }; };
    return {
      scroll: r('#tlScroll'),
      timeline: r('.tl-timeline'),
      side: r('.tl-side'),
      toolbar: r('.tl-toolbar'),
      insp: r('.tl-inspector'),
      assistant: r('.chat') || r('#view-timeline .assistant'),
      main: r('.tl-main'),
      win: { w: window.innerWidth, h: window.innerHeight },
    };
  })()`);
}
