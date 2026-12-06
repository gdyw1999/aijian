// 参考片页：从「填路径 → 分析 → AI 拆解」整条界面流程走一遍
import { writeFileSync } from 'node:fs';

const VIDEO = 'E:\\dsh\\video-projects\\aijian-promo\\out\\aijian-promo-60s.mp4';

export default async function driver(session, { evaluate, sleep }) {
  // 等参考片页出来
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`Boolean(document.querySelector('#refPath'))`)) break;
    await sleep(100);
  }

  const prep = await evaluate(`(() => {
    const sel = document.querySelector('#refVisionProvider');
    const input = document.querySelector('#refPath');
    input.value = ${JSON.stringify(VIDEO)};
    input.dispatchEvent(new Event('input'));
    return {
      options: sel ? [...sel.options].map((o) => o.textContent) : null,
      picked: sel?.value ?? null,
      visionDisabled: sel?.disabled ?? null,
      analyzeBtn: Boolean(document.querySelector('#refAnalyze')),
    };
  })()`);

  // 1) 分析
  const t1 = Date.now();
  await evaluate(`document.querySelector('#refAnalyze').click()`);
  let facts = [];
  for (let i = 0; i < 600; i += 1) {
    await sleep(200);
    facts = await evaluate(`(() => [...document.querySelectorAll('#refFacts .fact')].map((d) => d.innerText.replace(/\\s+/g, ' ').trim()))()`);
    if (facts.length) break;
  }
  const analyzeMs = Date.now() - t1;

  // 2) AI 拆解（默认勾选台词 + 看画面）
  const t2 = Date.now();
  await evaluate(`document.querySelector('#refPlan').click()`);
  let planState = null;
  for (let i = 0; i < 1800; i += 1) {
    await sleep(300);
    planState = await evaluate(`(() => ({
      running: document.querySelector('#refPlan')?.disabled ?? false,
      btnText: document.querySelector('#refPlan')?.textContent ?? '',
      cards: document.querySelectorAll('#refRegionOut .ref-facts .fact').length,
      regionText: (document.querySelector('#refRegionOut')?.innerText ?? '').slice(0, 400),
      brief: (document.querySelector('#refBrief')?.textContent ?? '').slice(-260),
    }))()`);
    if (!planState.running && planState.cards > 0) break;
    if (!planState.running && /失败/.test(planState.regionText)) break;
  }
  const planMs = Date.now() - t2;

  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-reference-ui.png', Buffer.from(shot.data, 'base64'));

  return { prep, analyzeMs, facts, planMs, planState };
}
