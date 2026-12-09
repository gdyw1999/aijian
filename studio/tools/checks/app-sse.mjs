export default async function driver(session, { evaluate, sleep }) {
  return await evaluate(`(async () => {
    const p = await (await fetch('/api/projects/load?id=p-sse')).json();
    const r = await fetch('/api/export/batch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: p.project, variants: [{ aspect: '16:9', fit: 'cover' }, { aspect: '9:16', fit: 'cover' }] }) });
    const started = await r.json();
    if (!started.batchId) return { err: started };
    const msgs = [];
    const t0 = Date.now();
    const done = await new Promise((resolve) => {
      const es = new EventSource('/api/export/batch/stream?id=' + encodeURIComponent(started.batchId));
      const timer = setTimeout(() => { es.close(); resolve({ timeout: true, msgs }); }, 120000);
      es.onmessage = (ev) => { try { const st = JSON.parse(ev.data); msgs.push({ t: Date.now() - t0, status: st.status, v: st.variants.map((x) => Math.round((x.progress ?? 0) * 100)).join('/') }); } catch {} };
      es.addEventListener('end', (ev) => { clearTimeout(timer); es.close(); resolve({ end: JSON.parse(ev.data), msgs }); });
      es.onerror = () => { clearTimeout(timer); es.close(); resolve({ err: 'sse error', msgs }); };
    });
    return { batchId: started.batchId, frames: done.msgs?.length ?? 0, first: done.msgs?.[0] ?? null, last: done.msgs?.slice(-1)[0] ?? null, end: done.end ? { status: done.end.status, variants: done.end.variants.map((v) => ({ aspect: v.aspect, status: v.status, file: Boolean(v.file) })) } : null, err: done.err, timeout: done.timeout };
  })()`);
}
