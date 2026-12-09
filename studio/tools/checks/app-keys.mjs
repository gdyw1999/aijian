export default async function driver(session, { evaluate, sleep }) {
  const served = await evaluate(`(async () => { const r = await fetch('/timeline.js?t=' + Date.now()); const t = await r.text(); return { hasHook: t.includes('markExported,'), hasFn: t.includes('function markExported'), len: t.length }; })()`);
  const keys = await evaluate(`Object.keys(window.__aiJian ?? {})`);
  return { served, keys };
}
