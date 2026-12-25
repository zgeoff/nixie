import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTaskHost } from './start-task-host.ts';

type TaskHost = Awaited<ReturnType<typeof startTaskHost>>;

test('it starts a one-off now, reports to the conversation and ends', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { text: 'The steel one is quieter.', when: ctx.isFor('Compare kettles') },
    { text: 'Get the steel one.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Compare kettles', brief: 'Compare two kettles.' });

  expect({
    brief: ctx.readTaskInputs('Compare kettles'),
    heard: ctx.readConversationInput(),
    task: await ctx.readTask(taskID),
  }).toStrictEqual({
    brief: [
      expect.stringMatching(/^<owner-message [^>]*>\nCompare two kettles\.\n<\/owner-message>$/u),
    ],
    heard: expect.stringMatching(
      /^<system-message type="task-messages"[^>]*>\nReport from the task "Compare kettles":\n\nThe steel one is quieter\.\n/u,
    ),
    task: expect.objectContaining({ state: 'done', report: 'The steel one is quieter.' }),
  });
});

test('it returns the same task for the same name and brief, and refuses the name with another brief until it ends', async () => {
  const ctx = await startTaskHost();

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily };

  const first = await ctx.createTask(sow);
  const again = await ctx.createTask(sow);
  const taken = await ctx.attempt('tasks.create', { ...sow, brief: 'Sow beans.' });

  await ctx.act('tasks.stop', { taskID: first });

  const free = await ctx.attempt('tasks.create', { ...sow, brief: 'Sow beans.' });

  expect({ isSame: first === again, taken, free: free.kind }).toStrictEqual({
    isSame: true,
    taken: expect.objectContaining({
      kind: 'refused',
      refusal: expect.objectContaining({ kind: 'name-taken' }),
    }),
    free: 'done',
  });
});

test('it names each part of a repeat that it did not change, and sets the time all the same', async () => {
  const ctx = await startTaskHost();

  const sow = { name: 'Sow', brief: 'Sow peas.' };

  const taskID = await ctx.createTask({
    ...sow,
    actions: ['yard_plant'],
    limits: { dollars: 5 },
    when: ctx.daily,
  });

  const again = await ctx.act('tasks.create', {
    ...sow,
    ongoing: true,
    actions: ['yard.plant', 'shed_paint'],
    limits: { turns: 3, dollars: 1 },
    context: { memory: false },
    when: { on: 'time.at', match: { at: ctx.startMs + 7_200_000 } },
  });

  expect(again).toMatchObject({
    taskID,
    isRepeat: true,
    tools: ['yard_plant'],
    firstAtMs: ctx.startMs + 7_200_000,
    sentence:
      'This task was already there, and this call did not change whether it is ongoing, its tools, its limit of turns, its dollar limit or whether it reads the memory. To change that, stop the task with tasks_stop, then create it again.',
  });
});

test('it refuses a repeat with no when as a task that is already open', async () => {
  const ctx = await startTaskHost();

  const sow = {
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    actions: ['yard_plant'],
    limits: { dollars: 5 },
    context: { memory: false },
  };

  const taskID = await ctx.createTask(sow);
  const same = await ctx.attempt('tasks.create', { ...sow, actions: ['yard.plant'] });
  const less = await ctx.attempt('tasks.create', { name: 'Sow', brief: 'Sow peas.' });
  const more = await ctx.attempt('tasks.create', { ...sow, limits: { dollars: 9 } });

  const kept = 'This task was already there, and it goes on as it was.';

  const capped =
    'This task was already there, and this call did not change its dollar limit. To change that, stop the task with tasks_stop, then create it again.';

  expect({ same, less, more }).toStrictEqual({
    same: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'already-open', taskID, sentence: kept },
      sentence: 'This task was already there, so nothing was created.',
    },
    less: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'already-open', taskID, sentence: kept },
      sentence: 'This task was already there, so nothing was created.',
    },
    more: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'already-open', taskID, sentence: capped },
      sentence: 'This task was already there, so nothing was created.',
    },
  });
});

test('it refuses a taken name before it asks you, and again once you say yes', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });

  await ctx.attempt('tasks.create', { name: 'Sow', brief: 'Sow peas.', when: ctx.daily });
  await ctx.attempt('tasks.create', { name: 'Sow', brief: 'Sow beans.', when: ctx.daily });
  await ctx.answer('approve');
  await ctx.answer('approve');

  const third = await ctx.attempt('tasks.create', {
    name: 'Sow',
    brief: 'Sow leeks.',
    when: ctx.daily,
  });

  expect({
    tasks: await ctx.readTasks(),
    third,
    asked: await ctx.readQuestions(),
  }).toStrictEqual({
    tasks: [expect.objectContaining({ name: 'Sow' })],
    third: expect.objectContaining({
      kind: 'refused',
      refusal: expect.objectContaining({ kind: 'name-taken' }),
    }),
    asked: [],
  });
});

test.each([
  [{ actions: ['garden_fly'] }],
  [{ limits: { turns: 30 } }],
  [{ when: { on: 'time.at', match: { at: 'yesterday' } } }],
])('it refuses %j before it asks you', async (wrong) => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });

  await ctx.act('tasks.set-limits', { max: { turns: 20 } });

  const made = await ctx.attempt('tasks.create', { name: 'Sow', brief: 'Sow peas.', ...wrong });

  expect({ made: made.kind, asked: await ctx.readQuestions() }).toStrictEqual({
    made: expect.toBeOneOf(['refused', 'invalid']),
    asked: [],
  });
});

test('it checks a new wait of a task against the tools the task was given, before it asks you', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });

  const sow = { name: 'Sow', brief: 'Sow peas.' };

  await ctx.attempt('tasks.create', { ...sow, actions: ['yard_plant'], when: ctx.daily });
  await ctx.answer('approve');

  const again = await ctx.attempt('tasks.create', {
    ...sow,
    when: { on: 'conversation.quiet', match: { from: '01:00', to: '05:00', quietMinutes: 30 } },
  });

  expect({ again: again.kind, asked: await ctx.readQuestions() }).toStrictEqual({
    again: 'invalid',
    asked: [],
  });
});

test('it closes the cards that would stop or message a task once the task ends, and asks about neither again', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.stop', 'tasks.message'] });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: ctx.daily,
  });

  const to = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  const message = {
    toolUses: [{ name: 'tasks_message', input: { to, text: 'Use the long bed.' } }],
  };

  ctx.script(message, { text: 'I asked you.' });

  await ctx.attempt('tasks.stop', { taskID });
  await ctx.post({ text: 'Tell it to use the long bed.' });
  await ctx.attempt('tasks.stop', { taskID });

  const before = await ctx.readQuestions();

  ctx.script({ text: 'It ended.' });

  await ctx.answer('approve');

  const after = await ctx.readQuestions();
  const stopped = await ctx.attempt('tasks.stop', { taskID });

  ctx.script(message, { text: 'It takes no messages now.' });

  await ctx.post({ text: 'Tell it again.' });

  const told = ctx.requests.at(-1)?.messages.at(-1);

  expect({
    before: before.map((card) => card.operation),
    after,
    stopped: stopped.kind,
    told,
    asked: await ctx.readQuestions(),
  }).toStrictEqual({
    before: ['tasks.stop', 'tasks.message', 'tasks.stop'],
    after: [],
    stopped: 'refused',
    told: expect.objectContaining({
      name: 'tasks_message',
      text: expect.stringContaining('That task has ended and takes no messages'),
    }),
    asked: [],
  });
});

test('it shows the tools a task has on the card that sets its wait again', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily };

  await ctx.attempt('tasks.create', { ...sow, actions: ['yard_plant'] });
  await ctx.answer('approve');
  await ctx.attempt('tasks.create', sow);

  const [card] = await ctx.readQuestions();

  expect(card?.description).toMatchObject({
    value: { fields: expect.arrayContaining([{ label: 'Tools', value: 'yard.plant' }]) },
  });
});

test('it hands the time of a one-off that still works to the run it has, and opens no other', async () => {
  const ctx = await startTaskHost();

  const sow = { name: 'Sow', brief: 'Sow peas.' };
  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Sown one row.', gate: gate.promise, when: ctx.isFor('Sow') },
    { text: 'Sown two rows.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask(sow);

  await ctx.createTask({
    ...sow,
    when: { on: 'time.at', match: { at: ctx.startMs + 600_000 } },
  });

  await ctx.pass(600_000);

  const during = ctx.countTaskRequests('Sow');

  gate.resolve();

  await ctx.settle();

  const last = ctx.requests.findLast((request) => ctx.isFor('Sow')(request));

  expect({
    during,
    roles: last?.messages.map((message) => message.role),
    task: await ctx.readTask(taskID),
  }).toStrictEqual({
    during: 1,
    roles: ['user', 'assistant', 'user'],
    task: expect.objectContaining({ state: 'done', report: 'Sown two rows.' }),
  });
});

test('it says when a task that waits for a quiet conversation may next start, counted from your last message', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { text: 'Good night.', when: ctx.isForConversation },
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const created = await ctx.act('tasks.create', {
    name: 'Sow',
    brief: 'Sow peas.',
    when: { on: 'conversation.quiet', match: { from: '01:00', to: '05:00', quietMinutes: 30 } },
  });

  await ctx.pass(6 * 3_600_000 + 50 * 60_000);
  await ctx.post({ text: 'Still up.' });

  const [talking] = await ctx.readTasks();

  await ctx.pass(30 * 60_000);

  const [ran] = await ctx.readTasks();

  expect({ created, next: [talking?.nextAtMs, ran?.nextAtMs], report: ran?.report }).toStrictEqual({
    created: expect.objectContaining({ firstAtMs: Date.parse('2027-03-03T01:00:00Z') }),
    next: [Date.parse('2027-03-03T01:20:00Z'), Date.parse('2027-03-04T01:00:00Z')],
    report: 'Sown.',
  });
});

test('it gives each firing of a one-off a clean thread, with its brief first', async () => {
  const ctx = await startTaskHost();

  const isSow = ctx.isFor('Sow');

  ctx.script(
    { text: 'Sown one row.', when: isSow },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Sown two rows.', when: isSow },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', when: ctx.daily });

  await ctx.pass(3_600_000);
  await ctx.pass(86_400_000);

  const inputs = ctx.readTaskInputs('Sow');

  expect({
    requests: ctx.countTaskRequests('Sow'),
    inputs,
    task: await ctx.readTask(taskID),
  }).toStrictEqual({
    requests: 2,
    inputs: [expect.stringContaining('Sow peas.'), expect.any(String)],
    task: expect.objectContaining({
      state: 'waiting',
      report: 'Sown two rows.',
      nextAtMs: ctx.startMs + 3_600_000 + 172_800_000,
    }),
  });
});

test('it starts a one-off at each later time of its repeat, though a run of it set a wait with no end', async () => {
  const ctx = await startTaskHost();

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
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Sown two rows.', when: isSow },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Sown three rows.', when: isSow },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', when: ctx.daily });

  await ctx.pass(3_600_000);

  // The run read that its wait was set before it reported.
  const [, second] = ctx.requests.filter(isSow);
  const set = second?.messages.at(-1);

  await ctx.pass(86_400_000);
  await ctx.pass(86_400_000);

  expect({
    set,
    requests: ctx.countTaskRequests('Sow'),
    inputs: ctx.readTaskInputs('Sow'),
    task: await ctx.readTask(taskID),
  }).toStrictEqual({
    set: expect.objectContaining({
      role: 'result',
      isError: false,
      text: expect.stringContaining('"isNew":true'),
    }),
    requests: 4,
    inputs: [
      expect.stringContaining('Sow peas.'),
      expect.stringContaining('2027-03-04T19:00:00+00:00'),
    ],
    task: expect.objectContaining({ state: 'waiting', report: 'Sown three rows.' }),
  });
});

test('it keeps the time that comes while a run of a one-off waits for your answer, and gives it a clean thread after', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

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

  const during = ctx.countTaskRequests('Sow');

  await ctx.answer('approve');
  await ctx.pass(600_000);

  expect({
    during,
    after: ctx.countTaskRequests('Sow'),
    inputs: ctx.readTaskInputs('Sow'),
    task: await ctx.readTask(taskID),
  }).toStrictEqual({
    during: 2,
    after: 4,
    inputs: [
      expect.stringContaining('Sow peas.'),
      expect.stringContaining('2027-03-02T20:00:00+00:00'),
    ],
    task: expect.objectContaining({ state: 'waiting', report: 'Sown two rows.' }),
  });
});

test('it keeps one thread for an ongoing task, with what its earlier runs said', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { text: 'Two seedlings.', when: ctx.isFor('Peas') },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Four, two more.', when: ctx.isFor('Peas') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  await ctx.createTask({ name: 'Peas', brief: 'Count peas.', ongoing: true, when: ctx.daily });
  await ctx.pass(3_600_000);
  await ctx.pass(86_400_000);

  const last = ctx.requests.findLast((request) => ctx.isFor('Peas')(request));

  expect(last?.messages.map((message) => message.role)).toStrictEqual([
    'user',
    'user',
    'assistant',
    'user',
  ]);
});

test('it ends itself after its turn, keeps the result of that call, and starts no more', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [{ name: 'tasks_end', input: { reason: 'The peas are in.' } }],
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
  });

  await ctx.pass(3_600_000);
  await ctx.pass(86_400_000);

  const last = ctx.requests.findLast((request) => ctx.isFor('Pea watch')(request));

  expect({
    results: last?.messages.filter((message) => message.role === 'result'),
    heard: ctx.readConversationInput(),
    requests: ctx.countTaskRequests('Pea watch'),
    task: await ctx.readTask(taskID),
  }).toStrictEqual({
    results: [expect.objectContaining({ name: 'tasks_end', isError: false })],
    heard: expect.stringContaining('The task "Pea watch" ended itself: The peas are in.'),
    requests: 2,
    task: expect.objectContaining({ state: 'ended', report: 'The peas are in.', nextAtMs: null }),
  });
});

test('it leaves the question of a task that ends itself open, and tells the conversation what your yes did', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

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
  });

  await ctx.pass(3_600_000);

  const ended = await ctx.readTask(taskID);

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

test('it refuses a message to a task that has ended', async () => {
  const ctx = await startTaskHost();
  const taskID = await ctx.createTask({ name: 'Peas', brief: 'Count.', ongoing: true });

  await ctx.act('tasks.stop', { taskID });

  const said = await ctx.attempt('tasks.post', { to: taskID, text: 'Hello?' });

  expect(said).toMatchObject({
    kind: 'refused',
    sentence: 'That task has ended and takes no messages; start a new task for more work',
  });
});

test('it starts no call or request past the limit of turns, and goes on once you raise it', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', limits: { turns: 1 } });
  const held = await ctx.readTask(taskID);

  const heard = ctx.readConversationInput();
  const requests = ctx.countTaskRequests('Sow');

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.raise-limits', { taskID, turns: 5 });

  const last = ctx.requests.findLast((request) => ctx.isFor('Sow')(request));

  expect({
    held,
    heard,
    requests,
    results: last?.messages.filter((message) => message.role === 'result'),
    after: await ctx.readTask(taskID),
  }).toStrictEqual({
    held: expect.objectContaining({
      state: 'limited',
      problem:
        'It used all the turns of its limit. It goes on only when you raise the limit. If the limit is at the maximum for all tasks, you must raise the maximum first.',
    }),
    heard: expect.stringContaining(
      'The task "Sow" paused: the run used 1 turns of its limit of 1. It keeps its work, and goes on only when your human raises its limits. A limit at the maximum for all tasks needs that maximum raised first.',
    ),
    requests: 1,
    results: [
      expect.objectContaining({ text: 'This call did not run: the turn reached its limit.' }),
    ],
    after: expect.objectContaining({ state: 'done', report: 'Sown.', problem: null }),
  });
});

test.each([
  {
    title: 'only its dollars',
    limits: { turns: 1, dollars: 10 },
    raise: { dollars: 11 },
    reached: { limit: 'turns', used: 1 },
  },
  {
    title: 'its dollars to less than it spent',
    limits: { dollars: 1 },
    raise: { dollars: 1.5 },
    reached: { limit: 'dollars', used: 2 },
  },
])('it keeps a run held that is still at a limit once you raise $title', async (row) => {
  const ctx = await startTaskHost();

  ctx.prices.dollarsEach = 2;

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
      when: ctx.isFor('Sow'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', limits: row.limits });
  const raised = await ctx.attempt('tasks.raise-limits', { taskID, ...row.raise });
  const task = await ctx.readTask(taskID);

  expect({ raised, state: task.state, requests: ctx.countTaskRequests('Sow') }).toStrictEqual({
    raised: expect.objectContaining({
      kind: 'refused',
      refusal: { kind: 'still-at-limit', ...row.reached },
    }),
    state: 'limited',
    requests: 1,
  });
});

test.each([
  { meter: 'turns', limits: { turns: 1 }, raise: { turns: 5 } },
  { meter: 'dollars', limits: { dollars: 1 }, raise: { dollars: 5 } },
])(
  'it lets a run at your maximum of $meter go on once you raise the maximum, then the limit',
  async (row) => {
    const ctx = await startTaskHost();

    ctx.prices.dollarsEach = 2;

    ctx.script(
      {
        toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
        usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
        when: ctx.isFor('Sow'),
      },
      { text: 'Noted.', when: ctx.isForConversation },
    );

    await ctx.act('tasks.set-limits', { default: row.limits, max: row.limits });

    const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
    const early = await ctx.attempt('tasks.raise-limits', { taskID, ...row.raise });

    ctx.script(
      { text: 'Sown.', when: ctx.isFor('Sow') },
      { text: 'Good.', when: ctx.isForConversation },
    );

    await ctx.act('tasks.set-limits', { max: row.raise });
    await ctx.act('tasks.raise-limits', { taskID, ...row.raise });

    const task = await ctx.readTask(taskID);

    expect({ early: early.kind, state: task.state }).toStrictEqual({
      early: 'refused',
      state: 'done',
    });
  },
);

test('it holds a new task at your default limit', async () => {
  const ctx = await startTaskHost();

  await ctx.act('tasks.set-limits', { default: { turns: 1 } });

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await ctx.readTask(taskID);

  expect({ state: task.state, requests: ctx.countTaskRequests('Sow') }).toStrictEqual({
    state: 'limited',
    requests: 1,
  });
});

test('it holds a run with a dollar limit at an answer that has no price, says so, and goes on once you set a price and raise your maximum and then the limit', async () => {
  const ctx = await startTaskHost();

  const gate = Promise.withResolvers<void>();

  ctx.prices.dollarsEach = 0.1;

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
      gate: gate.promise,
      when: ctx.isFor('Sow'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.set-limits', { default: { dollars: 1 }, max: { dollars: 1 } });

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  ctx.prices.dollarsEach = null;

  gate.resolve();

  await ctx.settle();

  const held = await ctx.readTask(taskID);

  const heard = ctx.readConversationInput();
  const requests = ctx.countTaskRequests('Sow');

  ctx.prices.dollarsEach = 0.1;

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const early = await ctx.attempt('tasks.raise-limits', { taskID, dollars: 2 });

  await ctx.act('tasks.set-limits', { max: { dollars: 2 } });
  await ctx.act('tasks.raise-limits', { taskID, dollars: 2 });

  const after = await ctx.readTask(taskID);

  expect({ held, heard, requests, early: early.kind, after: after.state }).toStrictEqual({
    held: expect.objectContaining({
      state: 'limited',
      problem:
        "It has a dollar limit, and nixie couldn't count what its last request cost: its model has no price, or it ended without saying what it used. It goes on once you raise the limit. If the model has no price, you must also choose one with a known price. If the limit is at the maximum for all tasks, you must raise the maximum first.",
    }),
    heard: expect.stringContaining(
      'The task "Sow" paused: it has a dollar limit, and nixie couldn\'t count what its last request cost: its model has no price, or it ended without saying what it used. It keeps its work, and goes on once your human raises its limits. If the model has no price, your human must also choose one with a known price. A limit at the maximum for all tasks needs that maximum raised first.',
    ),
    requests: 1,
    early: 'refused',
    after: 'done',
  });
});

test('it holds a run with a dollar limit at an answer that did not say what it used', async () => {
  const ctx = await startTaskHost();

  ctx.prices.dollarsEach = 0.1;

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', limits: { dollars: 1 } });
  const task = await ctx.readTask(taskID);

  expect({ state: task.state, requests: ctx.countTaskRequests('Sow') }).toStrictEqual({
    state: 'limited',
    requests: 1,
  });
});

test('it holds a run with a dollar limit once a request that the model began fails with no word of what it used', async () => {
  const ctx = await startTaskHost();

  ctx.prices.dollarsEach = 0.1;

  ctx.script(
    { fail: { error: 'server_error', detail: 'the stream broke' }, when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', limits: { dollars: 1 } });
  const task = await ctx.readTask(taskID);

  expect({ state: task.state, requests: ctx.countTaskRequests('Sow') }).toStrictEqual({
    state: 'limited',
    requests: 1,
  });
});

test('it lets a run with a dollar limit go on after a request that the provider refused', async () => {
  const ctx = await startTaskHost();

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

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', limits: { dollars: 1 } });

  await ctx.pass(60_000);

  const task = await ctx.readTask(taskID);

  expect({ state: task.state, requests: ctx.countTaskRequests('Sow') }).toStrictEqual({
    state: 'done',
    requests: 2,
  });
});

test("it counts what a summary of the transcript costs toward the run's dollar limit", async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

  ctx.model.contextWindow = 1000;
  ctx.prices.dollarsEach = 0.4;

  const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      usage,
      when: ctx.isFor('Sow'),
    },
    { text: 'I asked.', usage, when: ctx.isFor('Sow') },
    { text: 'I asked to plant peas.', usage, when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', limits: { dollars: 1 } });

  await ctx.answer('approve');

  const task = await ctx.readTask(taskID);

  expect({ state: task.state, requests: ctx.countTaskRequests('Sow') }).toStrictEqual({
    state: 'limited',
    requests: 3,
  });
});

test('it holds a run at the maximum in force as the run opens, below the limit its task was given', async () => {
  const ctx = await startTaskHost();

  ctx.prices.dollarsEach = 2;

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
      when: ctx.isFor('Sow'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    limits: { dollars: 5 },
    when: ctx.daily,
  });

  await ctx.act('tasks.set-limits', { default: { dollars: 1 }, max: { dollars: 1 } });
  await ctx.pass(3_600_000);

  const task = await ctx.readTask(taskID);

  expect({ state: task.state, requests: ctx.countTaskRequests('Sow') }).toStrictEqual({
    state: 'limited',
    requests: 1,
  });
});

test('it holds a run at its dollar limit', async () => {
  const ctx = await startTaskHost();

  ctx.prices.dollarsEach = 2;

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
      when: ctx.isFor('Sow'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', limits: { dollars: 1 } });

  expect({
    requests: ctx.countTaskRequests('Sow'),
    task: await ctx.readTask(taskID),
  }).toStrictEqual({
    requests: 1,
    task: expect.objectContaining({
      state: 'limited',
      problem:
        'It reached its dollar limit. It goes on only when you raise the limit. If the limit is at the maximum for all tasks, you must raise the maximum first.',
    }),
  });
});

test('it holds a run with a dollar limit whose model has no price, says so, and goes on once it has one', async () => {
  const ctx = await startTaskHost();

  ctx.prices.dollarsEach = null;

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', limits: { dollars: 1 } });
  const held = await ctx.readTask(taskID);

  const heard = ctx.readConversationInput();
  const requests = ctx.countTaskRequests('Sow');

  ctx.prices.dollarsEach = 0.1;

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(2 * 60_000);

  const after = await ctx.readTask(taskID);

  expect({ held, heard, requests, after: after.state }).toStrictEqual({
    held: expect.objectContaining({
      state: 'limited',
      problem:
        "It has a dollar limit, and nixie doesn't know what its model costs. It goes on once you choose a model with a known price.",
    }),
    heard: expect.stringContaining(
      'The task "Sow" is held: it has a dollar limit, and nixie doesn\'t know what its model costs. It goes on once your human chooses a model with a known price.\n',
    ),
    requests: 0,
    after: 'done',
  });
});

test('it starts an ongoing task at its next time after you forgot the message that had woken it while it was held', async () => {
  const ctx = await startTaskHost();

  const keeper = await ctx.createTask({
    name: 'Keeper',
    brief: 'Keep the shed.',
    ongoing: true,
    limits: { dollars: 5 },
    when: ctx.daily,
  });

  ctx.prices.dollarsEach = null;

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: keeper, text: 'Oil the hinges.' } }],
      when: ctx.isFor('Helper'),
    },
    { text: 'Told.', when: ctx.isFor('Helper') },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Kept.', when: ctx.isFor('Keeper') },
  );

  const helper = await ctx.createTask({ name: 'Helper', brief: 'Tell the keeper.' });
  const held = await ctx.readTask(keeper);

  await ctx.act('tasks.forget', { taskID: helper });

  const forgotten = await ctx.readTask(keeper);

  ctx.prices.dollarsEach = 0.01;

  await ctx.pass(2 * 60_000);

  const released = await ctx.readTask(keeper);

  await ctx.pass(25 * 60 * 60_000);

  const later = await ctx.readTask(keeper);

  expect({
    held: held.state,
    forgotten: forgotten.state,
    released: released.state,
    later: { state: later.state, report: later.report },
  }).toStrictEqual({
    held: 'limited',
    forgotten: 'limited',
    released: 'waiting',
    later: { state: 'waiting', report: 'Kept.' },
  });
});

test('it skips the time of a task you paused, and starts at the next one once you resume it', async () => {
  const ctx = await startTaskHost();
  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', when: ctx.daily });

  const only = { type: 'tasks.task', id: taskID };

  await ctx.act('kernel.pause', { only });
  await ctx.pass(3_600_000);

  const paused = await ctx.readTask(taskID);

  await ctx.act('kernel.resume', { only });

  const skipped = ctx.countTaskRequests('Sow');

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(86_400_000);

  expect({
    paused: paused.state,
    skipped,
    requests: ctx.countTaskRequests('Sow'),
  }).toStrictEqual({ paused: 'paused', skipped: 0, requests: 1 });
});

test('it keeps the time that came in a pause of all nixie, and starts once that ends', async () => {
  const ctx = await startTaskHost();

  await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', when: ctx.daily });
  await ctx.act('kernel.pause', {});
  await ctx.pass(3_600_000);

  const during = ctx.countTaskRequests('Sow');

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('kernel.resume', {});
  await ctx.pass(60_000);

  expect({ during, after: ctx.countTaskRequests('Sow') }).toStrictEqual({ during: 0, after: 1 });
});

test('it keeps a run open while its question waits, and goes on with the answer', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'I asked.', when: ctx.isFor('Sow') },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const waiting = await ctx.readTask(taskID);

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.answer('approve');

  expect({
    waiting: waiting.state,
    told: ctx.readTaskInputs('Sow').at(-1),
    after: await ctx.readTask(taskID),
  }).toStrictEqual({
    waiting: 'running',
    told: expect.stringMatching(
      /\nYour call to yard_plant \(`act_\w+`\) is done\. Your human approved it at Tue 2 Mar, 18:00, London\.\n"planted peas"\n/u,
    ),
    after: expect.objectContaining({ state: 'done', report: 'Sown.' }),
  });
});

test('it asks nothing more in one run for a call you declined in it', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

  const call = { name: 'yard_plant', input: { seed: 'peas' } };

  ctx.script(
    { toolUses: [call], when: ctx.isFor('Sow') },
    { text: 'I asked.', when: ctx.isFor('Sow') },
    { toolUses: [call], when: ctx.isFor('Sow') },
    { text: 'I asked again.', when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  await ctx.answer('reject');

  const asked = await ctx.readQuestions();

  expect({ requests: ctx.countTaskRequests('Sow'), asked }).toStrictEqual({
    requests: 4,
    asked: [],
  });
});

test('it tells the conversation the last error of a task that failed', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      fail: { error: 'invalid_request', detail: 'the kettle model refused it' },
      when: ctx.isFor('Compare kettles'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Compare kettles', brief: 'Compare.' });
  const task = await ctx.readTask(taskID);

  expect({ heard: ctx.readConversationInput(), state: task.state }).toStrictEqual({
    heard: expect.stringMatching(
      /The task "Compare kettles" failed and did no more work\.[\s\S]*the kettle model refused it/u,
    ),
    state: 'failed',
  });
});

test('it finishes a task that meets three passing errors with answers in between', async () => {
  const ctx = await startTaskHost();

  const when = ctx.isFor('Count beds');
  const busy = { fail: { error: 'overloaded', detail: 'the queue is long' }, when } as const;
  const look = { toolUses: [{ name: 'time_now', input: {} }], when };

  ctx.script(
    busy,
    look,
    busy,
    look,
    busy,
    { text: 'Twelve beds.', when },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Count beds', brief: 'Count the beds.' });

  await ctx.pass(60_000);
  await ctx.pass(60_000);
  await ctx.pass(60_000);

  const task = await ctx.readTask(taskID);

  expect({
    state: task.state,
    requests: ctx.countTaskRequests('Count beds'),
    heard: ctx.readConversationInput(),
  }).toStrictEqual({
    state: 'done',
    requests: 6,
    heard: expect.stringContaining('Report from the task "Count beds":\n\nTwelve beds.'),
  });
});

test('it leaves the open questions of a run that failed for you to answer', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    {
      fail: { error: 'invalid_request', detail: 'the model refused it' },
      when: ctx.isFor('Sow'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await ctx.readTask(taskID);
  const questions = await ctx.readQuestions();

  expect({ state: task.state, asked: questions.length }).toStrictEqual({
    state: 'failed',
    asked: 1,
  });
});

test('it runs a third task once you stop two whose model requests hang', async () => {
  const ctx = await startTaskHost();

  const never = Promise.withResolvers<void>().promise;

  ctx.script(
    { text: 'one', gate: never, when: ctx.isFor('Water ferns') },
    { text: 'two', gate: never, when: ctx.isFor('Compare kettles') },
    { text: 'three', when: ctx.isFor('Sort seeds') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const first = await ctx.createTask({ name: 'Water ferns', brief: 'Water.' });
  const second = await ctx.createTask({ name: 'Compare kettles', brief: 'Compare.' });
  const third = await ctx.createTask({ name: 'Sort seeds', brief: 'Sort.' });

  const before = ctx.countTaskRequests('Sort seeds');

  await ctx.act('tasks.stop', { taskID: first });
  await ctx.act('tasks.stop', { taskID: second });

  const task = await ctx.readTask(third);
  const status = await ctx.act('kernel.status', {});

  expect({ before, state: task.state, status }).toStrictEqual({
    before: 0,
    state: 'done',
    status: expect.objectContaining({ failing: [] }),
  });
});

test('it brings the conversation a picture that came after the run ended, which the user and the conversation can open', async () => {
  const ctx = await startTaskHost({ asks: ['shed.order'] });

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

  const ended = await ctx.readTask(taskID);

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

test('it offers one card for the rules of a task, and takes them back once the task ends', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const own = { name: 'work', ruling: 'allow', effects: ['tasks.*', 'rules.*'] };

  await ctx.act('rules.change', { kind: 'write', body: own });

  ctx.script(
    {
      toolUses: [
        {
          name: 'tasks_create',
          input: {
            name: 'Sow',
            brief: 'Sow peas.',
            when: ctx.daily,
            actions: ['yard_plant', 'shed_paint'],
          },
        },
      ],
    },
    { text: 'Created.' },
  );

  await ctx.post({ text: 'Sow peas each day.' });

  const created = ctx.requests.at(-1)?.messages.at(-1);

  const [task] = await ctx.readTasks();
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: task?.taskID ?? '' });

  ctx.script(
    { toolUses: [{ name: 'rules_grant', input: { subject: shortID } }] },
    { text: 'I offered them.' },
    { text: 'Thanks.' },
  );

  await ctx.post({ text: 'Let it.' });

  const cards = await ctx.readQuestions();

  await ctx.answer('approve');

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const asked = await ctx.readQuestions();
  const granted = await ctx.act('rules.list', {});

  const again = await ctx.attempt('rules.grant', {
    subject: { type: 'tasks.task', id: task?.taskID },
  });

  await ctx.act('tasks.stop', { taskID: task?.taskID });

  const left = await ctx.act('rules.list', {});

  const added = expect.objectContaining({ effects: ['yard.plant', 'shed.paint'] });
  const value = expect.objectContaining({ sentence: 'Let the task "Sow" run without asking' });
  const drawn = expect.objectContaining({ value });

  expect({ created, cards, asked, granted, again, left }).toStrictEqual({
    created: expect.objectContaining({
      text: expect.stringContaining(
        'Add the rule `tools of this task`: **Allow** `yard.plant` or `shed.paint` when it reaches no place outside nixie',
      ),
    }),
    cards: [
      expect.objectContaining({
        operation: 'rules.grant',
        actorID: 'assistant',
        description: drawn,
      }),
    ],
    asked: [],
    granted: expect.toIncludeSameMembers([
      expect.objectContaining({ body: own }),
      expect.objectContaining({ body: added }),
    ]),
    again: expect.objectContaining({
      kind: 'refused',
      refusal: expect.objectContaining({ code: 'nothing_to_change' }),
    }),
    left: [expect.objectContaining({ body: own })],
  });
});

test('it closes the other card for the rules of a task once one of two is approved', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  const offer = { toolUses: [{ name: 'rules_grant', input: { subject: shortID } }] };

  ctx.script(offer, { text: 'I offered them.' }, offer, { text: 'I offered them again.' });

  await ctx.post({ text: 'Let it.' });
  await ctx.post({ text: 'Let it.' });

  const before = await ctx.readQuestions();

  ctx.script({ text: 'Thanks.' });

  await ctx.answer('approve');

  const after = await ctx.readQuestions();

  expect({ before: before.map((card) => card.operation), after }).toStrictEqual({
    before: ['rules.grant', 'rules.grant'],
    after: [],
  });
});

test('it finds no rules to offer for a subject that is no task, whatever its ID', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  const offered = await ctx.attempt('rules.grant', {
    subject: { type: 'threads.thread', id: taskID },
  });

  expect(offered).toMatchObject({ kind: 'refused', refusal: { code: 'missing' } });
});

test('it gives the card for the rules of a task 14 days to wait for an answer', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  const [task] = await ctx.readTasks();
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: task?.taskID ?? '' });

  ctx.script(
    { toolUses: [{ name: 'rules_grant', input: { subject: shortID } }] },
    { text: 'I offered them.' },
  );

  await ctx.post({ text: 'Let it.' });

  const [question] = await ctx.readQuestions();

  expect(question?.expiry).toStrictEqual({
    atMs: ctx.startMs + 14 * 24 * 60 * 60 * 1000,
    source: 'policy',
  });
});

test('it offers no rules for a task that was given everything a task may use', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const own = { name: 'work', ruling: 'allow', effects: ['tasks.*', 'rules.*'] };

  await ctx.act('rules.change', { kind: 'write', body: own });

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily };

  const taskID = await ctx.createTask(sow);
  const again = await ctx.act('tasks.create', sow);
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  ctx.script(
    { toolUses: [{ name: 'rules_grant', input: { subject: shortID } }] },
    { text: 'There is none to offer.' },
  );

  await ctx.post({ text: 'Let it.' });

  expect({
    again,
    asked: await ctx.readQuestions(),
    told: ctx.requests.at(-1)?.messages.at(-1),
  }).toStrictEqual({
    again: expect.objectContaining({ rules: null }),
    asked: [],
    told: expect.objectContaining({
      text: expect.stringContaining(
        'No tool was named for that work that it can use now, so there is no rule to offer.',
      ),
    }),
  });
});

test.each([
  {
    cause: 'a message from your human',
    wake: (ctx: TaskHost, taskID: string) => ctx.act('tasks.post', { to: taskID, text: 'Go on.' }),
  },
  { cause: 'an outside event', wake: (ctx: TaskHost) => ctx.pass(3_600_000) },
])(
  'it tells a task that $cause woke how many messages came past the wake limit, and that a reply wakes their sender',
  async (row) => {
    const ctx = await startTaskHost({ wakeLimit: 1 });

    const isPeas = ctx.isFor('Peas');

    ctx.script(
      {
        toolUses: [{ name: 'tasks_message', input: { to: 'conversation', text: 'Which peas?' } }],
        when: isPeas,
      },
      { text: 'I asked.', when: isPeas },
    );

    const taskID = await ctx.createTask({
      name: 'Peas',
      brief: 'Count peas.',
      ongoing: true,
      when: ctx.daily,
    });

    const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

    const say = (text: string) => ({ name: 'tasks_message', input: { to: shortID, text } });

    ctx.script(
      {
        toolUses: [say('The green ones.'), say('And the blue ones.')],
        when: ctx.isForConversation,
      },
      { text: 'Told it.', when: ctx.isForConversation },
      { text: 'Fine.', when: ctx.isForConversation },
    );

    await ctx.act('tasks.post', { to: taskID, text: 'Start.' });

    const before = ctx.countTaskRequests('Peas');

    ctx.script({ text: 'Counted.', when: isPeas });

    await row.wake(ctx, taskID);

    const inputs: unknown = ctx.readTaskInputs('Peas').slice(-3);

    expect({ before, inputs }).toStrictEqual({
      before: 2,
      inputs: [
        expect.stringContaining(
          `2 messages from the conversation arrived after the exchange reached its limit, so they did not wake you. Oldest first. You woke for ${row.cause}, so a reply from you will wake the conversation.\n\nThe green ones.`,
        ),
        expect.not.stringContaining('arrived after'),
        expect.any(String),
      ],
    });
  },
);

test('it tells the conversation that a reply will not wake a task at the wake limit', async () => {
  const ctx = await startTaskHost({ wakeLimit: 1 });
  const taskID = await ctx.createTask({ name: 'Peas', brief: 'Count peas.', ongoing: true });
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: shortID, text: 'Count them.' } }],
      when: ctx.isForConversation,
    },
    { text: 'Told it.', when: ctx.isForConversation },
    { text: 'Two peas.', when: ctx.isFor('Peas') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  await ctx.post({ text: 'How many peas?' });

  const request = ctx.requests.findLast((one) => ctx.isForConversation(one));

  expect(JSON.stringify(request?.messages)).toContain(
    JSON.stringify(
      '1 message from "Peas" arrived after the exchange reached its limit, so it did not wake you. You woke for an outside event, so a reply from you will not wake "Peas".',
    ).slice(1, -1),
  );
});

test('it tells the conversation when the task can no longer start on its own', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
  });

  ctx.columns.set('tasks', []);
  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.pass(3_600_000);

  expect({ heard: ctx.readConversationInput(), task: await ctx.readTask(taskID) }).toStrictEqual({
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
  const ctx = await startTaskHost();

  const sow = { name: 'Sow', brief: 'Sow peas.' };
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

  const mended = await ctx.readTask(taskID);

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const after = await ctx.readTask(taskID);

  expect({ again, problem: mended.problem, state: after.state }).toStrictEqual({
    again: taskID,
    problem: null,
    state: 'done',
  });
});

test('it keeps an interrupted task waiting, and goes on with your next message', async () => {
  const ctx = await startTaskHost();

  const never = Promise.withResolvers<void>().promise;

  ctx.script({ text: 'one two', gate: never, when: ctx.isFor('Sow') });

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', ongoing: true });

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });
  await ctx.act('agent.interrupt', { threadID: `tasks/${taskID}` });

  const interrupted = await ctx.readTask(taskID);

  const requests = ctx.countTaskRequests('Sow');

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.post', { to: taskID, text: 'Go on.' });

  const after = await ctx.readTask(taskID);

  expect({
    interrupted: [interrupted.state, interrupted.problem],
    requests,
    after: [after.state, after.problem],
  }).toStrictEqual({
    interrupted: ['waiting', 'It was interrupted. Send it a message to let it go on.'],
    requests: 1,
    after: ['waiting', null],
  });
});

test('it shows an interrupted task at work again as soon as it reads your next message', async () => {
  const ctx = await startTaskHost();

  const never = Promise.withResolvers<void>().promise;

  ctx.script(
    { text: 'one two', gate: never, when: ctx.isFor('Sow') },
    { text: 'three', gate: never, when: ctx.isFor('Sow') },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', ongoing: true });

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });
  await ctx.act('agent.interrupt', { threadID: `tasks/${taskID}` });
  await ctx.act('tasks.post', { to: taskID, text: 'Go on.' });

  const task = await ctx.readTask(taskID);

  expect([task.state, task.problem]).toStrictEqual(['running', null]);
});

test('it goes on with an interrupted task when its next time comes', async () => {
  const ctx = await startTaskHost();

  const never = Promise.withResolvers<void>().promise;

  ctx.script({ text: 'one two', gate: never, when: ctx.isFor('Sow') });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: ctx.daily,
  });

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });
  await ctx.act('agent.interrupt', { threadID: `tasks/${taskID}` });

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const task = await ctx.readTask(taskID);

  expect([ctx.countTaskRequests('Sow'), task.report]).toStrictEqual([2, 'Sown.']);
});

test('it ends a one-off whose only time came while you had it paused', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
  });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.pass(3_600_000);

  const task = await ctx.readTask(taskID);

  expect({ state: task.state, requests: ctx.countTaskRequests('Sow') }).toStrictEqual({
    state: 'skipped',
    requests: 0,
  });
});

test('it tells you once that an ongoing task missed its only start while you had it paused, across a restart', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
  });

  const only = { type: 'tasks.task', id: taskID };

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.act('kernel.pause', { only });
  await ctx.pass(3_600_000);
  await ctx.act('kernel.resume', { only });
  await ctx.sleep(60_000);

  const task = await ctx.readTask(taskID);

  expect({
    heard: ctx.requests.filter((request) => ctx.isForConversation(request)).length,
    told: ctx.readConversationInput(),
    state: task.state,
    problem: task.problem,
  }).toStrictEqual({
    heard: 1,
    told: expect.stringContaining(
      'The task "Sow" missed its only start time while it was held, so send it a message or set a new time to start it.',
    ),
    state: 'waiting',
    problem:
      'Its only start time went by while it was held. Send it a message or set a new time to start it.',
  });
});

test('it starts an ongoing task that missed its only start with a message, which clears the problem', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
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

  const task = await ctx.readTask(taskID);

  expect({ state: task.state, problem: task.problem, report: task.report }).toStrictEqual({
    state: 'waiting',
    problem: null,
    report: 'Sown.',
  });
});

test('it keeps the problem of a missed start through a message that wakes nothing', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
  });

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.pass(3_600_000);
  await ctx.act('tasks.post', { to: taskID, text: 'Use the old seed.', wake: false });

  const task = await ctx.readTask(taskID);

  expect(task.problem).toBe(
    'Its only start time went by while it was held. Send it a message or set a new time to start it.',
  );
});

test('it drops the problem of a missed start for a new time', async () => {
  const ctx = await startTaskHost();

  const sow = { name: 'Sow', brief: 'Sow peas.', ongoing: true };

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

  const task = await ctx.readTask(taskID);

  expect(task.problem).toBeNull();
});

test('it says nothing of a missed start when a message that starts the task already waits', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
  });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.act('tasks.post', { to: taskID, text: 'Start once you can.' });
  await ctx.pass(3_600_000);

  const task = await ctx.readTask(taskID);

  expect({ problem: task.problem, heard: ctx.readConversationInput() }).toStrictEqual({
    problem: null,
    heard: null,
  });
});

test('it says that an ongoing task at its limit missed its only start', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    limits: { turns: 1 },
  });

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });
  await ctx.pass(3_600_000);

  const task = await ctx.readTask(taskID);

  expect({ state: task.state, problem: task.problem }).toStrictEqual({
    state: 'limited',
    problem: expect.stringMatching(/^It used all the turns .* Its only start time went by/u),
  });
});

test('it drops the problem of a missed start once a raised limit wakes the task', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    limits: { turns: 1 },
  });

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });
  await ctx.pass(3_600_000);
  await ctx.act('tasks.raise-limits', { taskID, turns: 5 });

  const task = await ctx.readTask(taskID);

  expect({ state: task.state, problem: task.problem, report: task.report }).toStrictEqual({
    state: 'waiting',
    problem: null,
    report: 'Sown.',
  });
});

test('it drops the problem of a missed start once you stop the task', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
  });

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.pass(3_600_000);
  await ctx.act('tasks.stop', { taskID });

  const task = await ctx.readTask(taskID);

  expect({ state: task.state, problem: task.problem }).toStrictEqual({
    state: 'stopped',
    problem: null,
  });
});

test('it skips the time of an ongoing task that is at its limit', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Peas') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: ctx.daily,
    limits: { turns: 1 },
  });

  await ctx.pass(3_600_000);
  await ctx.pass(86_400_000);

  const task = await ctx.readTask(taskID);

  expect({
    state: task.state,
    saysMissed: task.problem?.includes('start time'),
    requests: ctx.countTaskRequests('Peas'),
  }).toStrictEqual({
    state: 'limited',
    saysMissed: false,
    requests: 1,
  });
});

test("it gives a task one tool of a server and no other of that server's", async () => {
  const ctx = await startTaskHost();

  await ctx.act('market.open', { name: 'garden', words: ['dig', 'weed'] });

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: {} }], when: ctx.isFor('Dig') },
    { toolUses: [{ name: 'garden_weed', input: {} }], when: ctx.isFor('Dig') },
    { text: 'Dug.', when: ctx.isFor('Dig') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.createTask({ name: 'Dig', brief: 'Dig a bed.', actions: ['garden.dig'] });

  const last = ctx.requests.findLast((request) => ctx.isFor('Dig')(request));

  expect({
    tools: last?.tools
      .map((tool) => tool.name)
      .filter((name) => /^(?:garden|shed|yard)/u.test(name)),
    results: last?.messages.filter((message) => message.role === 'result'),
  }).toStrictEqual({
    tools: ['garden_dig'],
    results: [
      expect.objectContaining({ name: 'garden_dig', isError: false }),
      expect.objectContaining({ name: 'garden_weed', isError: true }),
    ],
  });
});

test.each([
  { title: 'the whole server', actions: ['garden.*'], tools: ['garden_dig', 'garden_weed'] },
  {
    title: 'everything',
    actions: undefined,
    tools: ['garden_dig', 'garden_weed', 'shed_order', 'shed_paint', 'yard_plant'],
  },
])('it gives a task the tools of a server when it was given $title', async (row) => {
  const ctx = await startTaskHost();

  await ctx.act('market.open', { name: 'garden', words: ['dig', 'weed'] });

  ctx.script(
    { text: 'Dug.', when: ctx.isFor('Dig') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.createTask({
    name: 'Dig',
    brief: 'Dig a bed.',
    ...(row.actions === undefined ? {} : { actions: row.actions }),
  });

  const last = ctx.requests.findLast((request) => ctx.isFor('Dig')(request));

  expect(
    last?.tools.map((tool) => tool.name).filter((name) => /^(?:garden|shed|yard)/u.test(name)),
  ).toStrictEqual([...row.tools]);
});

test("it starts a task without a server's tool that has gone, and says so", async () => {
  const ctx = await startTaskHost();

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

  const task = await ctx.readTask(taskID);

  await ctx.act('market.open', garden);

  const back = await ctx.readTask(taskID);

  expect({
    inputs: ctx.readTaskInputs('Dig'),
    problem: task.problem,
    back: back.problem,
  }).toStrictEqual({
    inputs: [
      expect.stringContaining('garden.dig is gone: its server no longer lists it.'),
      expect.stringContaining('Dig a bed.'),
      expect.any(String),
    ],
    problem: 'garden.dig is gone: its server no longer lists it.',
    back: null,
  });
});

test('it starts an ongoing task whose tool nixie no longer has, and says so', async () => {
  const ctx = await startTaskHost();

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

  expect(ctx.readTaskInputs('Peas')).toStrictEqual([
    expect.stringContaining('yard.plant is gone: nixie no longer has it.'),
    expect.stringContaining('Count peas.'),
    expect.any(String),
  ]);
});

test('it lists the questions of the conversation and of the tasks it started, and none to another thread', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

  const conversation = [{ type: 'threads.thread', id: 'conversation' }] as const;

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isForConversation },
    { text: 'I asked.', when: ctx.isForConversation },
    { toolUses: [{ name: 'yard_plant', input: { seed: 'beans' } }], when: ctx.isFor('Beans') },
    { text: 'I asked.', when: ctx.isFor('Beans') },
  );

  await ctx.post({ text: 'Sow peas.' });
  await ctx.pass(1000);
  await ctx.act('tasks.create', { name: 'Beans', brief: 'Sow beans.' }, conversation);

  const listed = await ctx.act('tasks.questions', {}, conversation);
  const skills = await ctx.act('tasks.questions', { family: 'skill' }, conversation);

  const elsewhere = await ctx.act('tasks.questions', {}, [
    { type: 'threads.thread', id: 'tasks/kale' },
  ]);

  const waiting = {
    shortID: expect.any(String),
    family: 'action',
    state: 'pending',
    lapsesAt: null,
    seen: 'not seen yet',
  };

  expect({ listed, skills, elsewhere }).toStrictEqual({
    listed: {
      proposals: [
        { ...waiting, task: null, sentence: 'Plant peas' },
        { ...waiting, task: 'Beans', sentence: 'Plant beans' },
      ],
    },
    skills: { proposals: [] },
    elsewhere: { proposals: [] },
  });
});

test('it lists a question you put off as deferred, and when you first saw it', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isForConversation },
    { text: 'I asked.', when: ctx.isForConversation },
  );

  await ctx.post({ text: 'Sow peas.' });

  const [question] = await ctx.readQuestions();

  const questionID = question?.id;

  await ctx.act('kernel.mark-seen', { questionID });
  await ctx.pass(60_000);
  await ctx.act('kernel.mark-seen', { questionID });

  await ctx.act('kernel.answer', {
    questionID,
    choice: 'later',
    seenDescriptionVersion: null,
    laterUntilMs: ctx.startMs + 60 * 60_000,
  });

  const listed = await ctx.act('tasks.questions', {}, [
    { type: 'threads.thread', id: 'conversation' },
  ]);

  expect(listed).toMatchObject({
    proposals: [{ state: 'deferred', seen: `seen ${new Date(ctx.startMs).toISOString()}` }],
  });
});

test("it keeps the conversation's question open when a task it started asks the same", async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

  const call = { name: 'yard_plant', input: { seed: 'peas' } };

  ctx.script(
    { toolUses: [call], when: ctx.isForConversation },
    { text: 'I asked.', when: ctx.isForConversation },
    { toolUses: [call], when: ctx.isFor('Peas') },
    { text: 'I asked.', when: ctx.isFor('Peas') },
  );

  await ctx.post({ text: 'Sow peas.' });

  await ctx.act('tasks.create', { name: 'Peas', brief: 'Sow peas.' }, [
    { type: 'threads.thread', id: 'conversation' },
  ]);

  const open = await ctx.readQuestions();

  expect(open).toHaveLength(2);
});

test('it refuses a default above its maximum and a change made from older limits, and keeps the limits', async () => {
  const ctx = await startTaskHost();

  await ctx.act('tasks.set-limits', { default: { turns: 40 }, max: { turns: 100 } });

  const over = await ctx.attempt('tasks.set-limits', { default: { turns: 200 } });
  const stale = await ctx.attempt('tasks.set-limits', { default: { turns: 10 }, base: 0 });
  const kept = await ctx.act('tasks.limits', {});

  expect({ over, stale, kept }).toMatchObject({
    over: { kind: 'refused', refusal: { kind: 'over-max', limit: 'turns', max: 100 } },
    stale: { kind: 'refused', refusal: { kind: 'stale', current: 1 } },
    kept: { limits: { default: { turns: 40 }, max: { turns: 100 } }, version: 1 },
  });
});

test('it refuses to raise the limits of a task that is not held at one', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count.',
    when: ctx.daily,
    ongoing: true,
  });

  const raised = await ctx.attempt('tasks.raise-limits', { taskID, turns: 50 });

  expect(raised).toMatchObject({ kind: 'refused', refusal: { kind: 'not-held' } });
});

test.each([['tasks.created'], ['agent.message']])(
  'it says something that quotes a forgotten task may stay when its %s record is damaged',
  async (kind) => {
    const ctx = await startTaskHost();

    ctx.script({ text: 'The steel one is quieter.', when: ctx.isFor('Compare kettles') });

    const taskID = await ctx.createTask({ name: 'Compare kettles', brief: 'Compare two kettles.' });

    await ctx.damageClear(kind);

    const forgotten = await ctx.act('tasks.forget', { taskID });

    expect(forgotten).toStrictEqual({ kind: 'forgotten', mayLeaveQuotes: true });
  },
);

test('it keeps the name of a forgotten task out of every data file', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'marker-kettle-3048',
    brief: 'Count.',
    ongoing: true,
  });

  await ctx.act('tasks.stop', { taskID });
  await ctx.attempt('tasks.post', { to: taskID, text: 'Hello?' });
  await ctx.act('tasks.forget', { taskID });

  const tasks = await ctx.readTasks();

  expect({ tasks, holdsName: ctx.readStoredText().includes('marker-kettle-3048') }).toStrictEqual({
    tasks: [],
    holdsName: false,
  });
});

test('it keeps the result of creating a task after you forget another that was open', async () => {
  const ctx = await startTaskHost();
  const sown = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', when: ctx.daily });

  const watering = await ctx.attempt('tasks.create', {
    name: 'Water',
    brief: 'Water the beds.',
    when: ctx.daily,
  });

  invariant(watering.kind === 'done', 'the task was created');

  await ctx.act('tasks.forget', { taskID: sown });

  const read = await ctx.act('kernel.result', { actionID: watering.actionID });

  expect(read).toStrictEqual({
    result: expect.objectContaining({ kind: 'done', value: watering.value }),
    input: expect.objectContaining({ kind: 'present' }),
    card: null,
  });
});

test('it erases the result of creating a task and of setting its time again once you forget it', async () => {
  const ctx = await startTaskHost();

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily };

  const first = await ctx.attempt('tasks.create', sow);
  const again = await ctx.attempt('tasks.create', sow);
  const [task] = await ctx.readTasks();

  invariant(first.kind === 'done' && again.kind === 'done', 'both creates went through');

  await ctx.act('tasks.forget', { taskID: task?.taskID });

  const results = [
    await ctx.act('kernel.result', { actionID: first.actionID }),
    await ctx.act('kernel.result', { actionID: again.actionID }),
  ];

  const result = {
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'the record of this action was forgotten',
  };

  // The second create wrote nothing of the task, so its input stays.
  expect(results).toStrictEqual([
    { result, input: { kind: 'forgotten' }, card: null },
    { result, input: { kind: 'present', value: sow }, card: null },
  ]);
});

test('it keeps the card, the words and the result of a task that waits for nothing after you forget another', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });

  await ctx.attempt('tasks.create', { name: 'Sow', brief: 'Sow peas.', ongoing: true });
  await ctx.answer('approve');

  const [sow] = await ctx.readTasks();

  const asked = await ctx.attempt('tasks.create', {
    name: 'Water',
    brief: 'Water the beds.',
    ongoing: true,
  });

  invariant(asked.kind === 'asked', 'the create waits for an answer');

  await ctx.answer('approve');
  await ctx.attempt('tasks.create', { name: 'Dig', brief: 'Dig a bed.', ongoing: true });
  await ctx.act('tasks.forget', { taskID: sow?.taskID });

  const open = await ctx.readQuestions();
  const [water] = await ctx.readTasks();
  const read = await ctx.act('kernel.result', { actionID: asked.actionID });
  const listed = await ctx.act('kernel.activity', { actionID: asked.actionID });

  const summary = expect.objectContaining({ sentence: 'Create an ongoing task' });
  const withoutSow: unknown = expect.not.arrayContaining([{ type: 'tasks.task', id: sow?.taskID }]);

  expect({ open, read, listed }).toStrictEqual({
    open: [expect.objectContaining({ operation: 'tasks.create' })],
    read: {
      result: {
        kind: 'done',
        actionID: asked.actionID,
        value: {
          kind: 'created',
          taskID: water?.taskID,
          isRepeat: false,
          tools: expect.any(Array),
          firstAtMs: null,
          rules: null,
        },
        sources: withoutSow,
      },
      input: { kind: 'present', value: { name: 'Water', brief: 'Water the beds.', ongoing: true } },
      card: null,
    },
    listed: expect.objectContaining({ records: [expect.objectContaining({ summary })] }),
  });
});

test.each([
  ['a one-off', {}],
  ['an ongoing task', { ongoing: true }],
])(
  'it leaves no event with the name or the brief of %s you forgot while it worked',
  async (_case, kind) => {
    const ctx = await startTaskHost();

    const gate = Promise.withResolvers<void>();

    ctx.script({ text: 'Counted.', when: ctx.isFor('marker-kettle-3048'), gate: gate.promise });

    const taskID = await ctx.createTask({
      name: 'marker-kettle-3048',
      brief: 'Count the marker-lids-77.',
      when: { on: 'time.at', match: { at: ctx.startMs + 60_000 } },
      ...kind,
    });

    await ctx.pass(60_000);

    const working = await ctx.readTask(taskID);

    await ctx.act('tasks.forget', { taskID });

    const named = await ctx.readKindsHolding('marker-kettle');
    const briefed = await ctx.readKindsHolding('marker-lids');

    expect({
      state: working.state,
      named,
      briefed,
    }).toStrictEqual({
      state: 'running',
      named: [],
      briefed: [],
    });
  },
);

test("it erases a transcript's prompt, which names the task, with the task's words alone", async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { text: 'Counted.', when: ctx.isFor('marker-kettle-3048') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'marker-kettle-3048', brief: 'Count the lids.' });
  const before = await ctx.readKindsHolding('marker-kettle');

  await ctx.act('kernel.forget', { subject: { type: 'tasks.task', id: taskID } });

  const after = await ctx.readKindsHolding('marker-kettle');

  expect({ before, after }).toStrictEqual({
    before: expect.arrayContaining(['agent.opened']),
    after: [],
  });
});

test('it erases what the model read of each ended run of a one-off, and keeps its report', async () => {
  const ctx = await startTaskHost();

  const isSow = ctx.isFor('Sow');

  ctx.script(
    { text: 'Sown one row.', when: isSow },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Sown two rows.', when: isSow },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', when: ctx.daily });

  await ctx.pass(3_600_000);

  const ended = await ctx.readTaskTranscripts();
  const before = await ctx.readThreadEvents();

  await ctx.pass(10_000);

  const cleaned = await ctx.readTaskTranscripts();
  const after = await ctx.readThreadEvents();
  const first = await ctx.readTask(taskID);

  await ctx.pass(86_400_000);

  expect({
    ended,
    cleaned,
    after,
    report: first.report,
    requests: ctx.countTaskRequests('Sow'),
    task: await ctx.readTask(taskID),
  }).toStrictEqual({
    ended: [expect.arrayContaining([expect.stringContaining('Sow peas.')])],
    cleaned: [[]],
    after: before,
    report: 'Sown one row.',
    requests: 2,
    task: expect.objectContaining({ state: 'waiting', report: 'Sown two rows.', name: 'Sow' }),
  });
});

test('it erases what the model read of an ongoing task only once the task ends', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { text: 'Two seedlings.', when: ctx.isFor('Peas') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: ctx.daily,
  });

  await ctx.pass(3_600_000);
  await ctx.pass(10_000);

  const resting = await ctx.readTaskTranscripts();

  await ctx.act('tasks.stop', { taskID });
  await ctx.pass(10_000);

  expect({
    resting,
    stopped: await ctx.readTaskTranscripts(),
    task: await ctx.readTask(taskID),
  }).toStrictEqual({
    resting: [expect.arrayContaining([expect.stringContaining('Count peas.')])],
    stopped: [[]],
    task: expect.objectContaining({ state: 'stopped', report: 'Two seedlings.', name: 'Peas' }),
  });
});

test('it leaves nothing of a turn that the user cut off by stopping the task', async () => {
  const ctx = await startTaskHost();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Two seedlings.', when: ctx.isFor('Peas'), gate: gate.promise });

  const taskID = await ctx.createTask({ name: 'Peas', brief: 'Count peas.' });
  const working = await ctx.readTaskTranscripts();

  await ctx.act('tasks.stop', { taskID });
  await ctx.pass(10_000);

  gate.resolve();

  await ctx.settle();

  const [threadID] = await ctx.listTaskThreadIDs();

  await ctx.attempt('agent.interrupt', { threadID });

  expect({ working, stopped: await ctx.readTaskTranscripts() }).toStrictEqual({
    working: [expect.arrayContaining([expect.stringContaining('Count peas.')])],
    stopped: [[]],
  });
});
