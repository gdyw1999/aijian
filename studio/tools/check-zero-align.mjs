// 0 秒对齐回归：不同缩放 / 滚动下，刻度 00:00 都必须压在轨道区原点
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break;
    await sleep(100);
  }

  const measure = `(() => {
    const lane = document.querySelector('.tl-lane');
    const ruler = document.querySelector('#tlRuler');
    const tick0 = ruler.querySelector('.tl-tick');
    const tick2 = [...ruler.querySelectorAll('.tl-tick')][1];
    const L = (el) => (el ? Math.round(el.getBoundingClientRect().left * 10) / 10 : null);
    return {
      zoom: window.__aiJian.state.zoom,
      scrollLeft: document.querySelector('#tlScroll').scrollLeft,
      rulerMargin: getComputedStyle(ruler).marginLeft,
      tick0: L(tick0), lane: L(lane), tick1: L(tick2),
      delta: L(tick0) - L(lane),
      tickStepPx: L(tick2) - L(tick0),
    };
  })()`;

  const runs = [];
  for (const zoom of [30, 60, 120, 240]) {
    await evaluate(`(() => { const aj = window.__aiJian; aj.state.zoom = ${zoom}; aj.renderAll(); })()`);
    await sleep(120);
    runs.push(await evaluate(measure));
  }

  // 再滚一段，刻度与轨道要一起移动
  await evaluate(`(() => { const aj = window.__aiJian; aj.state.zoom = 60; aj.renderAll(); document.querySelector('#tlScroll').scrollLeft = 240; })()`);
  await sleep(200);
  runs.push(await evaluate(measure));

  return runs;
}
