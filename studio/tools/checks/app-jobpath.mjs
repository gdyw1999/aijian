export default async function driver(session, { evaluate, sleep }) {
  const r = await evaluate(`(async () => {
    const jobs = await (await fetch('/api/export/jobs')).json();
    const withFile = (jobs.jobs ?? []).find((j) => j.hasFile);
    if (!withFile) return { err: 'no finished job' };
    const j = await (await fetch('/api/export/job?id=' + encodeURIComponent(withFile.id))).json();
    return { id: withFile.id, keys: Object.keys(j), path: j.path, hasPath: typeof j.path === 'string' && j.path.endsWith('.mp4') };
  })()`);
  return r;
}
