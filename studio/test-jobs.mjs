// 作业持久化：落盘、读回、重启标记中断、上限清理
import { JOBS_DIR, listJobs, markInterrupted, readJob, saveJob } from './lib/jobs.mjs';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

// 用独立的 test 前缀，别污染真作业
const KIND = 'testjob';
const clean = () => {
  mkdirSync(JOBS_DIR, { recursive: true });
  for (const j of listJobs(KIND)) rmSync(join(JOBS_DIR, `${KIND}-${j.id}.json`), { force: true });
};
clean();

console.log('=== 存 / 读 ===');
{
  const job = { id: 'j1', status: 'running', progress: 0.4, file: null };
  saveJob(KIND, job);
  const back = readJob(KIND, 'j1');
  check('写进去了', Boolean(back));
  check('状态对', back.status === 'running');
  check('进度对', back.progress === 0.4);
  check('带时间戳', Boolean(back.savedAt));
  check('带类型', back.kind === KIND);
  check('不存在的返回 null', readJob(KIND, 'nope') === null);
}

console.log('=== 覆盖写 ===');
{
  saveJob(KIND, { id: 'j1', status: 'done', progress: 1, file: 'x.mp4' });
  const back = readJob(KIND, 'j1');
  check('状态更新了', back.status === 'done');
  check('列表里只有一条', listJobs(KIND).length === 1);
}

console.log('=== 重启标记中断 ===');
{
  const tmpFile = join(JOBS_DIR, 'exists.mp4');
  writeFileSync(tmpFile, 'x');
  saveJob(KIND, { id: 'j2', status: 'running', progress: 0.5, file: tmpFile });
  saveJob(KIND, { id: 'j3', status: 'running', progress: 0.2, file: join(JOBS_DIR, 'missing.mp4') });
  saveJob(KIND, { id: 'j4', status: 'done', progress: 1, file: tmpFile });

  const changed = markInterrupted(KIND);
  check('改标了 2 条', changed === 2, String(changed));
  check('文件还在的算完成', readJob(KIND, 'j2').status === 'done');
  check('文件没了的算中断', readJob(KIND, 'j3').status === 'interrupted');
  check('中断带说明', String(readJob(KIND, 'j3').error).includes('重启'));
  check('已完成的没动', readJob(KIND, 'j4').status === 'done');
  rmSync(tmpFile, { force: true });
}

console.log('=== 排序 / 清理 ===');
{
  saveJob(KIND, { id: 'j5', status: 'done', progress: 1 });
  const list = listJobs(KIND);
  check('按时间倒序', list[0].id === 'j5', list.map((j) => j.id).join(','));
  check('列表包含全部', list.length === 5, String(list.length));
}

console.log('=== 坏文件不影响 ===');
{
  writeFileSync(join(JOBS_DIR, `${KIND}-broken.json`), '{ 坏掉的 json', 'utf8');
  const list = listJobs(KIND);
  check('跳过坏文件', list.length === 5, String(list.length));
  check('正常项还在', list.some((j) => j.id === 'j5'));
}

clean();
console.log(`\n作业持久化通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
