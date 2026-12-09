export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break; await sleep(150); }
  await sleep(600);
  return await evaluate(`Object.keys(window.__aiJian ?? {})`);
}
