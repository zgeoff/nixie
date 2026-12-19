import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { isOf, readWords, startTaskHost } from './start-task-host.ts';

test.each([
  { context: 'fresh', knows: false },
  { context: 'continuing', knows: true },
] as const)(
  'it opens the second run of a $context job with the first one known: $knows, and keeps both to read',
  async (row) => {
    const ctx = await startTaskHost([
      { text: 'Counted 40 beans.', when: isOf('Count beans') },
      { text: 'Counted 41 beans.', when: isOf('Count beans') },
      { text: 'Noted.' },
      { text: 'Noted.' },
    ]);

    const taskID = await ctx.schedule('Count beans', row.context);

    await ctx.runJob(taskID, 1);
    await ctx.runJob(taskID, 2);

    const [first, second] = ctx.readRequests('Count beans');

    const kept = await ctx.readTranscript(`tasks/${taskID}`);

    expect({
      knows: readWords(second).includes('Counted 40 beans.'),
      briefs: readWords(second).split('Count them.').length - 1,
      isSameCache: first?.cacheKey === second?.cacheKey,
      kept: ['Counted 40', 'Counted 41'].map((words) => JSON.stringify(kept).includes(words)),
    }).toStrictEqual({
      knows: row.knows,
      briefs: row.knows ? 2 : 1,
      isSameCache: row.knows,
      kept: [true, true],
    });
  },
);

test("it forgets every run of a fresh job with the job's task", async () => {
  const ctx = await startTaskHost([
    { text: 'Counted 40 beans.', when: isOf('Count beans') },
    { text: 'Counted 41 beans.', when: isOf('Count beans') },
    { text: 'Noted.' },
    { text: 'Noted.' },
  ]);

  const taskID = await ctx.schedule('Count beans', 'fresh');

  await ctx.runJob(taskID, 1);
  await ctx.runJob(taskID, 2);

  const jobs = await ctx.you.act('tasks.jobs', {});

  invariant(jobs.kind === 'done', 'the jobs read');

  const [job] = jobs.value.jobs;

  invariant(job !== undefined, 'the job is there');

  await ctx.you.act('tasks.forget-job', { jobID: job.jobID });

  const kept = await ctx.readTranscript(`tasks/${taskID}`);

  expect(JSON.stringify(kept)).not.toContain('Counted');
});

test('it opens a fresh run again without the runs before it, when something it read is forgotten', async () => {
  const held = Promise.withResolvers<void>();

  const ctx = await startTaskHost([
    { text: 'Counted 40 beans.', when: isOf('Count beans') },
    {
      calls: [{ name: 'memory_recall', input: { query: 'bean jar' } }],
      when: isOf('Count beans'),
    },
    { calls: [{ name: 'time_now', input: {} }], gate: held.promise, when: isOf('Count beans') },
    { text: 'Counted 41 beans.', when: isOf('Count beans') },
    { text: 'Noted.' },
    { text: 'Noted.' },
  ]);

  const taskID = await ctx.schedule('Count beans', 'fresh', ['memory_recall', 'time_now']);

  await ctx.runJob(taskID, 1);

  const jar = await ctx.you.act('memory.remember', {
    text: 'The bean jar is on the top shelf.',
    subject: 'owner',
  });

  invariant(jar.kind === 'done', 'the memory is kept');

  ctx.advanceToNextRun();

  // The forget lands after the recall and before the last request, which opens the transcript again.
  await waitFor(() => {
    expect(ctx.readRequests('Count beans')).toHaveLength(3);
  });

  await ctx.you.act('memory.forget', { item: jar.value.itemID, version: 1 });

  held.resolve();

  await ctx.waitForRuns(taskID, 2);

  const kept = await ctx.readTranscript(`tasks/${taskID}`);

  const last = readWords(ctx.readRequests('Count beans').at(-1));

  expect({
    isRenewed: kept.some((entry) => entry.kind === 'renewed'),
    brief: last.includes('Count them.'),
    first: last.includes('Counted 40'),
  }).toStrictEqual({ isRenewed: true, brief: true, first: false });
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

test('it tells one task what nixie remembers, and nothing to the task beside it', async () => {
  const ctx = await startTaskHost([
    { text: 'Counted 40 beans.', when: isOf('Count beans') },
    { text: 'Counted 9 pears.', when: isOf('Count pears') },
    { text: 'Hello.' },
    { text: 'Noted.' },
    { text: 'Noted.' },
  ]);

  const fact = 'The bean jar is on the top shelf.';

  await ctx.you.act('memory.remember', { text: fact, subject: 'owner', isPinned: true });
  await ctx.you.act('conversation.post', { text: 'Hello?' });

  for (const [name, memory] of [
    ['Count beans', 'read'],
    ['Count pears', 'none'],
  ] as const) {
    await ctx.you.act('tasks.start', { name, brief: 'Count them.', tools: ['time_now'], memory });
  }

  await waitFor(() => {
    expect([
      ctx.readRequests('Count beans').length,
      ctx.readRequests('Count pears').length,
    ]).toStrictEqual([1, 1]);
  });

  const told = [
    ctx.readRequests('Count beans')[0],
    ctx.readRequests('Count pears')[0],
    ctx.readRequests('').find((request) => readWords(request).includes('Hello?')),
  ].map((request) => readWords(request).includes(fact));

  expect(told).toStrictEqual([true, false, true]);
});
