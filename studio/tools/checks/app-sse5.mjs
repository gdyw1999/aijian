export default async function driver(session, { evaluate, sleep }) {
  return await evaluate(`(() => {
    const out = document.querySelector('#tlBatchOut');
    return { html: out ? out.innerHTML.slice(0, 400) : null, rows: out ? out.querySelectorAll('a').length : 0 };
  })()`);
}
