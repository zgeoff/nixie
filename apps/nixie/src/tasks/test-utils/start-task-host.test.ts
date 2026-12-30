import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startTaskHost } from './start-task-host.ts';
import type { TaskHost } from './types.ts';

function setupTest(
  policy: Pick<NonNullable<Parameters<typeof startTaskHost>[0]>, 'asks' | 'isRuled'> = {},
) {
  return startTaskHost(policy);
}

test('it lists the assistant stop among actions that read the task', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', ongoing: true });

  const about = { type: 'tasks.task', id: taskID };

  const shortID = await ctx.readShortID(about);

  await ctx.haveAssistantCall('tasks_stop', { taskID: shortID });

  const activity = await ctx.act('kernel.activity', { about, newestFirst: true });

  const reads = expect.arrayContaining([about]);

  expect(activity).toMatchObject({
    records: expect.arrayContaining([
      expect.objectContaining({
        operation: 'tasks.stop',
        result: 'done',
        reads,
      }),
    ]),
  });
});

test('it names the thread of the task that a report in the conversation came from', async () => {
  const ctx = await setupTest();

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
  const ctx = await setupTest();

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
  const ctx = await setupTest();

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
  const ctx = await setupTest();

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
  const ctx = await setupTest();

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
  const ctx = await setupTest({ asks: ['tasks.create'] });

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
  const ctx = await setupTest({ asks: ['tasks.create'] });
  const made = await ctx.attempt('tasks.create', { name: 'Sow', brief: 'Sow peas.', ...wrong });

  expect({ made: made.kind, asked: await ctx.readQuestions() }).toStrictEqual({
    made: expect.toBeOneOf(['refused', 'invalid']),
    asked: [],
  });
});

test('it checks a new wait of a task against the tools the task was given, before it asks you', async () => {
  const ctx = await setupTest({ asks: ['tasks.create'] });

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
  const ctx = await setupTest({ asks: ['tasks.stop', 'tasks.message'] });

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

test('it refuses a replacement account with the same name while a create waits', async () => {
  const ctx = await setupTest({ asks: ['tasks.create'] });

  ctx.accounts.push({ type: 'post.box', id: 'red', name: 'Letters', connectedAtMs: 0 });

  await ctx.attempt('tasks.create', {
    name: 'Sort',
    brief: 'Sort letters.',
    accounts: ['Letters'],
    when: ctx.daily,
  });

  await ctx.pass(60_000);

  ctx.accounts.shift();

  ctx.accounts.push({
    type: 'post.box',
    id: 'blue',
    name: 'Letters',
    connectedAtMs: ctx.clock.now(),
  });

  await ctx.answer('approve');

  const tasks = await ctx.readTasks();

  expect(tasks).toStrictEqual([]);
});

test('it shows the restrictions inherited from the task asking to create another', async () => {
  const ctx = await setupTest({ asks: ['tasks.create'] });

  await ctx.attempt('tasks.create', {
    name: 'Garden',
    brief: 'Plan the garden.',
    ongoing: true,
    actions: ['tasks_create'],
    places: ['address seed@shop.example'],
    context: { persona: false, memory: false },
  });

  await ctx.answer('approve');

  const [garden] = await ctx.readTasks();

  invariant(garden);

  ctx.script({
    toolUses: [{ name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.' } }],
    when: ctx.isFor('Garden'),
  });

  await ctx.act('tasks.post', { to: garden.taskID, text: 'Start.' });

  const [card] = await ctx.readQuestions();

  expect(card?.description).toMatchObject({
    value: {
      fields: expect.arrayContaining([
        { label: 'Tools', value: 'None' },
        { label: 'Places', value: 'address seed@shop.example' },
        { label: 'Reads the persona', value: 'No' },
        { label: 'Reads the memory', value: 'No' },
      ]),
    },
  });
});

test('it makes a create card stale when a different account takes the same name', async () => {
  const ctx = await setupTest({ asks: ['tasks.create'] });

  ctx.accounts.push({ type: 'post.box', id: 'red', name: 'Letters', connectedAtMs: 0 });

  await ctx.attempt('tasks.create', {
    name: 'Sort',
    brief: 'Sort letters.',
    accounts: ['Letters'],
    when: ctx.daily,
  });

  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn');

  ctx.accounts.shift();

  ctx.accounts.push({
    type: 'post.box',
    id: 'blue',
    name: 'Letters',
    connectedAtMs: ctx.clock.now(),
  });

  const answer = await ctx.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  expect(answer).toStrictEqual({ kind: 'stale', current: expect.anything() });
});

test('it keeps the requested tools on a create card when another task takes the name', async () => {
  const ctx = await setupTest({ asks: ['tasks.create'] });

  await ctx.attempt('tasks.create', { name: 'Sort', brief: 'Sort seeds.', when: ctx.daily });

  await ctx.attempt('tasks.create', {
    name: 'Sort',
    brief: 'Sort letters.',
    actions: [],
    when: ctx.daily,
  });

  await ctx.answer('approve');

  const [card] = await ctx.readQuestions();

  expect(card?.description).toMatchObject({
    value: { fields: expect.arrayContaining([{ label: 'Tools', value: 'None' }]) },
  });
});

test('it shows what a repeat asks for beside the tools that the task there keeps', async () => {
  const ctx = await setupTest({ asks: ['tasks.create'] });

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

test('it needs no more than a new task does to repeat one as it is, and asks to change its trigger', async () => {
  const ctx = await setupTest({ isRuled: true });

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

test('it says when a task that waits for a quiet conversation may next start, counted from your last message', async () => {
  const ctx = await setupTest();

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

test('it keeps one thread for an ongoing task, with what its earlier runs said', async () => {
  const ctx = await setupTest();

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

test('it refuses a message to a task that has ended', async () => {
  const ctx = await setupTest();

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

test('it opens one card by itself for the rules of a task, and takes them back once the task ends', async () => {
  const ctx = await setupTest({ isRuled: true });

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
  const ctx = await setupTest({ isRuled: true });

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

test('it asks for every tool on the first wider grant after you decline the original grant', async () => {
  const ctx = await setupTest({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  await ctx.answer('reject');
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_paint'] });

  const [card] = await ctx.readQuestions();

  expect({ description: card?.description }).toMatchObject({
    description: {
      value: {
        sentence: 'Let the task "Sow" run without asking',
        fields: expect.toIncludeAllMembers([{ label: 'Tools', value: 'yard.plant, shed.paint' }]),
      },
    },
  });
});

test('it quotes the name of a task on its card, so no name can close the quotes and add words of its own', async () => {
  const ctx = await setupTest({ isRuled: true });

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

test('it keeps the card of a task that another one started once the starter is forgotten', async () => {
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

  await ctx.act('tasks.forget', { taskID: garden });

  const cards = await ctx.readQuestions();

  expect(cards.map((card) => card.operation)).toStrictEqual(['rules.grant']);
});

test('it finds no rules to offer for a subject that is no task, whatever its ID', async () => {
  const ctx = await setupTest({ isRuled: true });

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
  const ctx = await setupTest({ isRuled: true });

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
  const ctx = await setupTest({ isRuled: true });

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

test('it tells the conversation that a reply will not wake a task at the wake limit', async () => {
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

test("it gives a task one tool of a server and no other of that server's", async () => {
  const ctx = await setupTest();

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
  const ctx = await setupTest();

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

test('it lists all waiting proposals, and can filter by asker or tool', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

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
  await ctx.pass(1000);

  const userAsked = await ctx.attempt('yard.plant', { seed: 'radishes' }, conversation);

  invariant(userAsked.kind === 'asked', 'the user has a waiting proposal');

  const listed = await ctx.listProposals({}, conversation);
  const own = await ctx.listProposals({ by: 'me' }, conversation);
  const others = await ctx.listProposals({ by: 'others' }, conversation);
  const skills = await ctx.listProposals({ tool: 'skills_write' }, conversation);
  const elsewhere = await ctx.listProposals({}, [{ type: 'threads.thread', id: 'tasks/kale' }]);

  const waiting = {
    shortID: expect.any(String),
    tool: 'yard_plant',
    state: { kind: 'open' },
    seenAtMs: null,
  };

  const peas = {
    ...waiting,
    actorID: 'assistant',
    description: { value: { sentence: 'Plant peas' } },
  };

  const beans = {
    ...waiting,
    actorID: 'assistant',
    description: { value: { sentence: 'Plant beans' } },
  };

  const radishes = {
    ...waiting,
    actorID: 'user',
    shortID: userAsked.shortID,
    description: { value: { sentence: 'Plant radishes' } },
  };

  expect({ listed, own, others, skills, elsewhere }).toMatchObject({
    listed: [peas, beans, radishes],
    own: [peas, beans],
    others: [radishes],
    skills: [],
    elsewhere: [peas, beans, radishes],
  });
});

test('it lists a question you put off as deferred, and when you first saw it', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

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

  const listed = await ctx.listProposals({}, [{ type: 'threads.thread', id: 'conversation' }]);

  expect(listed).toMatchObject([
    { state: { kind: 'open' }, laterUntilMs: ctx.startMs + 60 * 60_000, seenAtMs: ctx.startMs },
  ]);
});

test("it keeps the conversation's question open when a task it started asks the same", async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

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
  'it forgets a task when its %s record is damaged',
  async (kind) => {
    const ctx = await setupTest();

    ctx.script({ text: 'The steel one is quieter.', when: ctx.isFor('Compare kettles') });

    const taskID = await ctx.createTask({ name: 'Compare kettles', brief: 'Compare two kettles.' });

    await ctx.damageClear(kind);

    const forgotten = await ctx.act('tasks.forget', { taskID });

    expect(forgotten).toStrictEqual({ kind: 'forgotten' });
  },
);

test('it removes the task from the list and erases the name in its creation event', async () => {
  const ctx = await setupTest();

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
  const holding = await ctx.readKindsHolding('marker-kettle-3048');

  expect(tasks).toStrictEqual([]);
  expect(holding).not.toContain('tasks.created');
  expect(holding).toContain('kernel.action-started');
});

test('it seals task places and keeps the action description when the task goes', async () => {
  const ctx = await setupTest();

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
    kinds: expect.arrayContaining(['kernel.action-described']),
    holdsAfter: false,
  });
});

test('it keeps the sealed action description after forgetting a task with approved rules', async () => {
  const ctx = await setupTest({ isRuled: true });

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
    kinds: expect.arrayContaining(['kernel.action-described']),
    holdsPlace: false,
  });
});

test('it keeps the result of creating a task after you forget another that was open', async () => {
  const ctx = await setupTest();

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
  });
});

test('it keeps the result of creating a task and of setting its time again once you forget it', async () => {
  const ctx = await setupTest();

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

  expect(results).toMatchObject([{ result: { kind: 'done' } }, { result: { kind: 'done' } }]);
});

test('it keeps the card, the words and the result of a task that waits for nothing after you forget another', async () => {
  const ctx = await setupTest({ asks: ['tasks.create'] });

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
    },
    listed: expect.objectContaining({ records: [expect.objectContaining({ summary })] }),
  });
});

test('it keeps activity for a task that has been forgotten', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'Counted.', when: ctx.isFor('marker-kettle-3048') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'marker-kettle-3048', brief: 'Count the lids.' });
  const before = await ctx.readKindsHolding('marker-kettle');

  await ctx.act('tasks.forget', { taskID });

  const after = await ctx.readKindsHolding('marker-kettle');

  expect({ before, after }).toStrictEqual({
    before: expect.arrayContaining(['agent.opened']),
    after: expect.arrayContaining(['kernel.action-started']),
  });
});

test.each(['tasks.stop', 'tasks.forget'] as const)(
  'it cleans the interrupted turn on schedule after %s',
  async (operation) => {
    const ctx = await setupTest();

    const gate = Promise.withResolvers<void>();

    ctx.script({ text: 'Two seedlings.', when: ctx.isFor('Peas'), gate: gate.promise });

    const taskID = await ctx.createTask({ name: 'Peas', brief: 'Count peas.' });
    const working = await ctx.readTaskTranscripts();

    await ctx.act(operation, { taskID });

    const immediate = await ctx.readTaskTranscripts();

    await ctx.pass(10_000);

    gate.resolve();

    await ctx.settle();

    const [threadID] = await ctx.listTaskThreadIDs();

    await ctx.attempt('agent.interrupt', { threadID });

    expect({ working, immediate, stopped: await ctx.readTaskTranscripts() }).toStrictEqual({
      working: [expect.arrayContaining([expect.stringContaining('Count peas.')])],
      immediate: [expect.arrayContaining([expect.stringContaining('Count peas.')])],
      stopped: [[]],
    });
  },
);

test('it wakes the conversation for each reply to a letter that it sent', async () => {
  const ctx = await setupTest();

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

test('it leaves the waits of an ongoing task standing when you write to it', async () => {
  const ctx = await setupTest();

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

test('it refuses a trigger that nobody offers, and names those a task may wait for', async () => {
  const ctx = await setupTest();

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
  const ctx = await setupTest();

  const refused = await ctx.attempt('tasks.create', {
    name: 'Tiles',
    brief: 'Read the letters.',
    actions: ['yard_plant'],
    when: { on: 'post.arrived', match: {} },
  });

  expect(refused.kind).toBe('invalid');
});

test('it wakes the conversation when a start on a trigger fails, though its reports stay with the task', async () => {
  const ctx = await setupTest();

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

test('it refuses a change that changes nothing, one of a task that ended, and one that leaves a one-off no start', async () => {
  const ctx = await setupTest();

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

test('it makes a change card stale when a different account takes the same name', async () => {
  const ctx = await setupTest({ asks: ['tasks.change'] });
  const taskID = await ctx.createTask({ name: 'Sort', brief: 'Sort letters.', when: ctx.daily });

  ctx.accounts.push({ type: 'post.box', id: 'red', name: 'Letters', connectedAtMs: 0 });

  await ctx.attempt('tasks.change', { taskID, accounts: ['Letters'] });

  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn');

  ctx.accounts.shift();

  ctx.accounts.push({
    type: 'post.box',
    id: 'blue',
    name: 'Letters',
    connectedAtMs: ctx.clock.now(),
  });

  const answer = await ctx.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  expect(answer).toStrictEqual({ kind: 'stale', current: expect.anything() });
});

test.each([
  {
    title: 'refuses a duplicate name',
    account: 'Letters',
    removed: 0,
    edits: [],
    expected: { accounts: [], brief: 'Sort letters.' },
  },
  {
    title: 'refuses a duplicate name with a brief edit',
    account: 'Letters',
    removed: 0,
    edits: [{ path: ['brief'], value: 'File letters.' }],
    expected: { accounts: [], brief: 'Sort letters.' },
  },
  {
    title: 'refuses a replacement account with a brief edit',
    account: 'Letters',
    removed: 1,
    edits: [{ path: ['brief'], value: 'File letters.' }],
    expected: { accounts: [], brief: 'Sort letters.' },
  },
  {
    title: 'accepts the original ID with a brief edit despite a duplicate name',
    account: 'red',
    removed: 0,
    edits: [{ path: ['brief'], value: 'File letters.' }],
    expected: { accounts: ['red'], brief: 'File letters.' },
  },
])('it $title on a refreshed change card', async (row) => {
  const ctx = await setupTest({ asks: ['tasks.change'] });
  const taskID = await ctx.createTask({ name: 'Sort', brief: 'Sort letters.', when: ctx.daily });

  ctx.accounts.push({ type: 'post.box', id: 'red', name: 'Letters', connectedAtMs: 0 });

  await ctx.attempt('tasks.change', { taskID, accounts: [row.account], brief: 'Read letters.' });
  await ctx.pass(60_000);

  ctx.accounts.splice(0, row.removed, {
    type: 'post.box',
    id: 'blue',
    name: 'Letters',
    connectedAtMs: ctx.clock.now(),
  });

  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn');

  await ctx.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
    edits: row.edits,
  });

  const task = await ctx.act('tasks.read', { taskID });

  expect(task).toMatchObject(row.expected);
});

test('it refuses a replacement account connected after the change was requested', async () => {
  const ctx = await setupTest({ asks: ['tasks.change'] });
  const taskID = await ctx.createTask({ name: 'Sort', brief: 'Sort letters.', when: ctx.daily });

  ctx.accounts.push({ type: 'post.box', id: 'red', name: 'Letters', connectedAtMs: 0 });

  await ctx.attempt('tasks.change', { taskID, accounts: ['Letters'] });
  await ctx.pass(60_000);

  ctx.accounts.shift();

  ctx.accounts.push({
    type: 'post.box',
    id: 'blue',
    name: 'Letters',
    connectedAtMs: ctx.clock.now(),
  });

  await ctx.answer('approve');

  const task = await ctx.act('tasks.read', { taskID });

  expect(task).toMatchObject({ accounts: [] });
});

test('it shows each part of a change before and after on the card', async () => {
  const ctx = await setupTest({ asks: ['tasks.change'] });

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
  const ctx = await setupTest({ isRuled: true });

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
  const ctx = await setupTest({ isRuled: true });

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
  const ctx = await setupTest({ isRuled: true });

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

test('it keeps a tool that is away through a change and a start', async () => {
  const ctx = await setupTest();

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

test('it refuses a change that no start of the task would ever work by', async () => {
  const ctx = await setupTest();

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

test('it keeps the failed run’s error and the model input when you forget the task', async () => {
  const ctx = await setupTest();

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
    after: expect.arrayContaining(['agent.input', 'tasks.run-ended']),
  });
});

test('it refuses a change that comes as a one-off works from its only start time', async () => {
  const ctx = await setupTest();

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

test('it erases each version of a forgotten task and keeps the actions that changed it', async () => {
  const ctx = await setupTest();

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

  expect(after.filter((kind) => kind.startsWith('tasks.'))).toStrictEqual([]);

  expect({ before, after }).toStrictEqual({
    before: expect.arrayContaining(['tasks.created', 'tasks.changed']),
    after: expect.arrayContaining(['kernel.action-started']),
  });
});

test('it keeps what one task told another in the record that the page of the reader shows', async () => {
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
  const ctx = await setupTest();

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
  const ctx = await setupTest();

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
  const ctx = await setupTest();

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
  const ctx = await setupTest();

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

  expect(after).not.toContain('tasks.message-kept');

  expect({ before, read, after }).toMatchObject({
    before: expect.arrayContaining(['tasks.message-kept']),
    read: { refusal: { kind: 'not-found' } },
    after: expect.arrayContaining(['kernel.action-started']),
  });
});

test.each([
  ['starts now', () => ({})],
  ['starts later', (ctx: TaskHost) => ({ when: ctx.daily })],
  ['goes on', () => ({ ongoing: true })],
])(
  'it gives a task that %s and names no tools every tool a task may use, but those only given by name',
  async (_title, toInput) => {
    const ctx = await setupTest();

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
  const ctx = await setupTest({ isRuled: true });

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
    const ctx = await setupTest({ isRuled: true });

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

test.each([
  {
    actions: ['yard_plant', 'shed_paint'],
    kept: 'yard.plant',
    effects: ['yard.plant', 'shed.paint'],
  },
  { actions: ['shed'], kept: 'shed.paint', effects: ['shed.order', 'shed.paint'] },
])(
  'it withdraws approval after a run that narrowed $actions to $kept and restored it',
  async (row) => {
    const ctx = await setupTest({ isRuled: true });

    const taskID = await ctx.createTask({
      name: 'Borders',
      brief: 'Plant asters.',
      when: ctx.daily,
      actions: row.actions,
    });

    await ctx.answer('approve');

    const gate = Promise.withResolvers<void>();

    ctx.script(
      { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Borders') },
      { text: 'Good.', when: ctx.isForConversation },
    );

    await ctx.pass(3_600_000);
    await ctx.act('tasks.change', { taskID, actions: [row.kept] });

    const removed = await ctx.act('rules.list', {});

    await ctx.act('tasks.change', { taskID, actions: row.actions });

    const during = await ctx.act('rules.list', {});

    gate.resolve();

    await ctx.settle();

    const original = expect.objectContaining({
      body: expect.objectContaining({ effects: row.effects }),
    });

    expect({ removed, during, after: await ctx.act('rules.list', {}) }).toStrictEqual({
      removed: [original],
      during: [original],
      after: [expect.objectContaining({ body: expect.objectContaining({ effects: [row.kept] }) })],
    });
  },
);

test.each([
  { places: ['address ivy@seed.example', 'address elm@seed.example'] },
  { places: ['address'] },
])('it keeps only the address retained when a run narrowed and restored $places', async (row) => {
  const places = row.places;

  const ctx = await setupTest({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Plots',
    brief: 'Plant tulips.',
    when: ctx.daily,
    actions: ['yard_plant'],
    places,
  });

  await ctx.answer('approve');

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Plots') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const original = await ctx.act('rules.list', {});

  await ctx.act('tasks.change', { taskID, places: ['address ivy@seed.example'] });
  await ctx.act('tasks.change', { taskID, places });

  const during = await ctx.act('rules.list', {});

  gate.resolve();

  await ctx.settle();

  const after = await ctx.act('rules.list', {});

  expect(during).toStrictEqual(original);

  expect(after).toIncludeSameMembers([
    expect.objectContaining({
      body: expect.objectContaining({ impact: { destinations: 'none', widensAccess: false } }),
    }),
    expect.objectContaining({
      body: expect.objectContaining({
        impact: {
          destinations: [{ kind: 'address', in: ['ivy@seed.example'] }],
          widensAccess: false,
        },
      }),
    }),
  ]);
});

test('it keeps a fresh approval for a place restored during a run', async () => {
  const ctx = await setupTest({ isRuled: true });

  const places = ['address fern@seed.example'];

  const taskID = await ctx.createTask({
    name: 'Herbs',
    brief: 'Plant thyme.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  await ctx.answer('approve');
  await ctx.act('tasks.change', { taskID, places });
  await ctx.answer('reject');

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Herbs') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);
  await ctx.act('tasks.change', { taskID, places: [] });
  await ctx.act('tasks.change', { taskID, places });
  await ctx.answer('approve');

  gate.resolve();

  await ctx.settle();

  const after = await ctx.act('rules.list', {});

  expect(after).toIncludeSameMembers([
    expect.objectContaining({
      body: expect.objectContaining({ impact: { destinations: 'none', widensAccess: false } }),
    }),
    expect.objectContaining({
      body: expect.objectContaining({
        impact: {
          destinations: [{ kind: 'address', in: ['fern@seed.example'] }],
          widensAccess: false,
        },
      }),
    }),
  ]);
});

test('it keeps a fresh approval for a tool restored during a run', async () => {
  const ctx = await setupTest({ isRuled: true });

  const actions = ['yard_plant', 'shed_paint'];

  const taskID = await ctx.createTask({
    name: 'Borders',
    brief: 'Plant asters.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  await ctx.answer('approve');
  await ctx.act('tasks.change', { taskID, actions });
  await ctx.answer('reject');

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Borders') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant'] });
  await ctx.act('tasks.change', { taskID, actions });
  await ctx.answer('approve');

  gate.resolve();

  await ctx.settle();

  const after = await ctx.act('rules.list', {});

  expect(after).toIncludeSameMembers([
    expect.objectContaining({ body: expect.objectContaining({ effects: ['yard.plant'] }) }),
    expect.objectContaining({ body: expect.objectContaining({ effects: ['shed.paint'] }) }),
  ]);
});

test('it makes a change that gives a task less at once, and takes back the rule for the tool it lost', async () => {
  const ctx = await setupTest({ isRuled: true });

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
  const ctx = await setupTest({ isRuled: true });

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

test('it refuses a task that another would give more than it has, or start later', async () => {
  const ctx = await setupTest();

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

test('it lets a task stop any task that rests and has no when, and neither itself nor one that works', async () => {
  const ctx = await setupTest();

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

test('it marks the brief of a task as text from outside where the assistant lists or reads tasks', async () => {
  const ctx = await setupTest();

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

test('it tells the conversation when a time starts a task that fails and its starter has ended, and keeps a report on its page', async () => {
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
  const ctx = await setupTest();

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

test('it opens no other card once you left one unanswered for 14 days, and asks about each action', async () => {
  const ctx = await setupTest({ isRuled: true });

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

test('it gives an ongoing task that another starts a card of its own, and no yes from the one to its starter', async () => {
  const ctx = await setupTest({ isRuled: true });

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

test('it refuses a message of a task to itself, to an ID that no task has, and one with no words', async () => {
  const ctx = await setupTest();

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

test('it leaves the open card of a task that you pause', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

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

test('it refuses to stop a task that ended or that nobody made', async () => {
  const ctx = await setupTest();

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

test('it leaves the report of a start on a trigger for your next message when nobody says how to report', async () => {
  const ctx = await setupTest();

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

test('it refuses an account that nobody connected before it asks you, and names those that would do', async () => {
  const ctx = await setupTest({ asks: ['tasks.create'] });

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

test.each([
  ['next-turn', 1],
  ['none', 0],
] as const)('it respects %s when a run ends silently', async (report, count) => {
  const ctx = await setupTest();

  ctx.script({ text: '', when: ctx.isFor('Sow') }, { text: 'Noted.', when: ctx.isForConversation });

  await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', report });

  const messages = await ctx.act('conversation.read', {});

  expect(messages).toHaveLength(count);
});

test.each([
  ['finished and said nothing', false],
  ['was stopped', true],
] as const)('it tells the conversation once that a working task %s', async (end, stop) => {
  const ctx = await setupTest();

  ctx.script(
    {
      text: '',
      when: ctx.isFor('Sow'),
      ...(stop ? { gate: Promise.withResolvers<void>().promise } : {}),
    },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const taskID = await ctx.createTask({ name: 'Sow', brief: 'Sow peas.' });

  if (stop) {
    await ctx.act('tasks.stop', { taskID });
  }

  const messages = await ctx.act('conversation.read', {});

  expect(ctx.readConversationInput()).toContain(`The task "Sow" ${end}.`);

  expect(messages).toStrictEqual([
    expect.objectContaining({
      text: expect.stringContaining(end),
      author: { kind: 'sender', sender: 'tasks', threadID: expect.toStartWith(`tasks/${taskID}`) },
    }),
    expect.objectContaining({ text: 'Noted.' }),
  ]);
});

test.each([
  {
    field: 'tool with an effect that always asks',
    restored: { actions: ['yard_plant', 'tasks_create'] },
    kept: { actions: ['yard_plant'] },
  },
  {
    field: 'tool',
    restored: { actions: ['yard_plant', 'shed_paint'] },
    kept: { actions: ['yard_plant'] },
  },
  {
    field: 'place',
    restored: { places: ['address lily@seed.example'] },
    kept: { places: [] },
  },
])('it offers a restored $field once when the run releases its approval', async (row) => {
  const ctx = await setupTest({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Lilies',
    brief: 'Plant lilies.',
    when: ctx.daily,
    actions: ['yard_plant'],
    ...row.restored,
  });

  await ctx.answer('approve');

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Lilies') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);
  await ctx.act('tasks.change', { taskID, ...row.kept });
  await ctx.act('tasks.change', { taskID, ...row.restored });

  const during = await ctx.readQuestions();

  gate.resolve();

  await ctx.settle();

  const after = await ctx.readQuestions();

  expect({ during, after: after.map((card) => card.operation) }).toStrictEqual({
    during: [],
    after: ['rules.grant'],
  });
});

test.each([
  {
    field: 'tool with an effect that always asks',
    actions: ['yard_plant', 'tasks_create'],
    places: [],
    extraTools: ['shed_order'],
    extraPlaces: [],
    added: ['tasks.create'],
    effects: [['tasks.create', 'tasks.change'], ['yard.plant']],
  },
  {
    field: 'tool',
    actions: ['yard_plant', 'shed_paint'],
    places: [],
    extraTools: ['shed_order'],
    extraPlaces: [],
    added: ['shed.paint'],
    effects: [['shed.paint'], ['yard.plant']],
  },
  {
    field: 'place',
    actions: ['yard_plant'],
    places: ['address lily@seed.example'],
    extraTools: ['shed_order'],
    extraPlaces: [],
    added: ['address lily@seed.example'],
    effects: [['yard.plant'], ['yard.plant']],
  },
  {
    field: 'tool and place',
    actions: ['yard_plant', 'shed_paint'],
    places: ['address lily@seed.example'],
    extraTools: ['shed_order'],
    extraPlaces: ['address ivy@seed.example'],
    added: ['shed.paint', 'address lily@seed.example'],
    effects: [['yard.plant', 'shed.paint'], ['shed.paint'], ['yard.plant']],
  },
  {
    field: 'tool beside a rejected tool without declared effects',
    actions: ['yard_plant', 'shed_paint'],
    places: [],
    extraTools: ['tasks_stop'],
    extraPlaces: [],
    added: ['shed.paint'],
    effects: [['shed.paint'], ['yard.plant']],
  },
  {
    field: 'tool beside a rejected place',
    actions: ['yard_plant', 'shed_paint'],
    places: [],
    extraTools: [],
    extraPlaces: ['address ivy@seed.example'],
    added: ['shed.paint'],
    effects: [['shed.paint'], ['yard.plant']],
  },
  {
    field: 'place beside a rejected place',
    actions: ['yard_plant'],
    places: ['address lily@seed.example'],
    extraTools: [],
    extraPlaces: ['address ivy@seed.example'],
    added: ['address lily@seed.example'],
    effects: [['yard.plant'], ['yard.plant']],
  },
])('it leaves rejected changes off the offer for a restored $field', async (row) => {
  const ctx = await setupTest({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Lilies',
    brief: 'Plant lilies.',
    when: ctx.daily,
    actions: row.actions,
    places: row.places,
  });

  await ctx.answer('approve');

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Lilies') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant'], places: [] });

  await ctx.act('tasks.change', {
    taskID,
    actions: [...row.actions, ...row.extraTools],
    places: [...row.places, ...row.extraPlaces],
  });

  await ctx.answer('reject');

  gate.resolve();

  await ctx.settle();

  const after = await ctx.readQuestions();

  const [card] = after;

  invariant(card?.description.kind === 'drawn', 'the restored grant has a card');

  await ctx.answer('approve');

  const listed = await ctx.act('rules.list', {});

  const impact = z.object({ destinations: z.unknown() });
  const body = z.object({ effects: z.array(z.string()), impact });
  const rules = z.array(z.object({ body })).parse(listed);
  const fields = card.description.value.fields;
  const added = fields.filter((field) => field.label.startsWith('Added'));

  expect({
    offers: after.map((one) => one.operation),
    added: added.map((field) => ('value' in field ? field.value : null)),
    effects: rules.map((rule) => rule.body.effects),
    destinations: rules.map((rule) => rule.body.impact.destinations),
    rejected: JSON.stringify(fields).match(/shed\.order|ivy@seed/gu),
  }).toStrictEqual({
    offers: ['rules.grant'],
    added: [...row.added],
    effects: row.effects.map((effects) => [...effects]),
    destinations: [
      ...row.places.map(() => [{ kind: 'address', in: ['lily@seed.example'] }]),
      ...row.actions.map(() => 'none'),
    ],
    rejected: null,
  });
});

test('it offers a new tool alongside the tool on an open restored card', async () => {
  const ctx = await setupTest({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Lilies',
    brief: 'Plant lilies.',
    when: ctx.daily,
    actions: ['yard_plant', 'shed_paint'],
  });

  await ctx.answer('approve');

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Lilies') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant'] });
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_paint'] });

  gate.resolve();

  await ctx.settle();

  const [restored] = await ctx.readQuestions();

  invariant(restored?.operation === 'rules.grant');

  await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_paint', 'shed_order'] });

  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn');

  const added = card.description.value.fields.filter((field) => field.label === 'Added tools');

  expect(added).toStrictEqual([{ label: 'Added tools', value: 'shed.order, shed.paint' }]);
});

test('it keeps a declined tool off a restored card after an account change', async () => {
  const ctx = await setupTest({ isRuled: true });

  ctx.accounts.push({ type: 'post.box', id: 'blue', name: 'Seeds', connectedAtMs: 0 });

  const taskID = await ctx.createTask({
    name: 'Mint',
    brief: 'Plant mint.',
    accounts: [],
    when: ctx.daily,
    actions: ['yard_plant', 'shed_paint'],
  });

  await ctx.answer('approve');

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Mint') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant'] });
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_paint', 'shed_order'] });
  await ctx.answer('reject');

  gate.resolve();

  await ctx.settle();

  const changed = await ctx.act('tasks.change', { taskID, accounts: ['Seeds'] });
  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn');

  const added = card.description.value.fields.filter((field) => field.label === 'Added tools');
  const rules = z.object({ changes: z.array(z.string()) });
  const result = z.object({ rules }).parse(changed);

  expect({ added, changes: result.rules.changes }).toStrictEqual({
    added: [{ label: 'Added tools', value: 'shed.paint' }],
    changes: [expect.stringContaining('shed.paint')],
  });
});

test('it reports no offer when the trimmed grant covers the remaining address', async () => {
  const ctx = await setupTest({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Herbs',
    brief: 'Plant herbs.',
    when: ctx.daily,
    actions: ['yard_plant'],
    places: ['address mint@herbs.example', 'address sage@herbs.example'],
  });

  await ctx.answer('approve');
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_order'] });

  const changed = await ctx.act('tasks.change', {
    taskID,
    actions: ['yard_plant'],
    places: ['address mint@herbs.example'],
  });

  expect({ changed, cards: await ctx.readQuestions() }).toStrictEqual({
    changed: expect.objectContaining({ rules: null }),
    cards: [],
  });
});

test('it keeps the unanswered tool on the replacement card for a restored place', async () => {
  const ctx = await setupTest({ isRuled: true });

  const places = ['address lily@seed.example'];

  const taskID = await ctx.createTask({
    name: 'Lilies',
    brief: 'Plant lilies.',
    when: ctx.daily,
    actions: ['yard_plant'],
    places,
  });

  await ctx.answer('approve');

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Lilies') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);
  await ctx.act('tasks.change', { taskID, places: [] });
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_order'], places });

  const [before] = await ctx.readQuestions();

  gate.resolve();

  await ctx.settle();

  const after = await ctx.readQuestions();

  invariant(before !== undefined, 'the tool had an open offer');

  expect(after[0]?.id).not.toBe(before.id);

  expect(after).toMatchObject([
    {
      operation: 'rules.grant',
      description: {
        value: {
          fields: expect.arrayContaining([
            { label: 'Added tools', value: 'shed.order' },
            { label: 'Added places', value: 'address lily@seed.example' },
          ]),
        },
      },
    },
  ]);
});

test('it keeps a rejected tool offer closed when the run ends', async () => {
  const ctx = await setupTest({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Lilies',
    brief: 'Plant lilies.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  await ctx.answer('approve');

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Lilies') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);
  await ctx.act('tasks.change', { taskID, actions: ['yard_plant', 'shed_paint'] });
  await ctx.answer('reject');
  await ctx.act('tasks.change', { taskID, brief: 'Plant white lilies.' });

  gate.resolve();

  await ctx.settle();

  const after = await ctx.readQuestions();

  expect(after).toStrictEqual([]);
});

test('it closes the grant card as soon as a running task loses its last trigger', async () => {
  const ctx = await setupTest({ isRuled: true });

  const taskID = await ctx.createTask({
    name: 'Lilies',
    brief: 'Plant lilies.',
    when: ctx.daily,
    actions: ['yard_plant'],
  });

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Planted.', gate: gate.promise, when: ctx.isFor('Lilies') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(3_600_000);

  const before = await ctx.readQuestions();

  await ctx.act('tasks.change', { taskID, when: null });

  const during = await ctx.readQuestions();

  gate.resolve();

  await ctx.settle();

  expect({ before: before.map((card) => card.operation), during }).toStrictEqual({
    before: ['rules.grant'],
    during: [],
  });
});
