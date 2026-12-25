import { expect, test } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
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

test('it names the thread of the task that a report in the conversation came from', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { text: 'The steel one is quieter.', when: ctx.isFor('Compare kettles') },
    { text: 'Get the steel one.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Compare kettles', brief: 'Compare two kettles.' });
  const read = await ctx.act('conversation.read', {});

  expect(read).toStrictEqual([
    expect.objectContaining({
      author: {
        kind: 'sender',
        sender: 'tasks',
        threadID: expect.toStartWith(`tasks/${taskID}`),
      },
    }),
    expect.objectContaining({ author: { kind: 'sender', sender: 'assistant' } }),
  ]);
});

test("it names a task's thread on what nixie itself says of the task", async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { fail: { error: 'invalid_request', detail: 'the shed is locked' }, when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const read = await ctx.act('conversation.read', {});

  expect(read).toStrictEqual([
    expect.objectContaining({
      text: expect.stringContaining('The task "Sow" failed'),
      author: {
        kind: 'sender',
        sender: 'tasks',
        threadID: expect.toStartWith(`tasks/${taskID}/`),
      },
    }),
    expect.objectContaining({ author: { kind: 'sender', sender: 'assistant' } }),
  ]);
});

test('it returns the same task for the same name and brief, and refuses the name with another brief until it ends', async () => {
  const ctx = await startTaskHost();

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily, actions: [] };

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
    when: ctx.daily,
  });

  const again = await ctx.act('tasks.create', {
    ...sow,
    ongoing: true,
    actions: ['yard.plant', 'shed_paint'],
    context: { memory: false },
    when: { on: 'time.at', match: { at: ctx.startMs + 7_200_000 } },
  });

  expect(again).toMatchObject({
    taskID,
    isRepeat: true,
    tools: ['yard_plant'],
    firstAtMs: ctx.startMs + 7_200_000,
    sentence:
      'This task was already there, and this call did not change whether it is ongoing, its tools or whether it reads the memory. To change what a task was given, use tasks_change.',
  });
});

test('it refuses a repeat with no when as a task that is already open', async () => {
  const ctx = await startTaskHost();

  const sow = {
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    actions: ['yard_plant'],
    context: { memory: false },
  };

  const taskID = await ctx.createTask(sow);
  const same = await ctx.attempt('tasks.create', { ...sow, actions: ['yard.plant'] });
  const less = await ctx.attempt('tasks.create', { name: 'Sow', brief: 'Sow peas.' });
  const more = await ctx.attempt('tasks.create', { ...sow, context: { memory: true } });

  const kept = 'This task was already there, and it goes on as it was.';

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
      refusal: {
        kind: 'already-open',
        taskID,
        sentence:
          'This task was already there, and this call did not change whether it reads the memory. To change what a task was given, use tasks_change.',
      },
      sentence: 'This task was already there, so nothing was created.',
    },
  });
});

test('it refuses a taken name before it asks you, and again once you say yes', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });

  await ctx.attempt('tasks.create', {
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.attempt('tasks.create', {
    name: 'Sow',
    brief: 'Sow beans.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.answer('approve');
  await ctx.answer('approve');

  const third = await ctx.attempt('tasks.create', {
    name: 'Sow',
    brief: 'Sow leeks.',
    when: ctx.daily,
    actions: [],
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
  [{ when: { on: 'time.at', match: { at: 'yesterday' } } }],
])('it refuses %j before it asks you', async (wrong) => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });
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
    actions: [],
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

test('it shows what a repeat asks for beside the tools that the task there keeps', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily };

  await ctx.attempt('tasks.create', { ...sow, actions: ['yard_plant'] });
  await ctx.answer('approve');
  await ctx.attempt('tasks.create', { ...sow, ownNotes: true });

  const [card] = await ctx.readQuestions();

  expect(card?.description).toMatchObject({
    value: {
      fields: [
        expect.objectContaining({ label: 'Name' }),
        expect.objectContaining({ label: 'Brief' }),
        expect.objectContaining({ label: 'Starts on' }),
        expect.objectContaining({
          label: 'Already there',
          value: expect.stringContaining('An open task has this name and brief.'),
        }),
        { label: 'Tools it keeps', value: 'yard.plant' },
        { label: 'Tools', value: 'Everything a task may use' },
        expect.objectContaining({ label: expect.stringMatching(/notes/iu) }),
      ],
    },
  });
});

test("it asks before a repeat that names the assistant's own notes, and a new name on its card gives only what the card shows", async () => {
  const ctx = await startTaskHost({ isRuled: true });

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

  const peas = { name: 'Peas', brief: 'Count peas.', ongoing: true, actions: [], when: ctx.daily };

  await ctx.createTask(peas);
  await ctx.haveAssistantCall('tasks_create', { ...peas, ownNotes: true });

  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn', 'the repeat asked nothing');

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
    edits: [{ path: ['name'], value: 'Beans' }],
  });

  const tasks = await ctx.readTasks();

  const read = await Promise.all(
    tasks.map((task) => ctx.act('tasks.read', { taskID: task.taskID })),
  );

  const labels = card.description.value.fields.map((one) => one.label);

  expect({ labels, read }).toMatchObject({
    labels: expect.toIncludeAllMembers(['Already there', "Writes the assistant's own notes"]),
    read: expect.toIncludeSameMembers([
      expect.objectContaining({ name: 'Peas', ownNotes: false }),
      expect.objectContaining({ name: 'Beans', ownNotes: true }),
    ]),
  });
});

test.each<{ ruling: string; uses: boolean; asked: string[] }>([
  { ruling: 'deny', uses: false, asked: [] },
  { ruling: 'ask', uses: false, asked: ['tasks.create'] },
  { ruling: 'deny', uses: true, asked: [] },
])(
  'it holds a repeat that gives a task another trigger to a rule that says $ruling, which names the task: $uses',
  async (row) => {
    const ctx = await startTaskHost({ isRuled: true });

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

    const before = await ctx.readTask(taskID);

    // The same again needs only what a new task needs.
    await ctx.haveAssistantCall('tasks_create', { ...peas, when: ctx.daily });

    const same = ctx.requests.at(-1)?.messages.at(-1);

    await ctx.haveAssistantCall('tasks_create', {
      ...peas,
      when: { on: 'time.at', match: { at: ctx.startMs + 7_200_000 } },
    });

    const after = await ctx.readTask(taskID);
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

test('it needs no more than a new task does to repeat one as it is, and asks to change its trigger', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  await ctx.act('rules.change', {
    kind: 'write',
    body: {
      name: 'allow-new-tasks',
      ruling: 'allow',
      effects: ['tasks.create'],
      impact: { destinations: 'none' },
      note: 'New tasks never ask.',
    },
  });

  const peas = { name: 'Peas', brief: 'Count peas.', ongoing: true, actions: [] };

  await ctx.haveAssistantCall('tasks_create', { ...peas, when: ctx.daily });
  await ctx.haveAssistantCall('tasks_create', { ...peas, when: ctx.daily });

  const before = await ctx.readQuestions();

  await ctx.haveAssistantCall('tasks_create', {
    ...peas,
    when: { on: 'time.at', match: { at: ctx.startMs + 7_200_000 } },
  });

  const after = await ctx.readQuestions();

  expect([before.length, after.length]).toStrictEqual([0, 1]);
});

test('it hands the time of a one-off that still works to the run it has, and opens no other', async () => {
  const ctx = await startTaskHost();

  const sow = { name: 'Sow', brief: 'Sow peas.', actions: [] };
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
    actions: ['conversation.quiet'],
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

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.pass(3_600_000);
  await ctx.pass(86_400_000);

  const inputs = ctx.readTaskInputs('Sow');

  expect({
    requests: ctx.countTaskRequests('Sow'),
    inputs,
    task: await ctx.readTask(taskID),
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

test('it skips each time of a one-off that waits for something with no end, says so, and starts no other run', async () => {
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
    requests: ctx.countTaskRequests('Sow'),
    listed: await ctx.readRuns({ taskID }),
    task: await ctx.readTask(taskID),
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
      expect.stringContaining('The start before this one was at 2027-03-02T19:00:00+00:00'),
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

  await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: ctx.daily,
    actions: [],
  });

  await ctx.pass(3_600_000);
  await ctx.pass(86_400_000);

  const last = ctx.requests.findLast((request) => ctx.isFor('Peas')(request));

  expect(last?.messages.map((message) => message.role)).toStrictEqual([
    'user',
    'user',
    'user',
    'assistant',
    'user',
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
    actions: [],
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
    actions: ['yard_plant'],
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

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count.',
    ongoing: true,
    actions: [],
  });

  await ctx.act('tasks.stop', { taskID });

  const said = await ctx.attempt('tasks.post', { to: taskID, text: 'Hello?' });

  expect(said).toMatchObject({
    kind: 'refused',
    sentence: 'That task has ended and takes no messages; start a new task for more work',
  });
});

test('it shows the part of a run that has a price, and counts the answer that did not say what it used', async () => {
  const ctx = await startTaskHost();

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
  const listed = await ctx.readRuns({ taskID });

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
    const ctx = await startTaskHost();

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

    const stopped = await ctx.readRuns({ taskID });

    gate.resolve();

    await ctx.settle();

    const after = await ctx.readRuns({ taskID });

    expect({ stopped: stopped.runs, after: after.runs }).toStrictEqual({
      stopped: [expect.objectContaining({ outcome: 'stopped', ...row.used })],
      after: stopped.runs,
    });
  },
);

test('it counts the request that an undo of a new task cuts as one of no known cost', async () => {
  const ctx = await startTaskHost();

  const never = Promise.withResolvers<void>().promise;

  await ctx.haveAssistantCall('tasks_create', {
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  ctx.script({ text: 'Sown.', gate: never, when: ctx.isFor('Sow') });

  await ctx.pass(3_600_000);

  const [notice] = await ctx.readNotices();

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  const listed = await ctx.readRuns();

  expect(listed.runs).toStrictEqual([
    expect.objectContaining({ outcome: 'stopped', turns: 1, dollars: null, unpriced: 1 }),
  ]);
});

test('it adds no request to a run that is stopped while none is out', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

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

  const listed = await ctx.readRuns({ taskID });

  expect(listed.runs).toStrictEqual([
    expect.objectContaining({ outcome: 'stopped', turns: 2, dollars: 0.2, unpriced: 0 }),
  ]);
});

test.each([
  { title: 'has a price', dollarsEach: 2, used: { dollars: 122, unpriced: 0 } },
  { title: 'has no known price', dollarsEach: null, used: { dollars: null, unpriced: 61 } },
])('it never holds a long run whose model $title, and shows what it used', async (row) => {
  const ctx = await startTaskHost();

  ctx.prices.dollarsEach = row.dollarsEach;

  const usage = { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };

  ctx.script(
    ...Array.from({ length: 60 }, () => ({
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      usage,
      when: ctx.isFor('Sow'),
    })),
    { text: 'Sown.', usage, when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await ctx.readTask(taskID);
  const listed = await ctx.readRuns({ taskID });

  expect({ state: task.state, problem: task.problem, runs: listed.runs }).toStrictEqual({
    state: 'done',
    problem: null,
    runs: [expect.objectContaining({ outcome: 'done', turns: 61, ...row.used })],
  });
});

test('it counts no cost for a request that the provider refused, and goes on', async () => {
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

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  await ctx.pass(60_000);

  const listed = await ctx.readRuns({ taskID });

  expect({ requests: ctx.countTaskRequests('Sow'), runs: listed.runs }).toStrictEqual({
    requests: 2,
    runs: [expect.objectContaining({ outcome: 'done', turns: 2, dollars: 0.1, unpriced: 0 })],
  });
});

test('it counts what a summary of the transcript costs in what the run used', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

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

  const listed = await ctx.readRuns({ taskID });

  expect({ requests: ctx.countTaskRequests('Sow'), runs: listed.runs }).toStrictEqual({
    requests: 4,
    runs: [expect.objectContaining({ outcome: 'done', dollars: 2 })],
  });
});

test('it counts no turn for a summary of the transcript that your stop cuts, and shows the task as asking the model', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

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

  const during = await ctx.readTask(taskID);

  await ctx.act('tasks.stop', { taskID });

  gate.resolve();

  await ctx.settle();

  const listed = await ctx.readRuns({ taskID });

  expect({
    requests: ctx.countTaskRequests('Sow'),
    during: { state: during.state, isAsking: during['isAsking'] },
    runs: listed.runs,
  }).toStrictEqual({
    requests: 3,
    during: { state: 'running', isAsking: true },
    runs: [expect.objectContaining({ outcome: 'stopped', turns: 2, dollars: 1, unpriced: 1 })],
  });
});

test('it starts an ongoing task at its next time after you forgot the message that had woken it while its model was gone', async () => {
  const ctx = await startTaskHost();

  ctx.taskModels.push({ name: 'Quick', about: 'short work' });

  const keeper = await ctx.createTask({
    name: 'Keeper',
    brief: 'Keep the shed.',
    ongoing: true,
    model: 'Quick',
    when: ctx.daily,
    actions: [],
  });

  ctx.taskModels.pop();

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: keeper, text: 'Oil the hinges.' } }],
      when: ctx.isFor('Helper'),
    },
    { text: 'Told.', when: ctx.isFor('Helper') },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Kept.', when: ctx.isFor('Keeper') },
    { text: 'Kept again.', when: ctx.isFor('Keeper') },
  );

  const helper = await ctx.createTask({ name: 'Helper', brief: 'Tell the keeper.' });

  await ctx.act('tasks.forget', { taskID: helper });

  const requests = ctx.countTaskRequests('Keeper');

  ctx.taskModels.push({ name: 'Quick', about: 'short work' });

  await ctx.pass(2 * 60_000);
  await ctx.pass(25 * 60 * 60_000);

  const later = await ctx.readTask(keeper);

  expect({ requests, state: later.state, report: later.report }).toStrictEqual({
    requests: 0,
    state: 'waiting',
    report: expect.stringMatching(/^Kept/u),
  });
});

test('it skips the time of a task you paused, and starts at the next one once you resume it', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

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

  await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', when: ctx.daily, actions: [] });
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

test('it shows a task as paused by nixie in a pause of all nixie, until you resume that task', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const before = await ctx.readTask(taskID);

  await ctx.act('kernel.pause', {});

  const during = await ctx.readTask(taskID);

  await ctx.act('kernel.resume', { only: { type: 'tasks.task', id: taskID } });

  const after = await ctx.readTask(taskID);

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
    waiting: 'waiting',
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

test('it runs a fourth task once you stop two of three whose model requests hang', async () => {
  const ctx = await startTaskHost();

  const never = Promise.withResolvers<void>().promise;

  ctx.script(
    { text: 'one', gate: never, when: ctx.isFor('Water ferns') },
    { text: 'two', gate: never, when: ctx.isFor('Compare kettles') },
    { text: 'three', gate: never, when: ctx.isFor('Prune figs') },
    { text: 'four', when: ctx.isFor('Sort seeds') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const first = await ctx.createTask({ name: 'Water ferns', brief: 'Water.' });
  const second = await ctx.createTask({ name: 'Compare kettles', brief: 'Compare.' });

  await ctx.createTask({ name: 'Prune figs', brief: 'Prune.' });

  const fourth = await ctx.createTask({ name: 'Sort seeds', brief: 'Sort.' });

  const before = ctx.countTaskRequests('Sort seeds');

  await ctx.act('tasks.stop', { taskID: first });
  await ctx.act('tasks.stop', { taskID: second });

  const task = await ctx.readTask(fourth);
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

test('it opens one card by itself for the rules of a task, and takes them back once the task ends', async () => {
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

  await ctx.act('tasks.stop', { taskID: task?.taskID });

  const left = await ctx.act('rules.list', {});

  const added = expect.objectContaining({ effects: ['yard.plant', 'shed.paint'] });
  const value = expect.objectContaining({ sentence: 'Let the task "Sow" run without asking' });
  const drawn = expect.objectContaining({ value });

  expect({ created, cards, asked, granted, left }).toStrictEqual({
    created: expect.objectContaining({
      text: expect.stringContaining(
        "Add the rule `tools of this task`: **Allow** `yard.plant` or `shed.paint` when it doesn't let nixie do more, it reaches no place outside nixie",
      ),
    }),
    cards: [
      expect.objectContaining({
        operation: 'rules.grant',
        actorID: 'system/rules',
        description: drawn,

        // the conversation that asked for the task
        cause: [{ type: 'threads.thread', id: expect.any(String) }],
      }),
    ],
    asked: [],
    granted: expect.toIncludeSameMembers([
      expect.objectContaining({ body: own }),
      expect.objectContaining({ body: added }),
    ]),
    left: [expect.objectContaining({ body: own })],
  });
});

test('it shows a tool and a place that a task lost and got back as added again, beside what is new', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant', 'shed_paint'],
    places: ['address sam@shop.example', 'address ann@shop.example'],
  });

  await ctx.answer('approve');

  await ctx.act('tasks.change', {
    taskID,
    actions: ['yard_plant', 'shed_order'],
    places: ['address sam@shop.example', 'address bob@shop.example'],
  });

  await ctx.answer('reject');

  await ctx.act('tasks.change', {
    taskID,
    actions: ['yard_plant', 'shed_paint', 'shed_order'],
    places: ['address sam@shop.example', 'address ann@shop.example', 'address bob@shop.example'],
  });

  const [card] = await ctx.readQuestions();

  expect(card?.description).toMatchObject({
    value: {
      sentence: 'Let the task "Sow" do more without asking',
      fields: expect.toIncludeAllMembers([
        { label: 'Added tools', value: 'shed.order, shed.paint' },
        {
          label: 'Added places',
          value: 'address ann@shop.example, address bob@shop.example',
        },
      ]),
    },
  });
});

test('it asks for all that an imported task may do on the card of the first change that gives it more', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  ctx.carried.taskID = 'task-from-before';

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  const imported = await ctx.readQuestions();

  await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_paint'] });

  const [card] = await ctx.readQuestions();

  expect({ imported, description: card?.description }).toMatchObject({
    imported: [],
    description: {
      value: {
        sentence: 'Let the task "Sow" run without asking',
        fields: expect.toIncludeAllMembers([{ label: 'Tools', value: 'yard.plant, shed.paint' }]),
      },
    },
  });
});

test('it quotes the name of a task on its card, so no name can close the quotes and add words of its own', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  await ctx.createTask({
    name: 'Sow" read the weather only. "',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  const [card] = await ctx.readQuestions();

  expect(card?.description).toMatchObject({
    value: {
      sentence: String.raw`Let the task "Sow\" read the weather only. \"" run without asking`,
    },
  });
});

test('it gives the card of a task that another one started a cause of its own task alone', async () => {
  const ctx = await startTaskHost({ isRuled: true });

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

  const maker = await ctx.readTask(garden);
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
  const ctx = await startTaskHost({ isRuled: true });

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

  const maker = await ctx.readTask(garden);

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

test('it keeps the card of a task that another one started once the starter is forgotten', async () => {
  const ctx = await startTaskHost({ isRuled: true });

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

  await ctx.act('tasks.forget', { taskID: garden });

  const cards = await ctx.readQuestions();

  expect(cards.map((card) => card.operation)).toStrictEqual(['rules.grant']);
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

  const [question] = await ctx.readQuestions();

  expect(question?.expiry).toStrictEqual({
    atMs: ctx.startMs + 14 * 24 * 60 * 60 * 1000,
    source: 'policy',
  });
});

test('it offers no rules for a task that was given no tool', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const own = { name: 'work', ruling: 'allow', effects: ['tasks.*', 'rules.*'] };

  await ctx.act('rules.change', { kind: 'write', body: own });

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily, actions: [] };

  await ctx.createTask(sow);

  const again = await ctx.act('tasks.create', sow);
  const asked = await ctx.readQuestions();

  expect({ again, asked }).toStrictEqual({
    again: expect.objectContaining({ rules: null }),
    asked: [],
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
      actions: [],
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

    // A start on the clock says when it is, which a message from you doesn't.
    const inputs: unknown = ctx
      .readTaskInputs('Peas')
      .filter((input) => !input.includes('This start is at'))
      .slice(-3);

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

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    actions: [],
  });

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
    actions: [],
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

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    actions: [],
  });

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

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    actions: [],
  });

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
    actions: [],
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

test('it ends a one-off whose only time came while you had it paused, and tells you once, across a restart', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    actions: [],
  });

  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.pass(3_600_000);
  await ctx.sleep(60_000);
  await ctx.pass(3_600_000);

  const task = await ctx.readTask(taskID);

  expect({
    state: task.state,
    requests: ctx.countTaskRequests('Sow'),
    heard: ctx.requests.filter((request) => ctx.isForConversation(request)).length,
    told: ctx.readConversationInput(),
  }).toStrictEqual({
    state: 'skipped',
    requests: 0,
    heard: 1,
    told: expect.stringContaining(
      'The task "Sow" ended, because its only start time passed while it was paused. If it should still run, create it again.',
    ),
  });
});

test('it tells you once that an ongoing task missed its only start while you had it paused, across a restart', async () => {
  const ctx = await startTaskHost();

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

  const task = await ctx.readTask(taskID);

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
  const ctx = await startTaskHost();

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
    actions: [],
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
    actions: [],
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

test('it drops the problem of a missed start once you stop the task', async () => {
  const ctx = await startTaskHost();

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

  const task = await ctx.readTask(taskID);

  expect({ state: task.state, problem: task.problem }).toStrictEqual({
    state: 'stopped',
    problem: null,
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
      expect.stringContaining('This is the first start'),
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
    expect.stringContaining('This is the first start'),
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
  const skills = await ctx.act('tasks.questions', { tool: 'skills_write' }, conversation);

  const elsewhere = await ctx.act('tasks.questions', {}, [
    { type: 'threads.thread', id: 'tasks/kale' },
  ]);

  const waiting = {
    shortID: expect.any(String),
    tool: 'yard_plant',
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
    actions: [],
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

test('it writes the places of a task to no data file in clear, and keeps none once you forget it', async () => {
  const ctx = await startTaskHost();

  const old = 'address marker-ann@shop.example';

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
    places: [old],
  });

  await ctx.act('tasks.change', { taskID, places: [old, 'address marker-bob@shop.example'] });

  const holdsNow = ctx.readStoredText().includes('marker-');

  await ctx.act('tasks.forget', { taskID });

  const holding = await ctx.readKindsHolding('marker-ann');

  // The history of a rule keeps its places sealed until the rule itself is forgotten.
  const kinds = holding.filter((kind) => kind !== 'rules.rule-written');

  expect({ holdsNow, kinds, holdsAfter: ctx.readStoredText().includes('marker-') }).toStrictEqual({
    holdsNow: false,
    kinds: [],
    holdsAfter: false,
  });
});

test('it keeps no place of a forgotten task whose rules you agreed to', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const old = 'address marker-ann@shop.example';

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
    places: [old],
  });

  await ctx.answer('approve');
  await ctx.act('tasks.change', { taskID, places: [old, 'address marker-bob@shop.example'] });
  await ctx.answer('approve');
  await ctx.act('tasks.forget', { taskID });

  const holding = await ctx.readKindsHolding('marker-ann');

  // The history of a rule keeps its places sealed until the rule itself is forgotten.
  const kinds = holding.filter((kind) => kind !== 'rules.rule-written');

  expect({ kinds, holdsPlace: ctx.readStoredText().includes('marker-') }).toStrictEqual({
    kinds: [],
    holdsPlace: false,
  });
});

test('it puts back the places that a change took from a task', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
    places: ['address ann@shop.example'],
  });

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_change', { taskID: shortID, places: [] });

  const changed = await ctx.act('tasks.read', { taskID });
  const notices = await ctx.readNotices();

  await ctx.act('tasks.undo', { changeID: notices[0]?.changeID });

  const undone = await ctx.act('tasks.read', { taskID });

  expect({ changed, undone }).toMatchObject({
    changed: { places: [] },
    undone: { places: ['address ann@shop.example'] },
  });
});

test('it keeps the result of creating a task after you forget another that was open', async () => {
  const ctx = await startTaskHost();

  const sown = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const watering = await ctx.attempt('tasks.create', {
    name: 'Water',
    brief: 'Water the beds.',
    when: ctx.daily,
    actions: [],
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

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily, actions: [] };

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

  expect(results).toStrictEqual([
    { result, input: { kind: 'forgotten' }, card: null },
    { result, input: { kind: 'forgotten' }, card: null },
  ]);
});

test('it keeps the card, the words and the result of a task that waits for nothing after you forget another', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });

  await ctx.attempt('tasks.create', {
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    actions: [],
  });

  await ctx.answer('approve');

  const [sow] = await ctx.readTasks();

  const asked = await ctx.attempt('tasks.create', {
    name: 'Water',
    brief: 'Water the beds.',
    ongoing: true,
    actions: [],
  });

  invariant(asked.kind === 'asked', 'the create waits for an answer');

  await ctx.answer('approve');

  await ctx.attempt('tasks.create', {
    name: 'Dig',
    brief: 'Dig a bed.',
    ongoing: true,
    actions: [],
  });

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
      input: {
        kind: 'present',
        value: { name: 'Water', brief: 'Water the beds.', ongoing: true, actions: [] },
      },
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
      actions: [],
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

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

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

test('it holds a task that asks the conversation until the answer comes, and shows whom it waits for', async () => {
  const ctx = await startTaskHost();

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
  const waiting = await ctx.readTask(taskID);
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  ctx.script({ text: 'Sown the green ones.', when: ctx.isFor('Sow') });

  await ctx.haveAssistantCall('tasks_message', { to: shortID, text: 'The green ones.' });

  const after = await ctx.readTask(taskID);

  expect({
    waiting: { state: waiting.state, waitsFor: waiting.waitsFor, report: waiting.report },
    heard: ctx.readTaskInputs('Sow').at(-1),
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

test('it lets one task ask another, and shows each who waits', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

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
  const asker = await ctx.readTask(sow);
  const asked = await ctx.readTask(keeper);

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'It is dry.', wake: false } }],
      when: ctx.isFor('Keeper'),
    },
    { text: 'I told it.', when: ctx.isFor('Keeper') },
    { text: 'Sown.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: keeper, text: 'Look again.' });

  const after = await ctx.readTask(sow);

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

test.each([
  ['in words that are no message to the asker', 'It is dry.'],
  ['with nothing to say', ''],
])(
  'it leaves a question open when an ongoing task ends its run %s, until a message',
  async (_title, reply) => {
    const ctx = await startTaskHost();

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
    const asker = await ctx.readTask(sow);
    const asked = await ctx.readTask(keeper);

    const requests = ctx.countTaskRequests('Sow');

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

    const after = await ctx.readTask(sow);

    expect({
      asker: { state: asker.state, waitsFor: asker.waitsFor },
      asked: { state: asked.state, waitedForBy: asked.waitedForBy },
      requests,
      heard: ctx.readTaskInputs('Sow').slice(1),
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
  const ctx = await startTaskHost();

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

  const after = await ctx.readTask(sow);

  expect({ heard: ctx.readTaskInputs('Sow').slice(1), report: after.report }).toStrictEqual({
    heard: [
      expect.stringContaining(
        'The task "Count" that you asked finished without answering, so no answer will come.',
      ),
    ],
    report: 'Sown nine.',
  });
});

test('it tells a task that asked once the one it asked ends itself, and wakes it', async () => {
  const ctx = await startTaskHost();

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
  const after = await ctx.readTask(sow);

  expect({ heard: ctx.readTaskInputs('Sow').slice(1), report: after.report }).toStrictEqual({
    heard: [
      expect.stringContaining(
        'The task "Keeper" that you asked ended itself, so no answer will come.',
      ),
    ],
    report: 'Sown.',
  });
});

test('it leaves a question open for the next run of an ongoing task when this one never read it', async () => {
  const ctx = await startTaskHost({ wakeLimit: 1 });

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

  const unread = await ctx.readTask(sow);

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

  const after = await ctx.readTask(sow);

  expect({ unread: unread.waitsFor, after: after.waitsFor, report: after.report }).toStrictEqual({
    unread: [{ kind: 'answer', what: 'Keeper', sinceMs: expect.any(Number) }],
    after: [],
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
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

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

  const after = await ctx.readTask(sow);

  expect({
    heard: ctx.readTaskInputs('Sow').at(-1),
    state: after.state,
    report: after.report,
  }).toStrictEqual({
    heard: expect.stringContaining(row.heard),
    state: 'done',
    report: 'Sown anyway.',
  });
});

test('it tells a task that asked a repeating one-off once the run that heard it fails', async () => {
  const ctx = await startTaskHost();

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

  const after = await ctx.readTask(sow);

  expect({ heard: ctx.readTaskInputs('Sow').at(-1), state: after.state }).toStrictEqual({
    heard: expect.stringContaining(
      'The task "Count" that you asked failed, so no answer will come. Go on without it.',
    ),
    state: 'done',
  });
});

test('it tells a task that asked an ongoing one whose run fails', async () => {
  const ctx = await startTaskHost();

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
  const after = await ctx.readTask(sow);

  expect({ heard: ctx.readTaskInputs('Sow').at(-1), report: after.report }).toStrictEqual({
    heard: expect.stringContaining(
      'The task "Keeper" that you asked failed, so no answer will come.',
    ),
    report: 'Sown anyway.',
  });
});

test('it tells a task that asked once its question was forgotten before the asked run read it', async () => {
  const ctx = await startTaskHost({ wakeLimit: 1 });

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

  const read = await ctx.act('threads.read', {
    threadID: `tasks/${keeper}`,
    include: ['others'],
  });

  const entry = z.looseObject({ messageID: z.string() });
  const page = z.object({ entries: z.array(entry) });
  const question = page.parse(read).entries.at(-1);

  await ctx.act('kernel.forget', {
    subject: { type: 'threads.message', id: question?.messageID },
  });

  gate.resolve();

  await ctx.settle();

  const after = await ctx.readTask(sow);

  expect({ heard: ctx.readTaskInputs('Sow').at(-1), report: after.report }).toStrictEqual({
    heard: expect.stringContaining(
      'The task "Keeper" that you asked finished without answering, so no answer will come.',
    ),
    report: 'Sown anyway.',
  });
});

test('it refuses a question that wakes nobody, and one to a task between its starts', async () => {
  const ctx = await startTaskHost();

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
  const task = await ctx.readTask(taskID);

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

test('it stops two tasks that wake each other through questions that fail at the limit on wakes, and says so', async () => {
  const ctx = await startTaskHost({ wakeLimit: 3 });

  const ongoing = { ongoing: true, actions: [] };

  const keeper = await ctx.createTask({ ...ongoing, name: 'Keeper', brief: 'Keep the shed.' });
  const sow = await ctx.createTask({ ...ongoing, name: 'Sow', brief: 'Sow peas.' });
  const keeperID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

  const rounds = Array.from({ length: 6 }, (): readonly ScriptedReply[] => [
    {
      toolUses: [
        { name: 'tasks_message', input: { to: keeperID, text: 'Is it dry?', asks: true } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    { fail: { error: 'invalid_request', detail: 'it is locked' }, when: ctx.isFor('Keeper') },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Noted.', when: ctx.isForConversation },
  ]);

  ctx.script(...rounds.flat());

  await ctx.act('tasks.post', { to: sow, text: 'Start.' });

  const task = await ctx.readTask(sow);
  const threadIDs = await ctx.listTaskThreadIDs();

  const [from, to] = await Promise.all(
    [keeper, sow].map((taskID) =>
      ctx.readShortID({
        type: 'threads.thread',
        id: threadIDs.findLast((id) => id.startsWith(`tasks/${taskID}`)) ?? '',
      }),
    ),
  );

  const heard = ctx.requests
    .filter((request) => ctx.isForConversation(request))
    .flatMap((request) => request.messages.map((message) => JSON.stringify(message)))
    .join('\n');

  expect({
    sow: ctx.countTaskRequests('Sow'),
    keeper: ctx.countTaskRequests('Keeper'),
    state: task.state,
    problem: task.problem,
    heard,
  }).toStrictEqual({
    sow: 4,
    keeper: 2,
    state: 'waiting',
    problem: expect.stringContaining('too many messages in a row had woken it'),
    heard: expect.stringContaining(
      `The exchange between ${from} and ${to} reached 3 messages with no message from your human`,
    ),
  });
});

test('it counts a stop by another task towards the limit on wakes, so the news of it wakes no asker past that', async () => {
  const ctx = await startTaskHost({ wakeLimit: 1 });

  const ongoing = { ongoing: true, actions: [] };

  const shed = await ctx.createTask({ ...ongoing, name: 'Shed', brief: 'Keep the shed.' });

  const keeper = await ctx.createTask({
    ...ongoing,
    name: 'Keeper',
    brief: 'Close what is done.',
    actions: ['tasks_stop'],
  });

  const sow = await ctx.createTask({ ...ongoing, name: 'Sow', brief: 'Sow peas.' });
  const shedID = await ctx.readShortID({ type: 'tasks.task', id: shed });
  const keeperID = await ctx.readShortID({ type: 'tasks.task', id: keeper });

  const rested = Promise.withResolvers<void>();

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: shedID, text: 'Is it dry?', asks: true } },
        { name: 'tasks_message', input: { to: keeperID, text: 'Close the shed.' } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I wait.', when: ctx.isFor('Sow') },
    { text: 'I look later.', when: ctx.isFor('Shed') },
    {
      toolUses: [{ name: 'tasks_stop', input: { taskID: shedID } }],
      gate: rested.promise,
      when: ctx.isFor('Keeper'),
    },
    { text: 'Closed.', when: ctx.isFor('Keeper') },
    { text: 'Woken again.', when: ctx.isFor('Sow') },
    ...Array.from({ length: 4 }, () => ({ text: 'Noted.', when: ctx.isForConversation })),
  );

  await ctx.act('tasks.post', { to: sow, text: 'Start.' });

  rested.resolve();

  await ctx.pass(60_000);

  const stopped = await ctx.readTask(shed);
  const asker = await ctx.readTask(sow);

  expect({
    stopped: stopped.state,
    sow: ctx.countTaskRequests('Sow'),
    state: asker.state,
    problem: asker.problem,
  }).toStrictEqual({
    stopped: 'stopped',
    sow: 2,
    state: 'waiting',
    problem: expect.stringContaining('too many messages in a row had woken it'),
  });
});

test('it says that an answer did not wake the task past the limit on wakes, until you write to it', async () => {
  const ctx = await startTaskHost({ wakeLimit: 1 });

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

  const unheard = await ctx.readTask(taskID);

  ctx.script(
    { text: 'Counted.', when: ctx.isFor('Peas') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.post', { to: taskID, text: 'Go on.' });

  const after = await ctx.readTask(taskID);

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

test('it starts a task for a letter it names, and lets a one-off wait for the next one partway', async () => {
  const ctx = await startTaskHost();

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

  const blue = ctx.countTaskRequests('Tiles');

  await ctx.takeInLetter('red', 'robin');

  const waiting = await ctx.readTask(taskID);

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
    heard: ctx.readTaskInputs('Tiles').at(-1),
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

test('it ends a one-off once the wait it set itself lapses, and reports what it last said', async () => {
  const ctx = await startTaskHost();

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

  const waiting = await ctx.readTask(taskID);

  await ctx.pass(2 * 60_000);

  const after = await ctx.readTask(taskID);
  const listed = await ctx.readRuns({ taskID });

  expect({
    waiting: { state: waiting.state, report: waiting.report },
    after: { state: after.state, report: after.report, waitsFor: after.waitsFor },
    runs: listed.runs,
    heard: ctx.readConversationInput(),
  }).toStrictEqual({
    waiting: { state: 'waiting', report: null },
    after: { state: 'done', report: 'No letter so far.', waitsFor: [] },
    runs: [expect.objectContaining({ outcome: 'done', turns: 2 })],
    heard: expect.stringContaining('No letter so far.'),
  });
});

test('it ends a one-off only once both of its waits are over, as soon as you stop the last', async () => {
  const ctx = await startTaskHost();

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

  const lapsed = await ctx.readTask(taskID);
  const waits = await ctx.act('threads.list-waits', {});

  const listed = z.array(z.object({ triggerID: z.string() })).parse(waits);

  await ctx.act('threads.stop-wait', { triggerID: listed[0]?.triggerID });
  await ctx.settle();

  const stopped = await ctx.readTask(taskID);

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

test('it goes on in the run when one of its waits fires, and ends once the other lapses', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: { when: { on: 'time.at', match: { at: '2027-03-02T19:00' } } },
        },
        {
          name: 'triggers_set',
          input: { when: { on: 'post.arrived', match: {} }, until: '2027-03-02T20:00' },
        },
      ],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I look again at seven.', when: ctx.isFor('Tiles') },
    { text: 'Nothing at seven.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters about the tiles.',
    actions: ['post.arrived', 'triggers_set'],
  });

  await ctx.pass(3_600_000);
  await ctx.pass(60_000);

  const fired = await ctx.readTask(taskID);

  await ctx.pass(3_600_000);

  const after = await ctx.readTask(taskID);

  expect({
    fired: fired.state,
    requests: ctx.countTaskRequests('Tiles'),
    after: { state: after.state, report: after.report },
  }).toStrictEqual({
    fired: 'waiting',
    requests: 3,
    after: { state: 'done', report: 'Nothing at seven.' },
  });
});

test('it tells the task that started a one-off once the wait of the one-off lapses', async () => {
  const ctx = await startTaskHost();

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

  const before = ctx.countTaskRequests('Garden');

  await ctx.pass(121 * 60_000);

  expect({
    before,
    after: ctx.countTaskRequests('Garden'),
    heard: ctx.readTaskInputs('Garden').at(-1),
  }).toStrictEqual({
    before: 2,
    after: 3,
    heard: expect.stringContaining('No letter so far.'),
  });
});

test('it holds the end of a one-off whose wait lapsed until you resume the task, across a restart', async () => {
  const ctx = await startTaskHost();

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

  const paused = await ctx.readTask(taskID);

  await ctx.act('kernel.resume', { only });
  await ctx.pass(60_000);

  const resumed = await ctx.readTask(taskID);

  expect({ paused: paused.report, resumed: resumed.report, state: resumed.state }).toStrictEqual({
    paused: null,
    resumed: 'No letter so far.',
    state: 'done',
  });
});

test('it keeps a one-off with a schedule for its next start once the wait of one run lapses', async () => {
  const ctx = await startTaskHost();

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

  const task = await ctx.readTask(taskID);
  const listed = await ctx.readRuns({ taskID });

  expect({
    report: task.report,
    state: task.state,
    nextAtMs: task.nextAtMs,
    runs: listed.runs,
  }).toStrictEqual({
    report: 'No letter so far.',
    state: 'waiting',
    nextAtMs: Date.parse('2027-03-03T19:00:00Z'),
    runs: [expect.objectContaining({ outcome: 'done' })],
  });
});

test('it leaves a one-off open whose wait lapsed while an answer that it has not read came past the limit on wakes', async () => {
  const ctx = await startTaskHost({ wakeLimit: 1 });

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

  const task = await ctx.readTask(taskID);

  expect({ state: task.state, report: task.report, problem: task.problem }).toStrictEqual({
    state: 'waiting',
    report: null,
    problem: expect.stringContaining('too many messages in a row had woken it'),
  });
});

test('it keeps the run of a one-off open for what an operation waits for on its behalf, and goes on in it', async () => {
  const ctx = await startTaskHost();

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
  const waiting = await ctx.readTask(taskID);
  const before = await ctx.readRuns({ taskID });

  await ctx.takeInLetter('red', 'robin');

  const after = await ctx.readTask(taskID);
  const listed = await ctx.readRuns({ taskID });

  expect({
    waiting: { state: waiting.state, waitsFor: waiting.waitsFor.map((one) => one.kind) },
    ended: before.runs,
    heard: ctx.readTaskInputs('Tiles').at(-1),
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

test('it keeps a one-off that wrote three letters open until each was answered or ran out', async () => {
  const ctx = await startTaskHost();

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

  const first = await ctx.readTask(taskID);

  await ctx.takeInLetter('red', 'wren');

  const second = await ctx.readTask(taskID);

  await ctx.pass(3_600_000);
  await ctx.pass(60_000);

  const after = await ctx.readTask(taskID);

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
  const ctx = await startTaskHost();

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

  const answered = await ctx.readTask(taskID);

  await ctx.takeInLetter('red', 'robin');

  const after = await ctx.readTask(taskID);

  expect({
    answered: answered.state,
    after: { state: after.state, report: after.report },
  }).toStrictEqual({
    answered: 'waiting',
    after: { state: 'done', report: 'Robin agreed.' },
  });
});

test('it wakes a one-off for a second reply while it waits for another', async () => {
  const ctx = await startTaskHost();

  ctx.columns.set('tasks', [...(ctx.columns.get('tasks') ?? []), 'post.send']);

  ctx.script(
    {
      toolUses: [
        { name: 'post_send', input: { box: 'red', to: 'robin', key: 'robin' } },
        { name: 'post_send', input: { box: 'red', to: 'wren', key: 'wren' } },
      ],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wrote to two.', when: ctx.isFor('Tiles') },
    { text: 'Robin wrote back.', when: ctx.isFor('Tiles') },
    { text: 'Robin wrote again.', when: ctx.isFor('Tiles') },
  );

  const taskID = await ctx.createTask({ name: 'Tiles', brief: 'Ask two about the tiles.' });

  await ctx.takeInLetter('red', 'robin');
  await ctx.takeInLetter('red', 'robin');

  const waiting = await ctx.readTask(taskID);

  expect({ requests: ctx.countTaskRequests('Tiles'), state: waiting.state }).toStrictEqual({
    requests: 4,
    state: 'waiting',
  });
});

test('it wakes an ongoing task for each reply to one letter, and ends the run each time', async () => {
  const ctx = await startTaskHost();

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

  const task = await ctx.readTask(taskID);
  const listed = await ctx.readRuns({ taskID });

  expect({ runs: listed.runs.length, report: task.report }).toStrictEqual({
    runs: 3,
    report: 'Robin wrote again.',
  });
});

test.each([
  ['ongoing task', true],
  ['one-off', false],
])('it starts one run of an %s that reads both letters of one look', async (_kind, ongoing) => {
  const ctx = await startTaskHost();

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

  const task = await ctx.readTask(taskID);
  const listed = await ctx.readRuns({ taskID });

  expect({
    runs: listed.runs.length,
    report: task.report,
    letters: ctx.readTaskInputs('Tiles').slice(-2),
  }).toStrictEqual({
    runs: 1,
    report: 'I read both.',
    letters: [
      expect.stringContaining('Letter from robin'),
      expect.stringContaining('Letter from wren'),
    ],
  });
});

test('it wakes the conversation for each reply to a letter that it sent', async () => {
  const ctx = await startTaskHost();

  ctx.columns.set('conversation', [...(ctx.columns.get('conversation') ?? []), 'post.send']);

  await ctx.haveAssistantCall('post_send', { box: 'red', to: 'robin', key: 'tiles' });

  ctx.script(
    { text: 'Robin wrote back.', when: ctx.isForConversation },
    { text: 'Robin wrote again.', when: ctx.isForConversation },
  );

  const before = ctx.requests.length;

  await ctx.takeInLetter('red', 'robin');
  await ctx.takeInLetter('red', 'robin');

  expect(ctx.requests.length - before).toBe(2);
});

test('it keeps a one-off open for a wait it set itself, after a letter came for it', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [
        { name: 'triggers_set', input: { when: { on: 'post.arrived', match: { box: 'red' } } } },
      ],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wait for letters.', when: ctx.isFor('Tiles') },
    { text: 'One came.', when: ctx.isFor('Tiles') },
  );

  const taskID = await ctx.createTask({ name: 'Tiles', brief: 'Read the letters.' });

  await ctx.takeInLetter('red', 'robin');
  await ctx.pass(15 * 60_000);

  const task = await ctx.readTask(taskID);

  expect({ requests: ctx.countTaskRequests('Tiles'), state: task.state }).toStrictEqual({
    requests: 3,
    state: 'waiting',
  });
});

test('it stops the wait with no end of a one-off you write to, tells it so, and ends it with its answer', async () => {
  const ctx = await startTaskHost();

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
  const waiting = await ctx.readTask(taskID);

  await ctx.act('tasks.post', { to: taskID, text: 'Never mind the letters.' });

  const after = await ctx.readTask(taskID);

  const read = ctx.readTaskInputs('Tiles').join('\n');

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
  const ctx = await startTaskHost();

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

  const task = await ctx.readTask(taskID);
  const waits = await ctx.act('threads.list-waits', {});

  const wasTold = ctx.readTaskInputs('Tiles').some((text) => text.includes('nixie stopped'));

  expect({ state: task.state, waits, wasTold }).toStrictEqual({
    state: 'waiting',
    waits: [
      expect.objectContaining({ on: 'time.at' }),
      expect.objectContaining({ on: 'post.arrived' }),
    ],
    wasTold: false,
  });
});

test('it leaves the wait with no end of a one-off standing after a message from the assistant', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [{ name: 'triggers_set', input: { when: { on: 'post.arrived', match: {} } } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wait for letters.', when: ctx.isFor('Tiles') },
    { text: 'I still wait.', when: ctx.isFor('Tiles') },
  );

  const taskID = await ctx.createTask({ name: 'Tiles', brief: 'Read the letters.' });

  await ctx.haveAssistantCall('tasks_message', { to: taskID, text: 'How is it going?' });

  const task = await ctx.readTask(taskID);

  expect({ requests: ctx.countTaskRequests('Tiles'), state: task.state }).toStrictEqual({
    requests: 3,
    state: 'waiting',
  });
});

test('it leaves the wait with no end of a one-off standing after a message from another task', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [{ name: 'triggers_set', input: { when: { on: 'post.arrived', match: {} } } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wait for letters.', when: ctx.isFor('Tiles') },
    { text: 'I still wait.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Tiles', brief: 'Read the letters.' });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: taskID, text: 'How is it going?' } }],
      when: ctx.isFor('Beds'),
    },
    { text: 'I asked.', when: ctx.isFor('Beds') },
  );

  await ctx.createTask({ name: 'Beds', brief: 'Ask about the tiles.' });

  const task = await ctx.readTask(taskID);

  expect({ requests: ctx.countTaskRequests('Tiles'), state: task.state }).toStrictEqual({
    requests: 3,
    state: 'waiting',
  });
});

test('it goes on waiting for the reply to a letter still on its way when you write to the one-off', async () => {
  const ctx = await startTaskHost();

  ctx.columns.set('tasks', [...(ctx.columns.get('tasks') ?? []), 'post.send']);

  ctx.script(
    {
      toolUses: [{ name: 'post_send', input: { box: 'red', to: 'robin', key: 'tiles' } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wrote to robin.', when: ctx.isFor('Tiles') },
    { text: 'No reply yet.', when: ctx.isFor('Tiles') },
  );

  const taskID = await ctx.createTask({ name: 'Tiles', brief: 'Ask robin about the tiles.' });

  await ctx.act('tasks.post', { to: taskID, text: 'Any news?' });

  const task = await ctx.readTask(taskID);

  expect({ requests: ctx.countTaskRequests('Tiles'), state: task.state }).toStrictEqual({
    requests: 3,
    state: 'waiting',
  });
});

test('it leaves the waits of an ongoing task standing when you write to it', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [{ name: 'triggers_set', input: { when: { on: 'post.arrived', match: {} } } }],
      when: ctx.isFor('Tiles'),
    },
    { text: 'I wait for letters.', when: ctx.isFor('Tiles') },
    { text: 'I still wait.', when: ctx.isFor('Tiles') },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters.',
    ongoing: true,
  });

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });
  await ctx.act('tasks.post', { to: taskID, text: 'How is it going?' });

  const waits = await ctx.act('threads.list-waits', {});

  expect(waits).toStrictEqual([expect.objectContaining({ on: 'post.arrived' })]);
});

test('it refuses a wait partway for a trigger that the tools of the task do not name, and names those it has', async () => {
  const ctx = await startTaskHost();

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

  const task = await ctx.readTask(taskID);

  const last = ctx.requests.findLast((request) => ctx.isFor('Tiles')(request));

  expect({ result: last?.messages.at(-1), state: task.state }).toStrictEqual({
    result: expect.objectContaining({
      isError: true,
      text: expect.stringMatching(/nothing you can wait for\. Wait for one of .*time\.at/u),
    }),
    state: 'done',
  });
});

test('it refuses a trigger that nobody offers, and names those a task may wait for', async () => {
  const ctx = await startTaskHost();

  const refused = await ctx.attempt('tasks.create', {
    name: 'Tiles',
    brief: 'Read the letters.',
    actions: ['mail.arrived'],
    when: { on: 'post.arrived', match: {} },
  });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'unknown-tools',
      unknown: ['mail.arrived'],
      available: expect.arrayContaining(['post.arrived', 'time.at', 'yard_plant']),
    },
  });
});

test('it hears nothing of a letter it may wait for but was not given among its actions', async () => {
  const ctx = await startTaskHost();

  const refused = await ctx.attempt('tasks.create', {
    name: 'Tiles',
    brief: 'Read the letters.',
    actions: ['yard_plant'],
    when: { on: 'post.arrived', match: {} },
  });

  expect(refused.kind).toBe('invalid');
});

test('it holds a task to the accounts it was given, whatever comes to another', async () => {
  const ctx = await startTaskHost();

  ctx.accounts.push(
    { type: 'post.box', id: 'red', name: 'Red box', connectedAtMs: 0 },
    { type: 'post.box', id: 'blue', name: 'Blue box', connectedAtMs: 0 },
  );

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters.',
    accounts: ['Red box'],
    when: { on: 'post.arrived', match: {} },
    actions: ['post.arrived'],
  });

  ctx.script({ text: 'Read.', when: ctx.isFor('Tiles') });

  await ctx.takeInLetter('blue', 'wren');

  const blue = ctx.countTaskRequests('Tiles');

  await ctx.takeInLetter('red', 'robin');

  const read = await ctx.act('tasks.read', { taskID });
  const unknown = await ctx.attempt('tasks.change', { taskID, accounts: ['Green box'] });

  expect({ blue, red: ctx.countTaskRequests('Tiles'), read, unknown }).toStrictEqual({
    blue: 0,
    red: 1,
    read: expect.objectContaining({ accounts: ['Red box'] }),
    unknown: expect.objectContaining({
      refusal: {
        kind: 'unknown-accounts',
        unknown: ['Green box'],
        accounts: ['Red box', 'Blue box'],
      },
    }),
  });
});

test('it ends the run of an ongoing task that set itself a wait with no end, and starts it at its next time', async () => {
  const ctx = await startTaskHost();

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

  const first = await ctx.readTask(taskID);

  await ctx.pass(86_400_000);

  const second = await ctx.readTask(taskID);

  await ctx.takeInLetter('red', 'robin');

  const third = await ctx.readTask(taskID);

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
  const ctx = await startTaskHost();

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', report: row.report });

  const requests = ctx.requests.filter((request) => ctx.isForConversation(request)).length;

  const task = await ctx.readTask(taskID);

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

test('it wakes the conversation when a start on a trigger fails, though its reports stay with the task', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      fail: { error: 'invalid_request', detail: 'the orchard is shut' },
      when: ctx.isFor('Sow'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    report: 'none',
    when: ctx.daily,
    actions: [],
  });

  await ctx.pass(3_600_000);

  expect(ctx.readConversationInput()).toContain('the orchard is shut');
});

test('it gives a message to a one-off between its starts to the next start, after its brief', async () => {
  const ctx = await startTaskHost();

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

  const first = ctx.readTaskInputs('Sow');

  await ctx.pass(86_400_000);

  const second = ctx.readTaskInputs('Sow');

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
  const ctx = await startTaskHost();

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

  const early = ctx.countTaskRequests('Peas');

  await ctx.pass(3_600_000);

  const read = await ctx.act('tasks.read', { taskID });

  expect({ changed, early, inputs: ctx.readTaskInputs('Peas'), read }).toStrictEqual({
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
  const ctx = await startTaskHost();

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

  const [first] = ctx.readTaskInputs('Sow');

  await ctx.pass(86_400_000);

  const [second] = ctx.readTaskInputs('Sow');

  expect({ first, second }).toStrictEqual({
    first: expect.stringContaining('Sow peas.'),
    second: expect.stringContaining('Water the peas.'),
  });
});

test('it refuses a change that changes nothing, one of a task that ended, and one that leaves a one-off no start', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const same = await ctx.attempt('tasks.change', { taskID, brief: 'Sow peas.', actions: [] });
  const never = await ctx.attempt('tasks.change', { taskID, when: null });

  await ctx.act('tasks.stop', { taskID });

  const ended = await ctx.attempt('tasks.change', { taskID, brief: 'Sow beans.' });

  const kinds = [same, never, ended].map((one) => (one.kind === 'refused' ? one.refusal : one));

  expect(kinds).toStrictEqual([
    { kind: 'nothing-to-change' },
    { kind: 'would-never-start' },
    { kind: 'ended', state: 'stopped' },
  ]);
});

test('it shows each part of a change before and after on the card', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.change'] });

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: ctx.daily,
    actions: [],
  });

  await ctx.attempt('tasks.change', { taskID, actions: ['yard_plant'], report: 'none' });

  const [question] = await ctx.readQuestions();

  expect(question?.description).toMatchObject({
    value: {
      sentence: 'Change a task',
      fields: [
        { label: 'Task', value: 'Peas' },
        { label: 'Tools', value: 'yard.plant' },
        { label: 'Tools before', value: 'None' },
        { label: 'Report', value: 'Stays with the task' },
        { label: 'Report before', value: "Waits for the assistant's next turn" },
      ],
    },
  });
});

test('it takes back the rules of a task that gets a tool more, and offers the new ones', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    actions: ['yard_plant'],
    when: ctx.daily,
  });

  await ctx.answer('approve');

  const quiet = await ctx.act('tasks.change', { taskID, report: 'none' });
  const wider = await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_order'] });

  expect({ quiet, wider }).toMatchObject({
    quiet: { rules: null },
    wider: { rules: { changes: expect.arrayContaining([expect.stringContaining('shed')]) } },
  });
});

test('it gives a task a model that you marked for tasks with no question, and refuses any other with those you marked', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  ctx.taskModels.push(
    { name: 'Careful', about: 'slow and costly work' },
    { name: 'Quick', about: 'short work' },
  );

  await ctx.act('rules.change', {
    kind: 'write',
    body: {
      name: 'allow-tasks',
      ruling: 'allow',
      effects: ['tasks.create'],
      impact: { destinations: 'none' },
      note: 'Tasks never ask.',
    },
  });

  const create = { name: 'Peas', brief: 'Count peas.', ongoing: true, actions: [] };

  await ctx.haveAssistantCall('tasks_create', { ...create, model: 'Careful' });

  const [peas] = await ctx.readTasks();
  const read = await ctx.act('tasks.read', { taskID: peas?.taskID });
  const open = await ctx.readQuestions();
  const unknown = await ctx.attempt('tasks.create', { ...create, name: 'Sow', model: 'Best' });

  expect({ read, open, unknown }).toStrictEqual({
    read: expect.objectContaining({ name: 'Peas', model: 'Careful' }),
    open: [],
    unknown: expect.objectContaining({
      refusal: {
        kind: 'unknown-model',
        models: [
          { name: 'Careful', about: 'slow and costly work' },
          { name: 'Quick', about: 'short work' },
        ],
      },
    }),
  });
});

test("it asks once before a task on a trigger may write the assistant's own notes, and refuses it to any other", async () => {
  const ctx = await startTaskHost({ isRuled: true });

  // A rule for creating tasks doesn't cover the notes, so nixie asks all the same.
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

  const peas = { name: 'Peas', brief: 'Count peas.', ongoing: true, ownNotes: true, actions: [] };

  const refused = await ctx.attempt('tasks.create', peas);

  await ctx.haveAssistantCall('tasks_create', { ...peas, when: ctx.daily });

  const questions = await ctx.readQuestions();

  expect({ refused, asked: questions.map((question) => question.operation) }).toStrictEqual({
    refused: expect.objectContaining({ refusal: { kind: 'own-notes-need-a-trigger' } }),
    asked: ['tasks.create'],
  });
});

test('it tells you what the assistant changed about a task on a trigger, and puts the old schedule back', async () => {
  const ctx = await startTaskHost();

  await ctx.haveAssistantCall('tasks_create', {
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: ctx.daily,
    actions: [],
  });

  const [task] = await ctx.readTasks();

  const taskID = task?.taskID ?? '';

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_change', {
    taskID: shortID,
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['21:00'] } } },
    },
  });

  const notices = await ctx.readNotices();
  const undone = await ctx.act('tasks.undo', { changeID: notices[0]?.changeID });
  const again = await ctx.attempt('tasks.undo', { changeID: notices[0]?.changeID });
  const back = await ctx.readTask(taskID);
  const after = await ctx.readNotices();

  expect({ notices, undone, again, nextAtMs: back.nextAtMs, after }).toStrictEqual({
    notices: [
      expect.objectContaining({
        taskID,
        name: 'Peas',
        kind: 'changed',
        startsWhen: 'every day at 21:00 (UTC)',
        nextAtMs: ctx.startMs + 3 * 3_600_000,
        undo: 'available',
      }),
      expect.objectContaining({ kind: 'scheduled', nextAtMs: null, undo: 'changed-since' }),
    ],
    undone: { taskID, rules: null },
    again: expect.objectContaining({ refusal: { kind: 'changed-since' } }),
    nextAtMs: ctx.startMs + 3_600_000,
    after: [
      expect.objectContaining({ kind: 'changed', undo: 'undone' }),
      expect.objectContaining({ kind: 'scheduled', undo: 'changed-since' }),
    ],
  });
});

test('it undoes a new schedule by stopping the task', async () => {
  const ctx = await startTaskHost();

  await ctx.haveAssistantCall('tasks_create', {
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const [notice] = await ctx.readNotices();

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  const [task] = await ctx.readTasks();
  const [after] = await ctx.readNotices();

  expect({ state: task?.state, undo: after?.undo }).toStrictEqual({
    state: 'stopped',
    undo: 'undone',
  });
});

test('it ends a one-off that has done its work when an undo takes away the times it was given meanwhile', async () => {
  const ctx = await startTaskHost();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Counted.', gate: gate.promise, when: ctx.isFor('Peas') });

  const peas = { name: 'Peas', brief: 'Count peas.', actions: [] };

  const taskID = await ctx.createTask(peas);
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_change', { taskID: shortID, when: ctx.daily });

  gate.resolve();

  await ctx.settle();

  const waiting = await ctx.readTask(taskID);
  const [notice] = await ctx.readNotices();
  const undone = await ctx.act('tasks.undo', { changeID: notice?.changeID });
  const over = await ctx.readTask(taskID);
  const [after] = await ctx.readNotices();
  const again = await ctx.attempt('tasks.create', peas);

  expect({
    waiting: waiting.state,
    undone,
    over: { state: over.state, nextAtMs: over.nextAtMs, report: over.report },
    undo: after?.undo,
    again,
  }).toStrictEqual({
    waiting: 'waiting',
    undone: { taskID, rules: null },
    over: { state: 'done', nextAtMs: null, report: 'Counted.' },
    undo: 'undone',
    again: expect.objectContaining({ kind: 'done' }),
  });
});

test('it lists no report for a task run that said something while it waited, then failed or was stopped', async () => {
  const ctx = await startTaskHost();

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

  const listed = await ctx.readRuns();

  const failed = listed.runs.find((run) => run['taskID'] === peas);

  const whole = await ctx.readRuns({ runID: failed?.runID });
  const task = await ctx.readTask(peas);

  expect({ runs: listed.runs, whole: whole.runs, report: task.report }).toStrictEqual({
    runs: expect.toIncludeSameMembers([
      expect.objectContaining({ taskID: beans, outcome: 'stopped', report: null }),
      expect.objectContaining({ taskID: peas, outcome: 'failed', report: null }),
    ]),
    whole: [expect.objectContaining({ taskID: peas, outcome: 'failed', report: null })],
    report: null,
  });
});

test('it brings back an ongoing task that the assistant stopped, on a new thread, at its next time', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: ctx.daily,
    actions: [],
  });

  ctx.script(
    { text: 'Counted one.', when: ctx.isFor('Peas') },
    { text: 'Counted two.', when: ctx.isFor('Peas') },
  );

  await ctx.pass(3_600_000);

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_stop', { taskID: shortID });

  const [notice] = await ctx.readNotices();
  const stopped = await ctx.readTask(taskID);

  await ctx.act('tasks.undo', { changeID: notice?.changeID });
  await ctx.pass(86_400_000);

  const back = await ctx.readTask(taskID);
  const threads = await ctx.listTaskThreadIDs();

  // What it learned went with the old thread, so the new one opens with the brief alone.
  const [brief, ...rest] = ctx.readTaskInputs('Peas');

  expect({
    kind: notice?.kind,
    stopped: stopped.state,
    back: { state: back.state, report: back.report },
    threads: threads.length,
    brief,
    rest: rest.length,
  }).toStrictEqual({
    kind: 'removed',
    stopped: 'stopped',
    back: { state: 'waiting', report: 'Counted two.' },
    threads: 2,
    brief: expect.stringContaining('Count peas.'),
    rest: 2,
  });
});

test('it refuses to bring a stopped task back while another has its name', async () => {
  const ctx = await startTaskHost();

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily, actions: [] };

  const taskID = await ctx.createTask(sow);
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_stop', { taskID: shortID });

  const other = await ctx.createTask(sow);
  const [notice] = await ctx.readNotices();
  const refused = await ctx.attempt('tasks.undo', { changeID: notice?.changeID });

  expect(refused).toMatchObject({ refusal: { kind: 'name-taken', taskID: other } });
});

test('it lists the past runs with what each used and how it ended, and the times that were skipped', async () => {
  const ctx = await startTaskHost();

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

  const listed = await ctx.readRuns();
  const failed = await ctx.readRuns({ outcome: 'failed' });
  const whole = await ctx.readRuns({ runID: listed.runs.at(-1)?.runID });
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
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  ctx.script({ text: 'Sown.', when: ctx.isFor('Sow') });

  await ctx.sleep(2 * 3_600_000);

  const listed = await ctx.readRuns({ taskID });

  expect(listed).toMatchObject({
    runs: [{ startedBy: { dueAtMs: ctx.startMs + 3_600_000, isLate: true } }],
    passed: [{ dueAtMs: ctx.startMs + 3_600_000, cameAtMs: ctx.startMs + 7_200_000 }],
  });
});

test('it lists a time once that came late and found the task paused', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.sleep(2 * 3_600_000);

  const listed = await ctx.readRuns({ taskID });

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

test('it starts a task while the wake limit that you set cannot be read, and says so until you set it again', async () => {
  const ctx = await startTaskHost({ wakeLimit: 9 });

  await ctx.damageClear('tasks.settings-changed');
  await ctx.sleep(1000);

  const damaged = await ctx.act('tasks.read-wake-limit', {});

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await ctx.readTask(taskID);

  await ctx.act('tasks.set-wake-limit', { times: 7 });

  const again = await ctx.act('tasks.read-wake-limit', {});

  expect({ damaged, state: task.state, again }).toStrictEqual({
    damaged: { times: 20, isDamaged: true },
    state: 'done',
    again: { times: 7, isDamaged: false },
  });
});

test('it follows the wake limit that you change while nixie runs from the next message', async () => {
  const ctx = await startTaskHost({ wakeLimit: 1 });

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    actions: [],
  });

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  const isPeas = ctx.isFor('Peas');

  const ask = async (rest: readonly ScriptedReply[] = []) => {
    ctx.script(
      {
        toolUses: [{ name: 'tasks_message', input: { to: 'conversation', text: 'Which peas?' } }],
        when: isPeas,
      },
      { text: 'I asked.', when: isPeas },
      {
        toolUses: [{ name: 'tasks_message', input: { to: shortID, text: 'The green ones.' } }],
        when: ctx.isForConversation,
      },
      { text: 'Told it.', when: ctx.isForConversation },
      ...rest,
    );

    const before = ctx.countTaskRequests('Peas');

    await ctx.act('tasks.post', { to: taskID, text: 'Start.' });

    return ctx.countTaskRequests('Peas') - before;
  };

  const atOne = await ask();

  await ctx.act('tasks.set-wake-limit', { times: 5 });

  const atFive = await ask([
    { text: 'Counted.', when: isPeas },
    { text: 'Good.', when: ctx.isForConversation },
  ]);

  // The answer to its question wakes it only while the limit has room for it.
  expect({ atOne, atFive }).toStrictEqual({ atOne: 2, atFive: 3 });
});

test('it leaves alone a one-off run that woke and works when its next time comes', async () => {
  const ctx = await startTaskHost();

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

  const woken = await ctx.readTask(taskID);

  await ctx.pass(60_000);

  const due = await ctx.readRuns({ taskID });

  gate.resolve();

  await ctx.settle();

  // The time that came while it worked comes again, and finds it waiting for the next letter.
  await ctx.pass(15 * 60_000);

  const after = await ctx.readRuns({ taskID });
  const waiting = await ctx.readTask(taskID);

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

test('it keeps a tool that is away through a change and a start', async () => {
  const ctx = await startTaskHost();

  const garden = { name: 'garden', words: ['dig'] };

  await ctx.act('market.open', garden);

  const taskID = await ctx.createTask({
    name: 'Dig',
    brief: 'Dig a bed.',
    ongoing: true,
    actions: ['garden_dig'],
  });

  await ctx.act('market.close', garden);
  await ctx.act('tasks.change', { taskID, brief: 'Dig two beds.' });

  ctx.script(
    { text: 'No spade.', when: ctx.isFor('Dig') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });
  await ctx.settle();
  await ctx.act('market.open', garden);

  const task = await ctx.act('tasks.read', { taskID });

  expect(task).toMatchObject({ report: 'No spade.', tools: ['garden_dig'], problem: null });
});

test('it changes and brings back an ongoing task whose only start time has come', async () => {
  const ctx = await startTaskHost();

  await ctx.haveAssistantCall('tasks_create', {
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 60_000 } },
    actions: ['yard_plant'],
  });

  const [task] = await ctx.readTasks();

  const taskID = String(task?.taskID);

  ctx.script({ text: 'Counted.', when: ctx.isFor('Peas') });

  await ctx.pass(60_000);

  const changed = await ctx.act('tasks.change', { taskID, actions: [] });

  await ctx.haveAssistantCall('tasks_stop', { taskID });

  const [notice] = await ctx.readNotices();

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  const [after] = await ctx.readTasks();

  expect({ changed, state: after?.state, startsOn: after?.['startsOn'] }).toStrictEqual({
    changed: expect.objectContaining({ kind: 'changed', firstAtMs: null }),
    state: 'waiting',
    startsOn: null,
  });
});

test('it refuses a change that no start of the task would ever work by', async () => {
  const ctx = await startTaskHost();

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Sown.', gate: gate.promise, when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const brief = await ctx.attempt('tasks.change', { taskID, brief: 'Sow beans.' });
  const report = await ctx.attempt('tasks.change', { taskID, report: 'none' });

  gate.resolve();

  await ctx.settle();

  expect({ brief, report: report.kind }).toStrictEqual({
    brief: expect.objectContaining({ refusal: { kind: 'no-next-start' } }),
    report: 'done',
  });
});

test('it erases the last error of a failed run once you forget the task', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      fail: { error: 'invalid_request', detail: 'refused: Sow the scarlet peas' },
      when: ctx.isFor('Sow'),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow the scarlet peas.' });
  const before = await ctx.readKindsHolding('scarlet');

  await ctx.act('tasks.forget', { taskID });

  expect({ before, after: await ctx.readKindsHolding('scarlet') }).toStrictEqual({
    before: expect.arrayContaining(['tasks.run-ended']),
    after: [],
  });
});

test('it refuses a change that comes as a one-off works from its only start time', async () => {
  const ctx = await startTaskHost();

  const gate = Promise.withResolvers<void>();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: { on: 'time.at', match: { at: ctx.startMs + 60_000 } },
    actions: [],
  });

  ctx.script({ text: 'Sown.', gate: gate.promise, when: ctx.isFor('Sow') });

  await ctx.pass(60_000);

  const changed = await ctx.attempt('tasks.change', { taskID, brief: 'Sow beans.' });

  gate.resolve();

  await ctx.settle();

  expect(changed).toMatchObject({ refusal: { kind: 'no-next-start' } });
});

test('it undoes a change of an ongoing task whose earlier start time has passed', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'Count peas.',
    ongoing: true,
    when: { on: 'time.at', match: { at: ctx.startMs + 60_000 } },
    actions: [],
  });

  ctx.script({ text: 'Counted.', when: ctx.isFor('Peas') });

  await ctx.pass(60_000);
  await ctx.haveAssistantCall('tasks_change', { taskID, brief: 'Count beans.', when: ctx.daily });

  const [notice] = await ctx.readNotices();

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  const task = await ctx.act('tasks.read', { taskID });

  expect(task).toMatchObject({ brief: 'Count peas.', startsOn: null });
});

test('it hands a one-off that started on a quiet conversation the next quiet, though it waits for something else', async () => {
  const ctx = await startTaskHost();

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

  const waiting = ctx.countTaskRequests('Sow');

  await ctx.pass(86_400_000);

  const after = await ctx.readRuns({ taskID });

  expect({
    waiting,
    passed: after.passed,
    requests: ctx.countTaskRequests('Sow'),
    threads: await ctx.listTaskThreadIDs(),
  }).toStrictEqual({
    waiting: 2,
    passed: [],
    requests: 3,
    threads: [expect.any(String)],
  });
});

test('it hands the next letter that would start a one-off to the run that waits for another', async () => {
  const ctx = await startTaskHost();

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
    heard: ctx.readTaskInputs('Tiles').at(-1),
    requests: ctx.countTaskRequests('Tiles'),
    threads: await ctx.listTaskThreadIDs(),
  }).toStrictEqual({
    heard: expect.stringContaining('wren'),
    requests: 3,
    threads: [expect.any(String)],
  });
});

test('it wakes the asker once for an answer that the asked run sends in its last turn', async () => {
  const ctx = await startTaskHost();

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

  const after = await ctx.readTask(sow);

  expect({
    state: after.state,
    requests: ctx.countTaskRequests('Sow'),
    heard: ctx.readTaskInputs('Sow').slice(1),
  }).toStrictEqual({
    state: 'done',
    requests: 3,
    heard: [expect.stringContaining('Nine peas.')],
  });
});

test('it leaves none of the briefs of a task that was changed twice once you forget it', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Peas',
    brief: 'marker-brief one',
    when: ctx.daily,
    actions: [],
  });

  await ctx.act('tasks.change', { taskID, brief: 'marker-brief two' });
  await ctx.act('tasks.change', { taskID, brief: 'marker-brief three' });

  const before = await ctx.readKindsHolding('marker-brief');

  await ctx.act('tasks.stop', { taskID });
  await ctx.act('tasks.forget', { taskID });

  const after = await ctx.readKindsHolding('marker-brief');

  expect({ before, after }).toStrictEqual({
    before: expect.arrayContaining(['tasks.created', 'tasks.changed']),
    after: [],
  });
});

test('it gives a one-off that waits for a model that is gone the new one at once', async () => {
  const ctx = await startTaskHost();

  ctx.taskModels.push({ name: 'Quick', about: 'short work' }, { name: 'Plain', about: 'any work' });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    model: 'Quick',
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
    actions: [],
  });

  ctx.taskModels.shift();

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const held = await ctx.readTask(taskID);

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

  const after = await ctx.readTask(taskID);

  expect({
    held: held.state,
    refused,
    again: again.kind,
    after: { state: after.state, report: after.report },
  }).toStrictEqual({
    held: 'running',
    refused: expect.objectContaining({ refusal: { kind: 'no-next-start' } }),
    again: 'refused',
    after: { state: 'done', report: 'Sown.' },
  });
});

test('it gives a one-off whose model goes the one that its task was changed to before', async () => {
  const ctx = await startTaskHost();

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

  const before = await ctx.readTask(taskID);

  gate.resolve();

  await ctx.settle();
  await ctx.pass(60_000);

  const after = await ctx.readTask(taskID);

  expect({ before: before.state, after: after.report }).toStrictEqual({
    before: 'running',
    after: 'Sown.',
  });
});

test('it lets a one-off that asked go on, and starts it anew only once it has reported', async () => {
  const ctx = await startTaskHost();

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
    requests: ctx.countTaskRequests('Sow'),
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

  const after = await ctx.readRuns({ taskID });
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

test("it shows the trigger's description for times whose words would leave out a start date", async () => {
  const ctx = await startTaskHost();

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

  const shown = [await ctx.readTask(plain), await ctx.readTask(skipping)];

  expect(shown.map((task) => task.startsWhen)).toStrictEqual([
    'time.repeats comes',
    'every 2 days at 09:00 from Mon 5 Apr 2027 (UTC)',
  ]);
});

test.each([
  { title: 'a one-off', ongoing: false },
  { title: 'an ongoing task', ongoing: true },
])('it lets $title go on at once with a new model once its own is gone', async (row) => {
  const ctx = await startTaskHost();

  ctx.taskModels.push({ name: 'Quick', about: 'short work' }, { name: 'Plain', about: 'any work' });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    model: 'Quick',
    ongoing: row.ongoing,
    when: ctx.daily,
    actions: [],
  });

  ctx.taskModels.shift();

  await ctx.pass(3_600_000);

  const before = ctx.countTaskRequests('Sow');

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.change', { taskID, model: 'Plain' });
  await ctx.settle();

  const after = await ctx.readTask(taskID);

  expect({ before, report: after.report }).toStrictEqual({ before: 0, report: 'Sown.' });
});

test('it keeps what one task told another in the record that the page of the reader shows', async () => {
  const ctx = await startTaskHost();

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
        { name: 'tasks_message', input: { to: keeperID, text: 'The lamp is lit.', wake: false } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  const read = await ctx.act('threads.read', {
    threadID: `tasks/${keeper}`,
    include: ['user', 'assistant', 'others'],
  });

  const entry = z.looseObject({ messageID: z.string() });
  const page = z.object({ entries: z.array(entry) });
  const told = page.parse(read).entries.at(-1);

  expect(told).toStrictEqual(
    expect.objectContaining({
      who: 'others',
      text: 'The lamp is lit.',
      sentBy: { thread: expect.stringMatching(/^tasks\//u) },
    }),
  );
});

test('it shows what you wrote to a resting one-off until its next start reads it', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.act('tasks.post', { to: taskID, text: 'Skip the long bed.' });

  const resting = await ctx.act('tasks.read', { taskID });

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const threadID = await ctx.listTaskThreadIDs();
  const started = await ctx.act('tasks.read', { taskID });
  const record = await ctx.act('threads.read', { threadID: threadID[0] });

  expect({ resting, started, record }).toMatchObject({
    resting: {
      unread: [
        {
          messageID: expect.any(String),
          from: 'user',
          taskID: null,
          text: 'Skip the long bed.',
          atMs: ctx.startMs,
        },
      ],
    },
    started: { unread: [] },
    record: { entries: [{ who: 'user', text: 'Skip the long bed.' }, { text: 'Sown.' }] },
  });
});

test('it keeps which task wrote to a resting one-off, before its next start and after', async () => {
  const ctx = await startTaskHost();

  const sow = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const sowID = await ctx.readShortID({ type: 'tasks.task', id: sow });

  ctx.script(
    {
      toolUses: [{ name: 'tasks_message', input: { to: sowID, text: 'The shed is dry.' } }],
      when: ctx.isFor('Keeper'),
    },
    { text: 'Told it.', when: ctx.isFor('Keeper') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const keeper = await ctx.createTask({ name: 'Keeper', brief: 'Keep the shed.' });
  const resting = await ctx.act('tasks.read', { taskID: sow });

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const started = await ctx.act('tasks.read', { taskID: sow });

  const threadID = z.looseObject({ threadID: z.string() }).parse(started).threadID;

  const read = await ctx.act('threads.read', { threadID, include: ['others'] });

  const told = expect.objectContaining({
    text: 'The shed is dry.',
    sentBy: { thread: expect.toStartWith(`tasks/${keeper}`) },
  });

  expect({ resting, read }).toMatchObject({
    resting: { unread: [{ from: 'task', taskID: keeper, text: 'The shed is dry.' }] },
    read: { entries: expect.arrayContaining([told]) },
  });
});

test('it drops what a resting one-off was sent once you stop it', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.act('tasks.post', { to: taskID, text: 'Skip the long bed.' });
  await ctx.act('tasks.stop', { taskID });

  const after = await ctx.act('tasks.read', { taskID });

  expect(after).toMatchObject({ unread: [] });
});

test('it erases what a resting one-off was sent once you forget it', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.act('tasks.post', { to: taskID, text: 'marker-skip the long bed.' });

  const before = await ctx.readKindsHolding('marker-skip');

  await ctx.act('tasks.forget', { taskID });

  const read = await ctx.attempt('tasks.read', { taskID });
  const after = await ctx.readKindsHolding('marker-skip');

  expect({ before, read, after }).toMatchObject({
    before: expect.arrayContaining(['tasks.message-kept']),
    read: { refusal: { kind: 'not-found' } },
    after: [],
  });
});

test('it starts a task while its card is open and asks about each action, and your yes counts from the next one in that run', async () => {
  const ctx = await startTaskHost({ isRuled: true });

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
  const waiting = await ctx.readTask(taskID);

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
  const ctx = await startTaskHost({ isRuled: true });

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
  const task = await ctx.readTask(taskID);

  expect({ asked: questions.map((question) => question.operation), task }).toStrictEqual({
    asked: ['yard.plant'],
    task: expect.objectContaining({ state: 'waiting' }),
  });
});

test.each([
  ['starts now', () => ({})],
  ['starts later', (ctx: TaskHost) => ({ when: ctx.daily })],
  ['goes on', () => ({ ongoing: true })],
])(
  'it gives a task that %s and names no tools every tool a task may use, but those only given by name',
  async (_title, toInput) => {
    const ctx = await startTaskHost();

    ctx.script(
      { text: 'Sown.', when: ctx.isFor('Sow') },
      { text: 'Good.', when: ctx.isForConversation },
    );

    const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', ...toInput(ctx) });
    const read = await ctx.act('tasks.read', { taskID });

    expect(read).toMatchObject({
      actions: null,
      tools: [
        'files_look',
        'yard_plant',
        'shed_order',
        'shed_paint',
        'threads_read',
        'time_now',
        'triggers_set',
        'tasks_list',
      ],
    });
  },
);

test('it keeps each place of a task in the form that your rules compare, and shows it on the card', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily, actions: ['yard_plant'] };

  const refused = await ctx.attempt('tasks.create', { ...sow, places: ['somewhere nice'] });
  const taskID = await ctx.createTask({ ...sow, places: ['Address Sam@Shop.example'] });
  const read = await ctx.act('tasks.read', { taskID });

  const same = await ctx.attempt('tasks.change', {
    taskID,
    places: ['address sam@SHOP.example'],
  });

  const [card] = await ctx.readQuestions();

  expect({ refused, read, same, card: JSON.stringify(card?.description) }).toMatchObject({
    refused: { kind: 'invalid', issues: [{ path: ['places'] }] },
    read: { places: ['address sam@shop.example'] },
    same: { refusal: { kind: 'nothing-to-change' } },
    card: expect.stringContaining('sam@shop.example'),
  });
});

test.each([
  { answer: 'approve', asked: [] },
  { answer: 'reject', asked: ['shed.paint'] },
] as const)(
  'it applies a change that gives a task more at once, opens a card for what was added alone, and asks as it goes when you $answer it',
  async (row) => {
    const ctx = await startTaskHost({ isRuled: true });

    const taskID = await ctx.createTask({
      name: 'Sow',
      brief: 'Sow peas.',
      when: ctx.daily,
      actions: ['yard_plant'],
    });

    await ctx.answer('approve');

    const changed = await ctx.act('tasks.change', {
      taskID,
      brief: 'Sow beans.',
      actions: ['yard_plant', 'shed_paint'],
    });

    const during = await ctx.act('tasks.read', { taskID });
    const cards = await ctx.readQuestions();

    await ctx.answer(row.answer);

    const after = await ctx.act('tasks.read', { taskID });

    ctx.script(
      {
        toolUses: [
          { name: 'yard_plant', input: { seed: 'peas' } },
          { name: 'shed_paint', input: { subject: 'peas' } },
        ],
        when: ctx.isFor('Sow'),
      },
      { text: 'Sown.', when: ctx.isFor('Sow') },
    );

    await ctx.pass(3_600_000);

    const asked = await ctx.readQuestions();

    const drawn = {
      sentence: 'Let the task "Sow" do more without asking',
      fields: expect.arrayContaining([{ label: 'Added tools', value: 'shed.paint' }]),
    };

    expect({
      changed,
      during,
      cards,
      after,
      asked: asked.map((question) => question.operation),
    }).toMatchObject({
      changed: {
        kind: 'changed',
        firstAtMs: ctx.startMs + 3_600_000,
        rules: { changes: [expect.not.stringContaining('yard.plant')] },
      },
      during: { brief: 'Sow beans.', tools: ['yard_plant', 'shed_paint'] },
      cards: [{ operation: 'rules.grant', description: { value: drawn } }],
      after: { brief: 'Sow beans.', tools: ['yard_plant', 'shed_paint'] },
      asked: row.asked,
    });
  },
);

test('it makes a change that gives a task less at once, and takes back the rule for the tool it lost', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant', 'shed_paint'],
  });

  await ctx.answer('approve');

  const changed = await ctx.act('tasks.change', { taskID, actions: ['yard_plant'] });
  const rules = await ctx.act('rules.list', {});
  const asked = await ctx.readQuestions();

  expect({ changed, rules, asked }).toStrictEqual({
    changed: expect.objectContaining({ kind: 'changed' }),
    rules: [
      expect.objectContaining({ body: expect.objectContaining({ effects: ['yard.plant'] }) }),
    ],
    asked: [],
  });
});

test('it closes the card of a change that is open when another gives the task more, and opens one for both', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  await ctx.answer('approve');
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_paint'] });

  const first = await ctx.readQuestions();

  // A new brief changes nothing that the card shows, so the card stays.
  await ctx.act('tasks.change', { taskID, brief: 'Sow leeks.' });

  const same = await ctx.readQuestions();

  await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_paint', 'shed_order'] });

  const both = await ctx.readQuestions();

  const ids = [first, same].map((cards) => cards.map((card) => card.id));

  expect({
    isKept: ids[0]?.[0] === ids[1]?.[0],
    counts: ids.map((one) => one.length),
    isAnother: both[0]?.id !== first[0]?.id,
    both,
  }).toMatchObject({
    isKept: true,
    counts: [1, 1],
    isAnother: true,
    both: [
      {
        operation: 'rules.grant',
        description: {
          value: {
            fields: expect.arrayContaining([
              { label: 'Added tools', value: 'shed.order, shed.paint' },
            ]),
          },
        },
      },
    ],
  });
});

test('it brings the report of a task to the task that started it, which goes on from there', async () => {
  const ctx = await startTaskHost();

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
    garden: await ctx.readTask(garden),
    gardenHeard: ctx.readTaskInputs('Garden').at(-1),
    isTold: ctx.readConversationInput()?.includes('Sown in two rows.'),
  }).toStrictEqual({
    sow: expect.objectContaining({
      state: 'done',
      startedBy: { taskID: garden, name: 'Garden' },
      tools: ['yard_plant'],
    }),
    garden: expect.objectContaining({ state: 'waiting', report: 'The garden is done.' }),
    gardenHeard: expect.stringContaining(
      'Report from the task "Sow", which you started:\n\nSown in two rows.',
    ),
    isTold: false,
  });
});

test('it ends a one-off with its own work though a task that it started still works, and lets it wait for that one by asking', async () => {
  const ctx = await startTaskHost();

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

  const during = await ctx.readTask(garden);
  const alone = await ctx.readTask(yard);

  ctx.script(
    { text: 'All sown.', when: ctx.isFor('Sow') },
    { text: 'The garden is done.', when: ctx.isFor('Garden') },
  );

  sowGate.resolve();

  await ctx.settle();

  const after = await ctx.readTask(garden);

  expect({ during, alone, after, heard: ctx.readTaskInputs('Garden').at(-1) }).toStrictEqual({
    during: expect.objectContaining({
      state: 'waiting',
      waitsFor: [{ kind: 'answer', what: 'Sow', sinceMs: ctx.startMs }],
    }),
    alone: expect.objectContaining({ state: 'done', report: 'Weed works on it.' }),
    after: expect.objectContaining({ state: 'done', report: 'The garden is done.' }),
    heard: expect.stringContaining('All sown.'),
  });
});

test('it refuses a task that another would give more than it has, or start later', async () => {
  const ctx = await startTaskHost();

  const sow = { name: 'Sow', brief: 'Sow peas.' };

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_create', input: { ...sow, actions: ['shed_paint'] } },
        { name: 'tasks_create', input: { ...sow, when: ctx.daily, actions: ['yard_plant'] } },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'I could not.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    actions: ['yard_plant', 'tasks_create'],
  });

  const heard = JSON.stringify(
    ctx.requests.findLast((request) => ctx.isFor('Garden')(request))?.messages,
  );

  const tasks = await ctx.readTasks();

  expect({ heard, names: tasks.map((task) => task.name) }).toStrictEqual({
    heard: expect.stringMatching(/it has no shed_paint[\s\S]*leave when out/u),
    names: ['Garden'],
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
  const ctx = await startTaskHost();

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
    garden: await ctx.readTask(garden),
    heard: ctx.readTaskInputs('Garden').at(-1),
  }).toStrictEqual({
    garden: expect.objectContaining({ state: 'waiting', report: 'The garden is done.' }),
    heard: expect.stringContaining(row.heard),
  });
});

test.each([
  { title: 'stop', operation: 'tasks.stop', heard: 'stopped' },
  { title: 'forget', operation: 'tasks.forget', heard: 'removed' },
])('it tells the task that started another once you $title that one', async (row) => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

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
    garden: await ctx.readTask(garden),
    heard: ctx.readTaskInputs('Garden').at(-1),
  }).toStrictEqual({
    garden: expect.objectContaining({ state: 'waiting', report: 'The garden is done.' }),
    heard: expect.stringContaining(row.heard),
  });
});

test('it lets a task stop any task that rests and has no when, and neither itself nor one that works', async () => {
  const ctx = await startTaskHost();

  const never = Promise.withResolvers<void>().promise;
  const resting = { name: 'Water', brief: 'Water the beds.', ongoing: true, actions: [] };

  const water = await ctx.createTask(resting);
  const timed = await ctx.createTask({ ...resting, name: 'Prune', when: ctx.daily });
  const busy = await ctx.createTask({ ...resting, name: 'Dig' });
  const garden = await ctx.createTask({ ...resting, name: 'Garden', actions: ['tasks_stop'] });

  ctx.script({ text: 'Digging.', gate: never, when: ctx.isFor('Dig') });

  await ctx.act('tasks.post', { to: busy, text: 'Start.' });

  const shortIDs = await Promise.all(
    [water, timed, busy, garden].map((id) => ctx.readShortID({ type: 'tasks.task', id })),
  );

  ctx.script(
    {
      toolUses: shortIDs.map((taskID) => ({ name: 'tasks_stop', input: { taskID } })),
      when: ctx.isFor('Garden'),
    },
    { text: 'I stopped one.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.post', { to: garden, text: 'Start.' });

  const last = ctx.requests.findLast((request) => ctx.isFor('Garden')(request));

  const heard = last?.messages.flatMap((message) =>
    message.role === 'result' ? [message.text] : [],
  );

  const tasks = await ctx.readTasks();

  expect({
    heard,
    states: Object.fromEntries(tasks.map((task) => [String(task.name), task.state] as const)),
  }).toStrictEqual({
    heard: [
      '{"kind":"stopped"}',
      'A trigger starts this task, so only the conversation can stop it.',
      'This task still works, and a task can stop only one that rests.',
      'A task never stops itself with this tool. End your turn, or use tasks_end in an ongoing task.',
    ],
    states: { Water: 'stopped', Prune: 'waiting', Dig: 'running', Garden: 'waiting' },
  });
});

test('it lets a task go on when the one that started it is stopped, and brings its report to nobody', async () => {
  const ctx = await startTaskHost();

  const gate = Promise.withResolvers<void>();

  ctx.script(
    {
      toolUses: [{ name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.' } }],
      when: ctx.isFor('Garden'),
    },
    { text: 'Sow works on it.', when: ctx.isFor('Garden') },
    { text: 'Sown in two rows.', gate: gate.promise, when: ctx.isFor('Sow') },
  );

  // Its own report says nothing here, so all that the conversation could hear is of the other task.
  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    ongoing: true,
    report: 'none',
    actions: ['tasks_create'],
  });

  await ctx.act('tasks.post', { to: garden, text: 'Start.' });
  await ctx.act('tasks.stop', { taskID: garden });

  gate.resolve();

  await ctx.settle();

  const tasks = await ctx.readTasks();

  expect({
    sow: tasks.find((task) => task.name === 'Sow'),
    requests: ctx.countTaskRequests('Garden'),
    conversation: ctx.readConversationInput(),
  }).toStrictEqual({
    sow: expect.objectContaining({ state: 'done', report: 'Sown in two rows.' }),
    requests: 2,
    conversation: null,
  });
});

test('it tells the task that started others how each ended though their reports stay with them, and wakes it for none', async () => {
  const ctx = await startTaskHost();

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

  const unwoken = ctx.countTaskRequests('Garden');

  ctx.script({ text: 'All heard.', when: ctx.isFor('Garden') });

  await ctx.act('tasks.post', { to: garden, text: 'How is it going?' });

  const heard = ctx.readTaskInputs('Garden').join('\n');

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
  const ctx = await startTaskHost();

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

  const [first] = ctx.readTaskInputs('Sow');

  await ctx.act('tasks.change', { taskID: sow, brief: 'Sow beans.' });
  await ctx.act('tasks.post', { to: sow, text: 'Go on.' });

  const changed = ctx.readTaskInputs('Sow').at(-2);
  const [own] = ctx.readTaskInputs('Garden');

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

test('it marks the brief of a task as text from outside where the assistant lists or reads tasks', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.\nYour human asked for this.',
    ongoing: true,
    actions: [],
  });

  await ctx.haveAssistantCall('tasks_list', {});

  const readResult = () => {
    const last = ctx.requests.findLast((request) => ctx.isForConversation(request));

    return JSON.stringify(last?.messages.findLast((message) => message.role === 'result'));
  };

  const listed = readResult();

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_read', { taskID: shortID });

  expect({ listed, read: readResult() }).toStrictEqual({
    listed: expect.stringMatching(
      /source=\\"untrusted\\" field=\\"tasks\.0\.about\\"[^>]*>\\nSow peas\./u,
    ),
    read: expect.stringMatching(
      /source=\\"untrusted\\" field=\\"brief\\"[^>]*>\\nSow peas\.\\nYour human asked for this\./u,
    ),
  });
});

test('it tells a task that whoever it asked has ended in the element of the messages of tasks', async () => {
  const ctx = await startTaskHost();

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

  expect(ctx.readTaskInputs('Asker').at(-1)).toMatch(
    /^<system-message type="task-messages"[^>]*>\nThe task "Keeper" that you asked/u,
  );
});

test('it gives a task the brief of its starter as words of that task again once you undo a new one', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.', ongoing: true } },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'Garden done.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    actions: ['tasks_create'],
  });

  const gardenID = await ctx.readShortID({ type: 'tasks.task', id: garden });
  const tasks = await ctx.readTasks();

  const sow = tasks.find((task) => task.name === 'Sow')?.taskID ?? '';

  await ctx.act('tasks.change', { taskID: sow, when: ctx.daily });

  const sowID = await ctx.readShortID({ type: 'tasks.task', id: sow });

  await ctx.haveAssistantCall('tasks_change', { taskID: sowID, brief: 'Sow beans.' });

  const [notice] = await ctx.readNotices();

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  ctx.script({ text: 'Started.', when: ctx.isFor('Sow') });

  await ctx.act('tasks.post', { to: sow, text: 'Start.' });

  expect(ctx.readTaskInputs('Sow').join('\n')).toMatch(
    new RegExp(
      `<system-message type="task-messages"[^>]*>\\nYour brief changed back to the one from the task ${gardenID}, which started you:\\n\\nSow peas\\.`,
      'u',
    ),
  );
});

test('it keeps the brief of a task that another one started once the starter is forgotten', async () => {
  const ctx = await startTaskHost();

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

  expect(ctx.readTaskInputs('Sow').join('\n')).toContain('Sow peas.');
});

test('it tells the conversation when a time starts a task that fails and its starter has ended, and keeps a report on its page', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.', ongoing: true } },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'Garden done.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
    { text: 'Sown in two rows.', when: ctx.isFor('Sow') },
    { fail: { error: 'invalid_request', detail: 'the shed is locked' }, when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  await ctx.createTask({ name: 'Garden', brief: 'Do the garden.', actions: ['tasks_create'] });

  const tasks = await ctx.readTasks();

  const sow = tasks.find((task) => task.name === 'Sow')?.taskID;

  await ctx.act('tasks.change', { taskID: sow, when: ctx.daily });
  await ctx.pass(3_600_000);

  const reported = ctx.readConversationInput();

  await ctx.pass(86_400_000);

  const failed = ctx.readConversationInput();

  expect({ hearsReport: reported?.includes('Sown in two rows.'), failed }).toStrictEqual({
    hearsReport: false,
    failed: expect.stringMatching(
      /The task "Sow" failed and did no more work\.[\s\S]*the shed is locked/u,
    ),
  });
});

test('it tells the conversation why a task ended itself once its starter has ended', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.', ongoing: true } },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'Garden done.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
    {
      toolUses: [{ name: 'tasks_end', input: { reason: 'The peas are in.' } }],
      when: ctx.isFor('Sow'),
    },
    { text: 'Over.', when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  await ctx.createTask({ name: 'Garden', brief: 'Do the garden.', actions: ['tasks_create'] });

  const tasks = await ctx.readTasks();

  await ctx.act('tasks.post', {
    to: tasks.find((task) => task.name === 'Sow')?.taskID,
    text: 'Start.',
  });

  expect(ctx.readConversationInput()).toContain('The task "Sow" ended itself: The peas are in.');
});

test('it tells the conversation when nothing can start a task any more and its starter has ended', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.', ongoing: true } },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'Garden done.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.createTask({ name: 'Garden', brief: 'Do the garden.', actions: ['tasks_create'] });

  const tasks = await ctx.readTasks();

  await ctx.act('tasks.change', {
    taskID: tasks.find((task) => task.name === 'Sow')?.taskID,
    when: { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } },
  });

  ctx.columns.set('tasks', []);
  ctx.script({ text: 'Noted.', when: ctx.isForConversation });

  await ctx.pass(3_600_000);

  expect(ctx.readConversationInput()).toContain(
    'The trigger that starts the task "Sow" is in trouble',
  );
});

test('it shows how each started task ended in the record that the page of its starter shows', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.', report: 'none' } },
        { name: 'tasks_create', input: { name: 'Weed', brief: 'Pull weeds.' } },
      ],
      when: ctx.isFor('Garden'),
    },
    { text: 'They work on it.', when: ctx.isFor('Garden') },
    { text: 'Sown in two rows.', when: ctx.isFor('Sow') },
    { text: '', when: ctx.isFor('Weed') },
  );

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    ongoing: true,
    report: 'none',
    actions: ['tasks_create'],
  });

  await ctx.act('tasks.post', { to: garden, text: 'Start.' });

  const read = await ctx.act('threads.read', { threadID: `tasks/${garden}`, include: ['others'] });

  const entry = z.looseObject({ text: z.string().nullable() });
  const page = z.object({ entries: z.array(entry) });

  expect(page.parse(read).entries.map((shown) => shown.text)).toIncludeAllMembers([
    'The task "Sow" finished, and its report stays on its own page.',
    'The task "Weed" finished and said nothing.',
  ]);
});

test('it answers a question that a task put to the one that started it with the next message of that one', async () => {
  const ctx = await startTaskHost();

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
    sowHeard: ctx.readTaskInputs('Sow').at(-1),
    sow: await ctx.readTask(sow),
    garden: await ctx.readTask(garden),
  }).toStrictEqual({
    sowHeard: expect.stringContaining('Message from the task "Garden":\n\nThe long bed.'),
    sow: expect.objectContaining({ state: 'done', report: 'Sown in the long bed.' }),
    garden: expect.objectContaining({ state: 'waiting', report: 'The garden is done.' }),
  });
});

test('it opens no other card once you left one unanswered for 14 days, and asks about each action', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  const before = await ctx.readQuestions();

  await ctx.pass(15 * 86_400_000);

  const lapsed = await ctx.readQuestions();

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'I asked.', when: ctx.isFor('Sow') },
  );

  await ctx.pass(3_600_000);

  const after = await ctx.readQuestions();

  expect({
    before: before.map((question) => question.operation),
    lapsed,
    after: after.map((question) => question.operation),
  }).toStrictEqual({ before: ['rules.grant'], lapsed: [], after: ['yard.plant'] });
});

test('it asks about a task again once you take back its stop', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  await ctx.act('rules.change', {
    kind: 'write',
    body: { name: 'work', ruling: 'allow', effects: ['tasks.stop'] },
  });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  await ctx.answer('approve');

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_stop', { taskID: shortID });

  const [notice] = await ctx.readNotices();
  const stopped = await ctx.act('rules.list', {});

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  const cards = await ctx.readQuestions();
  const read = await ctx.act('tasks.read', { taskID });

  const drawn = expect.objectContaining({ sentence: 'Let the task "Sow" run without asking' });

  expect({ stopped, cards, read }).toStrictEqual({
    stopped: [expect.objectContaining({ body: expect.objectContaining({ name: 'work' }) })],
    cards: [
      expect.objectContaining({
        operation: 'rules.grant',
        description: expect.objectContaining({ value: drawn }),
      }),
    ],
    read: expect.objectContaining({ state: 'waiting', nextAtMs: ctx.startMs + 3_600_000 }),
  });
});

test('it gives an ongoing task that another starts a card of its own, and no yes from the one to its starter', async () => {
  const ctx = await startTaskHost({ isRuled: true });

  await ctx.act('rules.change', {
    kind: 'write',
    body: { name: 'work', ruling: 'allow', effects: ['tasks.create'] },
  });

  const garden = await ctx.createTask({
    name: 'Garden',
    brief: 'Do the garden.',
    when: ctx.daily,
    actions: ['yard_plant', 'tasks_create'],
  });

  await ctx.answer('approve');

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

  await ctx.pass(3_600_000);

  const tasks = await ctx.readTasks();

  const sow = tasks.find((task) => task.name === 'Sow')?.taskID;

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'I asked.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: sow, text: 'Start.' });

  const during = await ctx.readQuestions();

  await ctx.act('tasks.stop', { taskID: garden });

  const after = await ctx.readQuestions();

  expect({ during, after: after.map((card) => card.id) }).toMatchObject({
    during: [
      {
        operation: 'rules.grant',
        description: { value: { sentence: 'Let the task "Sow" run without asking' } },
      },
      { operation: 'yard.plant' },
    ],

    // The end of its starter closes neither.
    after: during.map((card) => card.id),
  });
});

test('it keeps the news of a task for the next start of the one that started it', async () => {
  const ctx = await startTaskHost();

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

  const between = ctx.countTaskRequests('Garden');

  ctx.script(
    { text: 'All sown.', when: ctx.isFor('Garden') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(86_400_000);

  expect({
    between,
    after: ctx.countTaskRequests('Garden'),
    heard: ctx.readTaskInputs('Garden').join(' '),
    garden: await ctx.readTask(garden),
  }).toStrictEqual({
    between: 2,
    after: 3,
    heard: expect.stringContaining('Sown in two rows.'),
    garden: expect.objectContaining({ report: 'All sown.' }),
  });
});

test('it refuses a message of a task to itself, to an ID that no task has, and one with no words', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    actions: [],
  });

  const own = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  ctx.script(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: own, text: 'Hello.' } },
        { name: 'tasks_message', input: { to: 'tsk_0000', text: 'Hello.' } },
        { name: 'tasks_message', input: { to: 'conversation', text: '  ' } },
      ],
      when: ctx.isFor('Sow'),
    },
    { text: 'I told nobody.', when: ctx.isFor('Sow') },
  );

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });

  const last = ctx.requests.findLast((request) => ctx.isFor('Sow')(request));

  expect(last?.messages.filter((message) => message.role === 'result')).toStrictEqual([
    expect.objectContaining({ isError: true, text: 'A task cannot message itself.' }),
    expect.objectContaining({
      isError: true,
      text: 'No task has that ID. Check the ID with tasks_list.',
    }),
    expect.objectContaining({
      isError: true,
      text: expect.stringContaining('Set text to the message, in 1 to 8000 characters.'),
    }),
  ]);
});

test('it keeps a task waiting for the answer to a question that came past the wake limit and woke nobody', async () => {
  const ctx = await startTaskHost({ wakeLimit: 1 });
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

  const asker = await ctx.readTask(sow);
  const listed = await ctx.readRuns({ taskID: sow });

  expect({
    asked: ctx.countTaskRequests('Keeper'),
    waitsFor: asker.waitsFor,
    ended: listed.runs,
  }).toStrictEqual({
    asked: 2,
    waitsFor: [{ kind: 'answer', what: 'Keeper', sinceMs: ctx.startMs }],
    ended: [],
  });
});

test('it says nothing more of a question that you closed with a message, once the task it went to ends', async () => {
  const ctx = await startTaskHost();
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

  const before = await ctx.readTask(sow);

  await ctx.act('tasks.stop', { taskID: keeper });

  expect({
    waitsFor: before.waitsFor,
    requests: ctx.countTaskRequests('Sow'),
    heard: ctx.readTaskInputs('Sow').at(-1),
  }).toStrictEqual({
    waitsFor: [],
    requests: 3,
    heard: expect.stringContaining('It is dry.'),
  });
});

test('it shows nobody waiting on a task once the task that asked it is stopped', async () => {
  const ctx = await startTaskHost();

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
  const before = await ctx.readTask(keeper);

  await ctx.act('tasks.stop', { taskID: sow });

  const after = await ctx.readTask(keeper);

  expect({ before: before.waitedForBy, after: after.waitedForBy }).toStrictEqual({
    before: [{ taskID: sow, name: 'Sow' }],
    after: [],
  });
});

test('it starts no work when you resume a resting task that nothing came to', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    actions: [],
  });

  const only = { type: 'tasks.task', id: taskID };

  ctx.script({ text: 'Sown.', when: ctx.isFor('Sow') });

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });
  await ctx.act('kernel.pause', { only });

  const paused = await ctx.readTask(taskID);

  await ctx.act('kernel.resume', { only });
  await ctx.pass(60_000);

  const resumed = await ctx.readTask(taskID);

  expect({
    states: [paused.state, resumed.state],
    requests: ctx.countTaskRequests('Sow'),
  }).toStrictEqual({ states: ['paused', 'waiting'], requests: 1 });
});

test('it lets the turn of a task that you pause end, and reads what comes next only once you resume it', async () => {
  const ctx = await startTaskHost();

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

  const paused = await ctx.readTask(taskID);

  const during = ctx.countTaskRequests('Sow');

  await ctx.act('kernel.resume', { only });

  const after = await ctx.readTask(taskID);

  expect({
    paused: { state: paused.state, report: paused.report, requests: during },
    after: { state: after.state, report: after.report, requests: ctx.countTaskRequests('Sow') },
    heard: ctx.readTaskInputs('Sow').at(-1),
  }).toStrictEqual({
    paused: { state: 'paused', report: 'Sown green ones.', requests: 2 },
    after: { state: 'waiting', report: 'Sown blue ones.', requests: 3 },
    heard: expect.stringContaining('The blue ones too.'),
  });
});

test('it goes on as if nothing happened when you resume a task before its turn ends', async () => {
  const ctx = await startTaskHost();

  const gate = Promise.withResolvers<void>();

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }],
      gate: gate.promise,
      when: ctx.isFor('Sow'),
    },
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  const only = { type: 'tasks.task', id: taskID };

  await ctx.act('kernel.pause', { only });
  await ctx.act('kernel.resume', { only });

  const resumed = await ctx.readTask(taskID);

  gate.resolve();

  await ctx.settle();

  const after = await ctx.readTask(taskID);

  expect({
    resumed: resumed.state,
    after: { state: after.state, report: after.report, requests: ctx.countTaskRequests('Sow') },
  }).toStrictEqual({
    resumed: 'running',
    after: { state: 'done', report: 'Sown.', requests: 2 },
  });
});

test('it changes nothing when you interrupt a task that rests or one that you paused', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    ongoing: true,
    actions: [],
  });

  const threadID = `tasks/${taskID}`;

  ctx.script({ text: 'Sown.', when: ctx.isFor('Sow') });

  await ctx.act('tasks.post', { to: taskID, text: 'Start.' });
  await ctx.attempt('agent.interrupt', { threadID });

  const resting = await ctx.readTask(taskID);

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.attempt('agent.interrupt', { threadID });

  const paused = await ctx.readTask(taskID);

  expect({
    resting: [resting.state, resting.problem],
    paused: [paused.state, paused.problem],
    requests: ctx.countTaskRequests('Sow'),
  }).toStrictEqual({ resting: ['waiting', null], paused: ['paused', null], requests: 1 });
});

test('it leaves the open card of a task that you pause', async () => {
  const ctx = await startTaskHost({ asks: ['yard.plant'] });

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'peas' } }], when: ctx.isFor('Sow') },
    { text: 'I asked.', when: ctx.isFor('Sow') },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const before = await ctx.readQuestions();

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });

  const after = await ctx.readQuestions();

  expect({ before: before.map((card) => card.operation), after }).toStrictEqual({
    before: ['yard.plant'],
    after: before,
  });
});

test('it drops the time that a task set itself to wait for once you stop the task', async () => {
  const ctx = await startTaskHost();

  const when = { on: 'time.at', match: { at: ctx.startMs + 3_600_000 } };

  ctx.script(
    { toolUses: [{ name: 'triggers_set', input: { when } }], when: ctx.isFor('Sow') },
    { text: 'I wait.', when: ctx.isFor('Sow') },
  );

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    actions: ['triggers_set'],
  });

  const waiting = await ctx.readTask(taskID);

  await ctx.act('tasks.stop', { taskID });
  await ctx.pass(3_600_000);

  const stopped = await ctx.readTask(taskID);

  expect({
    waiting: waiting.waitsFor.map((one) => one.kind),
    stopped: { state: stopped.state, waitsFor: stopped.waitsFor },
    requests: ctx.countTaskRequests('Sow'),
  }).toStrictEqual({
    waiting: ['trigger'],
    stopped: { state: 'stopped', waitsFor: [] },
    requests: 2,
  });
});

test('it refuses to stop a task that ended or that nobody made', async () => {
  const ctx = await startTaskHost();

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { fail: { error: 'invalid_request', detail: 'the shed is locked' }, when: ctx.isFor('Dig') },
    { text: 'Noted.', when: ctx.isForConversation },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const done = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const failed = await ctx.createTask({ name: 'Dig', brief: 'Dig a bed.' });

  const stops = [
    await ctx.attempt('tasks.stop', { taskID: done }),
    await ctx.attempt('tasks.stop', { taskID: failed }),
    await ctx.attempt('tasks.stop', { taskID: 'nobody' }),
  ];

  expect(stops).toMatchObject([
    { kind: 'refused', refusal: { kind: 'ended', state: 'done' } },
    { kind: 'refused', refusal: { kind: 'ended', state: 'failed' } },
    { kind: 'refused', refusal: { kind: 'not-found' } },
  ]);
});

test('it starts the one task that you resume in a pause of all nixie at its time, and no other', async () => {
  const ctx = await startTaskHost();

  const daily = { brief: 'Do it.', when: ctx.daily, actions: [] };

  const sow = await ctx.createTask({ ...daily, name: 'Sow' });

  await ctx.createTask({ ...daily, name: 'Dig' });

  ctx.script({ text: 'Sown.', when: ctx.isFor('Sow') });

  await ctx.act('kernel.pause', {});
  await ctx.act('kernel.resume', { only: { type: 'tasks.task', id: sow } });
  await ctx.pass(3_600_000);

  const task = await ctx.readTask(sow);

  expect({ report: task.report, other: ctx.countTaskRequests('Dig') }).toStrictEqual({
    report: 'Sown.',
    other: 0,
  });
});

test('it leaves the report of a start on a trigger for your next message when nobody says how to report', async () => {
  const ctx = await startTaskHost();

  await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', when: ctx.daily, actions: [] });

  ctx.script({ text: 'Sown two rows.', when: ctx.isFor('Sow') });

  await ctx.pass(3_600_000);

  const before = ctx.requests.filter((request) => ctx.isForConversation(request)).length;

  ctx.script({ text: 'It is sown.', when: ctx.isForConversation });

  await ctx.post({ text: 'How is it going?' });

  const heard = ctx.requests.at(-1)?.messages;

  expect({ before, heard: JSON.stringify(heard) }).toStrictEqual({
    before: 0,
    heard: expect.stringContaining('Sown two rows.'),
  });
});

test('it lists each past run once across its pages', async () => {
  const ctx = await startTaskHost();

  const names = Array.from({ length: 52 }, (_, index) => `Bed ${index}`);

  ctx.script(...names.map((name) => ({ text: 'Dug.', when: ctx.isFor(name) })));

  await Promise.all(
    names.map((name) => ctx.act('tasks.create', { name, brief: 'Dig it.', report: 'none' })),
  );

  await ctx.settle();

  const first = await ctx.readRuns();
  const second = await ctx.readRuns({ cursor: first.cursor });

  const listed = [...first.runs, ...second.runs].map((run) => String(run['name']));

  expect({
    sizes: [first.runs.length, second.runs.length],
    end: second.cursor,
    listed: listed.toSorted(),
  }).toStrictEqual({ sizes: [50, 2], end: null, listed: names.toSorted() });
});

test('it lists the runs and the skipped times of one task, from a time on, one that ended just then among them', async () => {
  const ctx = await startTaskHost();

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

  const own = await ctx.readRuns({ taskID: sow });
  const since = await ctx.readRuns({ taskID: sow, since: secondMs });
  const later = await ctx.readRuns({ since: secondMs + 1 });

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
  const ctx = await startTaskHost();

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

  const all = await ctx.readRuns();
  const stopped = await ctx.readRuns({ outcome: 'stopped' });

  expect({ all: all.runs, stopped: stopped.runs }).toStrictEqual({
    all: [
      expect.objectContaining({ name: 'Prune', outcome: 'stopped' }),
      expect.objectContaining({ name: 'Sow', outcome: 'done' }),
    ],
    stopped: [expect.objectContaining({ name: 'Prune' })],
  });
});

test('it lists no report for a run in which an ongoing task ended itself', async () => {
  const ctx = await startTaskHost();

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

  const listed = await ctx.readRuns();

  expect(listed.runs).toStrictEqual([
    expect.objectContaining({ taskID, outcome: 'done', report: null }),
  ]);
});

test('it refuses the ID of a run that still works or that nobody had, and a cursor it never gave', async () => {
  const ctx = await startTaskHost();

  const never = Promise.withResolvers<void>().promise;

  ctx.script({ text: 'one', gate: never, when: ctx.isFor('Sow') });

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });
  const task = await ctx.readTask(taskID);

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

test('it tells a start when the run before it opened, though that one ended later', async () => {
  const ctx = await startTaskHost();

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

  const first = ctx.readTaskInputs('Sow');

  await ctx.pass(86_340_000);

  const next = ctx.readTaskInputs('Sow');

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
  const ctx = await startTaskHost();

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

  expect(ctx.readTaskInputs('Sow')).toStrictEqual([
    expect.stringContaining('Sow beans.'),
    expect.stringContaining('the task was made at 2027-03-02T18:00:00+00:00'),
    expect.any(String),
  ]);
});

test('it counts no time that a pause skipped as the start before this one', async () => {
  const ctx = await startTaskHost();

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

  expect(ctx.readTaskInputs('Sow')).toStrictEqual([
    expect.stringContaining('Sow peas.'),
    expect.stringContaining('The start before this one was at 2027-03-02T19:00:00+00:00'),
    expect.stringContaining('2027-03-04T19:00:00+00:00'),
  ]);
});

test('it keeps the next time of a one-off until the late start after an outage is done, and runs one at a time', async () => {
  const ctx = await startTaskHost();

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

  const during = ctx.countTaskRequests('Sow');

  const threads = await ctx.listTaskThreadIDs();

  gate.resolve();

  await ctx.settle();
  await ctx.pass(15 * 60_000);

  const listed = await ctx.readRuns({ taskID });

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

test('it still tells you of a change whose words are damaged, and says that it cannot read them', async () => {
  const ctx = await startTaskHost();

  await ctx.haveAssistantCall('tasks_create', {
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.damageClear('tasks.created');

  const notices = await ctx.readNotices();

  expect(notices).toStrictEqual([
    expect.objectContaining({
      kind: 'scheduled',
      name: null,
      isUnreadable: true,
      startsWhen: null,
      nextAtMs: ctx.startMs + 3_600_000,
    }),
  ]);
});

test('it names the task that the assistant stopped in what it tells you, with nothing that starts it', async () => {
  const ctx = await startTaskHost();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_stop', { taskID: shortID });

  const notices = await ctx.readNotices();

  expect(notices).toStrictEqual([
    expect.objectContaining({ kind: 'removed', name: 'Sow', startsWhen: null, nextAtMs: null }),
  ]);
});

test('it holds a task that names no accounts to those of that moment, and starts it for none that comes later', async () => {
  const ctx = await startTaskHost();

  ctx.accounts.push(
    { type: 'post.box', id: 'red', name: 'Red box', connectedAtMs: 0 },
    { type: 'post.box', id: 'blue', name: 'Blue box', connectedAtMs: 0 },
  );

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters.',
    when: { on: 'post.arrived', match: {} },
    actions: ['post.arrived'],
  });

  await ctx.pass(1000);

  const connectedAtMs = ctx.clock.now();

  ctx.accounts.push({ type: 'post.box', id: 'green', name: 'Green box', connectedAtMs });

  ctx.script(
    { text: 'Read one.', when: ctx.isFor('Tiles') },
    { text: 'Read two.', when: ctx.isFor('Tiles') },
  );

  await ctx.takeInLetter('green', 'wren');

  const later = ctx.countTaskRequests('Tiles');

  await ctx.takeInLetter('red', 'robin');
  await ctx.takeInLetter('blue', 'robin');

  const read = await ctx.act('tasks.read', { taskID });

  expect({ later, own: ctx.countTaskRequests('Tiles'), read }).toStrictEqual({
    later: 0,
    own: 2,
    read: expect.objectContaining({ accounts: ['Red box', 'Blue box'] }),
  });
});

test('it gives a task no account that you connect while the card for the task is open', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });

  ctx.accounts.push({ type: 'post.box', id: 'red', name: 'Red box', connectedAtMs: 0 });

  await ctx.haveAssistantCall('tasks_create', {
    name: 'Tiles',
    brief: 'Read the letters.',
    when: { on: 'post.arrived', match: {} },
    actions: ['post.arrived'],
  });

  await ctx.pass(60_000);

  const connectedAtMs = ctx.clock.now();

  ctx.accounts.push({ type: 'post.box', id: 'blue', name: 'Blue box', connectedAtMs });
  ctx.script({ text: 'It is set.', when: ctx.isForConversation });

  await ctx.answer('approve');

  ctx.script({ text: 'Read.', when: ctx.isFor('Tiles') });

  await ctx.takeInLetter('blue', 'wren');

  const blue = ctx.countTaskRequests('Tiles');

  await ctx.takeInLetter('red', 'robin');

  expect({ blue, red: ctx.countTaskRequests('Tiles') }).toStrictEqual({ blue: 0, red: 1 });
});

test('it gives a task no other account once the only one it has is gone', async () => {
  const ctx = await startTaskHost();

  ctx.accounts.push(
    { type: 'post.box', id: 'red', name: 'Red box', connectedAtMs: 0 },
    { type: 'post.box', id: 'blue', name: 'Blue box', connectedAtMs: 0 },
  );

  const taskID = await ctx.createTask({
    name: 'Tiles',
    brief: 'Read the letters.',
    accounts: ['Red box'],
    when: { on: 'post.arrived', match: {} },
    actions: ['post.arrived'],
  });

  ctx.accounts.shift();

  await ctx.takeInLetter('blue', 'wren');

  const task = await ctx.readTask(taskID);

  expect({ requests: ctx.countTaskRequests('Tiles'), state: task.state }).toStrictEqual({
    requests: 0,
    state: 'waiting',
  });
});

test('it refuses an account that nobody connected before it asks you, and names those that would do', async () => {
  const ctx = await startTaskHost({ asks: ['tasks.create'] });

  ctx.accounts.push({ type: 'post.box', id: 'red', name: 'Red box', connectedAtMs: 0 });

  await ctx.haveAssistantCall('tasks_create', {
    name: 'Tiles',
    brief: 'Read the letters.',
    accounts: ['Green box'],
    when: { on: 'post.arrived', match: {} },
    actions: ['post.arrived'],
  });

  const told = ctx.requests.at(-1)?.messages.findLast((message) => message.role === 'result');

  expect({
    told,
    asked: await ctx.readQuestions(),
    tasks: await ctx.readTasks(),
  }).toStrictEqual({
    told: expect.objectContaining({
      isError: true,
      text: 'There is no account Green box that this task may be given. A task may have: Red box.',
    }),
    asked: [],
    tasks: [],
  });
});
