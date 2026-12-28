import { expect, test } from 'bun:test';
import { z } from 'zod';
import { collectTaskInputs } from './collect-task-inputs.ts';
import { countTaskRequests } from './count-task-requests.ts';
import { readTask } from './read-task.ts';
import { startTaskHost } from './start-task-host.ts';

async function setupTest(
  policy: Pick<NonNullable<Parameters<typeof startTaskHost>[0]>, 'asks'> = {},
) {
  const host = await startTaskHost(policy);

  return {
    ...host,
    forgetQuestion: async (keeper: string) => {
      const read = await host.act('threads.read', {
        threadID: `tasks/${keeper}`,
        include: ['others'],
      });

      const entry = z.looseObject({ messageID: z.string() });
      const page = z.object({ entries: z.array(entry) });
      const question = entry.parse(page.parse(read).entries.at(-1));

      const erased = await host.act('kernel.forget', {
        subject: { type: 'threads.message', id: question.messageID },
      });

      z.object({ erasedEvents: z.int().positive() }).parse(erased);
    },
  };
}

test('it starts a one-off now, reports to the conversation and ends', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'The steel one is quieter.', when: ctx.isFor('Compare kettles') },
    { text: 'Get the steel one.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Compare kettles', brief: 'Compare two kettles.' });
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  expect({
    brief: collectTaskInputs(ctx, 'Compare kettles'),
    heard: ctx.readConversationInput(),
    task: await readTask(ctx, taskID),
  }).toStrictEqual({
    brief: [
      expect.stringMatching(/^<owner-message [^>]*>\nCompare two kettles\.\n<\/owner-message>$/u),
    ],
    heard: expect.stringContaining(
      `\nReport from the task "Compare kettles" (\`${shortID}\`):\n\nThe steel one is quieter.\n`,
    ),
    task: expect.objectContaining({ state: 'done', report: 'The steel one is quieter.' }),
  });
});

test('it gives each firing of a one-off a clean thread, with its brief first', async () => {
  const ctx = await setupTest();

  const isSow = ctx.isFor('Sow');

  ctx.script(
    { text: 'Sown one row.', when: isSow },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Sown two rows.', when: isSow },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.pass(3_600_000);
  await ctx.pass(86_400_000);

  const inputs = collectTaskInputs(ctx, 'Sow');

  expect({
    requests: countTaskRequests(ctx, 'Sow'),
    inputs,
    task: await readTask(ctx, taskID),
  }).toStrictEqual({
    requests: 2,
    inputs: [
      expect.stringContaining('Sow peas.'),
      expect.stringContaining(
        'The start before this one was at 2027-03-02T19:00:00+00:00 (Tuesday). This start is at 2027-03-03T19:00:00+00:00 (Wednesday).',
      ),
      expect.any(String),
    ],
    task: expect.objectContaining({
      state: 'waiting',
      report: 'Sown two rows.',
      nextAtMs: ctx.startMs + 3_600_000 + 172_800_000,
    }),
  });
});

test('it keeps the time that comes while a run of a one-off waits for your answer, and gives it a clean thread after', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

  const isSow = ctx.isFor('Sow');

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: isSow },
    { text: 'Asked.', when: isSow },
    { text: 'Sown one row.', when: isSow },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Sown two rows.', when: isSow },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    actions: ['yard.plant'],
    when: { on: 'time.repeats', match: { schedule: { repeat: { frequency: 'hourly' } } } },
  });

  await ctx.pass(3_600_000);
  await ctx.pass(3_600_000);

  const during = countTaskRequests(ctx, 'Sow');

  await ctx.answer('approve');
  await ctx.pass(600_000);

  expect({
    during,
    after: countTaskRequests(ctx, 'Sow'),
    inputs: collectTaskInputs(ctx, 'Sow'),
    task: await readTask(ctx, taskID),
  }).toStrictEqual({
    during: 2,
    after: 4,
    inputs: [
      expect.stringContaining('Sow peas.'),
      expect.stringContaining('The start before this one was at 2027-03-02T19:00:00+00:00'),
      expect.stringContaining('2027-03-02T20:00:00+00:00'),
    ],
    task: expect.objectContaining({ state: 'waiting', report: 'Sown two rows.' }),
  });
});

test('it keeps a run open while its question waits, and goes on with the answer', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'I asked.', when: ctx.isFor('Sow') },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const waiting = await readTask(ctx, taskID);

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.answer('approve');

  expect({
    waiting: waiting.state,
    told: collectTaskInputs(ctx, 'Sow').at(-1),
    after: await readTask(ctx, taskID),
  }).toStrictEqual({
    waiting: 'waiting',
    told: expect.stringMatching(
      /\nYour call to yard_plant \(`act_\w+`\) is done\. Your human approved it at Tue 2 Mar, 18:00, London\.\n"planted peas"\n/u,
    ),
    after: expect.objectContaining({ state: 'done', report: 'Sown.' }),
  });
});

test("it starts a task without a server's tool that has gone, and says so", async () => {
  const ctx = await setupTest();

  const garden = { name: 'garden', words: ['dig', 'weed'] };

  await ctx.act('market.open', garden);

  const taskID = await ctx.createTask({
    name: 'Dig',
    brief: 'Dig a bed.',
    actions: ['garden.dig', 'yard_plant'],
    when: ctx.daily,
  });

  await ctx.act('market.close', garden);

  ctx.script(
    { text: 'No spade.', when: ctx.isFor('Dig') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const task = await readTask(ctx, taskID);

  await ctx.act('market.open', garden);

  const back = await readTask(ctx, taskID);

  expect({
    inputs: collectTaskInputs(ctx, 'Dig'),
    problem: task.problem,
    back: back.problem,
  }).toStrictEqual({
    inputs: [
      expect.stringContaining('garden.dig is gone: its server no longer lists it.'),
      expect.stringContaining('Dig a bed.'),
      expect.stringContaining('This is the first start'),
      expect.any(String),
    ],
    problem: 'garden.dig is gone: its server no longer lists it.',
    back: null,
  });
});

test('it starts an ongoing task whose tool nixie no longer has, and says so', async () => {
  const ctx = await setupTest();

  await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    actions: ['yard_plant', 'time_now'],
    when: ctx.daily,
  });

  const kept = ctx.columns.get('tasks') ?? [];

  ctx.columns.set(
    'tasks',
    kept.filter((name) => name !== 'yard.plant'),
  );

  ctx.script(
    { text: 'Two.', when: ctx.isFor('Peas') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  expect(collectTaskInputs(ctx, 'Peas')).toStrictEqual([
    expect.stringContaining('yard.plant is gone: nixie no longer has it.'),
    expect.stringContaining('Count peas.'),
    expect.stringContaining('This is the first start'),
    expect.any(String),
  ]);
});

test('it holds a task that asks the conversation until the answer comes, and shows whom it waits for', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: 'conversation', text: 'Which peas?', asks: true } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    { text: 'I will ask.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const waiting = await readTask(ctx, taskID);
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  ctx.script({ text: 'Sown the green ones.', when: ctx.isFor('Sow') });

  await ctx.haveAssistantCall('tasks_message', { to: shortID, text: 'The green ones.' });

  const after = await readTask(ctx, taskID);

  expect({
    waiting: { state: waiting.state, waitsFor: waiting.waitsFor, report: waiting.report },
    heard: collectTaskInputs(ctx, 'Sow').at(-1),
    after: { state: after.state, waitsFor: after.waitsFor, report: after.report },
  }).toStrictEqual({
    waiting: {
      state: 'waiting',
      waitsFor: [{ kind: 'answer', what: 'the conversation', sinceMs: ctx.startMs }],
      report: null,
    },
    heard: expect.stringContaining('The green ones.'),
    after: { state: 'done', waitsFor: [], report: 'Sown the green ones.' },
  });
});

test.each([
  ['in words that are no message to the asker', 'It is dry.'],
  ['with nothing to say', ''],
])(
  'it leaves a question open when an ongoing task ends its run %s, until a message',
  async (_title, reply) => {
    const ctx = await setupTest();

    const keeper = await ctx.createTask({
      name: 'Keeper',
      brief: 'Keep the shed.',
      ongoing: true,
      actions: [],
    });

    const keeperID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

    ctx.script(
      {
        toolUses: [
          { name: 'tasks_message', input: { to: keeperID, text: 'Is it dry?', asks: true } },
        ],
        when: ctx.isFor('Sow'),
      },
      { text: 'I wait.', when: ctx.isFor('Sow') },
      { text: reply, when: ctx.isFor('Keeper') },
    );

    const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
    const asker = await readTask(ctx, sow);
    const asked = await readTask(ctx, keeper);

    const requests = countTaskRequests(ctx, 'Sow');

    const sowID = await ctx.readShortID({ type: 'tasks.task', id: sow });

    ctx.script(
      {
        toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'It is dry.' } }],
        when: ctx.isFor('Keeper'),
      },
      { text: 'I told it.', when: ctx.isFor('Keeper') },
      { text: 'Sown.', when: ctx.isFor('Sow') },
    );

    await ctx.act('tasks.post', { to: keeper, text: 'Answer it.' });

    const after = await readTask(ctx, sow);

    expect({
      asker: { state: asker.state, waitsFor: asker.waitsFor },
      asked: { state: asked.state, waitedForBy: asked.waitedForBy },
      requests,
      heard: collectTaskInputs(ctx, 'Sow').slice(1),
      after: { state: after.state, waitsFor: after.waitsFor, report: after.report },
    }).toStrictEqual({
      asker: {
        state: 'waiting',
        waitsFor: [{ kind: 'answer', what: 'Keeper', sinceMs: ctx.startMs }],
      },
      asked: { state: 'waiting', waitedForBy: [{ taskID: sow, name: 'Sow' }] },
      requests: 2,
      heard: [expect.stringContaining('Message from the task "Keeper":\n\nIt is dry.')],
      after: { state: 'done', waitsFor: [], report: 'Sown.' },
    });
  },
);

test('it tells a task that asked a one-off once that one is done without a message to it', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Counting.', when: ctx.isFor('Count'), gate: gate.promise });

  const count = await ctx.createTask({ name: 'Count', brief: 'Count peas.' });
  const countID = await ctx.readShortID({ type: 'tasks.task', id: count });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: countID, text: 'How many?', asks: true } }],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    { text: 'Nine peas.', when: ctx.isFor('Count') },
    { text: 'Sown nine.', when: ctx.isFor('Sow') },
  );

  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  gate.resolve();

  await ctx.settle();

  const after = await readTask(ctx, sow);

  expect({ heard: collectTaskInputs(ctx, 'Sow').slice(1), report: after.report }).toStrictEqual({
    heard: [
      expect.stringContaining(
        'The task "Count" that you asked finished without answering, so no answer will come.',
      ),
    ],
    report: 'Sown nine.',
  });
});

test('it tells a task that asked once the one it asked ends itself, and wakes it', async () => {
  const ctx = await setupTest();

  const keeper = await ctx.createTask({
    name: 'Keeper',
    brief: 'Keep the shed.',
    ongoing: true,
    actions: [],
  });

  const keeperID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: keeperID, text: 'Is it dry?', asks: true } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    {
      toolUses: [{ name: 'tasks_end', input: { reason: 'The shed is sold.' } }],
      when: ctx.isFor('Keeper'),
    },
    { text: 'It is dry.', when: ctx.isFor('Keeper') },
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const after = await readTask(ctx, sow);

  expect({ heard: collectTaskInputs(ctx, 'Sow').slice(1), report: after.report }).toStrictEqual({
    heard: [
      expect.stringContaining(
        'The task "Keeper" that you asked ended itself, so no answer will come.',
      ),
    ],
    report: 'Sown.',
  });
});

test.each([
  {
    title: 'is stopped',
    end: 'tasks.stop',
    heard: 'The task "Keeper" that you asked was stopped, so no answer will come.',
  },
  {
    title: 'is forgotten',
    end: 'tasks.forget',
    heard: 'A task that you asked was removed, so no answer will come.',
  },
])('it tells a task that the one it asked $title, and wakes it', async (row) => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

  const keeper = await ctx.createTask({
    name: 'Keeper',
    brief: 'Keep the shed.',
    ongoing: true,
    actions: ['yard_plant'],
  });

  const keeperID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: keeperID, text: 'Is it dry?', asks: true } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },

    // The card keeps its run open, and so the question.
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Keeper') },
    { text: 'Let me look.', when: ctx.isFor('Keeper') },
  );

  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  ctx.script({ text: 'Sown anyway.', when: ctx.isFor('Sow') });

  await ctx.act(row.end, { taskID: keeper });

  const after = await readTask(ctx, sow);

  expect({
    heard: collectTaskInputs(ctx, 'Sow').at(-1),
    state: after.state,
    report: after.report,
  }).toStrictEqual({
    heard: expect.stringContaining(row.heard),
    state: 'done',
    report: 'Sown anyway.',
  });
});

test('it tells a task that asked a repeating one-off once the run that heard it fails', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Counted.', when: ctx.isFor('Count'), gate: gate.promise });

  const count = await ctx.createTask({
    name: 'Count',
    brief: 'Count peas.',
    when: ctx.daily,
    actions: [],
  });

  const countID = await ctx.readShortID({ type: 'tasks.task', id: count });

  await ctx.pass(3_600_000);

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: countID, text: 'How many?', asks: true } }],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    {
      fail: { error: 'invalid_request', detail: 'the peas rolled away' },
      when: ctx.isFor('Count'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Sown anyway.', when: ctx.isFor('Sow') },
  );

  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  gate.resolve();

  await ctx.settle();

  const after = await readTask(ctx, sow);

  expect({ heard: collectTaskInputs(ctx, 'Sow').at(-1), state: after.state }).toStrictEqual({
    heard: expect.stringContaining(
      'The task "Count" that you asked failed, so no answer will come. Go on without it.',
    ),
    state: 'done',
  });
});

test('it tells a task that asked an ongoing one whose run fails', async () => {
  const ctx = await setupTest();

  const keeper = await ctx.createTask({
    name: 'Keeper',
    brief: 'Keep the shed.',
    ongoing: true,
    actions: [],
  });

  const keeperID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: keeperID, text: 'Is it dry?', asks: true } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    {
      fail: { error: 'invalid_request', detail: 'the shed is locked' },
      when: ctx.isFor('Keeper'),
    },
    { text: 'Sown anyway.', when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const after = await readTask(ctx, sow);

  expect({ heard: collectTaskInputs(ctx, 'Sow').at(-1), report: after.report }).toStrictEqual({
    heard: expect.stringContaining(
      'The task "Keeper" that you asked failed, so no answer will come.',
    ),
    report: 'Sown anyway.',
  });
});

test('it tells a task that asked once its question was forgotten before the asked run read it', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.set-wake-limit', { times: 1 });

  const gate = Promise.withResolvers<void>();

  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', ongoing: true, actions: [] });
  const sowID = await ctx.readShortID({ type: 'tasks.task', id: sow });

  const keeper = await ctx.createTask({
    name: 'Keeper',
    brief: 'Keep the shed.',
    ongoing: true,
    actions: [],
  });

  const keeperID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'Sow them.' } }],
      when: ctx.isFor('Keeper'),
    },
    { text: 'I sweep.', when: ctx.isFor('Keeper'), gate: gate.promise },
    {
      toolUses: [
        { name: 'tasks_message', input: { to: keeperID, text: 'Is it dry?', asks: true } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    { text: 'Sown anyway.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: keeper, text: 'Start.' });
  await ctx.forgetQuestion(keeper);

  gate.resolve();

  await ctx.settle();

  const after = await readTask(ctx, sow);

  expect({ heard: collectTaskInputs(ctx, 'Sow').at(-1), report: after.report }).toStrictEqual({
    heard: expect.stringContaining(
      'The task "Keeper" that you asked finished without answering, so no answer will come.',
    ),
    report: 'Sown anyway.',
  });
});

test('it lets an ongoing task answer later when its question was forgotten after it read it', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  const keeper = await ctx.createTask({
    name: 'Keeper',
    brief: 'Keep the shed.',
    ongoing: true,
    actions: [],
  });

  const keeperID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: keeperID, text: 'Is it dry?', asks: true } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    { text: 'I will check.', when: ctx.isFor('Keeper'), gate: gate.promise },
  );

  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const sowID = await ctx.readShortID({ type: 'tasks.task', id: sow });

  const heard = collectTaskInputs(ctx, 'Keeper').at(-1);

  await ctx.forgetQuestion(keeper);

  gate.resolve();

  await ctx.settle();
  await ctx.rebuildOnRestart();
  await ctx.sleep(1);

  const waiting = await readTask(ctx, sow);

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'It is dry.' } }],
      when: ctx.isFor('Keeper'),
    },
    { text: 'I told it.', when: ctx.isFor('Keeper') },
    { text: 'Sown.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: keeper, text: 'Answer it.' });

  const after = await readTask(ctx, sow);

  expect({
    heard,
    waits: waiting.waitsFor,
    answer: collectTaskInputs(ctx, 'Sow').at(-1),
    report: after.report,
  }).toStrictEqual({
    heard: expect.stringContaining('Is it dry?'),
    waits: [{ kind: 'answer', what: 'Keeper', sinceMs: ctx.startMs }],
    answer: expect.stringContaining('It is dry.'),
    report: 'Sown.',
  });
});

test('it starts a task for a letter it names, and lets a one-off wait for the next one partway', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters about the tiles.',
    actions: ['post.arrived', 'triggers_set'],
    when: { on: 'post.arrived', match: { box: 'red' } },
  });

  // Another box than the one that starts the task, so only this wait takes a letter from it.
  const wait = { on: 'post.arrived', match: { box: 'green' } };

  ctx.script(
    {
      toolUses: [{ name: 'triggers_set', input: { when: wait, until: '2027-03-03T18:00' } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wait for the next letter.', when: ctx.isFor('Tiles') },
  );

  await ctx.takeInLetter('blue', 'wren');

  const blue = countTaskRequests(ctx, 'Tiles');

  await ctx.takeInLetter('red', 'robin');

  const waiting = await readTask(ctx, taskID);

  ctx.script(
    { text: 'The tiles are green.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.takeInLetter('green', 'finch');
  await ctx.pass(15 * 60_000);

  expect({
    blue,
    waiting: {
      state: waiting.state,
      report: waiting.report,
      waitsFor: waiting.waitsFor,
      words: waiting.startsWhen,
    },
    heard: collectTaskInputs(ctx, 'Tiles').at(-1),
    threads: await ctx.listTaskThreadIDs(),
  }).toStrictEqual({
    blue: 0,
    waiting: {
      state: 'waiting',
      report: null,
      waitsFor: [{ kind: 'trigger', what: 'something it set itself to wait for', sinceMs: null }],

      // The trigger has no words of its own, so its description stands in.
      words: 'post.arrived comes',
    },

    // The second letter went on with the run that waited for it, and started no other.
    heard: expect.stringContaining('Letter from finch'),
    threads: [expect.any(String)],
  });
});

test('it tells the task that started a one-off once the wait of the one-off lapses', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'tasks_create',
          input: {
            name: 'Tiles',
            brief: 'Read the letters.',
            actions: ['post.arrived', 'triggers_set'],
          },
        },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'Tiles works on it.', when: ctx.isFor('Garden') },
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
    { text: 'So no letter came.', when: ctx.isFor('Garden') },
  );

  await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    ongoing: true,
    when: { on: 'post.arrived', match: { box: 'blue' } },
    actions: ['post.arrived', 'triggers_set', 'tasks_create'],
  });

  await ctx.takeInLetter('blue', 'wren');

  const before = countTaskRequests(ctx, 'Garden');

  await ctx.pass(121 * 60_000);

  expect({
    before,
    after: countTaskRequests(ctx, 'Garden'),
    heard: collectTaskInputs(ctx, 'Garden').at(-1),
  }).toStrictEqual({
    before: 2,
    after: 3,
    heard: expect.stringContaining('No letter so far.'),
  });
});

test('it stops the wait with no end of a one-off you write to, tells it so, and ends it with its answer', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        { name: 'triggers_set', input: { when: { on: 'post.arrived', match: { box: 'red' } } } },
      ],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wait for letters.', when: ctx.isFor('Tiles') },
    { text: 'I stopped looking.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Tiles', brief: 'Read the letters.' });
  const waiting = await readTask(ctx, taskID);

  await ctx.act('tasks.post', { to: taskID, text: 'Never mind the letters.' });

  const after = await readTask(ctx, taskID);

  const read = collectTaskInputs(ctx, 'Tiles').join('\n');

  expect({
    waiting: waiting.state,
    read,
    after: { state: after.state, report: after.report, waitsFor: after.waitsFor },
    told: ctx.readConversationInput(),
  }).toStrictEqual({
    waiting: 'waiting',
    read: expect.toIncludeMultiple([
      'nixie stopped your trigger that had no end',
      'Never mind the letters.',
    ]),
    after: { state: 'done', report: 'I stopped looking.', waitsFor: [] },
    told: expect.stringContaining('I stopped looking.'),
  });
});

test('it leaves a one-off waiting after your message for a time and for a letter until a time', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: { when: { on: 'time.at', match: { at: '2027-03-03T19:00' } } },
        },
        {
          name: 'triggers_set',
          input: { when: { on: 'post.arrived', match: {} }, until: '2027-03-03T18:00' },
        },
      ],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I look again tomorrow.', when: ctx.isFor('Tiles') },
    { text: 'I still wait.', when: ctx.isFor('Tiles') },
  );

  const taskID = await ctx.createTask({ name: 'Tiles', brief: 'Read the letters.' });

  await ctx.act('tasks.post', { to: taskID, text: 'How is it going?' });

  const task = await readTask(ctx, taskID);
  const waits = await ctx.act('threads.list-waits', {});

  const wasTold = collectTaskInputs(ctx, 'Tiles').some((text) => text.includes('nixie stopped'));

  expect({ state: task.state, waits, wasTold }).toStrictEqual({
    state: 'waiting',
    waits: [
      expect.objectContaining({ on: 'time.at' }),
      expect.objectContaining({ on: 'post.arrived' }),
    ],
    wasTold: false,
  });
});

test('it tells a resting parent that a child was removed without repeating its name', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_create', input: { name: 'Orchard', brief: 'Plant pear trees.' } }],
      when: ctx.isFor('Nursery'),
    },
    { text: 'Started.', when: ctx.isFor('Nursery') },
    { toolUses: [{ name: 'yard_plant', input: { seed: 'pear' } }], when: ctx.isFor('Orchard') },
    { text: 'Waiting.', when: ctx.isFor('Orchard') },
    { text: 'Noted.', when: ctx.isFor('Nursery') },
  );

  await ctx.createTask({
    name: 'Nursery',
    brief: 'Review the seedlings.',
    when: ctx.daily,
    report: 'none',
    actions: ['yard_plant', 'tasks_create'],
  });

  await ctx.pass(3_600_000);

  const tasks = await ctx.readTasks();

  const child = tasks.find((task) => task.name === 'Orchard');

  await ctx.act('tasks.forget', { taskID: child?.taskID });
  await ctx.pass(86_400_000);

  const notice = collectTaskInputs(ctx, 'Nursery').find((text) => text.includes('was removed'));

  expect(notice).toContain('A task that you started was removed.');
  expect(notice).not.toContain('Orchard');
});

test('it gives a message to a one-off between its starts to the next start, after its brief', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'Sown green.', when: ctx.isFor('Sow') },
    { text: 'Sown again.', when: ctx.isFor('Sow') },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const sent = await ctx.act('tasks.post', { to: taskID, text: 'The green ones.' });

  await ctx.pass(3_600_000);

  const first = collectTaskInputs(ctx, 'Sow');

  await ctx.pass(86_400_000);

  const second = collectTaskInputs(ctx, 'Sow');

  expect({ sent, first, second }).toStrictEqual({
    sent: {
      kind: 'sent',
      messageID: expect.any(String),
      woke: false,
      note: 'This task starts fresh each time, and it is not working now. Its next start reads the message.',
    },
    first: [
      expect.stringContaining('Sow peas.'),
      expect.stringContaining('This is the first start'),
      expect.stringContaining('The green ones.'),
      expect.any(String),
    ],
    second: [
      expect.stringContaining('Sow peas.'),
      expect.stringContaining('The start before this one'),
      expect.any(String),
    ],
  });
});

test('it changes a task in place: a new brief as a message, and a new time', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: ctx.daily,
    actions: [],
  });

  ctx.script({ text: 'Counted.', when: ctx.isFor('Peas') });

  const changed = await ctx.act('tasks.change', {
    taskID,
    brief: 'Count beans.',
    when: { on: 'time.at', match: { at: ctx.startMs + 7_200_000 } },
  });

  await ctx.pass(3_600_000);

  const early = countTaskRequests(ctx, 'Peas');

  await ctx.pass(3_600_000);

  const read = await ctx.act('tasks.read', { taskID });

  expect({ changed, early, inputs: collectTaskInputs(ctx, 'Peas'), read }).toStrictEqual({
    changed: { kind: 'changed', firstAtMs: ctx.startMs + 7_200_000, rules: null },
    early: 0,
    inputs: [
      expect.stringContaining('Count peas.'),
      expect.stringMatching(
        /owner-message[\s\S]*Your brief changed\. It now says:\s+Count beans\./u,
      ),
      expect.stringContaining('This is the first start'),
      expect.any(String),
    ],
    read: expect.objectContaining({
      brief: 'Count beans.',
      startsOn: null,
      state: 'waiting',
    }),
  });
});

test('it gives a one-off that works its old brief to the end, and its next start the new one', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Sown.', gate: gate.promise, when: ctx.isFor('Sow') },
    { text: 'Watered.', when: ctx.isFor('Sow') },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.pass(3_600_000);
  await ctx.act('tasks.change', { taskID, brief: 'Water the peas.' });

  gate.resolve();

  await ctx.settle();

  const [first] = collectTaskInputs(ctx, 'Sow');

  await ctx.pass(86_400_000);

  const [second] = collectTaskInputs(ctx, 'Sow');

  expect({ first, second }).toStrictEqual({
    first: expect.stringContaining('Sow peas.'),
    second: expect.stringContaining('Water the peas.'),
  });
});

test('it hands the next letter that would start a one-off to the run that waits for another', async () => {
  const ctx = await setupTest();

  const isTiles = ctx.isFor('Tiles');

  ctx.script(
    {
      toolUses: [
        { name: 'triggers_set', input: { when: { on: 'post.arrived', match: { box: 'blue' } } } },
      ],
      when: isTiles,
    },
    { text: 'I wait for the blue box.', when: isTiles },
    { text: 'The red box had it.', when: isTiles },
  );

  await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters.',
    when: { on: 'post.arrived', match: { box: 'red' } },
    actions: ['post.arrived', 'triggers_set'],
  });

  await ctx.takeInLetter('red', 'robin');
  await ctx.takeInLetter('red', 'wren');

  expect({
    heard: collectTaskInputs(ctx, 'Tiles').at(-1),
    requests: countTaskRequests(ctx, 'Tiles'),
    threads: await ctx.listTaskThreadIDs(),
  }).toStrictEqual({
    heard: expect.stringContaining('wren'),
    requests: 3,
    threads: [expect.any(String)],
  });
});

test('it wakes the asker once for an answer that the asked run sends in its last turn', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  const count = await ctx.createTask({
    name: 'Count',
    brief: 'Count peas.',
    when: ctx.daily,
    actions: [],
  });

  const countID = await ctx.readShortID({ type: 'tasks.task', id: count });

  ctx.script({ text: 'Counting.', gate: gate.promise, when: ctx.isFor('Count') });

  await ctx.pass(3_600_000);

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: countID, text: 'How many?', asks: true } }],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
  );

  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const sowID = await ctx.readShortID({ type: 'tasks.task', id: sow });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'Nine peas.' } }],
      when: ctx.isFor('Count'),
    },
    { text: 'Counted.', when: ctx.isFor('Count') },
    { text: 'Sown nine.', when: ctx.isFor('Sow') },
  );

  gate.resolve();

  await ctx.settle();

  const after = await readTask(ctx, sow);

  expect({
    state: after.state,
    requests: countTaskRequests(ctx, 'Sow'),
    heard: collectTaskInputs(ctx, 'Sow').slice(1),
  }).toStrictEqual({
    state: 'done',
    requests: 3,
    heard: [expect.stringContaining('Nine peas.')],
  });
});

test('it brings the report of a task to the task that started it, which goes on from there', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [{ name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.' } }],
      when: ctx.isFor('Garden'),
    },
    { text: 'Sow works on it.', when: ctx.isFor('Garden') },
    { text: 'Sown in two rows.', when: ctx.isFor('Sow') },
    { text: 'The garden is done.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    ongoing: true,
    actions: ['yard_plant', 'tasks_create'],
  });

  await ctx.act('tasks.post', { to: garden, text: 'Start.' });

  const tasks = await ctx.readTasks();

  const sow = tasks.find((task) => task.name === 'Sow');

  expect({
    sow,
    garden: await readTask(ctx, garden),
    gardenHeard: collectTaskInputs(ctx, 'Garden').at(-1),
    isTold: ctx.readConversationInput()?.includes('Sown in two rows.'),
  }).toStrictEqual({
    sow: expect.objectContaining({
      state: 'done',
      startedBy: { taskID: garden, name: 'Garden' },
      tools: ['yard_plant'],
    }),
    garden: expect.objectContaining({ state: 'waiting', report: 'The garden is done.' }),
    gardenHeard: expect.stringMatching(
      /Report from the task "Sow" \(`tsk_\w+`\), which you started:\n\nSown in two rows\./u,
    ),
    isTold: false,
  });
});

test('it ends a one-off with its own work though a task that it started still works, and lets it wait for that one by asking', async () => {
  const ctx = await setupTest();

  const sowGate = Promise.withResolvers<void>();
  const askGate = Promise.withResolvers<void>();

  ctx.script(
    {
      toolUses: [{ name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.' } }],
      when: ctx.isFor('Garden'),
    },
    { text: 'I look at Sow.', gate: askGate.promise, when: ctx.isFor('Garden') },
    { text: 'Sown in two rows.', gate: sowGate.promise, when: ctx.isFor('Sow') },
    {
      toolUses: [{ name: 'tasks_create', input: { name: 'Weed', brief: 'Pull weeds.' } }],
      when: ctx.isFor('Yard'),
    },
    { text: 'Weed works on it.', when: ctx.isFor('Yard') },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    actions: ['tasks_create'],
  });

  const tasks = await ctx.readTasks();

  const sow = tasks.find((task) => task.name === 'Sow')?.taskID ?? '';

  const sowID = await ctx.readShortID({ type: 'tasks.task', id: sow });

  const yard = await ctx.createTask({
    name: 'Yard',
    brief: 'Do the yard.',
    actions: ['tasks_create'],
  });

  await ctx.act('tasks.post', { to: garden, text: 'Wait for it.' });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'How far?', asks: true } }],
      when: ctx.isFor('Garden'),
    },
    { text: 'I wait.', when: ctx.isFor('Garden') },
  );

  askGate.resolve();

  await ctx.settle();

  const during = await readTask(ctx, garden);
  const alone = await readTask(ctx, yard);

  ctx.script(
    { text: 'All sown.', when: ctx.isFor('Sow') },
    { text: 'The garden is done.', when: ctx.isFor('Garden') },
  );

  sowGate.resolve();

  await ctx.settle();

  const after = await readTask(ctx, garden);

  expect({ during, alone, after, heard: collectTaskInputs(ctx, 'Garden').at(-1) }).toStrictEqual({
    during: expect.objectContaining({
      state: 'waiting',
      waitsFor: [{ kind: 'answer', what: 'Sow', sinceMs: ctx.startMs }],
    }),
    alone: expect.objectContaining({ state: 'done', report: 'Weed works on it.' }),
    after: expect.objectContaining({ state: 'done', report: 'The garden is done.' }),
    heard: expect.stringContaining('All sown.'),
  });
});

test.each([
  {
    title: 'fails',
    reply: { fail: { error: 'invalid_request', detail: 'the peas rolled away' } },
    heard: 'the peas rolled away',
  },
  {
    title: 'reports nothing',
    reply: { text: '' },
    heard: 'The task "Sow", which you started, finished and said nothing.',
  },
] as const)('it tells the task that started another once that one $title', async (row) => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [{ name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.' } }],
      when: ctx.isFor('Garden'),
    },
    { text: 'Sow works on it.', when: ctx.isFor('Garden') },
    { ...row.reply, when: ctx.isFor('Sow') },
    { text: 'The garden is done.', when: ctx.isFor('Garden') },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    ongoing: true,
    report: 'none',
    actions: ['tasks_create'],
  });

  await ctx.act('tasks.post', { to: garden, text: 'Start.' });

  expect({
    garden: await readTask(ctx, garden),
    heard: collectTaskInputs(ctx, 'Garden').at(-1),
  }).toStrictEqual({
    garden: expect.objectContaining({ state: 'waiting', report: 'The garden is done.' }),
    heard: expect.stringContaining(row.heard),
  });
});

test.each([
  { title: 'stop', operation: 'tasks.stop', heard: 'stopped' },
  { title: 'forget', operation: 'tasks.forget', heard: 'removed' },
])('it tells the task that started another once you $title that one', async (row) => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.' } }],
      when: ctx.isFor('Garden'),
    },
    { text: 'Sow works on it.', when: ctx.isFor('Garden') },
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'I asked.', when: ctx.isFor('Sow') },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    ongoing: true,
    report: 'none',
    actions: ['yard_plant', 'tasks_create'],
  });

  await ctx.act('tasks.post', { to: garden, text: 'Start.' });

  const tasks = await ctx.readTasks();

  const sow = tasks.find((task) => task.name === 'Sow');

  ctx.script({ text: 'The garden is done.', when: ctx.isFor('Garden') });

  await ctx.act(row.operation, { taskID: sow?.taskID });

  expect({
    garden: await readTask(ctx, garden),
    heard: collectTaskInputs(ctx, 'Garden').at(-1),
  }).toStrictEqual({
    garden: expect.objectContaining({ state: 'waiting', report: 'The garden is done.' }),
    heard: expect.stringContaining(row.heard),
  });
});

test('it tells the task that started others how each ended though their reports stay with them, and wakes it for none', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script(
    {
      toolUses: ['Sow', 'Weed', 'Prune', 'Dig'].map((name) => ({
        name: 'tasks_create',
        input: { name, brief: 'Do it.', report: 'none' },
      })),
      when: ctx.isFor('Garden'),
    },
    { text: 'They work on it.', when: ctx.isFor('Garden') },
    { text: 'Sown in two rows.', when: ctx.isFor('Sow') },
    { text: '', when: ctx.isFor('Weed') },
    {
      fail: { error: 'invalid_request', detail: 'the shears are blunt' },
      when: ctx.isFor('Prune'),
    },
    { text: 'Dug.', gate: gate.promise, when: ctx.isFor('Dig') },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    ongoing: true,
    report: 'none',
    actions: ['tasks_create'],
  });

  await ctx.act('tasks.post', { to: garden, text: 'Start.' });

  const tasks = await ctx.readTasks();

  const dig = tasks.find((task) => task.name === 'Dig')?.taskID ?? '';

  await ctx.act('tasks.stop', { taskID: dig });

  gate.resolve();

  await ctx.settle();

  const unwoken = countTaskRequests(ctx, 'Garden');

  ctx.script({ text: 'All heard.', when: ctx.isFor('Garden') });

  await ctx.act('tasks.post', { to: garden, text: 'How is it going?' });

  const heard = collectTaskInputs(ctx, 'Garden').join('\n');

  expect({
    unwoken,
    finished: heard.includes(
      'The task "Sow", which you started, finished, and its report stays on its own page.',
    ),
    hasWords: heard.includes('Sown in two rows.'),
    silent: heard.includes('The task "Weed", which you started, finished and said nothing.'),
    failed: heard.includes('The task "Prune", which you started, failed and did no more work.'),
    stopped: heard.includes('The task "Dig", which you started, was stopped.'),
  }).toStrictEqual({
    unwoken: 2,
    finished: true,
    hasWords: false,
    silent: true,
    failed: true,
    stopped: true,
  });
});

test('it gives a task the brief of its starter as words of that task, and your own brief as yours', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.', ongoing: true } },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'Garden done.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Started.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Changed.', when: ctx.isFor('Sow') },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    actions: ['tasks_create'],
  });

  const gardenID = await ctx.readShortID({ type: 'tasks.task', id: garden });
  const tasks = await ctx.readTasks();

  const sow = tasks.find((task) => task.name === 'Sow')?.taskID;

  await ctx.act('tasks.post', { to: sow, text: 'Start.' });

  const [first] = collectTaskInputs(ctx, 'Sow');

  await ctx.act('tasks.change', { taskID: sow, brief: 'Sow beans.' });
  await ctx.act('tasks.post', { to: sow, text: 'Go on.' });

  const changed = collectTaskInputs(ctx, 'Sow').at(-2);
  const [own] = collectTaskInputs(ctx, 'Garden');

  expect({ first, changed, own }).toStrictEqual({
    first: expect.stringMatching(
      new RegExp(
        `^<system-message type="task-messages"[^>]*>\\nThe task ${gardenID} started you\\. Your brief from it:\\n\\nSow peas\\.\\n</system-message`,
        'u',
      ),
    ),
    changed: expect.stringMatching(
      /<owner-message[^>]*>\nYour brief changed\. It now says:\n\nSow beans\./u,
    ),
    own: expect.stringMatching(/^<owner-message[^>]*>\nDo the garden\./u),
  });
});

test('it tells a task that whoever it asked has ended in the element of the messages of tasks', async () => {
  const ctx = await setupTest();

  const keeper = await ctx.createTask({
    name: 'Keeper',
    brief: 'Keep the shed.',
    ongoing: true,
    actions: [],
  });

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: shortID, text: 'Red?', asks: true } }],
      when: ctx.isFor('Asker'),
    },
    { text: 'I wait.', when: ctx.isFor('Asker') },
    { toolUses: [{ name: 'tasks_end', input: { reason: 'Sold.' } }], when: ctx.isFor('Keeper') },
    { text: 'Over.', when: ctx.isFor('Keeper') },
    { text: 'I go on.', when: ctx.isFor('Asker') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  await ctx.createTask({ name: 'Asker', brief: 'Ask.' });

  expect(collectTaskInputs(ctx, 'Asker').at(-1)).toMatch(
    /^<system-message type="task-messages"[^>]*>\nThe task "Keeper" that you asked/u,
  );
});

test('it keeps the brief of a task that another one started once the starter is forgotten', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.', ongoing: true } },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'Garden done.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Started.', when: ctx.isFor('Sow') },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    actions: ['tasks_create'],
  });

  await ctx.act('tasks.forget', { taskID: garden });

  const [sow] = await ctx.readTasks();

  await ctx.act('tasks.post', { to: sow?.taskID, text: 'Start.' });

  expect(collectTaskInputs(ctx, 'Sow').join('\n')).toContain('Sow peas.');
});

test('it answers a question that a task put to the one that started it with the next message of that one', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [{ name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.' } }],
      when: ctx.isFor('Garden'),
    },
    { text: 'Sow works on it.', when: ctx.isFor('Garden') },
  );

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'I look first.', gate: gate.promise, when: ctx.isFor('Sow') });

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    ongoing: true,
    actions: ['tasks_create'],
  });

  await ctx.act('tasks.post', { to: garden, text: 'Start.' });

  const gardenID = await ctx.readShortID({ type: 'tasks.task', id: garden });
  const tasks = await ctx.readTasks();

  const sow = tasks.find((task) => task.name === 'Sow')?.taskID ?? '';

  const sowID = await ctx.readShortID({ type: 'tasks.task', id: sow });

  await ctx.act('tasks.post', { to: sow, text: 'Ask which bed.' });

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: gardenID, text: 'Which bed?', asks: true } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    {
      toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'The long bed.' } }],
      when: ctx.isFor('Garden'),
    },
    { text: 'I told it.', when: ctx.isFor('Garden') },
    { text: 'Sown in the long bed.', when: ctx.isFor('Sow') },
    { text: 'The garden is done.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Good.', when: ctx.isForConversation },
  );

  gate.resolve();

  await ctx.settle();

  expect({
    sowHeard: collectTaskInputs(ctx, 'Sow').at(-1),
    sow: await readTask(ctx, sow),
    garden: await readTask(ctx, garden),
  }).toStrictEqual({
    sowHeard: expect.stringContaining('Message from the task "Garden":\n\nThe long bed.'),
    sow: expect.objectContaining({ state: 'done', report: 'Sown in the long bed.' }),
    garden: expect.objectContaining({ state: 'waiting', report: 'The garden is done.' }),
  });
});

test('it keeps the news of a task for the next start of the one that started it', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script(
    {
      toolUses: [{ name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.' } }],
      when: ctx.isFor('Garden'),
    },
    {
      fail: { error: 'invalid_request', detail: 'the gate fell shut' },
      when: ctx.isFor('Garden'),
    },
    { text: 'Sown in two rows.', gate: gate.promise, when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    when: ctx.daily,
    actions: ['tasks_create'],
  });

  await ctx.pass(3_600_000);

  gate.resolve();

  await ctx.settle();

  const between = countTaskRequests(ctx, 'Garden');

  ctx.script(
    { text: 'All sown.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(86_400_000);

  expect({
    between,
    after: countTaskRequests(ctx, 'Garden'),
    heard: collectTaskInputs(ctx, 'Garden').join(' '),
    garden: await readTask(ctx, garden),
  }).toStrictEqual({
    between: 2,
    after: 3,
    heard: expect.stringMatching(/"Sow" \(`tsk_\w+`\)[^\n]*\n\nSown in two rows\./u),
    garden: expect.objectContaining({ report: 'All sown.' }),
  });
});

test('it says nothing more of a question that you closed with a message, once the task it went to ends', async () => {
  const ctx = await setupTest();
  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', ongoing: true, actions: [] });

  const keeper = await ctx.createTask({
    name: 'Keeper',
    brief: 'Keep the shed.',
    ongoing: true,
    actions: [],
  });

  const keeperID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: keeperID, text: 'Is it dry?', asks: true } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    { text: 'Let me look.', when: ctx.isFor('Keeper') },
    { text: 'Then I go on.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: sow, text: 'Start.' });
  await ctx.act('tasks.post', { to: sow, text: 'It is dry.' });

  const before = await readTask(ctx, sow);

  await ctx.act('tasks.stop', { taskID: keeper });

  expect({
    waitsFor: before.waitsFor,
    requests: countTaskRequests(ctx, 'Sow'),
    heard: collectTaskInputs(ctx, 'Sow').at(-1),
  }).toStrictEqual({
    waitsFor: [],
    requests: 3,
    heard: expect.stringContaining('It is dry.'),
  });
});

test('it lets the turn of a task that you pause end, and reads what comes next only once you resume it', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    actions: ['yard_plant'],
  });

  const only = { type: 'tasks.task', id: taskID };

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      gate: gate.promise,
      when: ctx.isFor('Sow'),
    },
    { text: 'Sown green ones.', when: ctx.isFor('Sow') },
    { text: 'Sown blue ones.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });
  await ctx.act('kernel.pause', { only });

  gate.resolve();

  await ctx.settle();
  await ctx.act('tasks.post', { to: taskID, text: 'The blue ones too.' });

  const paused = await readTask(ctx, taskID);

  const during = countTaskRequests(ctx, 'Sow');

  await ctx.act('kernel.resume', { only });

  const after = await readTask(ctx, taskID);

  expect({
    paused: { state: paused.state, report: paused.report, requests: during },
    after: { state: after.state, report: after.report, requests: countTaskRequests(ctx, 'Sow') },
    heard: collectTaskInputs(ctx, 'Sow').at(-1),
  }).toStrictEqual({
    paused: { state: 'paused', report: 'Sown green ones.', requests: 2 },
    after: { state: 'waiting', report: 'Sown blue ones.', requests: 3 },
    heard: expect.stringContaining('The blue ones too.'),
  });
});

test('it tells a start when the run before it opened, though that one ended later', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      gate: gate.promise,
      when: ctx.isFor('Sow'),
    },
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Sown again.', when: ctx.isFor('Sow') },
  );

  await ctx.pass(3_600_000);
  await ctx.pass(60_000);

  gate.resolve();

  await ctx.settle();

  const first = collectTaskInputs(ctx, 'Sow');

  await ctx.pass(86_340_000);

  const next = collectTaskInputs(ctx, 'Sow');

  expect({ first, next }).toStrictEqual({
    first: expect.arrayContaining([
      expect.stringContaining('the task was made at 2027-03-02T18:00:00+00:00'),
    ]),
    next: expect.arrayContaining([
      expect.stringContaining('The start before this one was at 2027-03-02T19:00:00+00:00'),
    ]),
  });
});

test('it tells the first start when the task was made, though you changed the task since', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  ctx.script({ text: 'Sown.', when: ctx.isFor('Sow') });

  await ctx.pass(1_800_000);
  await ctx.act('tasks.change', { taskID, brief: 'Sow beans.' });
  await ctx.pass(1_800_000);

  expect(collectTaskInputs(ctx, 'Sow')).toStrictEqual([
    expect.stringContaining('Sow beans.'),
    expect.stringContaining('the task was made at 2027-03-02T18:00:00+00:00'),
    expect.any(String),
  ]);
});

test('it counts no time that a pause skipped as the start before this one', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const only = { type: 'tasks.task', id: taskID };

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Sown again.', when: ctx.isFor('Sow') },
  );

  await ctx.pass(3_600_000);
  await ctx.act('kernel.pause', { only });
  await ctx.pass(86_400_000);
  await ctx.act('kernel.resume', { only });
  await ctx.pass(86_400_000);

  expect(collectTaskInputs(ctx, 'Sow')).toStrictEqual([
    expect.stringContaining('Sow peas.'),
    expect.stringContaining('The start before this one was at 2027-03-02T19:00:00+00:00'),
    expect.stringContaining('2027-03-04T19:00:00+00:00'),
  ]);
});
