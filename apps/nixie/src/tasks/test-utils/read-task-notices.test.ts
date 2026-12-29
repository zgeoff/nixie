import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectTaskInputs } from './collect-task-inputs.ts';
import { readTaskNotices } from './read-task-notices.ts';
import { readTask } from './read-task.ts';
import { startTaskHost } from './start-task-host.ts';

function setupTest(policy: Pick<NonNullable<Parameters<typeof startTaskHost>[0]>, 'isRuled'> = {}) {
  return startTaskHost(policy);
}

test('it puts back the places that a change took from a task', async () => {
  const ctx = await setupTest();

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
  const notices = await readTaskNotices(ctx);

  await ctx.act('tasks.undo', { changeID: notices[0]?.changeID });

  const undone = await ctx.act('tasks.read', { taskID });

  expect({ changed, undone }).toMatchObject({
    changed: { places: [] },
    undone: { places: ['address ann@shop.example'] },
  });
});

test('it tells you what the assistant changed about a task on a trigger, and puts the old schedule back', async () => {
  const ctx = await setupTest();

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

  const notices = await readTaskNotices(ctx);
  const undone = await ctx.act('tasks.undo', { changeID: notices[0]?.changeID });
  const again = await ctx.attempt('tasks.undo', { changeID: notices[0]?.changeID });
  const back = await readTask(ctx, taskID);
  const after = await readTaskNotices(ctx);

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
  const ctx = await setupTest();

  await ctx.haveAssistantCall('tasks_create', {
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const [notice] = await readTaskNotices(ctx);

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  const [task] = await ctx.readTasks();
  const [after] = await readTaskNotices(ctx);

  const about = { type: 'tasks.task', id: task?.taskID };

  const activity = await ctx.act('kernel.activity', { about, newestFirst: true });

  const reads = expect.arrayContaining([about]);

  expect(activity).toMatchObject({
    records: expect.arrayContaining([
      expect.objectContaining({
        operation: 'tasks.undo',
        result: 'done',
        reads,
      }),
    ]),
  });

  expect({ state: task?.state, undo: after?.undo }).toStrictEqual({
    state: 'stopped',
    undo: 'undone',
  });
});

test('it ends a one-off that has done its work when an undo takes away the times it was given meanwhile', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Counted.', gate: gate.promise, when: ctx.isFor('Peas') });

  const peas = { name: 'Peas', brief: 'Count peas.', actions: [] };

  const taskID = await ctx.createTask(peas);
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_change', { taskID: shortID, when: ctx.daily });

  gate.resolve();

  await ctx.settle();

  const waiting = await readTask(ctx, taskID);
  const [notice] = await readTaskNotices(ctx);
  const undone = await ctx.act('tasks.undo', { changeID: notice?.changeID });
  const over = await readTask(ctx, taskID);
  const [after] = await readTaskNotices(ctx);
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

test('it brings back an ongoing task that the assistant stopped, on a new thread, at its next time', async () => {
  const ctx = await setupTest();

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

  const [notice] = await readTaskNotices(ctx);
  const stopped = await readTask(ctx, taskID);

  await ctx.act('tasks.undo', { changeID: notice?.changeID });
  await ctx.pass(86_400_000);

  const back = await readTask(ctx, taskID);
  const threads = await ctx.listTaskThreadIDs();

  // What it learned went with the old thread, so the new one opens with the brief alone.
  const [brief, ...rest] = collectTaskInputs(ctx, 'Peas');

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

test('it opens the same saved file after undo reopens an ongoing task', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Garden',
    brief: 'Draw the garden.',
    ongoing: true,
    when: ctx.daily,
    actions: ['shed_paint'],
  });

  const original = `tasks/${taskID}`;

  const painted = await ctx.act('shed.paint', { subject: 'peas' }, [
    { type: 'threads.thread', id: original },
  ]);

  const picture = z.object({ picture: z.string() }).parse(painted).picture;

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_stop', { taskID: shortID });

  const [notice] = await readTaskNotices(ctx);

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  const [, reopened] = await ctx.listTaskThreadIDs();

  invariant(reopened !== undefined && reopened !== '');

  expect({
    original: await ctx.readThreadFile(original, picture),
    reopened: await ctx.readThreadFile(reopened, picture),
  }).toStrictEqual({
    original: expect.objectContaining({ id: picture, name: 'peas.png' }),
    reopened: expect.objectContaining({ id: picture, name: 'peas.png' }),
  });
});

test('it refuses to bring a stopped task back while another has its name', async () => {
  const ctx = await setupTest();

  const sow = { name: 'Sow', brief: 'Sow peas.', when: ctx.daily, actions: [] };

  const taskID = await ctx.createTask(sow);
  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_stop', { taskID: shortID });

  const other = await ctx.createTask(sow);
  const [notice] = await readTaskNotices(ctx);
  const refused = await ctx.attempt('tasks.undo', { changeID: notice?.changeID });

  expect(refused).toMatchObject({ refusal: { kind: 'name-taken', taskID: other } });
});

test('it changes and brings back an ongoing task whose only start time has come', async () => {
  const ctx = await setupTest();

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

  const [notice] = await readTaskNotices(ctx);

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  const [after] = await ctx.readTasks();

  expect({ changed, state: after?.state, startsOn: after?.['startsOn'] }).toStrictEqual({
    changed: expect.objectContaining({ kind: 'changed', firstAtMs: null }),
    state: 'waiting',
    startsOn: null,
  });
});

test('it undoes a change of an ongoing task whose earlier start time has passed', async () => {
  const ctx = await setupTest();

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

  const [notice] = await readTaskNotices(ctx);

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  const task = await ctx.act('tasks.read', { taskID });

  expect(task).toMatchObject({ brief: 'Count peas.', startsOn: null });
});

test('it gives a task the brief of its starter as words of that task again once you undo a new one', async () => {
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

  const [notice] = await readTaskNotices(ctx);

  await ctx.act('tasks.undo', { changeID: notice?.changeID });

  ctx.script({ text: 'Started.', when: ctx.isFor('Sow') });

  await ctx.act('tasks.post', { to: sow, text: 'Start.' });

  expect(collectTaskInputs(ctx, 'Sow').join('\n')).toMatch(
    new RegExp(
      `<system-message type="task-messages"[^>]*>\\nYour brief changed back to the one from the task ${gardenID}, which started you:\\n\\nSow peas\\.`,
      'u',
    ),
  );
});

test('it asks about a task again once you take back its stop', async () => {
  const ctx = await setupTest({ isRuled: true });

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

  const [notice] = await readTaskNotices(ctx);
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

test('it still tells you of a change whose words are damaged, and says that it cannot read them', async () => {
  const ctx = await setupTest();

  await ctx.haveAssistantCall('tasks_create', {
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  await ctx.damageClear('tasks.created');

  const notices = await readTaskNotices(ctx);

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
  const ctx = await setupTest();

  const taskID = await ctx.createTask({
    name: 'Sow',
    brief: 'Sow peas.',
    when: ctx.daily,
    actions: [],
  });

  const shortID = await ctx.readShortID({ type: 'tasks.task', id: taskID });

  await ctx.haveAssistantCall('tasks_stop', { taskID: shortID });

  const notices = await readTaskNotices(ctx);

  expect(notices).toStrictEqual([
    expect.objectContaining({ kind: 'removed', name: 'Sow', startsWhen: null, nextAtMs: null }),
  ]);
});
