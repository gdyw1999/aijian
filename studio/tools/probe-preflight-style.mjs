export default async function driver(session, { evaluate, sleep }) {
  await sleep(1200);
  await evaluate(`document.querySelector('#tlExport')?.click()`);
  await sleep(1500);
  return await evaluate(`(() => {
    const rows = [...document.querySelectorAll('.export-check-row')];
    return rows.map((r) => {
      const cs = getComputedStyle(r);
      return { text: r.textContent.trim().slice(0, 18), cls: r.className, disabled: r.disabled, bg: cs.backgroundColor, color: cs.color, opacity: cs.opacity, border: cs.borderColor };
    });
  })()`);
}
