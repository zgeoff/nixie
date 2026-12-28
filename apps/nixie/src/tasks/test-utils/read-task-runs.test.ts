import { expect, test } from 'bun:test';
import { collectTaskInputs } from './collect-task-inputs.ts';
import { countTaskRequests } from './count-task-requests.ts';
import { readTaskNotices } from './read-task-notices.ts';
import { readTaskRuns } from './read-task-runs.ts';
import { readTask } from './read-task.ts';
import { startTaskHost } from './start-task-host.ts';

function setupTest(policy: Pick<NonNullable<Parameters<typeof startTaskHost>[0]>, 'asks'> = {}) {
  return startTaskHost(policy);
}

test('it skips each time of a one-off that waits for something with no end, says so, and starts no other run', async () => {
  const ctx = await setupTest();

  const isSow = ctx.isFor('Sow');

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: {
            when: {
              on: 'time.repeats',
              match: {
                schedule: { repeat: { frequency: 'weekly', byDay: ['mon'], at: ['07:00'] } },
              },
            },
          },
        },
      ],
      when: isSow,
    },
    { text: 'Sown one row.', when: isSow },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['triggers_set'],
  });

  await ctx.pass(3_600_000);

  // The run read that its wait was set before its turn ended.
  const [, second] = ctx.requests.filter(isSow);
  const set = second?.messages.at(-1);

  await ctx.pass(86_400_000);
  await ctx.pass(86_400_000);

  const firstMs = ctx.startMs + 3_600_000;
  const skipped = { taskID, name: 'Sow', cameAtMs: null, missed: 0, reason: 'working' };

  expect({
    set,
    requests: countTaskRequests(ctx, 'Sow'),
    listed: await readTaskRuns(ctx, { taskID }),
    task: await readTask(ctx, taskID),
  }).toStrictEqual({
    set: expect.objectContaining({
      role: 'result',
      isError: false,
      text: expect.stringContaining('"isNew":true'),
    }),
    requests: 2,
    listed: {
      runs: [],
      passed: [
        { ...skipped, dueAtMs: firstMs + 2 * 86_400_000 },
        { ...skipped, dueAtMs: firstMs + 86_400_000 },
      ],
      cursor: null,
    },

    // What it said as it began to wait is no report.
    task: expect.objectContaining({
      state: 'waiting',
      report: null,
      waitsFor: [{ kind: 'trigger', what: 'something it set itself to wait for', sinceMs: null }],
    }),
  });
});

test('it shows the part of a run that has a price, and counts the answer that did not say what it used', async () => {
  const ctx = await setupTest();

  ctx.prices.dollarsEach = 0.1;

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    {
      text: 'Sown.',
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
      when: ctx.isFor('Sow'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const listed = await readTaskRuns(ctx, { taskID });

  expect(listed.runs).toStrictEqual([
    expect.objectContaining({ outcome: 'done', turns: 2, dollars: 0.1, unpriced: 1 }),
  ]);
});

test.each([
  { title: 'first', earlier: 0, used: { turns: 1, dollars: null, unpriced: 1 } },
  { title: 'second', earlier: 1, used: { turns: 2, dollars: 0.1, unpriced: 1 } },
])(
  'it counts the $title request, which a stop cuts, as one of no known cost, and once',
  async (row) => {
    const ctx = await setupTest();

    ctx.prices.dollarsEach = 0.1;

    const gate = Promise.withResolvers<void>();
    const usage = { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };

    ctx.script(
      ...Array.from({ length: row.earlier }, () => ({
        toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
        usage,
        when: ctx.isFor('Sow'),
      })),
      { text: 'Sown.', usage, gate: gate.promise, when: ctx.isFor('Sow') },
    );

    const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

    await ctx.act('tasks.stop', { taskID });

    const stopped = await readTaskRuns(ctx, { taskID });

    gate.resolve();

    await ctx.settle();

    const after = await readTaskRuns(ctx, { taskID });

    expect({ stopped: stopped.runs, after: after.runs }).toStrictEqual({
      stopped: [expect.objectContaining({ outcome: 'stopped', ...row.used })],
      after: stopped.runs,
    });
  },
);

test('it counts the request that an undo of a new task cuts as one of no known cost', async () => {
  const ctx = await setupTest();

  const never = Promise.withResolvers<void>().promise;

  await ctx.haveAssistantCall('tasks_create', {
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  ctx.script({ text: 'Sown.', gate: never, when: ctx.isFor('Sow') });

  await ctx.pass(3_600_000);

  const [notice] = await readTaskNotices(ctx);

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  const listed = await readTaskRuns(ctx);

  expect(listed.runs).toStrictEqual([
    expect.objectContaining({ outcome: 'stopped', turns: 1, dollars: null, unpriced: 1 }),
  ]);
});

test('it adds no request to a run that is stopped while none is out', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

  ctx.prices.dollarsEach = 0.1;

  const usage = { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      usage,
      when: ctx.isFor('Sow'),
    },
    { text: 'I asked.', usage, when: ctx.isFor('Sow') },
  );

  // Its card keeps the run open once its turn is over.
  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  await ctx.act('tasks.stop', { taskID });

  const listed = await readTaskRuns(ctx, { taskID });

  expect(listed.runs).toStrictEqual([
    expect.objectContaining({ outcome: 'stopped', turns: 2, dollars: 0.2, unpriced: 0 }),
  ]);
});

test.each([
  { title: 'has a price', dollarsEach: 2, used: { dollars: 122, unpriced: 0 } },
  { title: 'has no known price', dollarsEach: null, used: { dollars: null, unpriced: 61 } },
])('it never holds a long run whose model $title, and shows what it used', async (row) => {
  const ctx = await setupTest();

  ctx.prices.dollarsEach = row.dollarsEach;

  const usage = { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };
  const isForTask = ctx.isFor('Sow');

  // With 60 tool results the discarded work can grow a busy test process by over 200 MiB.
  // Collect it in batches while keeping the full transcript and every request.
  const acceptsTurn: typeof isForTask = (request) => {
    if (!isForTask(request)) {
      return false;
    }

    Bun.gc(true);

    return true;
  };

  ctx.script(
    ...Array.from({ length: 60 }, (_, index) => ({
      toolUses: [
        index === 59
          ? { name: 'yard_plant', input: { seed: 'peas' } }
          : { name: 'time_now', input: {} },
      ],
      usage,
      when: (index + 1) % 20 === 0 ? acceptsTurn : isForTask,
    })),
    { text: 'Sown.', usage, when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await readTask(ctx, taskID);
  const listed = await readTaskRuns(ctx, { taskID });

  const requests = ctx.requests.filter(isForTask);
  const results = requests.at(-1)?.messages.filter((message) => message.role === 'result');

  expect(requests).toHaveLength(61);

  expect(results?.map((result) => ({ name: result.name, isError: result.isError }))).toStrictEqual([
    ...Array.from({ length: 59 }, () => ({ name: 'time_now', isError: false })),
    { name: 'yard_plant', isError: false },
  ]);

  expect({ state: task.state, problem: task.problem, runs: listed.runs }).toStrictEqual({
    state: 'done',
    problem: null,
    runs: [expect.objectContaining({ outcome: 'done', turns: 61, ...row.used })],
  });
});

test('it counts no cost for a request that the provider refused, and goes on', async () => {
  const ctx = await setupTest();

  ctx.prices.dollarsEach = 0.1;

  ctx.script(
    {
      fail: { error: 'overloaded', detail: 'the queue is long', isFree: true },
      when: ctx.isFor('Sow'),
    },
    {
      text: 'Sown.',
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
      when: ctx.isFor('Sow'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  await ctx.pass(60_000);

  const listed = await readTaskRuns(ctx, { taskID });

  expect({ requests: countTaskRequests(ctx, 'Sow'), runs: listed.runs }).toStrictEqual({
    requests: 2,
    runs: [expect.objectContaining({ outcome: 'done', turns: 2, dollars: 0.1, unpriced: 0 })],
  });
});

test('it counts what a summary of the transcript costs in what the run used', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

  ctx.model.contextWindow = 1000;
  ctx.prices.dollarsEach = 0.5;

  const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      usage,
      when: ctx.isFor('Sow'),
    },
    { text: 'I asked.', usage, when: ctx.isFor('Sow') },
    { text: 'I asked to plant peas.', usage, when: ctx.isFor('Sow') },
    { text: 'Sown.', usage, when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  await ctx.answer('approve');

  const listed = await readTaskRuns(ctx, { taskID });

  expect({ requests: countTaskRequests(ctx, 'Sow'), runs: listed.runs }).toStrictEqual({
    requests: 4,
    runs: [expect.objectContaining({ outcome: 'done', dollars: 2 })],
  });
});

test('it counts no turn for a summary of the transcript that your stop cuts, and shows the task as asking the model', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

  ctx.model.contextWindow = 1000;
  ctx.prices.dollarsEach = 0.5;

  const gate = Promise.withResolvers<void>();
  const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      usage,
      when: ctx.isFor('Sow'),
    },
    { text: 'I asked.', usage, when: ctx.isFor('Sow') },
    { text: 'I asked to plant peas.', usage, gate: gate.promise, when: ctx.isFor('Sow') },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  await ctx.answer('approve');

  const during = await readTask(ctx, taskID);

  await ctx.act('tasks.stop', { taskID });

  gate.resolve();

  await ctx.settle();

  const listed = await readTaskRuns(ctx, { taskID });

  expect({
    requests: countTaskRequests(ctx, 'Sow'),
    during: { state: during.state, isAsking: during['isAsking'] },
    runs: listed.runs,
  }).toStrictEqual({
    requests: 3,
    during: { state: 'running', isAsking: true },
    runs: [expect.objectContaining({ outcome: 'stopped', turns: 2, dollars: 1, unpriced: 1 })],
  });
});

test('it ends a one-off once the wait it set itself lapses, and reports nothing it said before', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: { when: { on: 'post.arrived', match: {} }, until: '2027-03-02T20:00' },
        },
      ],
      when: ctx.isFor('Tiles'),
    },
    { text: 'No letter so far.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters about the tiles.',
    actions: ['post.arrived', 'triggers_set'],
  });

  await ctx.pass(119 * 60_000);

  const waiting = await readTask(ctx, taskID);

  await ctx.pass(2 * 60_000);

  const after = await readTask(ctx, taskID);
  const listed = await readTaskRuns(ctx, { taskID });

  expect({
    waiting: { state: waiting.state, report: waiting.report },
    after: { state: after.state, report: after.report, waitsFor: after.waitsFor },
    runs: listed.runs,
    heard: ctx.readConversationInput(),
  }).toStrictEqual({
    waiting: { state: 'waiting', report: null },
    after: { state: 'done', report: null, waitsFor: [] },
    runs: [expect.objectContaining({ outcome: 'done', turns: 2 })],
    heard: expect.stringContaining('The task "Tiles" finished and said nothing.'),
  });
});

test('it ends a one-off whose last turn ended silently once the wait it set itself lapses', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: { when: { on: 'post.arrived', match: {} }, until: '2027-03-02T20:00' },
        },
      ],
      when: ctx.isFor('Tiles'),
    },
    { toolUses: [{ name: 'turn_end_silently', input: {} }], when: ctx.isFor('Tiles') },
  );

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters about the tiles.',
    actions: ['post.arrived', 'triggers_set'],
  });

  await ctx.pass(119 * 60_000);

  const waiting = await readTask(ctx, taskID);

  await ctx.pass(2 * 60_000);

  const after = await readTask(ctx, taskID);
  const listed = await readTaskRuns(ctx, { taskID });

  expect({
    waiting: waiting.state,
    after: { state: after.state, report: after.report },
    runs: listed.runs,
  }).toStrictEqual({
    waiting: 'waiting',
    after: { state: 'done', report: null },
    runs: [expect.objectContaining({ outcome: 'done', turns: 2 })],
  });
});

test('it keeps a one-off with a schedule for its next start once the wait of one run lapses', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters about the tiles.',
    when: ctx.daily,
    actions: ['post.arrived', 'triggers_set'],
  });

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: { when: { on: 'post.arrived', match: {} }, until: '2027-03-02T20:00' },
        },
      ],
      when: ctx.isFor('Tiles'),
    },
    { text: 'No letter so far.', when: ctx.isFor('Tiles') },
  );

  await ctx.pass(3_600_000);
  await ctx.pass(61 * 60_000);

  const task = await readTask(ctx, taskID);
  const listed = await readTaskRuns(ctx, { taskID });

  expect({
    report: task.report,
    state: task.state,
    nextAtMs: task.nextAtMs,
    runs: listed.runs,
  }).toStrictEqual({
    report: null,
    state: 'waiting',
    nextAtMs: Date.parse('2027-03-03T19:00:00Z'),
    runs: [expect.objectContaining({ outcome: 'done' })],
  });
});

test('it keeps the run of a one-off open for what an operation waits for on its behalf, and goes on in it', async () => {
  const ctx = await setupTest();

  ctx.columns.set('tasks', [...(ctx.columns.get('tasks') ?? []), 'post.send']);

  ctx.script(
    {
      toolUses: [{ name: 'post_send', input: { box: 'red', to: 'robin', key: 'tiles' } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wrote to robin.', when: ctx.isFor('Tiles') },
    { text: 'Robin wrote back.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Tiles', brief: 'Ask robin about the tiles.' });
  const waiting = await readTask(ctx, taskID);
  const before = await readTaskRuns(ctx, { taskID });

  await ctx.takeInLetter('red', 'robin');

  const after = await readTask(ctx, taskID);
  const listed = await readTaskRuns(ctx, { taskID });

  expect({
    waiting: { state: waiting.state, waitsFor: waiting.waitsFor.map((one) => one.kind) },
    ended: before.runs,
    heard: collectTaskInputs(ctx, 'Tiles').at(-1),
    after: { state: after.state, waitsFor: after.waitsFor, report: after.report },
    told: ctx.readConversationInput(),
    runs: listed.runs,
    threads: await ctx.listTaskThreadIDs(),

    // The end of the task took the wait away.
    waits: await ctx.act('threads.list-waits', {}),
  }).toStrictEqual({
    waiting: { state: 'waiting', waitsFor: ['trigger'] },
    ended: [],
    heard: expect.stringContaining('Letter from robin'),
    after: { state: 'done', waitsFor: [], report: 'Robin wrote back.' },
    told: expect.stringContaining('Robin wrote back.'),
    runs: [expect.objectContaining({ outcome: 'done', turns: 3 })],
    threads: [expect.any(String)],
    waits: [],
  });
});

test('it wakes an ongoing task for each reply to one letter, and ends the run each time', async () => {
  const ctx = await setupTest();

  ctx.columns.set('tasks', [...(ctx.columns.get('tasks') ?? []), 'post.send']);

  ctx.script(
    {
      toolUses: [{ name: 'post_send', input: { box: 'red', to: 'robin', key: 'tiles' } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wrote to robin.', when: ctx.isFor('Tiles') },
    { text: 'Robin wrote back.', when: ctx.isFor('Tiles') },
    { text: 'Robin wrote again.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Follow the tiles.',
    ongoing: true,
  });

  await ctx.act('tasks.post', { to: taskID, text: 'Ask robin.' });
  await ctx.takeInLetter('red', 'robin');
  await ctx.takeInLetter('red', 'robin');

  const task = await readTask(ctx, taskID);
  const listed = await readTaskRuns(ctx, { taskID });

  expect({ runs: listed.runs.length, report: task.report }).toStrictEqual({
    runs: 3,
    report: 'Robin wrote again.',
  });
});

test.each([
  ['ongoing task', true],
  ['one-off', false],
])('it starts one run of an %s that reads both letters of one look', async (_kind, ongoing) => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters.',
    ongoing,
    actions: ['post.arrived'],
    when: { on: 'post.arrived', match: { box: 'red' } },
  });

  ctx.script(
    { text: 'I read the first.', when: ctx.isFor('Tiles') },
    { text: 'I read both.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.takeInLetter('red', 'robin', 'wren');

  const task = await readTask(ctx, taskID);
  const listed = await readTaskRuns(ctx, { taskID });

  expect({
    runs: listed.runs.length,
    report: task.report,
    letters: collectTaskInputs(ctx, 'Tiles').slice(-2),
  }).toStrictEqual({
    runs: 1,
    report: 'I read both.',
    letters: [
      expect.stringContaining('Letter from robin'),
      expect.stringContaining('Letter from wren'),
    ],
  });
});

test('it lists no report for a task run that said something while it waited, then failed or was stopped', async () => {
  const ctx = await setupTest();

  const wait = { name: 'triggers_set', input: { when: { on: 'post.arrived', match: {} } } };

  ctx.script(
    { toolUses: [wait], when: ctx.isFor('Peas') },
    { text: 'I wait for the post.', when: ctx.isFor('Peas') },
    { toolUses: [wait], when: ctx.isFor('Beans') },
    { text: 'I wait as well.', when: ctx.isFor('Beans') },
    { fail: { error: 'invalid_request', detail: 'the shed is locked' }, when: ctx.isFor('Peas') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const actions = ['triggers_set', 'post.arrived'];

  const peas = await ctx.createTask({ name: 'Peas', brief: 'Count peas.', actions });
  const beans = await ctx.createTask({ name: 'Beans', brief: 'Count beans.', actions });

  await ctx.act('tasks.stop', { taskID: beans });
  await ctx.takeInLetter('red', 'robin');
  await ctx.settle();

  const listed = await readTaskRuns(ctx);

  const failed = listed.runs.find((run) => run['taskID'] === peas);

  const whole = await readTaskRuns(ctx, { runID: failed?.runID });
  const task = await readTask(ctx, peas);

  expect({ runs: listed.runs, whole: whole.runs, report: task.report }).toStrictEqual({
    runs: expect.toIncludeSameMembers([
      expect.objectContaining({ taskID: beans, outcome: 'stopped', report: null }),
      expect.objectContaining({ taskID: peas, outcome: 'failed', report: null }),
    ]),
    whole: [expect.objectContaining({ taskID: peas, outcome: 'failed', report: null })],
    report: null,
  });
});

test('it lists the past runs with what each used and how it ended, and the times that were skipped', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'Sown one row.\nIt rained.', when: ctx.isFor('Sow') },
    {
      fail: { error: 'invalid_request', detail: 'the orchard is shut' },
      when: ctx.isFor('Sow'),
    },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const about = { type: 'tasks.task', id: taskID };

  await ctx.pass(3_600_000);
  await ctx.act('kernel.pause', { only: about });
  await ctx.pass(86_400_000);
  await ctx.act('kernel.resume', { only: about });
  await ctx.pass(86_400_000);

  const listed = await readTaskRuns(ctx);
  const failed = await readTaskRuns(ctx, { outcome: 'failed' });
  const whole = await readTaskRuns(ctx, { runID: listed.runs.at(-1)?.runID });
  const mixed = await ctx.attempt('tasks.runs', { runID: listed.runs[0]?.runID, taskID });

  expect({
    listed,
    failed: failed.runs.length,
    whole: whole.runs,
    mixed: mixed.kind,
  }).toStrictEqual({
    listed: {
      runs: [
        expect.objectContaining({
          taskID,
          name: 'Sow',
          outcome: 'failed',
          failure: expect.stringContaining('the orchard is shut'),
          startedBy: {
            on: 'time.repeats',
            dueAtMs: ctx.startMs + 3_600_000 + 2 * 86_400_000,
            isLate: false,
          },
        }),
        expect.objectContaining({
          outcome: 'done',
          failure: null,
          turns: 1,
          report: 'Sown one row.',
          isReportCut: true,
        }),
      ],
      passed: [
        {
          taskID,
          name: 'Sow',
          dueAtMs: ctx.startMs + 3_600_000 + 86_400_000,
          cameAtMs: null,
          missed: 0,
          reason: 'held',
        },
      ],
      cursor: null,
    },
    failed: 1,
    whole: [expect.objectContaining({ report: 'Sown one row.\nIt rained.', isReportCut: false })],
    mixed: 'invalid',
  });
});

test('it says that a start came late after nixie was off', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  ctx.script({ text: 'Sown.', when: ctx.isFor('Sow') });

  await ctx.sleep(2 * 3_600_000);

  const listed = await readTaskRuns(ctx, { taskID });

  expect(listed).toMatchObject({
    runs: [{ startedBy: { dueAtMs: ctx.startMs + 3_600_000, isLate: true } }],
    passed: [{ dueAtMs: ctx.startMs + 3_600_000, cameAtMs: ctx.startMs + 7_200_000 }],
  });
});

test('it lists a time once that came late and found the task paused', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.sleep(2 * 3_600_000);

  const listed = await readTaskRuns(ctx, { taskID });

  expect(listed.passed).toStrictEqual([
    {
      taskID,
      name: 'Sow',
      dueAtMs: ctx.startMs + 3_600_000,
      cameAtMs: ctx.startMs + 7_200_000,
      missed: 0,
      reason: 'held',
    },
  ]);
});

test('it leaves alone a one-off run that woke and works when its next time comes', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Order tiles.',
    when: ctx.daily,
    actions: ['triggers_set', 'post.arrived'],
  });

  ctx.script(
    {
      toolUses: [{ name: 'triggers_set', input: { when: { on: 'post.arrived', match: {} } } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wait for a letter.', when: ctx.isFor('Tiles') },
    { text: 'The tiles are green.', gate: gate.promise, when: ctx.isFor('Tiles') },
  );

  await ctx.pass(3_600_000);
  await ctx.pass(86_400_000 - 60_000);
  await ctx.takeInLetter('red', 'robin');
  await ctx.settle();

  const woken = await readTask(ctx, taskID);

  await ctx.pass(60_000);

  const due = await readTaskRuns(ctx, { taskID });

  gate.resolve();

  await ctx.settle();

  // The time that came while it worked comes again, and finds it waiting for the next letter.
  await ctx.pass(15 * 60_000);

  const after = await readTaskRuns(ctx, { taskID });
  const waiting = await readTask(ctx, taskID);

  expect({
    woken: woken.state,
    due,
    after,
    waiting,
    threads: await ctx.listTaskThreadIDs(),
  }).toStrictEqual({
    woken: 'running',
    due: { runs: [], passed: [], cursor: null },
    after: {
      runs: [],
      passed: [expect.objectContaining({ taskID, reason: 'working' })],
      cursor: null,
    },
    waiting: expect.objectContaining({ state: 'waiting', report: null }),
    threads: [expect.any(String)],
  });
});

test('it hands a one-off that started on a quiet conversation the next quiet, though it waits for something else', async () => {
  const ctx = await setupTest();

  const isSow = ctx.isFor('Sow');

  ctx.script(
    {
      toolUses: [{ name: 'triggers_set', input: { when: { on: 'post.arrived', match: {} } } }],
      when: isSow,
    },
    { text: 'I wait for a letter.', when: isSow },
    { text: 'No letter came, so I sowed.', when: isSow },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: { on: 'conversation.quiet', match: { from: '01:00', to: '05:00', quietMinutes: 30 } },
    actions: ['conversation.quiet', 'triggers_set', 'post.arrived'],
  });

  await ctx.pass(7 * 3_600_000 + 60_000);

  const waiting = countTaskRequests(ctx, 'Sow');

  await ctx.pass(86_400_000);

  const after = await readTaskRuns(ctx, { taskID });

  expect({
    waiting,
    passed: after.passed,
    requests: countTaskRequests(ctx, 'Sow'),
    threads: await ctx.listTaskThreadIDs(),
  }).toStrictEqual({
    waiting: 2,
    passed: [],
    requests: 3,
    threads: [expect.any(String)],
  });
});

test('it lets a one-off that asked go on, and starts it anew only once it has reported', async () => {
  const ctx = await setupTest();

  const isSow = ctx.isFor('Sow');

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: 'conversation', text: 'Which bed?', asks: true } },
        { name: 'triggers_set', input: { when: { on: 'post.arrived', match: {} } } },
      ],
      when: isSow,
    },
    { text: 'I wait.', when: isSow },
    { text: 'Let me think.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.pass(3_600_000);
  await ctx.pass(86_400_000);

  const waiting = {
    requests: countTaskRequests(ctx, 'Sow'),
    threads: await ctx.listTaskThreadIDs(),
  };

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: shortID, text: 'The long bed.' } }],
      when: ctx.isForConversation,
    },
    { text: 'Told it.', when: ctx.isForConversation },
    { text: 'Sown in the long bed.', when: isSow },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Sown again.', when: isSow },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.post({ text: 'The long bed.' });
  await ctx.pass(60_000);

  const after = await readTaskRuns(ctx, { taskID });
  const threads = await ctx.listTaskThreadIDs();

  expect({
    waiting,
    after: after.runs.map((run) => run['report']),
    threads: threads.length,
  }).toStrictEqual({
    waiting: { requests: 2, threads: [expect.any(String)] },
    after: ['Sown again.', 'Sown in the long bed.'],
    threads: 2,
  });
});

test('it keeps a task waiting for the answer to a question that came past the wake limit and woke nobody', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.set-wake-limit', { times: 1 });

  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', ongoing: true, actions: [] });

  const keeper = await ctx.createTask({
    name: 'Keeper',
    brief: 'Keep the shed.',
    ongoing: true,
    actions: [],
  });

  const sowID = await ctx.readShortID({ type: 'tasks.task', id: sow });
  const keeperID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'Sow them.' } }],
      when: ctx.isFor('Keeper'),
    },
    { text: 'I told it.', when: ctx.isFor('Keeper') },
    {
      toolUses: [
        { name: 'tasks_message', input: { to: keeperID, text: 'Is it dry?', asks: true } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: keeper, text: 'Start.' });

  const asker = await readTask(ctx, sow);
  const listed = await readTaskRuns(ctx, { taskID: sow });

  expect({
    asked: countTaskRequests(ctx, 'Keeper'),
    waitsFor: asker.waitsFor,
    ended: listed.runs,
  }).toStrictEqual({
    asked: 2,
    waitsFor: [{ kind: 'answer', what: 'Keeper', sinceMs: ctx.startMs }],
    ended: [],
  });
});

test('it lists the runs and the skipped times of one task, from a time on, one that ended just then among them', async () => {
  const ctx = await setupTest();

  const daily = { when: ctx.daily, actions: [] };

  const sow = await ctx.createTask({ ...daily, name: 'Sow', brief: 'Sow peas.' });

  await ctx.createTask({ ...daily, name: 'Dig', brief: 'Dig a bed.' });

  ctx.script(
    { text: 'Sown one row.', when: ctx.isFor('Sow') },
    { text: 'Sown two rows.', when: ctx.isFor('Sow') },
    { text: 'Dug one bed.', when: ctx.isFor('Dig') },
    { text: 'Dug two beds.', when: ctx.isFor('Dig') },
    { text: 'Dug three beds.', when: ctx.isFor('Dig') },
  );

  const only = { type: 'tasks.task', id: sow };

  await ctx.act('kernel.pause', { only });
  await ctx.pass(3_600_000);
  await ctx.act('kernel.resume', { only });
  await ctx.pass(86_400_000);
  await ctx.pass(86_400_000);

  const secondMs = ctx.startMs + 3_600_000 + 86_400_000;

  const own = await readTaskRuns(ctx, { taskID: sow });
  const since = await readTaskRuns(ctx, { taskID: sow, since: secondMs });
  const later = await readTaskRuns(ctx, { since: secondMs + 1 });

  expect({ own, since, later }).toStrictEqual({
    own: {
      runs: [
        expect.objectContaining({ report: 'Sown two rows.' }),
        expect.objectContaining({ report: 'Sown one row.', endedAtMs: secondMs }),
      ],
      passed: [expect.objectContaining({ taskID: sow, reason: 'held' })],
      cursor: null,
    },
    since: {
      runs: [
        expect.objectContaining({ report: 'Sown two rows.' }),
        expect.objectContaining({ report: 'Sown one row.' }),
      ],
      passed: [],
      cursor: null,
    },
    later: {
      runs: expect.toIncludeSameMembers([
        expect.objectContaining({ report: 'Sown two rows.' }),
        expect.objectContaining({ report: 'Dug three beds.' }),
      ]),
      passed: [],
      cursor: null,
    },
  });
});

test('it leaves a run that works out of the past ones, and finds those that you stopped', async () => {
  const ctx = await setupTest();

  const never = Promise.withResolvers<void>().promise;

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'one', gate: never, when: ctx.isFor('Dig') },
    { text: 'two', gate: never, when: ctx.isFor('Prune') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  await ctx.createTask({ name: 'Dig', brief: 'Dig a bed.' });

  const pruning = await ctx.createTask({ name: 'Prune', brief: 'Prune figs.' });

  await ctx.act('tasks.stop', { taskID: pruning });

  const all = await readTaskRuns(ctx);
  const stopped = await readTaskRuns(ctx, { outcome: 'stopped' });

  expect({ all: all.runs, stopped: stopped.runs }).toStrictEqual({
    all: [
      expect.objectContaining({ name: 'Prune', outcome: 'stopped' }),
      expect.objectContaining({ name: 'Sow', outcome: 'done' }),
    ],
    stopped: [expect.objectContaining({ name: 'Prune' })],
  });
});

test('it lists no report for a run in which an ongoing task ended itself', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [{ name: 'tasks_end', input: { reason: 'The peas are in.' } }],
      when: ctx.isFor('Sow'),
    },
    { text: 'Over.', when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', ongoing: true });

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });

  const listed = await readTaskRuns(ctx);

  expect(listed.runs).toStrictEqual([
    expect.objectContaining({ taskID, outcome: 'done', report: null }),
  ]);
});

test('it keeps the next time of a one-off until the late start after an outage is done, and runs one at a time', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['19:00', '20:01'] } } },
    },
    actions: [],
  });

  ctx.script(
    { text: 'Sown late.', gate: gate.promise, when: ctx.isFor('Sow') },
    { text: 'Sown after.', when: ctx.isFor('Sow') },
  );

  await ctx.sleep(2 * 3_600_000);
  await ctx.pass(60_000);

  const during = countTaskRequests(ctx, 'Sow');

  const threads = await ctx.listTaskThreadIDs();

  gate.resolve();

  await ctx.settle();
  await ctx.pass(15 * 60_000);

  const listed = await readTaskRuns(ctx, { taskID });

  expect({ during, threads: threads.length, runs: listed.runs }).toStrictEqual({
    during: 1,
    threads: 1,
    runs: [
      expect.objectContaining({ report: 'Sown after.' }),
      expect.objectContaining({
        report: 'Sown late.',
        startedBy: { on: 'time.repeats', dueAtMs: ctx.startMs + 3_600_000, isLate: true },
      }),
    ],
  });
});
