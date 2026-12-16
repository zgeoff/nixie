import { expect, onTestFinished, test } from 'bun:test';
import { manualClock } from '@heynixie/core/test-utils';
import type { ModelRequest } from '@heynixie/model-loop';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import { waitFor } from '@zgeoff/testing';
import { startTasks } from './start-tasks.ts';
import type { TasksHostOptions } from './start-tasks.ts';
import { isConversationRequest } from './test-utils/is-conversation-request.ts';
import { makeBriefCheck } from './test-utils/make-brief-check.ts';

async function setupTest(options: Partial<Omit<TasksHostOptions, 'clock' | 'provider'>> = {}) {
  const scripted = buildScriptedProvider();
  const clock = manualClock(1000);

  const host = await startTasks({ clock, provider: scripted.provider, ...options });

  onTestFinished(() => host.stop());

  const readTaskReports = async (): Promise<(string | null)[]> => {
    const messages = await host.readMessages();

    return messages
      .filter((message) => message.author.kind === 'sender' && message.author.sender === 'tasks')
      .map((message) => (message.state === 'present' ? message.text : null));
  };

  return {
    host,
    requests: scripted.requests,
    script: scripted.push,
    readTaskReports,
  };
}

test('it runs a task the assistant starts on its own thread and reports its final answer to the conversation', async () => {
  const brief = 'Compare the two kettles on the shelf.';

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Kettles', brief } }],
      when: isConversationRequest,
    },
    { text: 'I have started a task on it.', when: isConversationRequest },
    { text: 'The steel kettle boils first.', when: makeBriefCheck(brief) },
    { text: 'The task found the steel kettle boils first.', when: isConversationRequest },
  );

  await ctx.host.say('Which kettle boils faster?');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const listed = await ctx.host.readTasks();

  expect(reports).toStrictEqual([
    'Report from the task "Kettles":\n\nThe steel kettle boils first.',
  ]);

  expect(listed).toStrictEqual([
    {
      taskID: expect.any(String),
      name: 'Kettles',
      state: 'done',
      tools: ['notes_write', 'notes_list'],
      report: 'The steel kettle boils first.',
      createdAtMs: expect.any(Number),
      endedAtMs: expect.any(Number),
    },
  ]);
});

test('it gives a task only the tools its start names, and keeps progress text out of the conversation', async () => {
  const brief = 'Write down the tide times.';

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Tides', brief, tools: ['notes_list'] } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    {
      text: 'Writing them down.',
      calls: [{ name: 'notes_write', input: { text: 'high tide at six' } }],
      when: makeBriefCheck(brief),
    },
    { text: 'I could not write a note.', when: makeBriefCheck(brief) },
    { text: 'Noted.', when: isConversationRequest },
  );

  await ctx.host.say('Note the tides.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const taskRequest = ctx.requests.find(makeBriefCheck(brief));

  const notes = await ctx.host.readNotes();
  const reports = await ctx.readTaskReports();

  expect({
    tools: taskRequest?.tools.map((tool) => tool.name),
    notes,
    reports,
  }).toStrictEqual({
    tools: ['notes_list'],
    notes: [],
    reports: ['Report from the task "Tides":\n\nI could not write a note.'],
  });
});

test(`it lets a policy rule hold a task's call that it allows from the conversation`, async () => {
  const brief = 'Write down the tide times.';

  const ctx = await setupTest({
    notesWriteRule: (call) =>
      call.context.taskID === undefined
        ? { kind: 'allow' }
        : { kind: 'hold', reason: 'the owner reads what a task writes' },
  });

  ctx.script(
    {
      calls: [
        { name: 'notes_write', input: { text: 'buy rope' } },
        { name: 'tasks_start', input: { name: 'Tides', brief } },
      ],
      when: isConversationRequest,
    },
    { text: 'Noted, and started.', when: isConversationRequest },
    { calls: [{ name: 'notes_write', input: { text: 'buy rope' } }], when: makeBriefCheck(brief) },
    { text: 'The note waits for you.', when: makeBriefCheck(brief) },
    { text: 'Done.', when: isConversationRequest },
  );

  await ctx.host.say('Note the rope, and the tides.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const notes = await ctx.host.readNotes();
  const tasks = await ctx.host.readTasks();

  const holds = ctx.host.readHolds();

  expect({ notes, holds }).toStrictEqual({
    notes: ['buy rope'],
    holds: [
      {
        holdID: expect.any(String),
        actor: expect.anything(),
        operation: 'notes.write',
        input: { text: 'buy rope' },
        reason: 'the owner reads what a task writes',
        atMs: expect.any(Number),
        context: { taskID: tasks[0]?.taskID ?? 'no task' },
      },
    ],
  });
});

test('it refuses a start that names a tool a task may not hold, and starts nothing', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      calls: [
        {
          name: 'tasks_start',
          input: { name: 'Tidy', brief: 'Tidy up.', tools: ['tasks_start'] },
        },
      ],
      when: isConversationRequest,
    },
    { text: 'I may not give it that tool.', when: isConversationRequest },
  );

  await ctx.host.say('Start a task that starts tasks.');
  await ctx.host.runWorkers();

  const result = ctx.requests[1]?.messages.at(-1);

  const listed = await ctx.host.readTasks();

  expect(result).toMatchObject({ role: 'result', name: 'tasks_start', isError: false });

  const resultText = result?.role === 'result' ? result.text : 'null';

  expect(JSON.parse(resultText)).toStrictEqual({
    kind: 'unknown-tools',
    unknown: ['tasks_start'],
    available: ['notes_write', 'notes_list'],
  });

  expect(listed).toStrictEqual([]);
});

test('it ends a task whose final answer has no text in silence', async () => {
  const brief = 'Water the plants if the soil is dry.';

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Plants', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { when: makeBriefCheck(brief) },
  );

  await ctx.host.say('Look after the plants.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const listed = await ctx.host.readTasks();

  expect(reports).toStrictEqual([]);
  expect(listed.map((task) => [task.state, task.report])).toStrictEqual([['done', null]]);
});

test('it tells the conversation when a task fails, with the reason', async () => {
  const brief = 'Book the table.';

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Table', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { fail: { error: 'auth', detail: 'the key was refused' }, when: makeBriefCheck(brief) },
    { text: 'The task failed.', when: isConversationRequest },
  );

  await ctx.host.say('Book us a table.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const listed = await ctx.host.readTasks();

  expect(reports).toStrictEqual([
    expect.stringMatching(/^The task "Table" failed and did no more work\.\n\n/u),
  ]);

  expect(listed.map((task) => task.state)).toStrictEqual(['failed']);
});

test('it returns the running task for a start that repeats its name and brief', async () => {
  const brief = 'Count the spoons.';
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [
        { name: 'tasks_start', input: { name: 'Spoons', brief } },
        { name: 'tasks_start', input: { name: 'Spoons', brief } },
      ],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { text: 'Twelve spoons.', gate: gate.promise, when: makeBriefCheck(brief) },
    { text: 'Twelve it is.', when: isConversationRequest },
  );

  await ctx.host.say('How many spoons do we have?');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  const listed = await ctx.host.readTasks();

  gate.resolve();

  expect(listed.map((task) => task.name)).toStrictEqual(['Spoons']);
});

test('it runs no more tasks at once than its slots, and starts the next when one ends', async () => {
  const gate = Promise.withResolvers<void>();
  const briefs = ['Sort the red socks.', 'Sort the blue socks.', 'Sort the green socks.'];

  const ctx = await setupTest({ slots: 2 });

  ctx.script(
    {
      calls: briefs.map((brief, index) => ({
        name: 'tasks_start',
        input: { name: `Socks ${index + 1}`, brief },
      })),
      when: isConversationRequest,
    },
    { text: 'Started three.', when: isConversationRequest },
    ...briefs.map((brief) => ({
      text: 'Sorted.',
      gate: gate.promise,
      when: makeBriefCheck(brief),
    })),
  );

  const isAnyBrief = (request: ModelRequest): boolean =>
    briefs.some((brief) => makeBriefCheck(brief)(request));

  await ctx.host.say('Sort the socks.');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(isAnyBrief)).toHaveLength(2);
  });

  const heldAtTwo = ctx.requests.filter(isAnyBrief).length;

  gate.resolve();

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(isAnyBrief)).toHaveLength(3);
  });

  expect(heldAtTwo).toBe(2);
});

test('it goes on with a task after a restart cuts its request, and reports once', async () => {
  const brief = 'Check the boiler pressure.';
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Boiler', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { text: 'Cut short.', gate: gate.promise, when: makeBriefCheck(brief) },
    { text: 'The pressure is fine.', when: makeBriefCheck(brief) },
    { text: 'All good.', when: isConversationRequest },
  );

  await ctx.host.say('Check the boiler.');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  await ctx.host.restart();
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();

  expect(reports).toStrictEqual(['Report from the task "Boiler":\n\nThe pressure is fine.']);
});

test('it sends nothing for a task the owner stopped mid-turn, and keeps its report out', async () => {
  const brief = 'Order more coffee.';
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Coffee', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    {
      calls: [{ name: 'notes_write', input: { text: 'order coffee' } }],
      gate: gate.promise,
      when: makeBriefCheck(brief),
    },
    { text: 'Ordered.', when: makeBriefCheck(brief) },
  );

  await ctx.host.say('We need coffee.');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  const [task] = await ctx.host.readTasks();

  await ctx.host.stopTask(task?.taskID ?? '');

  gate.resolve();

  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const notes = await ctx.host.readNotes();
  const reports = await ctx.readTaskReports();
  const listed = await ctx.host.readTasks();

  expect({ notes, reports, states: listed.map((listedTask) => listedTask.state) }).toStrictEqual({
    notes: [],
    reports: [],
    states: ['stopped'],
  });
});

test("it erases an ended task's transcript and keeps its report", async () => {
  const brief = 'Find the spare key under the plum tree.';

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Key', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { text: 'The key is by the gate.', when: makeBriefCheck(brief) },
    { text: 'Found it.', when: isConversationRequest },
  );

  await ctx.host.say('Where is the spare key?');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const [task] = await ctx.host.readTasks();

  await ctx.host.runCleanup();

  const transcript = await ctx.host.readTaskTranscript(task?.taskID ?? '');
  const reports = await ctx.readTaskReports();

  expect({
    texts: transcript.map((entry) => entry.text),
    reports,
  }).toStrictEqual({
    texts: transcript.map(() => null),
    reports: ['Report from the task "Key":\n\nThe key is by the gate.'],
  });
});

test("it erases a forgotten task's brief, replies, report and transcript from the store", async () => {
  const brief = 'Find the marmalade recipe from grandmother.';

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Marmalade', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { calls: [{ name: 'notes_list', input: {} }], when: makeBriefCheck(brief) },
    { text: 'Seville oranges and plenty of sugar.', when: makeBriefCheck(brief) },
    { text: 'Got it.', when: isConversationRequest },
  );

  await ctx.host.say('Find the marmalade recipe.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const [task] = await ctx.host.readTasks();

  const taskID = task?.taskID ?? '';

  await ctx.host.forgetTask(taskID);
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const listed = await ctx.host.readTasks();
  const transcript = await ctx.host.readTaskTranscript(taskID);

  const stored = ctx.host.readStoreText();

  expect({
    reports,
    listed,
    texts: transcript.filter((entry) => entry.text !== null),
    hasBrief: stored.includes('marmalade recipe from grandmother'),
    hasReport: stored.includes('Seville oranges'),
  }).toStrictEqual({ reports: [null], listed: [], texts: [], hasBrief: false, hasReport: false });
});
