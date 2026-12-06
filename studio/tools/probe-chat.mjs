export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 80; i += 1) {
    if (await evaluate(`Boolean(document.querySelector('#input'))`)) break;
    await sleep(100);
  }
  await sleep(600);
  return await evaluate(`(() => {
    const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
    const view = document.querySelector('#view-chat');
    const chat = document.querySelector('#view-chat .chat');
    const composer = document.querySelector('.composer');
    const input = document.querySelector('#input');
    const home = document.querySelector('#homeShell');
    return {
      hash: location.hash,
      bodyClass: document.body.className,
      homeHidden: home ? home.hidden : null,
      homeRect: r(home),
      viewRect: r(view), viewDisplay: view ? getComputedStyle(view).display : null,
      chatRect: r(chat), chatDisplay: chat ? getComputedStyle(chat).display : null,
      chatVisibility: chat ? getComputedStyle(chat).visibility : null,
      composerRect: r(composer),
      inputRect: r(input),
      inputDisplay: input ? getComputedStyle(input).display : null,
      messagesChildren: document.querySelectorAll('#messages > *').length,
    };
  })()`);
}
