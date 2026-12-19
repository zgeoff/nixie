import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { isOf, readWords, startTaskHost } from './start-task-host.ts';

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

test('it runs two tasks at once, each on the model its start named, and the conversation on its own', async () => {
  const ctx = await startTaskHost([
    { text: 'Counted 40 beans.', when: isOf('Count beans') },
    { text: 'Counted 9 pears.', when: isOf('Count pears') },
    { text: 'Noted.' },
    { text: 'Noted.' },
  ]);

  const started = await Promise.all([
    ctx.you.act('tasks.start', {
      name: 'Count beans',
      brief: 'Count the beans.',
      tools: ['time_now'],
      model: { provider: 'deployment', model: 'claude-haiku-5-5' },
    }),
    ctx.you.act('tasks.start', {
      name: 'Count pears',
      brief: 'Count the pears.',
      tools: ['time_now'],
      model: { provider: 'deployment', model: 'claude-sonnet-5-5' },
    }),
  ]);

  expect(started.map((result) => result.kind)).toStrictEqual(['done', 'done']);

  await waitFor(() => {
    expect([ctx.readModels('Count beans'), ctx.readModels('Count pears')]).toStrictEqual([
      ['claude-haiku-5-5'],
      ['claude-sonnet-5-5'],
    ]);
  });

  await waitFor(() => {
    expect(ctx.usedModels).toContain('orchard-large');
  });
});

test("it meters a task's dollars at the prices of its own model", async () => {
  const ctx = await startTaskHost([
    { text: 'Counted 40 beans.', when: (request) => request.system.includes('Count beans') },
    { text: 'Noted.' },
  ]);

  // The model that tasks run on has no price here, so only the named one lets a dollar limit start.
  const limits = { dollars: 5 };
  const task = { name: 'Count beans', brief: 'Count the beans.', tools: ['time_now'], limits };

  const unpriced = await ctx.you.act('tasks.start', task);

  const priced = await ctx.you.act('tasks.start', {
    ...task,
    model: { provider: 'deployment', model: 'claude-haiku-5-5' },
  });

  expect([unpriced.kind, priced.kind]).toStrictEqual(['refused', 'done']);
});
