// 量 0 秒刻度与轨道区原点到底差多少像素
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break;
    await sleep(100);
  }
  await sleep(400);
  return await evaluate(`(() => {
    const ruler = document.querySelector('#tlRuler');
    const lane = document.querySelector('.tl-lane');
    const scroll = document.querySelector('#tlScroll');
    const tick0 = ruler && ruler.querySelector('.tl-tick');
    const label = document.querySelector('.tl-track-label');
    const left = (el) => (el ? Math.round(el.getBoundingClientRect().left * 10) / 10 : null);
    return {
      labelWidth: label ? Math.round(label.getBoundingClientRect().width * 10) / 10 : null,
      rulerMarginLeft: ruler ? getComputedStyle(ruler).marginLeft : null,
      tick0Left: left(tick0),
      laneLeft: left(lane),
      delta: tick0 && lane ? Math.round((left(tick0) - left(lane)) * 10) / 10 : null,
      scrollLeft: scroll ? scroll.scrollLeft : null,
    };
  })()`);
}
