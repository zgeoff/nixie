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
  const clock = manualClock(Date.parse('2026-03-02T08:00:00+11:00'));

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

test("it gives a task's requests the system prompt rendered from the name it started with", async () => {
  const brief = 'Price the three hedge trimmers.';

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Trimmers', brief } }],
      when: isConversationRequest,
    },
    { text: 'I have started a task on it.', when: isConversationRequest },
    { text: 'The cordless trimmer costs least.', when: makeBriefCheck(brief) },
    { text: 'The task is done.', when: isConversationRequest },
  );

  await ctx.host.say('Which trimmer costs least?');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const taskSystems = ctx.requests
    .filter((request) => makeBriefCheck(brief)(request))
    .map((request) => request.system);

  expect(taskSystems).toStrictEqual(['You are the task "Trimmers".']);
});

test('it gives a task only the tools its start names and the message tool, and keeps progress text out of the conversation', async () => {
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
    tools: ['notes_list', 'tasks_message'],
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

  expect({
    reports,
    listed,
    texts: transcript.filter((entry) => entry.text !== null),
  }).toStrictEqual({ reports: [null], listed: [], texts: [] });
});

test('it returns the first run time of a daily job it schedules', async () => {
  const ctx = await setupTest();

  const scheduled = await ctx.host.scheduleTask(
    { name: 'Plants', brief: 'Check whether the fern needs water.' },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  expect(scheduled).toStrictEqual({
    kind: 'scheduled',
    jobID: expect.any(String),
    tools: ['notes_write', 'notes_list'],
    nextFireAtMs: Date.parse('2026-03-02T09:00:00+11:00'),
    isRepeat: false,
  });
});

test('it refuses a repeat that runs less than 5 minutes apart, and schedules nothing', async () => {
  const ctx = await setupTest();

  const refused = await ctx.host.scheduleTask(
    { name: 'Kettle', brief: 'Ask whether the kettle boiled.' },
    {
      schedule: {
        repeat: { frequency: 'daily', at: ['09:00', '09:02'] },
        zone: 'owner',
        catchUp: 'once',
      },
    },
  );

  const jobs = await ctx.host.readJobs();

  expect({ refused, jobs }).toStrictEqual({
    refused: {
      kind: 'refused',
      code: 'MIN_GAP',
      path: expect.any(String),
      sentence: expect.any(String),
    },
    jobs: [],
  });
});

test('it runs a one-time job at its time, reports it, and ends the job and its task', async () => {
  const brief = 'Remind me which bins go out tonight.';

  const ctx = await setupTest();

  ctx.script(
    { text: 'The green bin goes out tonight.', when: makeBriefCheck(brief) },
    { text: 'Noted.', when: isConversationRequest },
  );

  await ctx.host.scheduleTask({ name: 'Bins', brief }, { at: '2026-03-02T09:00:00+11:00' });
  await ctx.host.runWorkers(3_600_000);
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const jobs = await ctx.host.readJobs();
  const tasks = await ctx.host.readTasks();

  expect({ reports, jobs, tasks: tasks.map((task) => [task.name, task.state]) }).toStrictEqual({
    reports: ['Report from the task "Bins":\n\nThe green bin goes out tonight.'],
    jobs: [
      {
        jobID: expect.any(String),
        name: 'Bins',
        trigger: { at: '2026-03-02T09:00:00+11:00' },
        tools: ['notes_write', 'notes_list'],
        state: 'spent',
        nextFireAtMs: null,
        fires: 1,
        skips: 0,
        taskID: tasks[0]?.taskID ?? 'no task',
        createdAtMs: Date.parse('2026-03-02T08:00:00+11:00'),
      },
    ],
    tasks: [['Bins', 'done']],
  });
});

test('it runs a daily job when it comes due, rests its task, and arms the next day', async () => {
  const brief = 'Check whether the fern needs water.';

  const ctx = await setupTest();

  ctx.script(
    { text: 'The fern is fine.', when: makeBriefCheck(brief) },
    { text: 'Good.', when: isConversationRequest },
  );

  await ctx.host.scheduleTask(
    { name: 'Fern', brief },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  await ctx.host.runWorkers(3_600_000);
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const tasks = await ctx.host.readTasks();
  const [job] = await ctx.host.readJobs();

  expect({ tasks: tasks.map((task) => [task.name, task.state]), job }).toStrictEqual({
    tasks: [['Fern', 'idle']],
    job: {
      jobID: expect.any(String),
      name: 'Fern',
      trigger: {
        schedule: {
          repeat: { frequency: 'daily', at: ['09:00'], starts: '2026-03-02' },
          zone: 'owner',
          catchUp: 'once',
        },
      },
      tools: ['notes_write', 'notes_list'],
      state: 'scheduled',
      nextFireAtMs: Date.parse('2026-03-03T09:00:00+11:00'),
      fires: 1,
      skips: 0,
      taskID: tasks[0]?.taskID ?? 'no task',
      createdAtMs: Date.parse('2026-03-02T08:00:00+11:00'),
    },
  });
});

test('it keeps one thread for a job, so a later run sees what an earlier run said', async () => {
  const brief = 'Check whether the fern needs water.';

  const ctx = await setupTest();

  ctx.script(
    { text: 'The fern is dry.', when: makeBriefCheck(brief) },
    { text: 'Noted.', when: isConversationRequest },
    { text: 'Watered yesterday, fine today.', when: makeBriefCheck(brief) },
    { text: 'Good.', when: isConversationRequest },
  );

  await ctx.host.scheduleTask(
    { name: 'Fern', brief },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  await ctx.host.runWorkers(3_600_000);
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();
  await ctx.host.runWorkers(86_400_000);
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const runs = ctx.requests.filter(makeBriefCheck(brief));

  const said = runs
    .at(-1)
    ?.messages.map((message) =>
      message.role === 'user'
        ? [message.role, message.text]
        : [
            message.role,
            'content' in message
              ? message.content.flatMap((block) => (block.type === 'text' ? [block.text] : []))
              : [],
          ],
    );

  expect(said).toStrictEqual([
    ['user', brief],
    ['assistant', ['The fern is dry.']],
    ['user', brief],
  ]);
});

test('it runs a slot that came due while the last run worked, once that run ends', async () => {
  const brief = 'Read the gas meter.';
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    { text: 'The meter reads 100.', gate: gate.promise, when: makeBriefCheck(brief) },
    { text: 'Noted.', when: isConversationRequest },
    { text: 'The meter reads 104.', when: makeBriefCheck(brief) },
    { text: 'Noted again.', when: isConversationRequest },
  );

  await ctx.host.scheduleTask(
    { name: 'Meter', brief },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  ctx.host.advance(3_600_000);

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  ctx.host.advance(86_400_000);

  await waitFor(async () => {
    ctx.host.advance();

    const jobs = await ctx.host.readJobs();

    expect(jobs[0]?.nextFireAtMs).toBe(Date.parse('2026-03-04T09:00:00+11:00'));
  });

  gate.resolve();

  await ctx.host.runWorkers();
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const [job] = await ctx.host.readJobs();

  expect({ reports, fires: job?.fires, skips: job?.skips }).toStrictEqual({
    reports: [
      'Report from the task "Meter":\n\nThe meter reads 100.',
      'Report from the task "Meter":\n\nThe meter reads 104.',
    ],
    fires: 2,
    skips: 0,
  });
});

test('it starts no run of a job taken off its schedule, and ends its idle task', async () => {
  const ctx = await setupTest();

  const scheduled = await ctx.host.scheduleTask(
    { name: 'Post', brief: 'Check the letterbox for a parcel.' },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  const jobID = scheduled.kind === 'scheduled' ? scheduled.jobID : 'no job';

  await ctx.host.unscheduleJob(jobID);
  await ctx.host.runWorkers(3_600_000);
  await ctx.host.runWorkers();

  const tasks = await ctx.host.readTasks();
  const [job] = await ctx.host.readJobs();

  expect({
    tasks: tasks.map((task) => [task.name, task.state]),
    state: job?.state,
    fires: job?.fires,
  }).toStrictEqual({ tasks: [['Post', 'done']], state: 'unscheduled', fires: 0 });
});

test('it names the job in the context of each call its run makes', async () => {
  const brief = 'Write down the milk order.';

  const ctx = await setupTest({
    notesWriteRule: (call) =>
      call.context.jobID === undefined
        ? { kind: 'allow' }
        : { kind: 'hold', reason: 'the owner reads what a scheduled task writes' },
  });

  ctx.script(
    {
      calls: [{ name: 'notes_write', input: { text: 'two litres' } }],
      when: makeBriefCheck(brief),
    },
    { text: 'The note waits for you.', when: makeBriefCheck(brief) },
    { text: 'Done.', when: isConversationRequest },
  );

  const scheduled = await ctx.host.scheduleTask(
    { name: 'Milk', brief },
    { at: '2026-03-02T09:00:00+11:00' },
  );

  await ctx.host.runWorkers(3_600_000);
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const [task] = await ctx.host.readTasks();

  const holds = ctx.host.readHolds();

  expect(holds).toStrictEqual([
    {
      holdID: expect.any(String),
      actor: expect.anything(),
      operation: 'notes.write',
      input: { text: 'two litres' },
      reason: 'the owner reads what a scheduled task writes',
      atMs: expect.any(Number),
      context: {
        taskID: task?.taskID ?? 'no task',
        jobID: scheduled.kind === 'scheduled' ? scheduled.jobID : 'no job',
      },
    },
  ]);
});

test("it erases a forgotten job's brief, its runs' words and its reports", async () => {
  const brief = 'Find the plumber who fixed the tap in spring.';

  const ctx = await setupTest();

  ctx.script(
    { text: 'Harbour Plumbing fixed the tap.', when: makeBriefCheck(brief) },
    { text: 'Thanks.', when: isConversationRequest },
  );

  const scheduled = await ctx.host.scheduleTask(
    { name: 'Plumber', brief },
    { at: '2026-03-02T09:00:00+11:00' },
  );

  await ctx.host.runWorkers(3_600_000);
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const [task] = await ctx.host.readTasks();

  const taskID = task?.taskID ?? 'no task';
  const jobID = scheduled.kind === 'scheduled' ? scheduled.jobID : 'no job';

  await ctx.host.forgetJob(jobID);
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const jobs = await ctx.host.readJobs();
  const tasks = await ctx.host.readTasks();
  const transcript = await ctx.host.readTaskTranscript(taskID);

  expect({
    reports,
    jobs,
    tasks,
    texts: transcript.filter((entry) => entry.text !== null),
  }).toStrictEqual({ reports: [null], jobs: [], tasks: [], texts: [] });
});

test("it refuses to forget a job's task on its own, and names the job", async () => {
  const ctx = await setupTest();

  const scheduled = await ctx.host.scheduleTask(
    { name: 'Post', brief: 'Check the letterbox for a parcel.' },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  const [task] = await ctx.host.readTasks();
  const forgotten = await ctx.host.forgetTask(task?.taskID ?? 'no task');

  expect(forgotten).toStrictEqual({
    kind: 'belongs-to-job',
    jobID: scheduled.kind === 'scheduled' ? scheduled.jobID : 'no job',
  });
});

test('it runs a slot once when nixie restarts after the fire commits', async () => {
  const brief = 'Check the frost forecast.';

  const ctx = await setupTest();

  ctx.script(
    { text: 'No frost tonight.', when: makeBriefCheck(brief) },
    { text: 'Good.', when: isConversationRequest },
  );

  await ctx.host.scheduleTask(
    { name: 'Frost', brief },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  await ctx.host.runWorkers(3_600_000);
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();
  await ctx.host.restart();
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const [job] = await ctx.host.readJobs();

  expect({ reports, fires: job?.fires }).toStrictEqual({
    reports: ['Report from the task "Frost":\n\nNo frost tonight.'],
    fires: 1,
  });
});

test('it runs a slot once when nixie restarts before it comes due', async () => {
  const brief = 'Check the frost forecast.';

  const ctx = await setupTest();

  ctx.script(
    { text: 'No frost tonight.', when: makeBriefCheck(brief) },
    { text: 'Good.', when: isConversationRequest },
  );

  await ctx.host.scheduleTask(
    { name: 'Frost', brief },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  await ctx.host.restart();
  await ctx.host.runWorkers(3_600_000);
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const [job] = await ctx.host.readJobs();

  expect({ reports, fires: job?.fires }).toStrictEqual({
    reports: ['Report from the task "Frost":\n\nNo frost tonight.'],
    fires: 1,
  });
});

test('it erases what a turn writes after its task is forgotten mid-turn', async () => {
  const brief = 'Look up the locksmith from last winter.';
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Locksmith', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { text: 'Corner Locks came on the 3rd.', gate: gate.promise, when: makeBriefCheck(brief) },
  );

  await ctx.host.say('Find the locksmith.');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  const [task] = await ctx.host.readTasks();

  const taskID = task?.taskID ?? 'no task';

  await ctx.host.forgetTask(taskID);

  gate.resolve();

  await ctx.host.runWorkers();
  await ctx.host.runCleanup();

  const transcript = await ctx.host.readTaskTranscript(taskID);

  const forgets = ctx.host
    .readHistory()
    .filter((event) => event.subject.type === 'task-forget')
    .map((event) => event.kind);

  expect({ texts: transcript.filter((entry) => entry.text !== null), forgets }).toStrictEqual({
    texts: [],
    forgets: ['tasks.forgotten', 'tasks.forget-ready', 'tasks.forget-settled'],
  });
});

test('it erases what a turn wrote before a restart cut it, for a task forgotten mid-turn', async () => {
  const brief = 'Look up the locksmith from last winter.';
  const answered = Promise.withResolvers<void>();
  const never = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Locksmith', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    {
      text: 'Looking through the notes for Corner Locks.',
      calls: [{ name: 'notes_list', input: {} }],
      gate: answered.promise,
      when: makeBriefCheck(brief),
    },
    { text: 'Cut short.', gate: never.promise, when: makeBriefCheck(brief) },
  );

  await ctx.host.say('Find the locksmith.');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  const [task] = await ctx.host.readTasks();

  const taskID = task?.taskID ?? 'no task';

  await ctx.host.forgetTask(taskID);

  answered.resolve();

  await waitFor(async () => {
    ctx.host.advance();

    const written = await ctx.host.readTaskTranscript(taskID);

    expect(written.some((entry) => entry.kind === 'message')).toBe(true);
  });

  await ctx.host.restart();
  await ctx.host.runCleanup();

  const transcript = await ctx.host.readTaskTranscript(taskID);

  const forgets = ctx.host
    .readHistory()
    .filter((event) => event.subject.type === 'task-forget')
    .map((event) => event.kind);

  expect({ texts: transcript.filter((entry) => entry.text !== null), forgets }).toStrictEqual({
    texts: [],
    forgets: ['tasks.forgotten', 'tasks.forget-settled'],
  });
});

test("it erases what a job's queued run writes after the job is forgotten during that run", async () => {
  const brief = 'Check the pantry for flour.';
  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();

  const ctx = await setupTest({ slots: 1 });

  ctx.script(
    { text: 'There is half a bag.', gate: first.promise, when: makeBriefCheck(brief) },
    { text: 'Noted.', when: isConversationRequest },
    { text: 'Flour runs out on Friday.', gate: second.promise, when: makeBriefCheck(brief) },
  );

  const scheduled = await ctx.host.scheduleTask(
    { name: 'Pantry', brief },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  ctx.host.advance(3_600_000);

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  ctx.host.advance(86_400_000);

  await waitFor(async () => {
    ctx.host.advance();

    const jobs = await ctx.host.readJobs();

    expect(jobs[0]?.nextFireAtMs).toBe(Date.parse('2026-03-04T09:00:00+11:00'));
  });

  first.resolve();

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(2);
  });

  const [task] = await ctx.host.readTasks();

  const taskID = task?.taskID ?? 'no task';
  const jobID = scheduled.kind === 'scheduled' ? scheduled.jobID : 'no job';

  await ctx.host.forgetJob(jobID);

  second.resolve();

  await ctx.host.runWorkers();
  await ctx.host.runCleanup();

  const transcript = await ctx.host.readTaskTranscript(taskID);

  const forgets = ctx.host
    .readHistory()
    .filter((event) => event.subject.type === 'task-forget')
    .map((event) => event.kind);

  expect({ texts: transcript.filter((entry) => entry.text !== null), forgets }).toStrictEqual({
    texts: [],
    forgets: ['tasks.forgotten', 'tasks.forget-ready', 'tasks.forget-settled'],
  });
});

test("it sends nothing for a job's stopped run once the job's next run opens, and gives that run its own turn", async () => {
  const brief = 'Order coffee beans if the jar is empty.';
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'notes_write', input: { text: 'order coffee' } }],
      gate: gate.promise,
      when: makeBriefCheck(brief),
    },
    { text: 'Ordered.', when: makeBriefCheck(brief) },
    { text: 'The jar is full.', when: makeBriefCheck(brief) },
    { text: 'Noted.', when: isConversationRequest },
  );

  await ctx.host.scheduleTask(
    { name: 'Coffee', brief },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  ctx.host.advance(3_600_000);

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  const [task] = await ctx.host.readTasks();

  await ctx.host.stopTask(task?.taskID ?? 'no task');

  ctx.host.advance(86_400_000);

  await waitFor(async () => {
    ctx.host.advance();

    const jobs = await ctx.host.readJobs();

    expect(jobs[0]?.fires).toBe(2);
  });

  gate.resolve();

  await ctx.host.runWorkers();
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const notes = await ctx.host.readNotes();
  const reports = await ctx.readTaskReports();

  expect({ notes, reports, runs: ctx.requests.filter(makeBriefCheck(brief)).length }).toStrictEqual(
    {
      notes: [],
      reports: ['Report from the task "Coffee":\n\nThe jar is full.'],
      runs: 3,
    },
  );
});

test('it runs a slot once when nixie restarts between its fire and the end of its run', async () => {
  const brief = 'Check the frost forecast.';
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    { text: 'Cut short.', gate: gate.promise, when: makeBriefCheck(brief) },
    { text: 'No frost tonight.', when: makeBriefCheck(brief) },
    { text: 'Good.', when: isConversationRequest },
  );

  await ctx.host.scheduleTask(
    { name: 'Frost', brief },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  ctx.host.advance(3_600_000);

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  await ctx.host.restart();
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const [job] = await ctx.host.readJobs();

  const resumed = ctx.requests.findLast(makeBriefCheck(brief));

  expect({
    reports,
    fires: job?.fires,
    briefs: resumed?.messages.filter((message) => message.role === 'user' && message.text === brief)
      .length,
  }).toStrictEqual({
    reports: ['Report from the task "Frost":\n\nNo frost tonight.'],
    fires: 1,
    briefs: 1,
  });
});

test("it keeps a job's stopped run's reply out of the next run, which ends in silence", async () => {
  const brief = 'Order coffee beans if the jar is empty.';
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    { text: 'Ordered.', gate: gate.promise, when: makeBriefCheck(brief) },
    { when: makeBriefCheck(brief) },
  );

  await ctx.host.scheduleTask(
    { name: 'Coffee', brief },
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' } },
  );

  ctx.host.advance(3_600_000);

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  const [task] = await ctx.host.readTasks();

  await ctx.host.stopTask(task?.taskID ?? 'no task');

  ctx.host.advance(86_400_000);

  await waitFor(async () => {
    ctx.host.advance();

    const jobs = await ctx.host.readJobs();

    expect(jobs[0]?.fires).toBe(2);
  });

  gate.resolve();

  await ctx.host.runWorkers();
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();
  const listed = await ctx.host.readTasks();

  expect({ reports, listed: listed.map((item) => [item.state, item.report]) }).toStrictEqual({
    reports: [],
    listed: [['idle', null]],
  });
});

test('it lets a task ask the main thread and wakes it with the answer, holds messages past the hop limit, and tells the owner once', async () => {
  const brief = 'Plan the trip to the coast.';
  const asking = Promise.withResolvers<void>();
  const waiting = Promise.withResolvers<void>();

  const ctx = await setupTest({ hopLimit: 3 });

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Trip', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    {
      text: 'Asking. ',
      calls: [{ name: 'tasks_message', input: { to: 'conversation', text: 'Which day?' } }],
      gate: asking.promise,
      when: makeBriefCheck(brief),
    },
    { text: 'Asked. ', gate: waiting.promise, when: makeBriefCheck(brief) },
  );

  await ctx.host.say('Plan our trip.');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(brief))).toHaveLength(1);
  });

  const [trip] = await ctx.host.readTasks();

  ctx.script(
    {
      calls: [{ name: 'tasks_message', input: { to: trip?.taskID ?? 'no task', text: 'Friday.' } }],
      when: isConversationRequest,
    },
    { text: 'Answered.', when: isConversationRequest },
    {
      calls: [
        { name: 'tasks_message', input: { to: 'conversation', text: 'Book Friday?' } },
        { name: 'tasks_message', input: { to: 'conversation', text: 'Still there?' } },
      ],
      when: makeBriefCheck(brief),
    },
    { text: 'Booked for Friday.', when: makeBriefCheck(brief) },
    { text: 'The task hit the limit.', when: isConversationRequest },
    { text: 'Booked.', when: isConversationRequest },
  );

  asking.resolve();

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(isConversationRequest)).toHaveLength(4);
  });

  waiting.resolve();

  await waitFor(async () => {
    await ctx.host.runWorkers();

    const listed = await ctx.host.readTasks();

    expect(listed.map((task) => task.state)).toStrictEqual(['done']);
  });

  await ctx.host.runWorkers();

  const reports = await ctx.readTaskReports();

  const woken = ctx.requests.findLast(makeBriefCheck(brief));

  const sent = woken?.messages.flatMap((message): unknown[] =>
    message.role === 'result' && message.name === 'tasks_message' ? [JSON.parse(message.text)] : [],
  );

  expect(reports).toStrictEqual([
    'Message from the task "Trip":\n\nWhich day?',
    expect.stringMatching(/^Tasks and you passed 3 messages in a row without the owner writing\./u),
    'Report from the task "Trip":\n\nBooked for Friday.',
  ]);

  expect({
    answer: woken?.messages.some(
      (message) =>
        message.role === 'user' && message.text === '[Delivered by the main thread]\nFriday.',
    ),
    sent,
  }).toStrictEqual({
    answer: true,
    sent: [
      { kind: 'sent', messageID: expect.any(String), hop: 2, woke: true, hold: null },
      { kind: 'sent', messageID: expect.any(String), hop: 4, woke: false, hold: 'hop-limit' },
      { kind: 'sent', messageID: expect.any(String), hop: 4, woke: false, hold: 'hop-limit' },
    ],
  });
});

test('it refuses a start whose report would pass the hop limit, and starts it once the owner writes again', async () => {
  const brief = 'Sort the seed packets.';
  const againBrief = 'Sort the seed packets again.';
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest({ hopLimit: 2 });

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Seeds', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    {
      calls: [{ name: 'tasks_message', input: { to: 'conversation', text: 'Halfway.' } }],
      when: makeBriefCheck(brief),
    },
    { text: 'Sorted.', gate: gate.promise, when: makeBriefCheck(brief) },
    {
      calls: [{ name: 'tasks_start', input: { name: 'Again', brief: againBrief } }],
      when: isConversationRequest,
    },
    { text: 'I cannot start another yet.', when: isConversationRequest },
    { text: 'Noted.', when: isConversationRequest },
    {
      calls: [{ name: 'tasks_start', input: { name: 'Again', brief: againBrief } }],
      when: isConversationRequest,
    },
    { text: 'Started again.', when: isConversationRequest },
    { text: 'Sorted again.', when: makeBriefCheck(againBrief) },
    { text: 'All sorted.', when: isConversationRequest },
  );

  await ctx.host.say('Sort the seeds.');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(isConversationRequest)).toHaveLength(4);
  });

  gate.resolve();

  await waitFor(async () => {
    await ctx.host.runWorkers();

    expect(ctx.requests.filter(isConversationRequest)).toHaveLength(5);
  });

  await ctx.host.say('Start it again.');

  await waitFor(async () => {
    await ctx.host.runWorkers();

    const listed = await ctx.host.readTasks();

    expect(listed.map((task) => task.state)).toStrictEqual(['done', 'done']);
  });

  const starts = ctx.requests
    .findLast(isConversationRequest)
    ?.messages.flatMap((message): unknown[] =>
      message.role === 'result' && message.name === 'tasks_start' ? [JSON.parse(message.text)] : [],
    );

  expect(starts).toStrictEqual([
    { kind: 'started', taskID: expect.any(String), tools: expect.any(Array), isRepeat: false },
    { kind: 'hop-limit', hopLimit: 2 },
    { kind: 'started', taskID: expect.any(String), tools: expect.any(Array), isRepeat: false },
  ]);
});

test("it keeps a message to a job's resting task for the job's next run", async () => {
  const brief = 'Water the garden beds.';

  const ctx = await setupTest();

  const scheduled = await ctx.host.scheduleTask(
    { name: 'Garden', brief },
    { at: '2026-03-02T09:00:00+11:00' },
  );

  const [job] = await ctx.host.readJobs();

  ctx.script(
    {
      calls: [
        { name: 'tasks_message', input: { to: job?.taskID ?? 'no job', text: 'Skip the roses.' } },
      ],
      when: isConversationRequest,
    },
    { text: 'I told the garden task.', when: isConversationRequest },
    { text: 'Watered all but the roses.', when: makeBriefCheck(brief) },
    { text: 'The garden is watered.', when: isConversationRequest },
  );

  await ctx.host.say('Tell the garden task to skip the roses.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers(60 * 60_000);
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const sent = ctx.requests
    .filter(isConversationRequest)
    .flatMap((request) => request.messages)
    .find((message) => message.role === 'result' && message.name === 'tasks_message');

  const run = ctx.requests.find(makeBriefCheck(brief));

  const reports = await ctx.readTaskReports();

  expect(scheduled).toMatchObject({ kind: 'scheduled' });

  const sentResult: unknown = sent?.role === 'result' ? JSON.parse(sent.text) : null;

  expect({
    sent: sentResult,
    inputs: run?.messages.flatMap((message) => (message.role === 'user' ? [message.text] : [])),
    reports,
  }).toStrictEqual({
    sent: { kind: 'sent', messageID: expect.any(String), hop: 1, woke: false, hold: 'next-run' },
    inputs: [brief, '[Delivered by the main thread]\nSkip the roses.'],
    reports: ['Report from the task "Garden":\n\nWatered all but the roses.'],
  });
});

test("it erases a task's message from the receiving task's transcript when the sender is forgotten", async () => {
  const keeperBrief = 'Keep the house keys safe.';
  const scoutBrief = 'Find where the spare key is.';
  const keeping = Promise.withResolvers<void>();
  const holding = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Keeper', brief: keeperBrief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { text: 'Keeping. ', gate: keeping.promise, when: makeBriefCheck(keeperBrief) },
  );

  await ctx.host.say('Keep the keys.');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(keeperBrief))).toHaveLength(1);
  });

  const [keeper] = await ctx.host.readTasks();

  const keeperID = keeper?.taskID ?? 'no task';

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Scout', brief: scoutBrief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    {
      calls: [
        { name: 'tasks_message', input: { to: keeperID, text: 'The key is under the mat.' } },
      ],
      when: makeBriefCheck(scoutBrief),
    },
    { text: 'Told the keeper.', when: makeBriefCheck(scoutBrief) },
    { text: 'The scout is done.', when: isConversationRequest },
    { text: 'Noted. ', gate: holding.promise, when: makeBriefCheck(keeperBrief) },
  );

  await ctx.host.say('Send a scout.');

  await waitFor(async () => {
    ctx.host.advance();

    const listed = await ctx.host.readTasks();

    expect(listed.map((task) => task.state)).toStrictEqual(['running', 'done']);
  });

  keeping.resolve();

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(keeperBrief))).toHaveLength(2);
  });

  const listed = await ctx.host.readTasks();

  await ctx.host.forgetTask(listed[1]?.taskID ?? 'no task');

  const transcript = await ctx.host.readTaskTranscript(keeperID);

  const woken = ctx.requests.findLast(makeBriefCheck(keeperBrief));

  holding.resolve();

  expect({
    delivered: woken?.messages.some(
      (message) => message.role === 'user' && message.text.endsWith('The key is under the mat.'),
    ),
    kept: transcript.filter((entry) => entry.text?.includes('under the mat') === true),
  }).toStrictEqual({ delivered: true, kept: [] });
});

test('it ends the receiving task once its turn ends when the sender of the message it read last is forgotten', async () => {
  const keeperBrief = 'Keep the garden gate shut.';
  const scoutBrief = 'Find the gate latch.';
  const keeping = Promise.withResolvers<void>();
  const holding = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Keeper', brief: keeperBrief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { text: 'Keeping. ', gate: keeping.promise, when: makeBriefCheck(keeperBrief) },
  );

  await ctx.host.say('Keep the gate.');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(keeperBrief))).toHaveLength(1);
  });

  const [keeper] = await ctx.host.readTasks();

  const keeperID = keeper?.taskID ?? 'no task';

  ctx.script(
    {
      calls: [
        {
          name: 'tasks_message',
          input: { to: keeperID, text: 'Check the side gate too.', wake: true },
        },
        { name: 'tasks_start', input: { name: 'Scout', brief: scoutBrief } },
      ],
      when: isConversationRequest,
    },
    { text: 'Asked and started.', when: isConversationRequest },
    {
      calls: [
        {
          name: 'tasks_message',
          input: { to: keeperID, text: 'The latch is rusty.', wake: true },
        },
      ],
      when: makeBriefCheck(scoutBrief),
    },
    { text: 'Told the keeper.', when: makeBriefCheck(scoutBrief) },
    { text: 'The scout is done.', when: isConversationRequest },
    { text: 'Noted. ', gate: holding.promise, when: makeBriefCheck(keeperBrief) },
  );

  await ctx.host.say('Ask the keeper about the side gate, and send a scout.');

  await waitFor(async () => {
    ctx.host.advance();

    const listed = await ctx.host.readTasks();

    expect(listed.map((task) => task.state)).toStrictEqual(['running', 'done']);
  });

  keeping.resolve();

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(keeperBrief))).toHaveLength(2);
  });

  const listed = await ctx.host.readTasks();

  await ctx.host.forgetTask(listed[1]?.taskID ?? 'no task');

  holding.resolve();

  await waitFor(async () => {
    ctx.host.advance();

    const tasksLeft = await ctx.host.readTasks();

    expect(tasksLeft.map((task) => task.state)).toStrictEqual(['done']);
  });
});

test('it ends the receiving task when the sender of the message it read last is forgotten and the tasks rows are rebuilt', async () => {
  const keeperBrief = 'Keep the shed door shut.';
  const scoutBrief = 'Find the shed key.';
  const keeping = Promise.withResolvers<void>();
  const holding = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      calls: [{ name: 'tasks_start', input: { name: 'Keeper', brief: keeperBrief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { text: 'Keeping. ', gate: keeping.promise, when: makeBriefCheck(keeperBrief) },
  );

  await ctx.host.say('Keep the gate.');

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(keeperBrief))).toHaveLength(1);
  });

  const [keeper] = await ctx.host.readTasks();

  const keeperID = keeper?.taskID ?? 'no task';

  ctx.script(
    {
      calls: [
        {
          name: 'tasks_message',
          input: { to: keeperID, text: 'Check the side gate too.', wake: true },
        },
        { name: 'tasks_start', input: { name: 'Scout', brief: scoutBrief } },
      ],
      when: isConversationRequest,
    },
    { text: 'Asked and started.', when: isConversationRequest },
    {
      calls: [
        {
          name: 'tasks_message',
          input: { to: keeperID, text: 'The latch is rusty.', wake: true },
        },
      ],
      when: makeBriefCheck(scoutBrief),
    },
    { text: 'Told the keeper.', when: makeBriefCheck(scoutBrief) },
    { text: 'The scout is done.', when: isConversationRequest },
    { text: 'Noted. ', gate: holding.promise, when: makeBriefCheck(keeperBrief) },
  );

  await ctx.host.say('Ask the keeper about the side gate, and send a scout.');

  await waitFor(async () => {
    ctx.host.advance();

    const listed = await ctx.host.readTasks();

    expect(listed.map((task) => task.state)).toStrictEqual(['running', 'done']);
  });

  keeping.resolve();

  await waitFor(() => {
    ctx.host.advance();

    expect(ctx.requests.filter(makeBriefCheck(keeperBrief))).toHaveLength(2);
  });

  const listed = await ctx.host.readTasks();

  await ctx.host.forgetTask(listed[1]?.taskID ?? 'no task');
  await ctx.host.restartWithRebuild();

  // The forget clears the keeper's transcript, so its next request opens with the renewal, which
  // holds the brief among the thread's recent messages.
  const isKeeperRenewal = (request: ModelRequest): boolean =>
    request.messages.some(
      (message) =>
        message.role === 'user' &&
        message.text.startsWith('nixie cleared your transcript') &&
        message.text.includes(keeperBrief),
    );

  holding.resolve();
  ctx.script({ text: 'Noted. ', when: isKeeperRenewal });

  await waitFor(async () => {
    ctx.host.advance();

    const tasksLeft = await ctx.host.readTasks();

    expect(tasksLeft.map((task) => task.state)).toStrictEqual(['done']);
  });

  const renewal = ctx.requests.find(isKeeperRenewal)?.messages[0];
  const renewalText = renewal?.role === 'user' ? renewal.text : '';

  expect({
    forgotten: renewalText.includes('(This message was forgotten.)'),
    scoutWords: renewalText.includes('The latch is rusty.'),
  }).toStrictEqual({ forgotten: true, scoutWords: false });
});

test("it withdraws a stopped task's waiting calls, and keeps the conversation's", async () => {
  const brief = 'Write down the tide times.';

  const ctx = await setupTest({
    notesWriteRule: () => ({ kind: 'hold', reason: 'the owner reads every note first' }),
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
    {
      calls: [{ name: 'notes_write', input: { text: 'high tide 6am' } }],
      when: makeBriefCheck(brief),
    },
    { text: 'The note waits for you.', when: makeBriefCheck(brief) },
    { text: 'Done.', when: isConversationRequest },
  );

  await ctx.host.say('Note the rope, and the tides.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const [task] = await ctx.host.readTasks();

  await ctx.host.stopTask(task?.taskID ?? '');

  expect(ctx.host.readHolds().map((hold) => [hold.input, hold.context])).toStrictEqual([
    [{ text: 'buy rope' }, {}],
  ]);
});

test("it withdraws a forgotten task's waiting calls, and keeps the conversation's", async () => {
  const brief = 'Write down the tide times.';

  const ctx = await setupTest({
    notesWriteRule: () => ({ kind: 'hold', reason: 'the owner reads every note first' }),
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
    {
      calls: [{ name: 'notes_write', input: { text: 'high tide 6am' } }],
      when: makeBriefCheck(brief),
    },
    { text: 'The note waits for you.', when: makeBriefCheck(brief) },
    { text: 'Done.', when: isConversationRequest },
  );

  await ctx.host.say('Note the rope, and the tides.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const [task] = await ctx.host.readTasks();

  await ctx.host.forgetTask(task?.taskID ?? '');

  expect(ctx.host.readHolds().map((hold) => [hold.input, hold.context])).toStrictEqual([
    [{ text: 'buy rope' }, {}],
  ]);
});

test("it wakes the idle conversation with the owner's local time once the wait has passed", async () => {
  const ctx = await setupTest({ wakeAfterMs: 900_000 });

  ctx.script(
    { text: 'Hello.', when: isConversationRequest },
    { text: 'Still here.', when: isConversationRequest },
  );

  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers(899_000);

  const early = ctx.requests.length;

  await ctx.host.runWorkers(21_000);
  await ctx.host.runWorkers();

  expect({ early, woke: ctx.requests[1]?.messages.at(-1) }).toStrictEqual({
    early: 1,
    woke: { role: 'user', text: "It's 08:15." },
  });
});

test('it counts the wait again from the end of a later turn', async () => {
  const ctx = await setupTest({ wakeAfterMs: 900_000 });

  ctx.script(
    { text: 'Hello.', when: isConversationRequest },
    { text: 'Yes, tea.', when: isConversationRequest },
    { text: 'Still here.', when: isConversationRequest },
  );

  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers(600_000);
  await ctx.host.say('Tea later?');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers(320_000);

  const afterFirstWait = ctx.requests.length;

  await ctx.host.runWorkers(600_000);
  await ctx.host.runWorkers();

  expect({ afterFirstWait, woke: ctx.requests[2]?.messages.at(-1) }).toStrictEqual({
    afterFirstWait: 2,
    woke: { role: 'user', text: "It's 08:25." },
  });
});

test('it adds nothing to the conversation for a woken turn the model ends silently', async () => {
  const ctx = await setupTest({ wakeAfterMs: 900_000 });

  ctx.script(
    { text: 'Hello.', when: isConversationRequest },
    { calls: [{ name: 'turn_end_silently', input: {} }], when: isConversationRequest },
    { calls: [{ name: 'turn_end_silently', input: {} }], when: isConversationRequest },
  );

  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers(920_000);
  await ctx.host.runWorkers();
  await ctx.host.runWorkers(920_000);
  await ctx.host.runWorkers();

  const messages = await ctx.host.readMessages();

  expect({
    sent: messages.map((message) => (message.state === 'present' ? message.text : null)),
    requests: ctx.requests.length,
    second: ctx.requests[2]?.messages.map((message) => message.role),
  }).toStrictEqual({
    sent: ['Hi.', 'Hello.'],
    requests: 3,
    second: ['user', 'assistant', 'user'],
  });
});

test('it never wakes the conversation with the idle clock left off', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.', when: isConversationRequest });

  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers(5 * 60 * 60_000);
  await ctx.host.runWorkers();

  expect(ctx.requests).toHaveLength(1);
  expect(ctx.requests[0]?.tools.map((tool) => tool.name)).not.toContain('turn_end_silently');
});

test('it tells the owner once when the model fails a woken turn, and wakes again only after the owner writes', async () => {
  const ctx = await setupTest({ wakeAfterMs: 900_000, settings: { retryDelayMs: 1 } });

  ctx.script({ text: 'Hello.', when: isConversationRequest });

  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers(920_000);

  await waitFor(async () => {
    ctx.host.advance();

    const messages = await ctx.host.readMessages();

    expect(messages).toHaveLength(3);
  });

  const failedAfter = ctx.requests.length;

  await ctx.host.runWorkers(920_000);
  await ctx.host.runWorkers(920_000);

  const quiet = ctx.requests.length;

  ctx.script(
    { text: 'Back again.', when: isConversationRequest },
    { text: 'Morning.', when: isConversationRequest },
  );

  await ctx.host.say('Still there?');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers(920_000);
  await ctx.host.runWorkers();

  const messages = await ctx.host.readMessages();

  expect({
    quiet: quiet - failedAfter,
    woke: ctx.requests.at(-1)?.messages.at(-1),
    sent: messages.map((message) => (message.state === 'present' ? message.text : null)),
  }).toStrictEqual({
    quiet: 0,
    woke: { role: 'user', text: expect.stringMatching(/^It's \d\d:\d\d\.$/u) },
    sent: [
      'Hi.',
      'Hello.',
      expect.stringContaining('could not answer'),
      'Still there?',
      'Back again.',
      'Morning.',
    ],
  });
});
