export default async function driver(session, { evaluate, sleep }) {
  await sleep(400);
  return await evaluate(`({ tracks: window.__aiJian.state.project.tracks.length, clips: window.__aiJian.state.project.tracks.reduce((n, t) => n + t.clips.length, 0) })`);
}
