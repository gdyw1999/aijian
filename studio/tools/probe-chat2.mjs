export default async function driver(session, { evaluate, sleep }) {
  await sleep(500);
  return await evaluate(`(() => {
    const chat = document.querySelector('.chat');
    return {
      chatParent: chat?.parentElement?.id || chat?.parentElement?.className || null,
      tlChatHostHasChat: Boolean(document.querySelector('#tlChatHost .chat')),
      chatHostHidden: document.querySelector('#tlChatHost')?.hidden ?? null,
      allChats: document.querySelectorAll('.chat').length,
    };
  })()`);
}
