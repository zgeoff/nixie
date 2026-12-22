import { expect, onTestFinished, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedCall, ScriptedReply } from '@heynixie/agent/test-utils';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { RuleBody } from '@heynixie/rules';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';

interface RunLimits {
  readonly turns?: number;
  readonly dollars?: number;
}

async function setupTest(replies: readonly ScriptedReply[]) {
  const fake = createFakeCodeRuntime(runFakeLines);

  const testHost = await startAssistantTestHost(replies, {
    codeRunner: { runtime: fake.runtime, image: 'code-test' },
  });

  let nixie = testHost.nixie;
  const readYou = () => nixie.you;

  const readOpenQuestions = async () => {
    const questions = await readYou().act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

    return questions.value;
  };

  const readTask = async (name: string) => {
    const listed = await readYou().act('tasks.list', { include: 'all' });

    invariant(listed.kind === 'done', `the task list ended ${listed.kind}`);

    return listed.value.tasks.find((task) => task.name === name);
  };

  // The test's one task is named Compare kettles, and its system prompt carries the name.
  const taskName = 'Compare kettles';
  const isTaskRequest = (request: ModelRequest) => request.system.includes(taskName);

  // A store read runs on the thread the host's own work waits for, so a test waits on these in
  // memory before it polls the store.
  const readTaskRequests = () =>
    testHost.scripted.requests.filter((request) => isTaskRequest(request));

  return {
    startTask: async (name: string, brief: string) => {
      const started = await readYou().act('tasks.start', { name, brief });

      invariant(started.kind === 'done', `the start ended ${started.kind}`);

      return started.value;
    },
    startLimited: (limits: RunLimits) =>
      readYou().act('tasks.start', {
        name: 'Compare kettles',
        brief: 'Compare three kettles and report the quietest.',
        limits,
      }),
    setMaxTurns: async (turns: number) => {
      const set = await readYou().act('tasks.set-limits', { max: { turns } });

      invariant(set.kind === 'done', `the limits change ended ${set.kind}`);
    },
    chooseTaskModel: async (
      model: string,
      prices: Readonly<Record<string, number>> | null = null,
    ) => {
      const profile = await readYou().act('models.set-profile', {
        profileID: 'tasked',
        model,
        effort: 'low',
        contextWindow: 100_000,
        prices,
      });

      invariant(profile.kind === 'done', `the profile write ended ${profile.kind}`);

      const roles = await readYou().act('models.set-roles', { task: 'tasked' });

      invariant(roles.kind === 'done', `the role choice ended ${roles.kind}`);
    },
    post: (text: string) => readYou().act('conversation.post', { text }),
    scheduleInOneHour: async () => {
      const scheduled = await readYou().act('tasks.schedule', {
        name: 'Compare kettles',
        brief: 'Compare three kettles and report the quietest.',
        at: new Date(Date.now() + 3_600_000).toISOString(),
      });

      invariant(scheduled.kind === 'done', `the schedule ended ${scheduled.kind}`);
    },
    setReminderInHalfAnHour: async (text: string) => {
      const set = await readYou().act('reminders.set', { text, dueAtMs: Date.now() + 1_800_000 });

      invariant(set.kind === 'done', `the reminder ended ${set.kind}`);
    },
    readJobFires: async () => {
      const listed = await readYou().act('tasks.jobs', { include: 'all' });

      invariant(listed.kind === 'done', `the jobs read ended ${listed.kind}`);

      return listed.value.jobs.map((job) => job.fires);
    },
    readConversationTexts: async () => {
      const read = await readYou().act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value.map((message) => (message.state === 'present' ? message.text : null));
    },
    advanceClock: (durationMs: number) => {
      testHost.advanceClock(durationMs);
    },
    approveOpenQuestion: async () => {
      const questions = await readYou().act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

      const [question] = questions.value;

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      const answered = await readYou().act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });

      invariant(answered.kind === 'done', `the approval ended ${answered.kind}`);
    },

    readTask,

    // Stops the host, then lists each job event's kind and the actor that wrote it, from the log.
    stopAndReadJobEvents: async () => {
      await nixie.stop();

      const opened = await openSqliteStore(join(testHost.folder, 'nixie.db'), {
        onCommitHookError: () => {},
      });

      invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

      onTestFinished(async () => {
        await opened.store.close();
      });

      const rootKey = readFileSync(join(testHost.folder, 'root.key'));

      const log = openEventLog({
        keyRing: openLocalKeyRing(rootKey),
        ids: systemIDs,
        projections: [],
        inMemory: [],
      });

      const events = await opened.store.withReadTransaction((tx) => log.read(tx, { limit: 1000 }));

      const actors = Object.entries({ ...nixie.actors });

      const roles = new Map(actors.map(([role, actor]) => [actor.id, role]));

      return events
        .filter((event) => event.subject.type === 'tasks.job')
        .map((event) => [event.kind, roles.get(event.actorID) ?? event.actorID]);
    },
    advanceClockToMidnight: () => {
      const dayMs = 86_400_000;

      testHost.advanceClock(Math.ceil(testHost.clock.now() / dayMs) * dayMs - testHost.clock.now());
    },
    advanceClockTo: (atMs: number) => {
      testHost.advanceClock(atMs - testHost.clock.now());
    },
    scheduleQuietJob: async (idleMinutes: number) => {
      const scheduled = await readYou().act('tasks.schedule', {
        name: 'Compare kettles',
        brief: 'Compare three kettles and report the quietest.',
        schedule: {
          repeat: { frequency: 'daily', at: ['09:00'] },
          hours: { from: '09:00', until: '17:00' },
          idleMinutes,
        },
      });

      invariant(scheduled.kind === 'done', `the schedule ended ${JSON.stringify(scheduled)}`);
      invariant(scheduled.value.nextFireAtMs !== null, 'the job has a next run');

      return scheduled.value.nextFireAtMs;
    },
    postAndReadAtMs: async (text: string) => {
      await readYou().act('conversation.post', { text });

      const read = await readYou().act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      const posted = read.value.findLast(
        (message) =>
          message.state === 'present' &&
          message.text === text &&
          message.author.kind === 'actor' &&
          message.author.actorID === nixie.actors.owner.id,
      );

      invariant(posted !== undefined, 'your post is in the conversation');

      return posted.atMs;
    },
    readOpenQuestionCount: async () => {
      const questions = await readOpenQuestions();

      return questions.length;
    },
    answerOpenQuestion: async (choice: 'approve' | 'reject') => {
      const [question] = await readOpenQuestions();

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      const answered = await readYou().act('kernel.answer', {
        questionID: question.id,
        choice,
        seenDescriptionVersion: question.description.version,
      });

      invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);
    },
    stopTask: async (name: string) => {
      const task = await readTask(name);

      invariant(task !== undefined, `no task is named ${name}`);

      const stopped = await readYou().act('tasks.stop', { taskID: task.taskID });

      invariant(stopped.kind === 'done', `the stop ended ${stopped.kind}`);
    },

    // Starts Compare kettles, whose call to the conversation waits for you under an ask rule.
    holdTask: async () => {
      testHost.scripted.push(
        {
          calls: [{ name: 'tasks_message', input: { to: 'conversation', text: 'Which budget?' } }],
          when: isTaskRequest,
        },
        { text: 'Asked about the budget.', when: isTaskRequest },
        { text: 'The owner settled it.', when: isTaskRequest },
        { text: 'Noted.', when: (request) => !isTaskRequest(request) },
      );

      await readYou().act('tasks.start', { name: 'Compare kettles', brief: 'Compare kettles.' });

      await waitFor(() => {
        expect(readTaskRequests()).toHaveLength(2);
      });

      await waitFor(async () => {
        const questions = await readOpenQuestions();

        expect([readTaskRequests().length, questions.length]).toStrictEqual([2, 1]);
      });
    },
    restart: async (atMs: number = testHost.clock.now()) => {
      await nixie.stop();

      testHost.advanceClock(atMs - testHost.clock.now());

      const started = await startNixieHost(
        {
          dataPath: join(testHost.folder, 'nixie.db'),
          rootKeyPath: join(testHost.folder, 'root.key'),
          zone: 'UTC',
        },
        {
          clock: testHost.clock,
          ids: systemIDs,
          onCommitHookError: (error: unknown) => {
            throw error;
          },
          model: testHost.model,
        },
      );

      invariant(started.kind === 'started', `the restart was refused: ${JSON.stringify(started)}`);
      onTestFinished(() => started.nixie.stop());

      nixie = started.nixie;
    },
    scheduleHourly: async () => {
      const scheduled = await readYou().act('tasks.schedule', {
        name: 'Compare kettles',
        brief: 'Compare three kettles and save a skill on the quietest.',
        tools: ['skills_write'],
        schedule: { repeat: { frequency: 'hourly' } },
      });

      invariant(scheduled.kind === 'done', `the schedule ended ${JSON.stringify(scheduled)}`);
      invariant(scheduled.value.nextFireAtMs !== null, 'the job has a next run');

      return { ...scheduled.value, nextFireAtMs: scheduled.value.nextFireAtMs };
    },
    readJob: async () => {
      const jobs = await readYou().act('tasks.jobs', { include: 'all' });

      invariant(jobs.kind === 'done', `the jobs read ended ${jobs.kind}`);

      const [job] = jobs.value.jobs;

      invariant(job !== undefined, 'one job is scheduled');

      return { fires: job.fires, skips: job.skips, nextFireAtMs: job.nextFireAtMs };
    },

    // What each of the conversation's calls returned to the model, across its requests.
    readConversationResults: () =>
      testHost.scripted.requests
        .filter((request) => !isTaskRequest(request))
        .flatMap((request) => request.messages)
        .flatMap((message) => (message.role === 'result' ? [message.text] : [])),

    // What the conversation's model read from the user's side, across its requests.
    readHeardTexts: () =>
      testHost.scripted.requests
        .filter((request) => !isTaskRequest(request))
        .flatMap((request) => request.messages)
        .flatMap((message) => (message.role === 'user' ? [message.text] : [])),
    scheduleTaskInOneHour: async (name: string) => {
      const at = new Date(Date.now() + 3_600_000).toISOString();

      const scheduled = await readYou().act('tasks.schedule', {
        name,
        brief: 'Note what the run finds.',
        tools: ['notebook_write'],
        at,
      });

      invariant(scheduled.kind === 'done', `the schedule ended ${scheduled.kind}`);

      return scheduled.value;
    },
    readResult: (requests: readonly ModelRequest[], index: number) =>
      requests[index]?.messages.find((message) => message.role === 'result'),
    writeRule: (body: RuleBody) => readYou().act('rules.change', { kind: 'write', body }),
    pushReplies: testHost.scripted.push,
    readConversationMessages: async () => {
      const read = await readYou().act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value;
    },
    openFile: (fileID: string) => readYou().actByName('files.open', { file: fileID }),
    readTaskRequests,
    isTaskRequest,
    pin: async (text: string) => {
      const remembered = await readYou().act('memory.remember', {
        text,
        subject: 'owner',
        isPinned: true,
      });

      invariant(remembered.kind === 'done', `the remember ended ${remembered.kind}`);
    },

    // The context messages of a model request, by the system-message type the loop gives them.
    readContextTexts: (request: ModelRequest | undefined) =>
      (request?.messages ?? []).flatMap((message) =>
        message.role === 'user' && message.text.includes('type="context"') ? [message.text] : [],
      ),
    readConversationRequests: () =>
      testHost.scripted.requests.filter((request) => !isTaskRequest(request)),

    // The model of the profile each request went to, beside whether the task sent it.
    readModelsBySender: () =>
      testHost.scripted.requests.map((request, index) => [
        isTaskRequest(request) ? 'task' : 'conversation',
        testHost.usedModels[index],
      ]),
  };
}

test("it sends a task's requests to the task role's profile, and the conversation's to its own", async () => {
  const ctx = await setupTest([
    {
      text: 'The kettles are compared.',

      // Holds the task open, because its end would start another turn of the conversation.
      gate: Promise.withResolvers<void>().promise,
      when: (request) => request.system.includes('Compare kettles'),
    },
    { text: 'Hello.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.chooseTaskModel('orchard-small');
  await ctx.startTask('Compare kettles', 'Compare three kettles and report the quietest.');
  await ctx.post('Hello?');

  await waitFor(() => {
    expect(ctx.readModelsBySender()).toHaveLength(2);
  });

  expect(
    ctx.readModelsBySender().toSorted((left, right) => (String(left) < String(right) ? -1 : 1)),
  ).toStrictEqual([
    ['conversation', 'orchard-large'],
    ['task', 'orchard-small'],
  ]);
});

test('it pauses a task at its dollar limit when only a failed request reached it', async () => {
  const ctx = await setupTest([
    {
      usage: { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 100_000 },
      fail: {
        error: 'server_error',
        detail: 'down',
        source: { provider: 'orchard', api: 'orchard-api', model: 'orchard-small' },
      },
      when: (request) => request.system.includes('Compare kettles'),
    },
    { text: 'The task paused.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.chooseTaskModel('orchard-small', {
    input: 1,
    cache_write: 1,
    cache_write_1h: 1,
    cached_input: 1,
    output: 10,
  });

  const started = await ctx.startLimited({ dollars: 1 });

  await waitFor(async () => {
    const task = await ctx.readTask('Compare kettles');

    expect([started.kind, task?.state]).toStrictEqual(['done', 'limited']);
  });
});

test('it says that a task paused at its turn limit and that its message is too large when one request meets both', async () => {
  const refusal: ScriptedReply = {
    fail: { error: 'overflow', detail: 'prompt is too long' },
    when: (request) => request.system.includes('Compare kettles'),
  };

  const ctx = await setupTest([
    refusal,
    refusal,
    { text: 'The task paused.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.chooseTaskModel('orchard-small');
  await ctx.startLimited({ turns: 2 });

  await waitFor(() => {
    expect(ctx.readHeardTexts()).toHaveLength(1);
  });

  expect({ sent: ctx.readTaskRequests().length, heard: ctx.readHeardTexts() }).toStrictEqual({
    sent: 2,
    heard: [
      expect.stringContaining(
        'The task "Compare kettles" paused: the run used 2 turns of its limit of 2. It keeps its work, and goes on only when the owner raises its limits. A limit at the maximum for all tasks needs that maximum raised first.\n\nThe newest message or tool result is larger than the model\'s context window, which is 100000 tokens. Choose a model with a larger window, or forget the oversized record.',
      ),
    ],
  });
});

test("it sends a task's requests to the conversation's profile while you have chosen no task model, as v1 did", async () => {
  const ctx = await setupTest([
    {
      text: 'The kettles are compared.',

      // Holds the task open, because its end would start a turn of the conversation.
      gate: Promise.withResolvers<void>().promise,
      when: (request) => request.system.includes('Compare kettles'),
    },
  ]);

  await ctx.startTask('Compare kettles', 'Compare three kettles and report the quietest.');

  await waitFor(() => {
    expect(ctx.readModelsBySender()).toHaveLength(1);
  });

  expect(ctx.readModelsBySender()).toStrictEqual([['task', 'orchard-large']]);
});

test("it runs a scheduled job no sooner than the host's clock reaches its time", async () => {
  const ctx = await setupTest([
    {
      text: 'The kettles are compared.',
      when: (request) => request.system.includes('Compare kettles'),
    },
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.scheduleInOneHour();
  await ctx.setReminderInHalfAnHour('Water the ferns');

  ctx.advanceClock(1_800_000);

  await waitFor(async () => {
    const texts = await ctx.readConversationTexts();

    expect(texts).toSatisfyAny((text: string | null) => text?.includes('Water the ferns') === true);
  });

  const earlyFires = await ctx.readJobFires();

  ctx.advanceClock(1_800_000);

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(1);
  });

  expect(earlyFires).toStrictEqual([0]);
});

test("it gives a task the regular tools and a way back to its starter, and the conversation the tasks tools but a task's own", async () => {
  const ctx = await setupTest([
    {
      text: 'The kettles are compared.',

      // Holds the task open, because its end would start another turn of the conversation.
      gate: Promise.withResolvers<void>().promise,
      when: (request) => request.system.includes('Compare kettles'),
    },
    { text: 'Hello.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  const started = await ctx.startTask(
    'Compare kettles',
    'Compare three kettles and report the quietest.',
  );

  await ctx.post('Hello?');

  await waitFor(() => {
    expect([...ctx.readTaskRequests(), ...ctx.readConversationRequests()]).toHaveLength(2);
  });

  expect({
    granted: started.tools.toSorted(),
    task: ctx
      .readTaskRequests()[0]
      ?.tools.map((tool) => tool.name)
      .toSorted(),
    conversation: ctx
      .readConversationRequests()[0]
      ?.tools.map((tool) => tool.name)
      .toSorted(),
  }).toStrictEqual({
    granted: [
      'code_run',
      'file_send',
      'kernel_activity',
      'memory_edit',
      'memory_pin',
      'memory_recall',
      'memory_remember',
      'memory_restore',
      'memory_retire',
      'notebook_edit',
      'notebook_find',
      'notebook_forget',
      'notebook_link',
      'notebook_list',
      'notebook_read',
      'notebook_retire',
      'notebook_versions',
      'notebook_write',
      'reminders_cancel',
      'reminders_list',
      'reminders_reschedule',
      'reminders_set',
      'skills_edit',
      'skills_read',
      'skills_retire',
      'skills_write',
      'time_now',
    ],
    task: [
      'code_run',
      'file_send',
      'kernel_activity',
      'memory_edit',
      'memory_pin',
      'memory_recall',
      'memory_remember',
      'memory_restore',
      'memory_retire',
      'notebook_edit',
      'notebook_find',
      'notebook_forget',
      'notebook_link',
      'notebook_list',
      'notebook_read',
      'notebook_retire',
      'notebook_versions',
      'notebook_write',
      'proposal_withdraw',
      'reminders_cancel',
      'reminders_list',
      'reminders_reschedule',
      'reminders_set',
      'skills_edit',
      'skills_read',
      'skills_retire',
      'skills_write',
      'tasks_message',
      'time_now',
    ],
    conversation: [
      'code_run',
      'file_send',
      'kernel_activity',
      'memory_edit',
      'memory_pin',
      'memory_recall',
      'memory_remember',
      'memory_restore',
      'memory_retire',
      'notebook_edit',
      'notebook_find',
      'notebook_forget',
      'notebook_link',
      'notebook_list',
      'notebook_read',
      'notebook_retire',
      'notebook_versions',
      'notebook_write',
      'proposal_list_pending',
      'proposal_withdraw',
      'reminders_cancel',
      'reminders_list',
      'reminders_reschedule',
      'reminders_set',
      'rule_list',
      'rule_propose_mandate',
      'skills_edit',
      'skills_read',
      'skills_retire',
      'skills_write',
      'tasks_jobs',
      'tasks_list',
      'tasks_message',
      'tasks_schedule',
      'tasks_start',
      'tasks_stop',
      'tasks_unschedule',
      'time_now',
    ],
  });
});

test("it passes a task's message for the conversation on without asking, under the starter rule allow-tasks, as v1 did", async () => {
  const ctx = await setupTest([
    {
      calls: [
        {
          name: 'tasks_message',
          input: { to: 'conversation', text: 'Which budget, the small one?' },
        },
      ],
      when: (request) => request.system.includes('Compare kettles'),
    },
    {
      text: 'Asked about the budget.',
      when: (request) => request.system.includes('Compare kettles'),
    },
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.startTask('Compare kettles', 'Compare three kettles and report the quietest.');

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(2);
  });

  const result = ctx.readTaskRequests()[1]?.messages.find((message) => message.role === 'result');

  expect(result).toStrictEqual({
    role: 'result',
    callID: 'call-1',
    name: 'tasks_message',
    isError: false,
    text: expect.stringMatching(
      /^\{"kind":"sent","messageID":"[0-9a-f-]+","hop":2,"woke":true,"hold":null\}$/u,
    ),
  });
});

test('it lets a task find an earlier action by a word of its result alone, through kernel_activity', async () => {
  const ctx = await setupTest([
    {
      calls: [{ name: 'kernel_activity', input: { query: 'STARTED', newestFirst: true } }],
      when: (request) => request.system.includes('Compare kettles'),
    },
    {
      text: 'Found the start.',
      when: (request) => request.system.includes('Compare kettles'),
    },
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.startTask('Compare kettles', 'Compare three kettles and report the quietest.');

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(2);
  });

  const result = ctx.readTaskRequests()[1]?.messages.find((message) => message.role === 'result');

  expect(result).toStrictEqual({
    role: 'result',
    callID: 'call-1',
    name: 'kernel_activity',
    isError: false,
    text: expect.stringMatching(
      /^\{"records":\[\{"id":"[^"]+","shortID":"[^"]+","operation":"tasks\.start",[^\n]*"isStoppedEarly":false\}\n/u,
    ),
  });
});

test('it starts a task with any turn limit while you have set no maximum, as v1 did', async () => {
  const ctx = await setupTest([{ text: 'The kettles are compared.' }]);
  const started = await ctx.startLimited({ turns: 100_000 });

  expect(started).toMatchObject({ kind: 'done', value: { kind: 'started' } });
});

test('it refuses a task whose turn limit is over the maximum you set', async () => {
  const ctx = await setupTest([]);

  await ctx.setMaxTurns(5);

  const started = await ctx.startLimited({ turns: 10 });

  expect(started).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'over-limit', limit: 'turns', max: 5 },
  });
});

test('it refuses a task its call to a tool it was not given', async () => {
  const ctx = await setupTest([
    {
      calls: [{ name: 'tasks_start', input: { name: 'Nested', brief: 'Start another task.' } }],
      when: (request) => request.system.includes('Compare kettles'),
    },
    {
      text: 'I could not start one.',
      when: (request) => request.system.includes('Compare kettles'),
    },
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.startTask('Compare kettles', 'Compare three kettles and report the quietest.');

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(2);
  });

  const result = ctx.readTaskRequests()[1]?.messages.find((message) => message.role === 'result');

  expect(result).toMatchObject({ name: 'tasks_start', isError: true });
});

test('it runs a task the model starts under your ask rule, once you approve, with only the tools it names, and reports to you', async () => {
  const ctx = await setupTest([
    {
      calls: [
        {
          name: 'tasks_start',
          input: {
            name: 'Compare kettles',
            brief: 'Compare three kettles and report the quietest.',
            tools: ['time_now'],
          },
        },
      ],
      when: (request) => !request.system.includes('Compare kettles'),
    },
    {
      text: 'I asked to start it.',
      when: (request) => !request.system.includes('Compare kettles'),
    },
    {
      text: 'The quietest kettle is the green one.',
      when: (request) => request.system.includes('Compare kettles'),
    },
    { text: 'Started.', when: (request) => !request.system.includes('Compare kettles') },
    {
      text: 'The green kettle is quietest.',
      when: (request) => !request.system.includes('Compare kettles'),
    },
    { text: 'Nothing more.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.writeRule({ name: 'ask before a task', ruling: 'ask', effects: ['tasks.start'] });
  await ctx.post('Which kettle is quietest?');

  await waitFor(() => {
    expect(ctx.readConversationRequests()).toHaveLength(2);
  });

  await ctx.approveOpenQuestion();

  await waitFor(() => {
    expect(ctx.readHeardTexts()).toSatisfyAny((text: string) =>
      text.includes('The quietest kettle is the green one.'),
    );
  });

  expect(
    ctx
      .readTaskRequests()[0]
      ?.tools.map((tool) => tool.name)
      .toSorted(),
  ).toStrictEqual(['proposal_withdraw', 'tasks_message', 'time_now']);
});

test('it asks a task for a readable time only in the fields that carry a time', async () => {
  const ctx = await setupTest([
    {
      text: 'The kettles are compared.',
      when: (request) => request.system.includes('Compare kettles'),
    },
  ]);

  await ctx.startTask('Compare kettles', 'Compare three kettles and report the quietest.');

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(1);
  });

  const tools = ctx.readTaskRequests()[0]?.tools ?? [];

  expect(
    tools
      .filter((tool) => JSON.stringify(tool.inputSchema).includes('Write it as an ISO 8601'))
      .map((tool) => tool.name)
      .toSorted(),
  ).toStrictEqual([
    'kernel_activity',
    'memory_edit',
    'memory_remember',
    'notebook_find',
    'notebook_list',
    'reminders_reschedule',
    'reminders_set',
  ]);
});

test("it judges a task run's call by your rule for task runs, and the conversation's same call by the starter rules", async () => {
  const ctx = await setupTest([
    {
      calls: [{ name: 'notebook_write', input: { title: 'Kettle notes', body: 'Quiet ones.' } }],
      stop: 'calls',
      when: (request) => request.system.includes('Compare kettles'),
    },
    {
      text: 'Tried to note the kettles.',

      // Holds the task open, because its end would start another turn of the conversation.
      gate: Promise.withResolvers<void>().promise,
      when: (request) => request.system.includes('Compare kettles'),
    },
    {
      calls: [{ name: 'notebook_write', input: { title: 'Garden notes', body: 'Sow in rows.' } }],
      stop: 'calls',
      when: (request) => !request.system.includes('Compare kettles'),
    },
    { text: 'Noted the garden.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.writeRule({
    name: 'no task notes',
    ruling: 'deny',
    effects: ['notebook.write'],
    cause: ['tasks.run'],
  });

  await ctx.startTask('Compare kettles', 'Compare three kettles and report the quietest.');
  await ctx.post('Note the garden.');

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(2);
    expect(ctx.readConversationRequests()).toHaveLength(2);
  });

  expect({
    task: ctx.readResult(ctx.readTaskRequests(), 1),
    conversation: ctx.readResult(ctx.readConversationRequests(), 1),
  }).toMatchObject({
    task: {
      name: 'notebook_write',
      isError: true,
      text: "The owner's rules refuse this call: the rule no task notes refuses notebook.write",
    },
    conversation: {
      name: 'notebook_write',
      isError: false,
      text: expect.stringContaining('"kind":"written"'),
    },
  });
});

test("it judges each job's run by your rule for that one job, so the same call runs for another job", async () => {
  const ctx = await setupTest([
    {
      calls: [{ name: 'notebook_write', input: { title: 'Fern notes', body: 'Mist daily.' } }],
      stop: 'calls',
      when: (request) => request.system.includes('Water ferns'),
    },
    { text: 'Tried to note the ferns.', when: (request) => request.system.includes('Water ferns') },
    {
      calls: [{ name: 'notebook_write', input: { title: 'Rose notes', body: 'Prune in March.' } }],
      stop: 'calls',
      when: (request) => request.system.includes('Water roses'),
    },
    { text: 'Noted the roses.', when: (request) => request.system.includes('Water roses') },
  ]);

  const ferns = await ctx.scheduleTaskInOneHour('Water ferns');

  await ctx.scheduleTaskInOneHour('Water roses');

  await ctx.writeRule({
    name: 'no fern notes',
    ruling: 'deny',
    effects: ['notebook.write'],
    subjects: [{ type: 'tasks.job', id: ferns.jobID }],
  });

  ctx.advanceClock(3_600_000);

  const readJobRequests = (name: string) =>
    ctx.readConversationRequests().filter((request) => request.system.includes(name));

  await waitFor(() => {
    expect(readJobRequests('Water ferns')).toHaveLength(2);
    expect(readJobRequests('Water roses')).toHaveLength(2);
  });

  expect({
    ferns: ctx.readResult(readJobRequests('Water ferns'), 1),
    roses: ctx.readResult(readJobRequests('Water roses'), 1),
  }).toMatchObject({
    ferns: {
      isError: true,
      text: "The owner's rules refuse this call: the rule no fern notes refuses notebook.write",
    },
    roses: { isError: false, text: expect.stringContaining('"kind":"written"') },
  });
});

test("it posts to the conversation a file that a task's model wrote, once the task's model sends it", async () => {
  const sendCalls: ScriptedCall[] = [];
  const sendGate = Promise.withResolvers<void>();

  const ctx = await setupTest([
    {
      calls: [
        { name: 'code_run', input: { language: 'bash', program: 'write out/kettles.txt quiet' } },
      ],
      stop: 'calls',
      when: (request) => request.system.includes('Compare kettles'),
    },
    {
      calls: sendCalls,
      stop: 'calls',
      gate: sendGate.promise,
      when: (request) => request.system.includes('Compare kettles'),
    },
    {
      text: 'Sent the kettles.',

      // Holds the task open, because its end would post its report beside the file.
      gate: Promise.withResolvers<void>().promise,
      when: (request) => request.system.includes('Compare kettles'),
    },
  ]);

  await ctx.startTask('Compare kettles', 'Compare three kettles and report the quietest.');

  const ranText = await waitFor(() => {
    const result = ctx.readTaskRequests()[1]?.messages.at(-1);

    invariant(result?.role === 'result', 'the task saw its run');

    return result.text;
  });

  const fileID = /"file":"(?<file>\w+)"/u.exec(ranText)?.groups?.['file'];

  invariant(fileID !== undefined, `the run named its file: ${ranText}`);

  const before = await ctx.readConversationMessages();

  sendCalls.push({
    name: 'file_send',
    input: { file: fileID, caption: 'The quietest kettle' },
  });

  sendGate.resolve();

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(3);
  });

  const after = await waitFor(async () => {
    const read = await ctx.readConversationMessages();

    expect(read).toHaveLength(1);

    return read;
  });

  expect({ before, after }).toStrictEqual({
    before: [],
    after: [
      {
        messageID: expect.any(String),
        atMs: expect.any(Number),
        author: { kind: 'sender', sender: 'code' },
        state: 'present',
        text: 'The quietest kettle',
        files: [expect.any(String)],
      },
    ],
  });
});

test("it starts no turn on a file the conversation's model sends, and shows you the file", async () => {
  const sendCalls: ScriptedCall[] = [];
  const sendGate = Promise.withResolvers<void>();

  const ctx = await setupTest([
    {
      calls: [
        { name: 'code_run', input: { language: 'bash', program: 'write out/beds.txt three' } },
      ],
      stop: 'calls',
    },
    { calls: sendCalls, stop: 'calls', gate: sendGate.promise },
    { text: 'Sent the beds.' },
    { text: 'Glad it helps.' },
  ]);

  await ctx.post('Count the beds.');

  const ranText = await waitFor(() => {
    const result = ctx.readConversationRequests()[1]?.messages.at(-1);

    invariant(result?.role === 'result', 'the conversation saw its run');

    return result.text;
  });

  const fileID = /"file":"(?<file>\w+)"/u.exec(ranText)?.groups?.['file'];

  invariant(fileID !== undefined, `the run named its file: ${ranText}`);

  sendCalls.push({ name: 'file_send', input: { file: fileID, caption: 'The bed count' } });
  sendGate.resolve();

  await waitFor(() => {
    expect(ctx.readConversationRequests()).toHaveLength(3);
  });

  await waitFor(async () => {
    const read = await ctx.readConversationMessages();

    expect(read.at(-1)).toMatchObject({ text: 'Sent the beds.' });
  });

  await ctx.post('Thanks.');

  await waitFor(() => {
    expect(ctx.readConversationRequests()).toHaveLength(4);
  });

  const texts = await waitFor(async () => {
    const read = await ctx.readConversationMessages();

    expect(read).toHaveLength(5);

    return read;
  });

  const [, sent] = texts;

  invariant(sent?.state === 'present', 'the sent message is present');

  const [sentFile] = sent.files ?? [];

  const opened = await ctx.openFile(sentFile ?? '');

  expect({
    requests: ctx.readConversationRequests().length,
    lastHeard: ctx.readConversationRequests()[3]?.messages.at(-1),
    shown: texts.map((message) =>
      message.state === 'present' ? [message.text, message.files?.length ?? 0] : null,
    ),
    opened,
  }).toMatchObject({
    requests: 4,
    lastHeard: { role: 'user', text: expect.stringMatching(/^<owner-message [^>]+>\nThanks\.\n/u) },
    shown: [
      ['Count the beds.', 0],
      ['The bed count', 1],
      ['Sent the beds.', 0],
      ['Thanks.', 0],
      ['Glad it helps.', 0],
    ],
    opened: { kind: 'done', value: { name: 'beds.txt' } },
  });
});

test("it brings your pinned memory into a task's turn, as the conversation gets it", async () => {
  const ctx = await setupTest([
    { text: 'Compared.', when: (request) => request.system.includes('Compare kettles') },
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.pin('Allergic to hazelnuts');
  await ctx.startTask('Compare kettles', 'Compare three kettles and report the quietest.');

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(1);
  });

  expect(ctx.readContextTexts(ctx.readTaskRequests()[0])).toStrictEqual([
    expect.stringContaining('Allergic to hazelnuts'),
  ]);
});

test("it keeps memory out of a task's turn under your rule for task runs, while the conversation still gets it", async () => {
  const ctx = await setupTest([
    { text: 'Compared.', when: (request) => request.system.includes('Compare kettles') },
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.pin('Allergic to hazelnuts');

  await ctx.writeRule({
    name: 'no task memory',
    ruling: 'deny',
    effects: ['memory.context'],
    cause: ['tasks.run'],
  });

  await ctx.startTask('Compare kettles', 'Compare three kettles and report the quietest.');
  await ctx.post('Good morning!');

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(1);
    expect(ctx.readConversationRequests().length).toBeGreaterThanOrEqual(1);
  });

  expect({
    task: ctx.readContextTexts(ctx.readTaskRequests()[0]),
    conversation: ctx.readContextTexts(ctx.readConversationRequests()[0]),
  }).toStrictEqual({
    task: [
      expect.stringContaining('Part of your context failed to load: memory context ended denied'),
    ],
    conversation: [expect.stringContaining('Allergic to hazelnuts')],
  });
});

test.each([
  { choice: 'approve', heard: 'was approved, and it ran.', isAsked: true },
  { choice: 'reject', heard: 'was rejected by the owner, so it did not run.', isAsked: false },
] as const)(
  'it keeps a task whose call waits for you, and tells only that task, once, after you $choice it',
  async (row) => {
    const ctx = await setupTest([]);

    await ctx.writeRule({ name: 'ask before a message', ruling: 'ask', effects: ['tasks.send'] });
    await ctx.holdTask();
    await ctx.answerOpenQuestion(row.choice);

    await waitFor(() => {
      expect(ctx.readTaskRequests()).toHaveLength(3);
    });

    await waitFor(async () => {
      const ended = await ctx.readTask('Compare kettles');

      expect(ended?.state).toBe('done');
    });

    const notice = `Your call to tasks.send that waited for the owner ${row.heard}`;
    const task = ctx.readTaskRequests().map((request) => JSON.stringify(request.messages));
    const conversation = JSON.stringify(ctx.readConversationRequests());

    const openQuestions = await ctx.readOpenQuestionCount();

    expect({
      noticesPerRequest: task.map((messages) => messages.split(notice).length - 1),
      isInConversation: conversation.includes('Your call to tasks.send'),
      isAsked: ctx.readHeardTexts().some((text) => text.includes('Which budget?')),
      openQuestions,
    }).toStrictEqual({
      noticesPerRequest: [0, 0, 1],
      isInConversation: false,
      isAsked: row.isAsked,
      openQuestions: 0,
    });
  },
);

test('it keeps a task whose call waits for you across a restart, and tells it once after you approve', async () => {
  const ctx = await setupTest([]);

  await ctx.writeRule({ name: 'ask before a message', ruling: 'ask', effects: ['tasks.send'] });
  await ctx.holdTask();
  await ctx.restart();

  const held = await ctx.readTask('Compare kettles');

  const waiting = [held?.state, await ctx.readOpenQuestionCount()];

  await ctx.answerOpenQuestion('approve');

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(3);
  });

  await waitFor(async () => {
    const ended = await ctx.readTask('Compare kettles');

    expect(ended?.state).toBe('done');
  });

  const notice = 'Your call to tasks.send that waited for the owner was approved, and it ran.';
  const task = ctx.readTaskRequests().map((request) => JSON.stringify(request.messages));

  expect({
    waiting,
    noticesPerRequest: task.map((messages) => messages.split(notice).length - 1),
  }).toStrictEqual({ waiting: ['running', 1], noticesPerRequest: [0, 0, 1] });
});

test('it asks you nothing more in a task run for the call you declined in it, and tells the task so', async () => {
  const ctx = await setupTest([]);

  const call = { name: 'tasks_message', input: { to: 'conversation', text: 'Which budget?' } };

  ctx.pushReplies(
    { calls: [call], when: ctx.isTaskRequest },
    { text: 'I asked.', when: ctx.isTaskRequest },
    { calls: [call], when: ctx.isTaskRequest },
    { text: 'I carry on without it.', when: ctx.isTaskRequest },
    { text: 'Noted.', when: (request) => !ctx.isTaskRequest(request) },
  );

  await ctx.writeRule({ name: 'ask before a message', ruling: 'ask', effects: ['tasks.send'] });
  await ctx.startTask('Compare kettles', 'Compare three kettles.');

  await waitFor(async () => {
    const openQuestions = await ctx.readOpenQuestionCount();

    expect([ctx.readTaskRequests().length, openQuestions]).toStrictEqual([2, 1]);
  });

  await ctx.answerOpenQuestion('reject');

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(4);
  });

  const openQuestions = await ctx.readOpenQuestionCount();

  expect({ result: ctx.readTaskRequests()[3]?.messages.at(-1), openQuestions }).toStrictEqual({
    result: expect.objectContaining({
      role: 'result',
      isError: true,
      text: expect.stringMatching(
        /^denied: the user declined this same action earlier in this run \(`qst_\w+`\), so it asks nothing more\. Do not propose it again\.$/u,
      ),
    }),
    openQuestions: 0,
  });
});

test('it withdraws the question of a task you stop while its call waits for you', async () => {
  const ctx = await setupTest([]);

  await ctx.writeRule({ name: 'ask before a message', ruling: 'ask', effects: ['tasks.send'] });
  await ctx.holdTask();
  await ctx.stopTask('Compare kettles');

  const task = await ctx.readTask('Compare kettles');
  const openQuestions = await ctx.readOpenQuestionCount();

  const requests = ctx.readTaskRequests().length;

  expect([task?.state, openQuestions, requests]).toStrictEqual(['stopped', 0, 2]);
});

test('it tells a task once that its waiting call expired, and ends its run, when you never answer', async () => {
  const ctx = await setupTest([]);

  await ctx.writeRule({ name: 'ask before a message', ruling: 'ask', effects: ['tasks.send'] });
  await ctx.holdTask();

  ctx.advanceClock(73 * 60 * 60_000);

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(3);
  });

  await waitFor(async () => {
    const ended = await ctx.readTask('Compare kettles');

    expect(ended?.state).toBe('done');
  });

  const notice = 'Your call to tasks.send expired before the owner decided, so it did not run.';
  const task = ctx.readTaskRequests().map((request) => JSON.stringify(request.messages));

  const openQuestions = await ctx.readOpenQuestionCount();

  expect({
    noticesPerRequest: task.map((messages) => messages.split(notice).length - 1),
    isAsked: ctx.readHeardTexts().some((text) => text.includes('Which budget?')),
    openQuestions,
  }).toStrictEqual({ noticesPerRequest: [0, 0, 1], isAsked: false, openQuestions: 0 });
});

test("it keeps a job's run whose call waits for you, and skips the slots that come due until you answer", async () => {
  const ctx = await setupTest([
    {
      calls: [
        {
          name: 'skills_write',
          input: { name: 'kettles', files: [{ path: 'SKILL.md', text: 'Quiet ones.' }] },
        },
      ],
      stop: 'calls',
      when: (request) => request.system.includes('Compare kettles'),
    },
    { text: 'Asked to save it.', when: (request) => request.system.includes('Compare kettles') },
    { text: 'It is saved.', when: (request) => request.system.includes('Compare kettles') },
  ]);

  await ctx.writeRule({ name: 'ask skills', ruling: 'ask', effects: ['skills.write'] });

  const scheduled = await ctx.scheduleHourly();

  const firstAtMs = scheduled.nextFireAtMs;

  ctx.advanceClock(firstAtMs - Date.now() + 1000);

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(2);
  });

  await waitFor(async () => {
    const openQuestions = await ctx.readOpenQuestionCount();

    expect([ctx.readTaskRequests().length, openQuestions]).toStrictEqual([2, 1]);
  });

  ctx.advanceClock(60 * 60_000);

  const heldJob = await waitFor(async () => {
    const job = await ctx.readJob();

    expect(job.nextFireAtMs).toBe(firstAtMs + 2 * 60 * 60_000);

    return job;
  });

  const whileHeld = { job: heldJob, requests: ctx.readTaskRequests().length };

  await ctx.answerOpenQuestion('approve');

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(3);
  });

  const notice = 'Your call to skills.write that waited for the owner was approved, and it ran.';
  const task = ctx.readTaskRequests().map((request) => JSON.stringify(request.messages));

  expect({
    whileHeld,
    after: await ctx.readJob(),
    noticesPerRequest: task.map((messages) => messages.split(notice).length - 1),
  }).toStrictEqual({
    whileHeld: { job: { fires: 1, skips: 1, nextFireAtMs: firstAtMs + 7_200_000 }, requests: 2 },
    after: { fires: 1, skips: 1, nextFireAtMs: firstAtMs + 7_200_000 },
    noticesPerRequest: [0, 0, 1],
  });
});

test('it runs a quiet-time job only once your conversation has been quiet for its idle minutes', async () => {
  const ctx = await setupTest([
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
    {
      text: 'The kettles are compared.',
      when: (request) => request.system.includes('Compare kettles'),
    },
  ]);

  ctx.advanceClockToMidnight();

  const slotAtMs = await ctx.scheduleQuietJob(30);

  ctx.advanceClockTo(slotAtMs - 5 * 60_000);

  const postedAtMs = await ctx.postAndReadAtMs('Kettles later, please.');

  ctx.advanceClockTo(slotAtMs + 60_000);

  const waitingJob = await waitFor(async () => {
    const job = await ctx.readJob();

    expect(job.nextFireAtMs).toBe(postedAtMs + 30 * 60_000);

    return job;
  });

  const whileTalking = { job: waitingJob, requests: ctx.readTaskRequests().length };

  ctx.advanceClockTo(postedAtMs + 30 * 60_000 + 1000);

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(1);
  });

  expect({ whileTalking, after: await ctx.readJob() }).toStrictEqual({
    whileTalking: {
      job: { fires: 0, skips: 0, nextFireAtMs: postedAtMs + 30 * 60_000 },
      requests: 0,
    },
    after: { fires: 1, skips: 0, nextFireAtMs: slotAtMs + 86_400_000 },
  });

  const events = await ctx.stopAndReadJobEvents();

  expect(events).toStrictEqual([
    ['tasks.scheduled', 'owner'],
    ['tasks.waited', 'system/timers'],
    ['tasks.fired', 'system/timers'],
  ]);
});

test('it runs a quiet-time job at its slot when nobody has spoken', async () => {
  const ctx = await setupTest([
    {
      text: 'The kettles are compared.',
      when: (request) => request.system.includes('Compare kettles'),
    },
  ]);

  ctx.advanceClockToMidnight();

  const slotAtMs = await ctx.scheduleQuietJob(30);

  ctx.advanceClockTo(slotAtMs + 1000);

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(1);
  });

  const job = await ctx.readJob();

  expect(job).toStrictEqual({ fires: 1, skips: 0, nextFireAtMs: slotAtMs + 86_400_000 });

  const events = await ctx.stopAndReadJobEvents();

  expect(events).toStrictEqual([
    ['tasks.scheduled', 'owner'],
    ['tasks.fired', 'system/timers'],
  ]);
});

test('it keeps a quiet-time job waiting across a restart while your conversation is not yet quiet', async () => {
  const ctx = await setupTest([
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
    {
      text: 'The kettles are compared.',
      when: (request) => request.system.includes('Compare kettles'),
    },
  ]);

  ctx.advanceClockToMidnight();

  const slotAtMs = await ctx.scheduleQuietJob(30);

  ctx.advanceClockTo(slotAtMs - 5 * 60_000);

  const postedAtMs = await ctx.postAndReadAtMs('Kettles later, please.');

  await ctx.restart(slotAtMs + 60_000);

  const waitingJob = await waitFor(async () => {
    const job = await ctx.readJob();

    expect(job.nextFireAtMs).toBe(postedAtMs + 30 * 60_000);

    return job;
  });

  const afterRestart = { job: waitingJob, requests: ctx.readTaskRequests().length };

  ctx.advanceClockTo(postedAtMs + 30 * 60_000 + 1000);

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(1);
  });

  expect({ afterRestart, after: await ctx.readJob() }).toStrictEqual({
    afterRestart: {
      job: { fires: 0, skips: 0, nextFireAtMs: postedAtMs + 30 * 60_000 },
      requests: 0,
    },
    after: { fires: 1, skips: 0, nextFireAtMs: slotAtMs + 86_400_000 },
  });

  const events = await ctx.stopAndReadJobEvents();

  expect(events).toStrictEqual([
    ['tasks.scheduled', 'owner'],
    ['tasks.waited', 'system/timers'],
    ['tasks.fired', 'system/timers'],
  ]);
});

test("it skips a quiet-time job's slot when its hours end before your conversation goes quiet, and runs it the next day", async () => {
  const ctx = await setupTest([
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
    {
      text: 'The kettles are compared.',
      when: (request) => request.system.includes('Compare kettles'),
    },
  ]);

  ctx.advanceClockToMidnight();

  const slotAtMs = await ctx.scheduleQuietJob(600);

  ctx.advanceClockTo(slotAtMs - 5 * 60_000);

  await ctx.postAndReadAtMs('Kettles later, please.');

  ctx.advanceClockTo(slotAtMs + 60_000);

  await waitFor(async () => {
    const job = await ctx.readJob();

    expect(job.nextFireAtMs).toBe(slotAtMs + 8 * 60 * 60_000 + 1);
  });

  ctx.advanceClockTo(slotAtMs + 8 * 60 * 60_000 + 60_000);

  const skippedJob = await waitFor(async () => {
    const job = await ctx.readJob();

    expect(job.skips).toBe(1);

    return job;
  });

  const skipped = { job: skippedJob, requests: ctx.readTaskRequests().length };

  ctx.advanceClockTo(slotAtMs + 86_400_000 + 1000);

  await waitFor(() => {
    expect(ctx.readTaskRequests()).toHaveLength(1);
  });

  expect({ skipped, after: await ctx.readJob() }).toStrictEqual({
    skipped: { job: { fires: 0, skips: 1, nextFireAtMs: slotAtMs + 86_400_000 }, requests: 0 },
    after: { fires: 1, skips: 1, nextFireAtMs: slotAtMs + 2 * 86_400_000 },
  });

  const events = await ctx.stopAndReadJobEvents();

  expect(events).toStrictEqual([
    ['tasks.scheduled', 'owner'],
    ['tasks.waited', 'system/timers'],
    ['tasks.skipped', 'system/timers'],
    ['tasks.fired', 'system/timers'],
  ]);
});

test.each([
  ['start', 'tasks.start', 'tasks_start', {}],
  [
    'schedule',
    'tasks.schedule',
    'tasks_schedule',
    { schedule: { repeat: { frequency: 'daily' } } },
  ],
] as const)(
  'it refuses to %s a task with a tool nobody has before it asks you',
  async (_title, effect, name, timing) => {
    const ctx = await setupTest([
      {
        calls: [
          {
            name,
            input: {
              name: 'Prune the figs',
              brief: 'Prune the figs.',
              tools: ['fig_prune'],
              ...timing,
            },
          },
        ],
        stop: 'calls',
      },
      { text: 'I tried.' },
    ]);

    await ctx.writeRule({ name: 'ask first', ruling: 'ask', effects: [effect] });
    await ctx.post('Prune the figs.');

    const result = await waitFor(() => {
      const last = ctx.readConversationResults().at(-1);

      invariant(last !== undefined, 'the call has a result');

      return last;
    });

    const openQuestions = await ctx.readOpenQuestionCount();

    expect({ result, openQuestions }).toStrictEqual({
      result: expect.stringContaining('the tool fig_prune is unknown'),
      openQuestions: 0,
    });
  },
);

test("it reports a failed task with the provider's own error fenced as outside text, and never says to write again", async () => {
  const ctx = await setupTest([
    {
      fail: { error: 'invalid_request', detail: 'the kettle model refused it' },
      when: (request) => request.system.includes('Compare kettles'),
    },
    { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
  ]);

  await ctx.startTask('Compare kettles', 'Compare three kettles.');

  const heard = await waitFor(() => {
    const [report] = ctx.readHeardTexts();

    invariant(report !== undefined, 'the conversation hears the report');

    return report;
  });

  const task = await ctx.readTask('Compare kettles');

  expect({ heard, report: task?.report }).toStrictEqual({
    heard: expect.stringMatching(
      /The task "Compare kettles" failed and did no more work\.\n\nnixie could not answer: the model provider refused the request \(invalid_request\)\. The last error:\n<tool-result source="untrusted" fence="(?<fence>[\da-f]{12})">\nthe kettle model refused it\n<\/tool-result fence="\k<fence>">/u,
    ),
    report: expect.stringMatching(
      /^(?![\s\S]*again)[\s\S]*The last error:[\s\S]*the kettle model refused it/iu,
    ),
  });
});
