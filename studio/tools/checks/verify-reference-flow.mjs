// 参考片完整界面流程：分析 → AI 拆解 → 带进对话（并顺便截图）
import { writeFileSync } from 'node:fs';

const VIDEO = 'E:\\dsh\\video-projects\\aijian-promo\\out\\aijian-promo-60s.mp4';

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 100; i += 1) {
    if (await evaluate(`Boolean(document.querySelector('#refPath'))`)) break;
    await sleep(100);
  }

  await evaluate(`(() => {
    const input = document.querySelector('#refPath');
    input.value = ${JSON.stringify(VIDEO)};
    input.dispatchEvent(new Event('input'));
  })()`);

  await evaluate(`document.querySelector('#refAnalyze').click()`);
  for (let i = 0; i < 600; i += 1) {
    await sleep(200);
    if (await evaluate(`document.querySelectorAll('#refFacts .fact').length > 0`)) break;
  }

  await evaluate(`document.querySelector('#refPlan').click()`);
  let done = false;
  for (let i = 0; i < 1800; i += 1) {
    await sleep(300);
    done = await evaluate(`(() => {
      const btn = document.querySelector('#refPlan');
      return !btn.disabled && document.querySelectorAll('#refRegionOut .fact').length > 0;
    })()`);
    if (done) break;
  }
  await sleep(400);

  const planShot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-reference-plan.png', Buffer.from(planShot.data, 'base64'));

  // 点「把这份方案带进对话」
  const chatCheck = await evaluate(`(async () => {
    const btn = [...document.querySelectorAll('#refRegionOut button')].find((b) => /带进对话/.test(b.textContent));
    if (!btn) return { error: '没找到「带进对话」按钮' };
    btn.click();
    await new Promise((r) => setTimeout(r, 600));
    const input = document.querySelector('#input');
    return {
      inputLen: input ? input.value.length : 0,
      inputHead: input ? input.value.slice(0, 80) : '',
      chatVisible: !document.querySelector('#view-chat')?.hidden,
      refHidden: Boolean(document.querySelector('#view-reference')?.hidden),
    };
  })()`);

  const chatShot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('E:/dsh/aijian-reference-to-chat.png', Buffer.from(chatShot.data, 'base64'));

  return { planDone: done, chatCheck };
}
