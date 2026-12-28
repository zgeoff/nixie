import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectTaskInputs } from './collect-task-inputs.ts';
import { readTask } from './read-task.ts';
import { startTaskHost } from './start-task-host.ts';

function setupTest(
  policy: Pick<NonNullable<Parameters<typeof startTaskHost>[0]>, 'asks' | 'isRuled'> = {},
) {
  return startTaskHost(policy);
}

test.each<{ ruling: string; uses: boolean; asked: string[] }>([
  { ruling: 'deny', uses: false, asked: [] },
  { ruling: 'ask', uses: false, asked: ['tasks.create'] },
  { ruling: 'deny', uses: true, asked: [] },
])(
  'it holds a repeat that gives a task another trigger to a rule that says $ruling, which names the task: $uses',
  async (row) => {
    const ctx = await setupTest({ isRuled: true });

    await ctx.act('rules.change', {
      kind: 'write',
      body: {
        name: 'allow-tasks',
        ruling: 'allow',
        effects: ['tasks.create', 'tasks.change'],
        impact: { destinations: 'none' },
        note: 'Tasks never ask.',
      },
    });

    const peas = { name: 'Peas', brief: 'Count peas.', ongoing: true, actions: [] };

    const taskID = await ctx.createTask({ ...peas, when: ctx.daily });
    const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

    await ctx.act('rules.change', {
      kind: 'write',
      body: {
        name: 'hold-changes',
        ruling: row.ruling,
        effects: [row.uses ? 'tasks.*' : 'tasks.change'],
        ...(row.uses ? { uses: [{ type: 'tasks.task', in: [shortID] }] } : {}),
        note: 'Tasks stay as they are.',
      },
    });

    const before = await readTask(ctx, taskID);

    // The same again needs only what a new task needs.
    await ctx.haveAssistantCall('tasks_create', { ...peas, when: ctx.daily });

    const same = ctx.requests.at(-1)?.messages.at(-1);

    await ctx.haveAssistantCall('tasks_create', {
      ...peas,
      when: { on: 'time.at', match: { at: ctx.startMs + 7_200_000 } },
    });

    const after = await readTask(ctx, taskID);
    const asked = await ctx.readQuestions();

    expect({
      same,
      nextAtMs: after.nextAtMs,
      asked: asked.map((question) => question.operation),
    }).toStrictEqual({
      same: expect.objectContaining({
        name: 'tasks_create',
        text: expect.stringContaining('"isRepeat":true'),
      }),
      nextAtMs: before.nextAtMs,
      asked: row.asked,
    });
  },
);

test('it leaves the question of a task that ends itself open, and tells the conversation what your yes did', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

  ctx.script(
    {
      toolUses: [
        { name: 'yard_plant', input: { seed: 'peas' } },
        { name: 'tasks_end', input: { reason: 'The peas are in.' } },
      ],
      when: ctx.isFor('Pea watch'),
    },
    { text: 'Over and out.', when: ctx.isFor('Pea watch') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Pea watch',
    brief: 'Watch.',
    ongoing: true,
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  await ctx.pass(3_600_000);

  const ended = await readTask(ctx, taskID);

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.answer('approve');
  await ctx.settle();

  expect({
    state: ended.state,
    asked: await ctx.readQuestions(),
    heard: ctx.readConversationInput(),
  }).toStrictEqual({
    state: 'ended',
    asked: [],
    heard: expect.stringMatching(/Your call to yard_plant \(`act_\w+`\) is done\./u),
  });
});

test('it shows a task as paused by nixie in a pause of all nixie, until you resume that task', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const before = await readTask(ctx, taskID);

  await ctx.act('kernel.pause', {});

  const during = await readTask(ctx, taskID);

  await ctx.act('kernel.resume', { only: { type: 'tasks.task', id: taskID } });

  const after = await readTask(ctx, taskID);

  expect(
    [before, during, after].map((task) => ({
      state: task.state,
      isPausedByNixie: task['isPausedByNixie'],
    })),
  ).toStrictEqual([
    { state: 'waiting', isPausedByNixie: false },
    { state: 'waiting', isPausedByNixie: true },
    { state: 'waiting', isPausedByNixie: false },
  ]);
});

test('it tells the conversation the last error of a task that failed', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      fail: { error: 'invalid_request', detail: 'the kettle model refused it' },
      when: ctx.isFor('Compare kettles'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Compare kettles', brief: 'Compare.' });
  const task = await readTask(ctx, taskID);

  expect({ heard: ctx.readConversationInput(), state: task.state }).toStrictEqual({
    heard: expect.stringMatching(
      /The task "Compare kettles" failed and did no more work\.[\s\S]*the kettle model refused it/u,
    ),
    state: 'failed',
  });
});

test('it leaves the open questions of a run that failed for you to answer', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    {
      fail: { error: 'invalid_request', detail: 'the model refused it' },
      when: ctx.isFor('Sow'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await readTask(ctx, taskID);
  const questions = await ctx.readQuestions();

  expect({ state: task.state, asked: questions.length }).toStrictEqual({
    state: 'failed',
    asked: 1,
  });
});

test('it brings the conversation a picture that came after the run ended, which the user and the conversation can open', async () => {
  const ctx = await setupTest({ asks: ['shed.order'] });

  ctx.columns.set('conversation', ['shed.look']);

  const arrival = Promise.withResolvers<void>();

  ctx.parcels.arrives = arrival.promise;

  ctx.script(
    { toolUses: [{ name: 'shed_order', input: { subject: 'plum' } }], when: ctx.isFor('Order') },
    { text: 'I asked.', when: ctx.isFor('Order') },
    { text: 'It is on its way.', when: ctx.isFor('Order') },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'It came.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Order', brief: 'Order a plum picture.' });

  const answered = ctx.answer('approve');

  await ctx.settle();
  await ctx.act('tasks.post', { to: taskID, text: 'Finish up.' });

  const ended = await readTask(ctx, taskID);

  // By then nixie has erased what the model read in the run.
  await ctx.pass(10_000);

  const transcripts = await ctx.readTaskTranscripts();

  arrival.resolve();

  await answered;

  await ctx.settle();

  const heard = ctx.readConversationInput() ?? '';
  const fileID = /fle_\w+/u.exec(heard)?.[0] ?? '';

  ctx.script(
    {
      toolUses: [{ name: 'shed_look', input: { file: fileID } }],
      when: ctx.isForConversation,
    },
    { text: 'A plum.', when: ctx.isForConversation },
  );

  await ctx.post({ text: 'Look at it.' });

  expect({
    ended: ended.state,
    transcripts,
    after: await ctx.readTaskTranscripts(),
    heard,
    bytes: await ctx.openFile(fileID),
    looked: ctx.requests.at(-1)?.messages.findLast((message) => message.role === 'result'),
  }).toStrictEqual({
    ended: 'done',
    transcripts: [[]],
    after: [[]],
    heard: expect.stringMatching(
      /\nYour call to shed_order \(`act_\w+`\) is done\. Your human approved it at Tue 2 Mar, 18:00, London\.\n\{"picture":\{"file":"fle_/u,
    ),
    bytes: 8,
    looked: expect.objectContaining({
      isError: false,
      text: '{"name":"plum.png","starts":"504e47"}',
    }),
  });
});

test('it gives the card of a task that another one started a cause of its own task alone', async () => {
  const ctx = await setupTest({ isRuled: true });

  await ctx.act('rules.change', {
    kind: 'write',
    body: { name: 'work', ruling: 'allow', effects: ['tasks.create'] },
  });

  ctx.script(
    {
      toolUses: [
        {
          name: 'tasks_create',
          input: { name: 'Sow', brief: 'Sow peas.', ongoing: true, actions: ['yard_plant'] },
        },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'Sow works on it.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    actions: ['yard_plant', 'tasks_create'],
  });

  const maker = await readTask(ctx, garden);
  const tasks = await ctx.readTasks();
  const cards = await ctx.readQuestions();

  const sow = tasks.find((task) => task.name === 'Sow');

  invariant(sow !== undefined, 'the starter made the task');

  expect({ maker: maker.state, causes: cards.map((card) => card.cause) }).toStrictEqual({
    maker: 'done',
    causes: [[{ type: 'tasks.task', id: sow.taskID }]],
  });
});

test('it takes your yes for a task that another one started while the starter is paused, and shows the card as nothing the starter waits for', async () => {
  const ctx = await setupTest({ isRuled: true });

  const gate = Promise.withResolvers<void>();

  await ctx.act('rules.change', {
    kind: 'write',
    body: { name: 'work', ruling: 'allow', effects: ['tasks.create'] },
  });

  ctx.script(
    {
      toolUses: [
        {
          name: 'tasks_create',
          input: { name: 'Sow', brief: 'Sow peas.', ongoing: true, actions: ['yard_plant'] },
        },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'Sow works on it.', gate: gate.promise, when: ctx.isFor('Garden') },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    actions: ['yard_plant', 'tasks_create'],
  });

  await ctx.settle();

  const maker = await readTask(ctx, garden);

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: garden } });
  await ctx.answer('approve');

  const rules = await ctx.act('rules.list', {});

  gate.resolve();

  const own = expect.objectContaining({ name: 'work' });
  const added = expect.objectContaining({ effects: ['yard.plant'] });

  expect({ waitsFor: maker.waitsFor, rules }).toStrictEqual({
    waitsFor: [],
    rules: expect.toIncludeSameMembers([
      expect.objectContaining({ body: own }),
      expect.objectContaining({ body: added }),
    ]),
  });
});

test('it names the forgotten wait in the conversation and on the task', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const task = await ctx.act('tasks.read', { taskID });

  const triggerID = z.object({ triggerID: z.string() }).parse(task).triggerID;

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.act('kernel.forget', { subject: { type: 'threads.wait', id: triggerID } });

  const updated = await readTask(ctx, taskID);

  const reason =
    'the wait itself was forgotten. This trigger can no longer start the task. Set a new trigger or stop the task.';

  expect({
    heard: ctx.readConversationInput(),
    problem: updated.problem,
  }).toStrictEqual({
    heard: expect.stringContaining(reason),
    problem: expect.stringContaining(reason),
  });
});

test('it tells the conversation when the task can no longer start on its own', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    actions: [],
  });

  ctx.columns.set('tasks', []);
  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.pass(3_600_000);

  expect({ heard: ctx.readConversationInput(), task: await readTask(ctx, taskID) }).toStrictEqual({
    heard: expect.stringContaining(
      'The trigger that starts the task "Sow" is in trouble: its last time came while the task might not hear it. Set it again, or end it.',
    ),
    task: expect.objectContaining({
      state: 'waiting',
      problem: expect.stringContaining('The trigger that starts it is in trouble'),
    }),
  });
});

test('it starts again once the conversation sets a broken wait again, with the same name and brief', async () => {
  const ctx = await setupTest();

  const sow = { name: 'Sow', brief: 'Sow peas.', actions: [] };
  const may = ctx.columns.get('tasks') ?? [];

  const taskID = await ctx.createTask({
    ...sow,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
  });

  ctx.columns.set('tasks', []);
  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.pass(3_600_000);

  ctx.columns.set('tasks', may);

  const again = await ctx.createTask({
    ...sow,
    when: { on: 'time.at', match: { at: ctx.startMs + 7_200_000 } },
  });

  const mended = await readTask(ctx, taskID);

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const after = await readTask(ctx, taskID);

  expect({ again, problem: mended.problem, state: after.state }).toStrictEqual({
    again: taskID,
    problem: null,
    state: 'done',
  });
});

test.each([
  ['before', ['message', 'interrupt']],
  ['after', ['interrupt', 'message']],
] as const)(
  'it resumes with a message sent %s the interrupt without asking for another',
  async (_, steps) => {
    const ctx = await setupTest();

    const never = Promise.withResolvers<void>().promise;

    ctx.script(
      { text: 'one two', gate: never, when: ctx.isFor('Sow') },
      { text: 'three', gate: never, when: ctx.isFor('Sow') },
    );

    const taskID = await ctx.createTask({
      name: 'Sow',
      brief: 'Sow peas.',
      ongoing: true,
      actions: [],
    });

    await ctx.act('tasks.post', { to: taskID, text: 'Start.' });

    const actions = {
      message: () => ctx.act('tasks.post', { to: taskID, text: 'Go on.' }),
      interrupt: () => ctx.act('agent.interrupt', { threadID: `tasks/${taskID}` }),
    };

    for (const step of steps) {
      await actions[step]();
    }

    const task = await readTask(ctx, taskID);

    expect(collectTaskInputs(ctx, 'Sow').at(-1)).toContain('Go on.');
    expect([task.state, task.problem]).toStrictEqual(['running', null]);
  },
);

test('it tells you once that an ongoing task missed its only start while you had it paused, across a restart', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    actions: [],
  });

  const only = { type: 'tasks.task', id: taskID };

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.act('kernel.pause', { only });
  await ctx.pass(3_600_000);
  await ctx.act('kernel.resume', { only });
  await ctx.sleep(60_000);

  const task = await readTask(ctx, taskID);

  expect({
    heard: ctx.requests.filter((request) => ctx.isForConversation(request)).length,
    told: ctx.readConversationInput(),
    state: task.state,
    problem: task.problem,
  }).toStrictEqual({
    heard: 1,
    told: expect.stringContaining(
      'The task "Sow" missed its only start time while it was held. If it should still run, send it a message or set a new time.',
    ),
    state: 'waiting',
    problem:
      'Its only start time went by while it was held. Send it a message or set a new time to start it.',
  });
});

test('it starts an ongoing task that missed its only start with a message, which clears the problem', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    actions: [],
  });

  const only = { type: 'tasks.task', id: taskID };

  ctx.script(
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('kernel.pause', { only });
  await ctx.pass(3_600_000);
  await ctx.act('kernel.resume', { only });
  await ctx.act('tasks.post', { to: taskID, text: 'Start now.' });

  const task = await readTask(ctx, taskID);

  expect({ state: task.state, problem: task.problem, report: task.report }).toStrictEqual({
    state: 'waiting',
    problem: null,
    report: 'Sown.',
  });
});

test('it keeps the problem of a missed start through a message that wakes nothing', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    actions: [],
  });

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.pass(3_600_000);
  await ctx.act('tasks.post', { to: taskID, text: 'Use the old seed.', wake: false });

  const task = await readTask(ctx, taskID);

  expect(task.problem).toBe(
    'Its only start time went by while it was held. Send it a message or set a new time to start it.',
  );
});

test('it drops the problem of a missed start for a new time', async () => {
  const ctx = await setupTest();

  const sow = { name: 'Sow', brief: 'Sow peas.', ongoing: true, actions: [] };

  const taskID = await ctx.createTask({
    ...sow,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
  });

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.pass(3_600_000);

  await ctx.createTask({
    ...sow,
    when: { on: 'time.at', match: { at: ctx.startMs + 7_200_000 } },
  });

  const task = await readTask(ctx, taskID);

  expect(task.problem).toBeNull();
});

test('it says nothing of a missed start when a message that starts the task already waits', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    actions: [],
  });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.act('tasks.post', { to: taskID, text: 'Start once you can.' });
  await ctx.pass(3_600_000);

  const task = await readTask(ctx, taskID);

  expect({ problem: task.problem, heard: ctx.readConversationInput() }).toStrictEqual({
    problem: null,
    heard: null,
  });
});

test('it drops the problem of a missed start once you stop the task', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    actions: [],
  });

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.pass(3_600_000);
  await ctx.act('tasks.stop', { taskID });

  const task = await readTask(ctx, taskID);

  expect({ state: task.state, problem: task.problem }).toStrictEqual({
    state: 'stopped',
    problem: null,
  });
});

test.each([
  ['a one-off', {}],
  ['an ongoing task', { ongoing: true }],
])(
  'it leaves the name and brief of %s only in prior actions and conversation records',
  async (_case, kind) => {
    const ctx = await setupTest();

    const gate = Promise.withResolvers<void>();

    ctx.script({ text: 'Counted.', when: ctx.isFor('marker-kettle-3048'), gate: gate.promise });

    const taskID = await ctx.createTask({
      name: 'marker-kettle-3048',
      brief: 'Count the marker-lids-77.',
      when: { on: 'time.at', match: { at: ctx.startMs + 60_000 } },
      ...kind,
      actions: [],
    });

    await ctx.pass(60_000);

    const working = await readTask(ctx, taskID);

    await ctx.act('tasks.forget', { taskID });

    const named = await ctx.readKindsHolding('marker-kettle');
    const briefed = await ctx.readKindsHolding('marker-lids');

    expect({
      state: working.state,
      named,
      briefed,
    }).toStrictEqual({
      state: 'running',
      named: [
        'agent.opened',
        'kernel.action-described',
        'kernel.action-settled',
        'kernel.action-started',
      ],
      briefed: [
        'agent.input',
        'kernel.action-described',
        'kernel.action-settled',
        'kernel.action-started',
        'threads.delivered',
      ],
    });
  },
);

test('it erases what the model read of an ongoing task only once the task ends', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'Two seedlings.', when: ctx.isFor('Peas') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: ctx.daily,
    actions: [],
  });

  await ctx.pass(3_600_000);
  await ctx.pass(10_000);

  const resting = await ctx.readTaskTranscripts();

  await ctx.act('tasks.stop', { taskID });
  await ctx.pass(10_000);

  expect({
    resting,
    stopped: await ctx.readTaskTranscripts(),
    task: await readTask(ctx, taskID),
  }).toStrictEqual({
    resting: [expect.arrayContaining([expect.stringContaining('Count peas.')])],
    stopped: [[]],
    task: expect.objectContaining({ state: 'stopped', report: 'Two seedlings.', name: 'Peas' }),
  });
});

test('it lets one task ask another, and shows each who waits', async () => {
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
  const sowID = await ctx.readShortID({ type: 'tasks.task', id: sow });
  const asker = await readTask(ctx, sow);
  const asked = await readTask(ctx, keeper);

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'It is dry.', wake: false } }],
      when: ctx.isFor('Keeper'),
    },
    { text: 'I told it.', when: ctx.isFor('Keeper') },
    { text: 'Sown.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: keeper, text: 'Look again.' });

  const after = await readTask(ctx, sow);

  expect({
    asker: asker.waitsFor,
    asked: asked.waitedForBy,
    after: { state: after.state, report: after.report },
  }).toStrictEqual({
    asker: [{ kind: 'answer', what: 'Keeper', sinceMs: ctx.startMs }],
    asked: [{ taskID: sow, name: 'Sow' }],

    // The answer woke the asker, although its sender asked for no wake.
    after: { state: 'done', report: 'Sown.' },
  });
});

test('it leaves a question open for the next run of an ongoing task when this one never read it', async () => {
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
  );

  await ctx.act('tasks.post', { to: keeper, text: 'Start.' });

  gate.resolve();

  await ctx.settle();

  const unread = await readTask(ctx, sow);

  // Its message starts a new count of wakes in a row, as yours did.
  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'It is dry.' } }],
      when: ctx.isFor('Keeper'),
    },
    { text: 'I told it.', when: ctx.isFor('Keeper') },
    { text: 'Sown.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: keeper, text: 'Go on.' });

  const after = await readTask(ctx, sow);

  expect({ unread: unread.waitsFor, after: after.waitsFor, report: after.report }).toStrictEqual({
    unread: [{ kind: 'answer', what: 'Keeper', sinceMs: expect.any(Number) }],
    after: [],
    report: 'Sown.',
  });
});

test('it refuses a question that wakes nobody, and one to a task between its starts', async () => {
  const ctx = await setupTest();

  const count = await ctx.createTask({
    name: 'Count',
    brief: 'Count peas.',
    when: ctx.daily,
    actions: [],
  });

  const countID = await ctx.readShortID({ type: 'tasks.task', id: count });

  const sow = { to: countID, text: 'How many?', asks: true };

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { ...sow, wake: false } },
        { name: 'tasks_message', input: sow },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'Nobody hears me.', when: ctx.isFor('Sow') },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await readTask(ctx, taskID);

  const last = ctx.requests.findLast((request) => ctx.isFor('Sow')(request));
  const results = last?.messages.filter((message) => message.role === 'result');

  expect({ results, state: task.state }).toStrictEqual({
    results: [
      expect.objectContaining({
        isError: true,
        text: expect.stringContaining('leave wake out when asks is true'),
      }),
      expect.objectContaining({ text: expect.stringContaining('not working now') }),
    ],
    state: 'done',
  });
});

test('it says that an answer did not wake the task past the limit on wakes, until you write to it', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.set-wake-limit', { times: 1 });

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    actions: [],
  });

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: 'conversation', text: 'Which peas?', asks: true } },
      ],
      when: ctx.isFor('Peas'),
    },
    { text: 'I wait.', when: ctx.isFor('Peas') },
    {
      toolUses: [{ name: 'tasks_message', input: { to: shortID, text: 'The green ones.' } }],
      when: ctx.isForConversation,
    },
    { text: 'Told it.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });

  const unheard = await readTask(ctx, taskID);

  ctx.script(
    { text: 'Counted.', when: ctx.isFor('Peas') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.post', { to: taskID, text: 'Go on.' });

  const after = await readTask(ctx, taskID);

  expect({
    unheard: { problem: unheard.problem, state: unheard.state },
    after: { problem: after.problem, report: after.report },
  }).toStrictEqual({
    unheard: {
      problem:
        'What it asked for came, but too many messages in a row had woken it, so it has not read that. Send it a message to let it go on.',
      state: 'waiting',
    },
    after: { problem: null, report: 'Counted.' },
  });
});

test('it ends a one-off only once both of its waits are over, as soon as you stop the last', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: {
            when: { on: 'post.arrived', match: { box: 'red' } },
            until: '2027-03-02T20:00',
          },
        },
        {
          name: 'triggers_set',
          input: { when: { on: 'post.arrived', match: { box: 'green' } } },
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

  await ctx.pass(3 * 3_600_000);

  const lapsed = await readTask(ctx, taskID);
  const waits = await ctx.act('threads.list-waits', {});

  const listed = z.array(z.object({ triggerID: z.string() })).parse(waits);

  await ctx.act('threads.stop-wait', { triggerID: listed[0]?.triggerID });
  await ctx.settle();

  const stopped = await readTask(ctx, taskID);

  expect({
    waits: listed.length,
    lapsed: lapsed.state,
    stopped: { state: stopped.state, report: stopped.report },
    heard: ctx.readConversationInput(),
  }).toStrictEqual({
    waits: 1,
    lapsed: 'waiting',
    stopped: { state: 'done', report: 'No letter so far.' },
    heard: expect.stringContaining('No letter so far.'),
  });
});

test('it holds the end of a one-off whose wait lapsed until you resume the task, across a restart', async () => {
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

  const only = { type: 'tasks.task', id: taskID };

  await ctx.act('kernel.pause', { only });
  await ctx.sleep(3 * 3_600_000);

  const paused = await readTask(ctx, taskID);

  await ctx.act('kernel.resume', { only });
  await ctx.pass(60_000);

  const resumed = await readTask(ctx, taskID);

  expect({ paused: paused.report, resumed: resumed.report, state: resumed.state }).toStrictEqual({
    paused: null,
    resumed: 'No letter so far.',
    state: 'done',
  });
});

test('it leaves a one-off open whose wait lapsed while an answer that it has not read came past the limit on wakes', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.set-wake-limit', { times: 1 });

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters.',
    when: { on: 'post.arrived', match: { box: 'blue' } },
    actions: ['post.arrived', 'triggers_set'],
  });

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: {
            when: { on: 'post.arrived', match: { box: 'red' } },
            until: '2027-03-02T20:00',
          },
        },
        { name: 'tasks_message', input: { to: 'conversation', text: 'Which box?', asks: true } },
      ],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wait.', when: ctx.isFor('Tiles') },
    {
      toolUses: [{ name: 'tasks_message', input: { to: shortID, text: 'The green one.' } }],
      when: ctx.isForConversation,
    },
    { text: 'Told it.', when: ctx.isForConversation },
  );

  await ctx.takeInLetter('blue', 'wren');
  await ctx.pass(3 * 3_600_000);

  const task = await readTask(ctx, taskID);

  expect({ state: task.state, report: task.report, problem: task.problem }).toStrictEqual({
    state: 'waiting',
    report: null,
    problem: expect.stringContaining('too many messages in a row had woken it'),
  });
});

test('it keeps a one-off that wrote three letters open until each was answered or ran out', async () => {
  const ctx = await setupTest();

  ctx.columns.set('tasks', [...(ctx.columns.get('tasks') ?? []), 'post.send']);

  ctx.script(
    {
      toolUses: [
        { name: 'post_send', input: { box: 'red', to: 'robin', key: 'robin' } },
        { name: 'post_send', input: { box: 'red', to: 'wren', key: 'wren' } },
        { name: 'post_send', input: { box: 'red', to: 'finch', key: 'finch' } },
      ],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wrote to three.', when: ctx.isFor('Tiles') },
    { text: 'Robin wrote back.', when: ctx.isFor('Tiles') },
    { text: 'Robin and wren wrote back.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Tiles', brief: 'Ask three about the tiles.' });

  await ctx.act('post.delivered', { key: 'finch', untilMs: ctx.startMs + 3_600_000 });
  await ctx.takeInLetter('red', 'robin');

  const first = await readTask(ctx, taskID);

  await ctx.takeInLetter('red', 'wren');

  const second = await readTask(ctx, taskID);

  await ctx.pass(3_600_000);
  await ctx.pass(60_000);

  const after = await readTask(ctx, taskID);

  expect({
    first: { state: first.state, waitsFor: first.waitsFor.map((one) => one.kind) },
    second: { state: second.state, waitsFor: second.waitsFor.map((one) => one.kind) },
    after: { state: after.state, report: after.report },
  }).toStrictEqual({
    first: { state: 'waiting', waitsFor: ['trigger'] },
    second: { state: 'waiting', waitsFor: ['trigger'] },
    after: { state: 'done', report: 'Robin and wren wrote back.' },
  });
});

test('it waits again once a one-off answers the reply, and ends with the next one', async () => {
  const ctx = await setupTest();

  ctx.columns.set('tasks', [...(ctx.columns.get('tasks') ?? []), 'post.send']);

  ctx.script(
    {
      toolUses: [{ name: 'post_send', input: { box: 'red', to: 'robin', key: 'ask' } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wrote to robin.', when: ctx.isFor('Tiles') },
    {
      toolUses: [{ name: 'post_send', input: { box: 'red', to: 'robin', key: 'answer' } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I answered robin.', when: ctx.isFor('Tiles') },
    { text: 'Robin agreed.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Tiles', brief: 'Agree the tiles with robin.' });

  await ctx.takeInLetter('red', 'robin');

  const answered = await readTask(ctx, taskID);

  await ctx.takeInLetter('red', 'robin');

  const after = await readTask(ctx, taskID);

  expect({
    answered: answered.state,
    after: { state: after.state, report: after.report },
  }).toStrictEqual({
    answered: 'waiting',
    after: { state: 'done', report: 'Robin agreed.' },
  });
});

test('it refuses a wait partway for a trigger that the tools of the task do not name, and names those it has', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [{ name: 'triggers_set', input: { when: { on: 'post.arrived', match: {} } } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I can not wait for a letter.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters.',
    actions: ['triggers_set'],
  });

  const task = await readTask(ctx, taskID);

  const last = ctx.requests.findLast((request) => ctx.isFor('Tiles')(request));

  expect({ result: last?.messages.at(-1), state: task.state }).toStrictEqual({
    result: expect.objectContaining({
      isError: true,
      text: expect.stringMatching(/nothing you can wait for\. Wait for one of .*time\.at/u),
    }),
    state: 'done',
  });
});

test('it ends the run of an ongoing task that set itself a wait with no end, and starts it at its next time', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: ctx.daily,
    actions: ['triggers_set', 'post.arrived'],
  });

  ctx.script(
    {
      toolUses: [{ name: 'triggers_set', input: { when: { on: 'post.arrived', match: {} } } }],
      when: ctx.isFor('Peas'),
    },
    { text: 'Counted one.', when: ctx.isFor('Peas') },
    { text: 'Counted two.', when: ctx.isFor('Peas') },
    { text: 'Read the letter.', when: ctx.isFor('Peas') },
  );

  await ctx.pass(3_600_000);

  const first = await readTask(ctx, taskID);

  await ctx.pass(86_400_000);

  const second = await readTask(ctx, taskID);

  await ctx.takeInLetter('red', 'robin');

  const third = await readTask(ctx, taskID);

  expect([first.report, second.report, third.report]).toStrictEqual([
    'Counted one.',
    'Counted two.',
    'Read the letter.',
  ]);
});

test.each([
  { report: 'wake', requests: 1, given: 1 },
  { report: 'next-turn', requests: 0, given: 1 },
  { report: 'none', requests: 0, given: 0 },
])('it gives the conversation a report that says $report', async (row) => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', report: row.report });

  const requests = ctx.requests.filter((request) => ctx.isForConversation(request)).length;

  const task = await readTask(ctx, taskID);

  await ctx.post({ text: 'How is it going?' });

  const inputs = ctx.requests.at(-1)?.messages.filter((message) => message.role === 'user');

  const given = inputs?.filter(
    (message) => message.role === 'user' && message.text.includes('Sown.'),
  ).length;

  expect({ requests, given, kept: task.report }).toStrictEqual({
    requests: row.requests,
    given: row.given,
    kept: 'Sown.',
  });
});

test('it starts a task while the wake limit that you set cannot be read, and says so until you set it again', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.set-wake-limit', { times: 9 });
  await ctx.damageClear('tasks.settings-changed');
  await ctx.sleep(1000);

  const damaged = await ctx.act('tasks.read-wake-limit', {});

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await readTask(ctx, taskID);

  await ctx.act('tasks.set-wake-limit', { times: 7 });

  const again = await ctx.act('tasks.read-wake-limit', {});

  expect({ damaged, state: task.state, again }).toStrictEqual({
    damaged: { times: 20, isDamaged: true },
    state: 'done',
    again: { times: 7, isDamaged: false },
  });
});

test('it gives a one-off that waits for a model that is gone the new one at once', async () => {
  const ctx = await setupTest();

  ctx.taskModels.push({ name: 'Quick', about: 'short work' }, { name: 'Plain', about: 'any work' });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    model: 'Quick',
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    actions: [],
  });

  ctx.taskModels.shift();

  const resting = await readTask(ctx, taskID);

  expect(resting.problem).toContain('Quick');

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const held = await readTask(ctx, taskID);

  expect(held.problem).toContain('Quick');

  // Any other part of the run stays as it opened, so a change of one would reach nothing.
  const refused = await ctx.attempt('tasks.change', {
    taskID,
    model: 'Plain',
    brief: 'Sow beans.',
  });

  // A run takes one model, so the model that is back and a later change reach it no more.
  await ctx.act('tasks.change', { taskID, model: 'Plain' });

  const again = await ctx.attempt('tasks.change', { taskID, model: null });

  await ctx.settle();

  const after = await readTask(ctx, taskID);

  expect({
    held: held.state,
    refused,
    again: again.kind,
    after: { state: after.state, report: after.report },
  }).toStrictEqual({
    held: 'waiting',
    refused: expect.objectContaining({ refusal: { kind: 'no-next-start' } }),
    again: 'refused',
    after: { state: 'done', report: 'Sown.' },
  });
});

test('it gives a one-off whose model goes the one that its task was changed to before', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.taskModels.push({ name: 'Quick', about: 'short work' });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    model: 'Quick',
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
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);
  await ctx.act('tasks.change', { taskID, model: null });

  ctx.taskModels.pop();

  const before = await readTask(ctx, taskID);

  gate.resolve();

  await ctx.settle();
  await ctx.pass(60_000);

  const after = await readTask(ctx, taskID);

  expect({ before: before.state, after: after.report }).toStrictEqual({
    before: 'running',
    after: 'Sown.',
  });
});

test('it keeps a postponement when a task change reorders weekdays', async () => {
  const ctx = await setupTest();

  const repeat = { frequency: 'weekly', at: ['09:00'] };

  const taskID = await ctx.createTask({
    name: 'Trays',
    brief: 'Count the seedlings.',
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { ...repeat, byDay: ['wed', 'tue'] } } },
    },
    actions: [],
  });

  const task = await readTask(ctx, taskID);

  invariant(task.nextAtMs !== null);

  const untilMs = task.nextAtMs + 3_600_000;

  await ctx.act('time.postpone', { triggerID: task['triggerID'], until: untilMs });

  await ctx.act('tasks.change', {
    taskID,
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { ...repeat, byDay: ['tue', 'wed'] } } },
    },
  });

  const changed = await readTask(ctx, taskID);

  expect(changed.nextAtMs).toBe(untilMs);
});

test('it shows the start date for tasks that repeat every day or every other day', async () => {
  const ctx = await setupTest();

  const repeat = { frequency: 'daily', at: ['09:00'], starts: '2027-04-05' };

  const plain = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: { on: 'time.repeats', match: { schedule: { repeat } } },
    actions: [],
  });

  const skipping = await ctx.createTask({
    name: 'Water',
    brief: 'Water the peas.',
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { ...repeat, interval: 2 } } },
    },
    actions: [],
  });

  const shown = [await readTask(ctx, plain), await readTask(ctx, skipping)];

  expect(shown.map((task) => task.startsWhen)).toStrictEqual([
    'every day at 09:00 from Mon 5 Apr 2027 (UTC)',
    'every 2 days at 09:00 from Mon 5 Apr 2027 (UTC)',
  ]);
});

test('it starts a task while its card is open and asks about each action, and your yes counts from the next one in that run', async () => {
  const ctx = await setupTest({ isRuled: true });

  const plant = { name: 'yard_plant', input: { seed: 'peas' } };

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  ctx.script(
    { toolUses: [plant], when: ctx.isFor('Sow') },
    { text: 'I asked.', when: ctx.isFor('Sow') },
  );

  await ctx.pass(3_600_000);

  const open = await ctx.readQuestions();
  const waiting = await readTask(ctx, taskID);

  await ctx.answer('approve');

  // The yes to the card leaves the question that the task had asked before it.
  const left = await ctx.readQuestions();

  ctx.script(
    { toolUses: [plant], when: ctx.isFor('Sow') },
    { text: 'Sown.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: taskID, text: 'Sow another row.' });

  const last = ctx.requests.findLast((request) => ctx.isFor('Sow')(request));

  const asked = await ctx.readQuestions();

  expect({
    open: open.map((question) => question.operation),
    waiting: { state: waiting.state, waitsFor: waiting.waitsFor.map((one) => one.kind) },
    left: left.map((question) => question.operation),
    result: last?.messages.findLast((message) => message.role === 'result'),
    asked: asked.map((question) => question.operation),
  }).toStrictEqual({
    open: ['rules.grant', 'yard.plant'],
    waiting: { state: 'waiting', waitsFor: ['card'] },
    left: ['yard.plant'],
    result: expect.objectContaining({ name: 'yard_plant', isError: false }),
    asked: ['yard.plant'],
  });
});

test('it starts a task that you said no to, and asks you about each use of a tool', async () => {
  const ctx = await setupTest({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  await ctx.answer('reject');

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'I asked.', when: ctx.isFor('Sow') },
  );

  await ctx.pass(3_600_000);

  const questions = await ctx.readQuestions();
  const task = await readTask(ctx, taskID);

  expect({ asked: questions.map((question) => question.operation), task }).toStrictEqual({
    asked: ['yard.plant'],
    task: expect.objectContaining({ state: 'waiting' }),
  });
});

test('it shows nobody waiting on a task once the task that asked it is stopped', async () => {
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
    { text: 'Let me look.', when: ctx.isFor('Keeper') },
  );

  const sow = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const before = await readTask(ctx, keeper);

  await ctx.act('tasks.stop', { taskID: sow });

  const after = await readTask(ctx, keeper);

  expect({ before: before.waitedForBy, after: after.waitedForBy }).toStrictEqual({
    before: [{ taskID: sow, name: 'Sow' }],
    after: [],
  });
});

test('it leaves a working task run under the control of its task', async () => {
  const ctx = await setupTest();

  const never = Promise.withResolvers<void>().promise;

  ctx.script({ text: 'one', gate: never, when: ctx.isFor('Sow') });

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await readTask(ctx, taskID);

  const working = z.looseObject({ runID: z.string() }).parse(task['run']);
  const subject = { type: 'tasks.run', id: working.runID };

  const result = await ctx.attempt('kernel.forget', { subject });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { code: 'never-forgotten', subject, endedBy: 'tasks' },
  });
});

test('it refuses the ID of a run that still works or that nobody had, and a cursor it never gave', async () => {
  const ctx = await setupTest();

  const never = Promise.withResolvers<void>().promise;

  ctx.script({ text: 'one', gate: never, when: ctx.isFor('Sow') });

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await readTask(ctx, taskID);

  const working = z.looseObject({ runID: z.string() }).parse(task['run']);

  const open = await ctx.attempt('tasks.runs', { runID: working.runID });
  const unknown = await ctx.attempt('tasks.runs', { runID: 'nobody' });
  const cursor = await ctx.attempt('tasks.runs', { cursor: 'next' });

  expect([open, unknown, cursor]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'not-found' } },
    { kind: 'refused', refusal: { kind: 'not-found' } },
    { kind: 'invalid', issues: [{ path: ['cursor'] }] },
  ]);
});
