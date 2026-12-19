import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { readWords, startTaskHost } from './start-task-host.ts';

test('it shows the second run of a job what the first one said', async () => {
  const ctx = await startTaskHost([
    { text: 'Counted 40 beans.', when: (request) => request.system.includes('Count beans') },
    { text: 'Counted 41 beans.', when: (request) => request.system.includes('Count beans') },
    { text: 'Noted.', when: (request) => !request.system.includes('Count beans') },
    { text: 'Noted.', when: (request) => !request.system.includes('Count beans') },
  ]);

  const job = await ctx.you.act('tasks.schedule', {
    name: 'Count beans',
    brief: 'Count the beans.',
    tools: ['time_now'],
    schedule: { repeat: { frequency: 'hourly' } },
  });

  invariant(job.kind === 'done', 'the job is scheduled');

  const listed = await ctx.you.act('tasks.jobs', {});

  invariant(listed.kind === 'done', 'the jobs read');

  const taskID = listed.value.jobs[0]?.taskID ?? '';

  await ctx.runJob(taskID, 1);
  await ctx.runJob(taskID, 2);

  const [, second] = ctx.readRequests('Count beans');

  expect(readWords(second)).toContain('Counted 40 beans.');
});
