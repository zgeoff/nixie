import { expect, test } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { collectTaskInputs } from './collect-task-inputs.ts';
import { countTaskRequests } from './count-task-requests.ts';
import { readTask } from './read-task.ts';
import { startTaskHost } from './start-task-host.ts';
import type { TaskHost } from './types.ts';

function setupTest(policy: Pick<NonNullable<Parameters<typeof startTaskHost>[0]>, 'asks'> = {}) {
  return startTaskHost(policy);
}

test('it hands the time of a one-off that still works to the run it has, and opens no other', async () => {
  const ctx = await setupTest();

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

  const during = countTaskRequests(ctx, 'Sow');

  gate.resolve();

  await ctx.settle();

  const last = ctx.requests.findLast((request) => ctx.isFor('Sow')(request));

  expect({
    during,
    roles: last?.messages.map((message) => message.role),
    task: await readTask(ctx, taskID),
  }).toStrictEqual({
    during: 1,
    roles: ['user', 'assistant', 'user'],
    task: expect.objectContaining({ state: 'done', report: 'Sown two rows.' }),
  });
});

test('it ends itself after its turn, keeps the result of that call, and starts no more', async () => {
  const ctx = await setupTest();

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
    requests: countTaskRequests(ctx, 'Pea watch'),
    task: await readTask(ctx, taskID),
  }).toStrictEqual({
    results: [expect.objectContaining({ name: 'tasks_end', isError: false })],
    heard: expect.stringContaining('The task "Pea watch" ended itself: The peas are in.'),
    requests: 2,
    task: expect.objectContaining({ state: 'ended', report: 'The peas are in.', nextAtMs: null }),
  });
});

test('it starts an ongoing task at its next time after you forgot the message that had woken it while its model was gone', async () => {
  const ctx = await setupTest();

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

  const requests = countTaskRequests(ctx, 'Keeper');

  ctx.taskModels.push({ name: 'Quick', about: 'short work' });

  await ctx.pass(2 * 60_000);
  await ctx.pass(25 * 60 * 60_000);

  const later = await readTask(ctx, keeper);

  expect({ requests, state: later.state, report: later.report }).toStrictEqual({
    requests: 0,
    state: 'waiting',
    report: expect.stringMatching(/^Kept/u),
  });
});

test('it skips the time of a task you paused, and starts at the next one once you resume it', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const only = { type: 'tasks.task', id: taskID };

  await ctx.act('kernel.pause', { only });
  await ctx.pass(3_600_000);

  const paused = await readTask(ctx, taskID);

  await ctx.act('kernel.resume', { only });

  const skipped = countTaskRequests(ctx, 'Sow');

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.pass(86_400_000);

  expect({
    paused: paused.state,
    skipped,
    requests: countTaskRequests(ctx, 'Sow'),
  }).toStrictEqual({ paused: 'paused', skipped: 0, requests: 1 });
});

test('it keeps the time that came in a pause of all nixie, and starts once that ends', async () => {
  const ctx = await setupTest();

  await ctx.createTask({ name: 'Sow', brief: 'Sow peas.', when: ctx.daily, actions: [] });
  await ctx.act('kernel.pause', {});
  await ctx.pass(3_600_000);

  const during = countTaskRequests(ctx, 'Sow');

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('kernel.resume', {});
  await ctx.pass(60_000);

  expect({ during, after: countTaskRequests(ctx, 'Sow') }).toStrictEqual({ during: 0, after: 1 });
});

test('it asks nothing more in one run for a call you declined in it', async () => {
  const ctx = await setupTest({ asks: ['yard.plant'] });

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

  expect({ requests: countTaskRequests(ctx, 'Sow'), asked }).toStrictEqual({
    requests: 4,
    asked: [],
  });
});

test('it finishes a task that meets three passing errors with answers in between', async () => {
  const ctx = await setupTest();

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

  const task = await readTask(ctx, taskID);

  expect({
    state: task.state,
    requests: countTaskRequests(ctx, 'Count beds'),
    heard: ctx.readConversationInput(),
  }).toStrictEqual({
    state: 'done',
    requests: 6,
    heard: expect.stringMatching(
      /Report from the task "Count beds" \(`tsk_\w+`\):\n\nTwelve beds\./u,
    ),
  });
});

test('it runs a fourth task once you stop two of three whose model requests hang', async () => {
  const ctx = await setupTest();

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

  const before = countTaskRequests(ctx, 'Sort seeds');

  await ctx.act('tasks.stop', { taskID: first });
  await ctx.act('tasks.stop', { taskID: second });

  const task = await readTask(ctx, fourth);
  const status = await ctx.act('kernel.status', {});

  expect({ before, state: task.state, status }).toStrictEqual({
    before: 0,
    state: 'done',
    status: expect.objectContaining({ failing: [] }),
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
    const ctx = await setupTest();

    await ctx.act('tasks.set-wake-limit', { times: 1 });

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

    const before = countTaskRequests(ctx, 'Peas');

    ctx.script({ text: 'Counted.', when: isPeas });

    await row.wake(ctx, taskID);

    // A start on the clock says when it is, which a message from you doesn't.
    const inputs: unknown = collectTaskInputs(ctx, 'Peas')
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

test('it keeps an interrupted task waiting, and goes on with your next message', async () => {
  const ctx = await setupTest();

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

  const interrupted = await readTask(ctx, taskID);

  const requests = countTaskRequests(ctx, 'Sow');

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.post', { to: taskID, text: 'Go on.' });

  const after = await readTask(ctx, taskID);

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

test('it goes on with an interrupted task when its next time comes', async () => {
  const ctx = await setupTest();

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

  const task = await readTask(ctx, taskID);

  expect([countTaskRequests(ctx, 'Sow'), task.report]).toStrictEqual([2, 'Sown.']);
});

test('it ends a one-off whose only time came while you had it paused, and tells you once, across a restart', async () => {
  const ctx = await setupTest();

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

  const task = await readTask(ctx, taskID);

  expect({
    state: task.state,
    requests: countTaskRequests(ctx, 'Sow'),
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

test.each([
  { kind: 'one-off', ongoing: false },
  { kind: 'ongoing', ongoing: true },
])(
  'it still cleans up an ended $kind thread after forgetting the task and restarting',
  async (row) => {
    const ctx = await setupTest();

    ctx.script(
      { text: 'Sown.', when: ctx.isFor('Sow') },
      { text: 'Noted.', when: ctx.isForConversation },
    );

    const taskID = await ctx.createTask({
      name: 'Sow',
      brief: 'Sow peas.',
      ongoing: row.ongoing,
      when: ctx.daily,
      actions: [],
    });

    await ctx.pass(3_600_000);
    await ctx.act('tasks.forget', { taskID });

    const before = await ctx.readTaskTranscripts();

    await ctx.rebuildOnRestart();
    await ctx.sleep(1000);
    await ctx.pass(10_000);

    const after = await ctx.readTaskTranscripts();

    await ctx.rebuildOnRestart();
    await ctx.sleep(1000);
    await ctx.pass(10_000);

    expect({ before, after, cleanup: await ctx.readCleanupEvents() }).toStrictEqual({
      before: [expect.arrayContaining([expect.stringContaining('Sow peas.')])],
      after: [[]],
      cleanup: { queued: 1, erased: 1 },
    });
  },
);

test('it queues nothing for a thread already cleaned up or a task that never started', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Noted.', when: ctx.isForConversation },
  );

  const task = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily, actions: [] };

  const ended = await ctx.createTask(task);

  await ctx.pass(3_600_000);
  await ctx.pass(10_000);
  await ctx.act('tasks.forget', { taskID: ended });

  const waiting = await ctx.createTask(task);

  await ctx.act('tasks.forget', { taskID: waiting });
  await ctx.pass(10_000);

  const cleanup = await ctx.readCleanupEvents();

  expect(cleanup).toStrictEqual({ queued: 0, erased: 1 });
});

test('it erases what the model read of each ended run of a one-off, and keeps its report', async () => {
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

  const ended = await ctx.readTaskTranscripts();
  const before = await ctx.readThreadEvents();

  await ctx.pass(10_000);

  const cleaned = await ctx.readTaskTranscripts();
  const after = await ctx.readThreadEvents();
  const first = await readTask(ctx, taskID);

  await ctx.pass(86_400_000);

  expect({
    ended,
    cleaned,
    after,
    report: first.report,
    requests: countTaskRequests(ctx, 'Sow'),
    task: await readTask(ctx, taskID),
  }).toStrictEqual({
    ended: [expect.arrayContaining([expect.stringContaining('Sow peas.')])],
    cleaned: [[]],
    after: before,
    report: 'Sown one row.',
    requests: 2,
    task: expect.objectContaining({ state: 'waiting', report: 'Sown two rows.', name: 'Sow' }),
  });
});

test('it stops two tasks that wake each other through questions that fail at the limit on wakes, and says so', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.set-wake-limit', { times: 3 });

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

  const task = await readTask(ctx, sow);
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
    sow: countTaskRequests(ctx, 'Sow'),
    keeper: countTaskRequests(ctx, 'Keeper'),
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
  const ctx = await setupTest();

  await ctx.act('tasks.set-wake-limit', { times: 1 });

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

  const stopped = await readTask(ctx, shed);
  const asker = await readTask(ctx, sow);

  expect({
    stopped: stopped.state,
    sow: countTaskRequests(ctx, 'Sow'),
    state: asker.state,
    problem: asker.problem,
  }).toStrictEqual({
    stopped: 'stopped',
    sow: 2,
    state: 'waiting',
    problem: expect.stringContaining('too many messages in a row had woken it'),
  });
});

test('it goes on in the run when one of its waits fires, and ends once the other lapses', async () => {
  const ctx = await setupTest();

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

  const fired = await readTask(ctx, taskID);

  await ctx.pass(3_600_000);

  const after = await readTask(ctx, taskID);

  expect({
    fired: fired.state,
    requests: countTaskRequests(ctx, 'Tiles'),
    after: { state: after.state, report: after.report },
  }).toStrictEqual({
    fired: 'waiting',
    requests: 3,
    after: { state: 'done', report: 'Nothing at seven.' },
  });
});

test('it wakes a one-off for a second reply while it waits for another', async () => {
  const ctx = await setupTest();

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

  const waiting = await readTask(ctx, taskID);

  expect({ requests: countTaskRequests(ctx, 'Tiles'), state: waiting.state }).toStrictEqual({
    requests: 4,
    state: 'waiting',
  });
});

test('it keeps a one-off open for a wait it set itself, after a letter came for it', async () => {
  const ctx = await setupTest();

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

  const task = await readTask(ctx, taskID);

  expect({ requests: countTaskRequests(ctx, 'Tiles'), state: task.state }).toStrictEqual({
    requests: 3,
    state: 'waiting',
  });
});

test('it leaves the wait with no end of a one-off standing after a message from the assistant', async () => {
  const ctx = await setupTest();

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

  const task = await readTask(ctx, taskID);

  expect({ requests: countTaskRequests(ctx, 'Tiles'), state: task.state }).toStrictEqual({
    requests: 3,
    state: 'waiting',
  });
});

test('it leaves the wait with no end of a one-off standing after a message from another task', async () => {
  const ctx = await setupTest();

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

  const task = await readTask(ctx, taskID);

  expect({ requests: countTaskRequests(ctx, 'Tiles'), state: task.state }).toStrictEqual({
    requests: 3,
    state: 'waiting',
  });
});

test('it goes on waiting for the reply to a letter still on its way when you write to the one-off', async () => {
  const ctx = await setupTest();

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

  const task = await readTask(ctx, taskID);

  expect({ requests: countTaskRequests(ctx, 'Tiles'), state: task.state }).toStrictEqual({
    requests: 3,
    state: 'waiting',
  });
});

test('it holds a task to the accounts it was given, whatever comes to another', async () => {
  const ctx = await setupTest();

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

  const blue = countTaskRequests(ctx, 'Tiles');

  await ctx.takeInLetter('red', 'robin');

  const read = await ctx.act('tasks.read', { taskID });
  const unknown = await ctx.attempt('tasks.change', { taskID, accounts: ['Green box'] });

  expect({ blue, red: countTaskRequests(ctx, 'Tiles'), read, unknown }).toStrictEqual({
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

test('it follows the wake limit that you change while nixie runs from the next message', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.set-wake-limit', { times: 1 });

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

    const before = countTaskRequests(ctx, 'Peas');

    await ctx.act('tasks.post', { to: taskID, text: 'Start.' });

    return countTaskRequests(ctx, 'Peas') - before;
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

test.each([
  { title: 'a one-off', ongoing: false },
  { title: 'an ongoing task', ongoing: true },
])('it lets $title go on at once with a new model once its own is gone', async (row) => {
  const ctx = await setupTest();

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

  const before = countTaskRequests(ctx, 'Sow');

  ctx.script(
    { text: 'Sown.', when: ctx.isFor('Sow') },
    { text: 'Good.', when: ctx.isForConversation },
  );

  await ctx.act('tasks.change', { taskID, model: 'Plain' });
  await ctx.settle();

  const after = await readTask(ctx, taskID);

  expect({ before, report: after.report }).toStrictEqual({ before: 0, report: 'Sown.' });
});

test('it lets a task go on when the one that started it is stopped, and brings its report to nobody', async () => {
  const ctx = await setupTest();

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
    requests: countTaskRequests(ctx, 'Garden'),
    conversation: ctx.readConversationInput(),
  }).toStrictEqual({
    sow: expect.objectContaining({ state: 'done', report: 'Sown in two rows.' }),
    requests: 2,
    conversation: null,
  });
});

test('it starts no work when you resume a resting task that nothing came to', async () => {
  const ctx = await setupTest();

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

  const paused = await readTask(ctx, taskID);

  await ctx.act('kernel.resume', { only });
  await ctx.pass(60_000);

  const resumed = await readTask(ctx, taskID);

  expect({
    states: [paused.state, resumed.state],
    requests: countTaskRequests(ctx, 'Sow'),
  }).toStrictEqual({ states: ['paused', 'waiting'], requests: 1 });
});

test('it goes on as if nothing happened when you resume a task before its turn ends', async () => {
  const ctx = await setupTest();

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

  const resumed = await readTask(ctx, taskID);

  gate.resolve();

  await ctx.settle();

  const after = await readTask(ctx, taskID);

  expect({
    resumed: resumed.state,
    after: { state: after.state, report: after.report, requests: countTaskRequests(ctx, 'Sow') },
  }).toStrictEqual({
    resumed: 'running',
    after: { state: 'done', report: 'Sown.', requests: 2 },
  });
});

test('it changes nothing when you interrupt a task that rests or one that you paused', async () => {
  const ctx = await setupTest();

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

  const resting = await readTask(ctx, taskID);

  await ctx.act('kernel.pause', { only: { type: 'tasks.task', id: taskID } });
  await ctx.attempt('agent.interrupt', { threadID });

  const paused = await readTask(ctx, taskID);

  expect({
    resting: [resting.state, resting.problem],
    paused: [paused.state, paused.problem],
    requests: countTaskRequests(ctx, 'Sow'),
  }).toStrictEqual({ resting: ['waiting', null], paused: ['paused', null], requests: 1 });
});

test('it drops the time that a task set itself to wait for once you stop the task', async () => {
  const ctx = await setupTest();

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

  const waiting = await readTask(ctx, taskID);

  await ctx.act('tasks.stop', { taskID });
  await ctx.pass(3_600_000);

  const stopped = await readTask(ctx, taskID);

  expect({
    waiting: waiting.waitsFor.map((one) => one.kind),
    stopped: { state: stopped.state, waitsFor: stopped.waitsFor },
    requests: countTaskRequests(ctx, 'Sow'),
  }).toStrictEqual({
    waiting: ['trigger'],
    stopped: { state: 'stopped', waitsFor: [] },
    requests: 2,
  });
});

test('it starts the one task that you resume in a pause of all nixie at its time, and no other', async () => {
  const ctx = await setupTest();

  const daily = { brief: 'Do it.', when: ctx.daily, actions: [] };

  const sow = await ctx.createTask({ ...daily, name: 'Sow' });

  await ctx.createTask({ ...daily, name: 'Dig' });

  ctx.script({ text: 'Sown.', when: ctx.isFor('Sow') });

  await ctx.act('kernel.pause', {});
  await ctx.act('kernel.resume', { only: { type: 'tasks.task', id: sow } });
  await ctx.pass(3_600_000);

  const task = await readTask(ctx, sow);

  expect({ report: task.report, other: countTaskRequests(ctx, 'Dig') }).toStrictEqual({
    report: 'Sown.',
    other: 0,
  });
});

test('it holds a task that names no accounts to those of that moment, and starts it for none that comes later', async () => {
  const ctx = await setupTest();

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

  const later = countTaskRequests(ctx, 'Tiles');

  await ctx.takeInLetter('red', 'robin');
  await ctx.takeInLetter('blue', 'robin');

  const read = await ctx.act('tasks.read', { taskID });

  expect({ later, own: countTaskRequests(ctx, 'Tiles'), read }).toStrictEqual({
    later: 0,
    own: 2,
    read: expect.objectContaining({ accounts: ['Red box', 'Blue box'] }),
  });
});

test('it gives a task no account that you connect while the card for the task is open', async () => {
  const ctx = await setupTest({ asks: ['tasks.create'] });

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

  const blue = countTaskRequests(ctx, 'Tiles');

  await ctx.takeInLetter('red', 'robin');

  expect({ blue, red: countTaskRequests(ctx, 'Tiles') }).toStrictEqual({ blue: 0, red: 1 });
});

test('it gives a task no other account once the only one it has is gone', async () => {
  const ctx = await setupTest();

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

  const task = await readTask(ctx, taskID);

  expect({ requests: countTaskRequests(ctx, 'Tiles'), state: task.state }).toStrictEqual({
    requests: 0,
    state: 'waiting',
  });
});
