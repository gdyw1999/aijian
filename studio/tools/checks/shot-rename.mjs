import { writeFileSync } from 'node:fs';
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: `http://127.0.0.1:7717/?t=${Date.now()}#chat` });
  await sleep(3000);
  const who = await evaluate(`[...document.querySelectorAll('#messages .who')].map((w) => w.textContent)`);
  const shot = await session.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 60, width: 1400, height: 700, scale: 1 } });
  writeFileSync('E:/dsh/aijian-chat-rename.png', Buffer.from(shot.data, 'base64'));
  return { who };
}
