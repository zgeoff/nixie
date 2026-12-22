import { expect, test } from 'bun:test';
import type { DeliveryItem, ReplyItem, RequestEnded, Thread, TurnEnded } from '@heynixie/agent';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { createDeferred } from '@heynixie/kernel';
import type {
  LateNotice,
  PolicyInput,
  Ruling,
  SubjectRef,
  UntypedCapability,
} from '@heynixie/kernel';
import {
  buildSubjectsService,
  capabilityAllExcept,
  createTestIDs,
  startTestHost,
} from '@heynixie/kernel/test-utils';
import { buildTimerBench } from '@heynixie/timers/test-utils';
import type { TimerLine } from '@heynixie/timers/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createPolledTasks } from './create-polled-tasks.ts';
import { buildBenchFeature } from './test-utils/build-bench-feature.ts';
import type { CarriedJob, MakeCapability, TranscriptEraser } from './types.ts';

interface StartInput {
  readonly name: string;
  readonly brief: string;
  readonly limits?: { readonly turns?: number; readonly dollars?: number };
}

async function setupTest() {
  const owner = { id: 'owner', label: 'Owner' };
  const zone = { current: 'Australia/Sydney' };

  const prices: { isPriced: boolean; changedAtMs: number } = {
    isPriced: true,
    changedAtMs: Number.NEGATIVE_INFINITY,
  };

  const allowedJobs = new Set<string>();

  const priceCheck: { at: () => void } = { at: () => {} };
  const carried: { job: CarriedJob | null } = { job: null };
  const asking: { isOn: boolean; expiresAtMs?: number } = { isOn: false };
  const ownerSpoke: { atMs: number | null } = { atMs: null };
  const offeredReaches: string[][] = [];
  const policyInputs: PolicyInput[] = [];

  // A stand-in rule: a bench note goes through only under a job the test allowed, and asks the
  // owner while the test has turned asking on.
  const policy = (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
    policyInputs.push(input);

    if (asking.isOn && input.operation === 'bench.note') {
      return Promise.resolve({
        kind: 'ask',
        reason: { text: 'the owner decides', credits: [] },
        ...(asking.expiresAtMs === undefined ? {} : { expiresAtMs: asking.expiresAtMs }),
      });
    }

    const jobIDs = input.cause.filter((ref) => ref.type === 'tasks.job').map((ref) => ref.id);
    const isAllowed = input.operation !== 'bench.note' || jobIDs.some((id) => allowedJobs.has(id));

    return Promise.resolve({
      kind: isAllowed ? 'allow' : 'deny',
      reason: { text: isAllowed ? 'allowed' : 'no rule allows this job', credits: [] },
    });
  };

  // One source for every boot, so each restart draws a boot ID of its own, as each process does.
  const ids = createTestIDs();

  const createParts = () => {
    const bench = buildBenchFeature();
    const timing = buildTimerBench(() => live.testHost);
    const makeCapability = createDeferred<MakeCapability>();
    const runtime = createDeferred<TranscriptEraser>();

    runtime.resolve({ eraseTranscript: bench.eraseTranscript });

    const delegating = createPolledTasks({
      makeCapability,
      runtime,
      ids,
      deliver: (wired, item) => bench.receive(wired, bench.reply, item),
      taskTools: [
        { name: 'bench_note', operation: 'bench.note' },
        { name: 'bench_post', operation: 'bench.post' },
      ],
      grantableTools: [
        { name: 'bench_note', operation: 'bench.note' },
        { name: 'bench_post', operation: 'bench.post' },
        { name: 'bench_code', operation: 'bench.code' },
      ],
      readZone: () => zone.current,
      readCarriedJob: () => carried.job,
      readLastOwnerMessageAtMs: () => Promise.resolve(ownerSpoke.atMs),
      renderOutsideText: (text) => `<outside>${text}</outside>`,
      priceAnswer: (_wired, usage, source, startedAtMs) => {
        const isCovered =
          prices.isPriced && source.model !== 'unpriced-model' && startedAtMs > prices.changedAtMs;

        const price = isCovered ? usage.outputTokens / 1000 : null;

        return Promise.resolve(price);
      },
      hasPrices: () => {
        priceCheck.at();

        return Promise.resolve(prices.isPriced);
      },
      system: (task) =>
        `${task.name}: ${task.restsBetweenRuns ? 'rests between runs' : 'runs once'}`,
    });

    return { bench, makeCapability, delegating, timing };
  };

  const firstParts = createParts();

  const firstHost = await startTestHost({
    features: [firstParts.delegating.feature, firstParts.bench.feature],
    services: [firstParts.timing.service, buildSubjectsService('agent', ['thread'])],
    policy,
    startMs: Date.parse('2026-03-02T08:00:00+11:00'),
  });

  const wire = (testHost: typeof firstHost, parts: typeof firstParts) => {
    const names = new Set([
      ...Object.keys(parts.delegating.feature.operations),
      ...Object.keys(parts.bench.feature.operations),
      'kernel.withdraw',
    ]);

    const isTaskOperation = (
      name: string,
    ): name is
      | keyof typeof parts.delegating.feature.operations
      | keyof typeof parts.bench.feature.operations
      | 'kernel.withdraw' => names.has(name);

    parts.makeCapability.resolve((reach, cause): UntypedCapability => {
      offeredReaches.push([...reach]);

      return testHost.host.capability(
        owner,
        reach.filter((name) => isTaskOperation(name)),
        { cause },
      );
    });

    return {
      ...parts,
      testHost,
      ownerCapability: capabilityAllExcept(
        testHost.host,
        {
          features: [parts.delegating.feature, parts.bench.feature],
          services: [parts.timing.service],
        },
        owner,
        ['tasks.send'],
      ),
    };
  };

  let live = wire(firstHost, firstParts);

  const limitsSet = await live.ownerCapability.act('tasks.set-limits', {
    default: { turns: 40, dollars: null },
    max: { turns: 100, dollars: 5 },
  });

  invariant(limitsSet.kind === 'done', 'the owner set the task limits');

  const listThreads = () =>
    live.testHost.write(live.bench.feature, (tx) => live.delegating.pool.list(tx.wired));

  const readThread = async (taskID: string): Promise<Thread> => {
    const threads = await listThreads();

    const thread = threads.find((listed) => listed.threadID === `tasks/${taskID}`);

    invariant(thread !== undefined, 'the task is listed');

    return thread;
  };

  return {
    restart: async () => {
      const parts = createParts();

      const next = await live.testHost.restart(
        [parts.delegating.feature, parts.bench.feature],
        [parts.timing.service, buildSubjectsService('agent', ['thread'])],
      );

      live = wire(next, parts);
    },

    // A job with a dollar limit checks for prices inside the write that runs it.
    crashAtPriceCheck: async () => {
      const reached = Promise.withResolvers<ReturnType<typeof live.testHost.crash>>();
      const parts = createParts();

      priceCheck.at = () => {
        priceCheck.at = () => {};

        reached.resolve(
          live.testHost.crash(
            [parts.delegating.feature, parts.bench.feature],
            [parts.timing.service, buildSubjectsService('agent', ['thread'])],
          ),
        );
      };

      const next = await reached.promise;

      live = wire(next, parts);
    },
    readRunState: async () => {
      const jobs = await live.ownerCapability.act('tasks.jobs', { include: 'all' });

      invariant(jobs.kind === 'done', 'the owner lists jobs');

      const threads = await listThreads();
      const timers = await live.timing.readTimers();

      return {
        jobs: jobs.value.jobs.map((job) => ({
          name: job.name,
          state: job.state,
          fires: job.fires,
        })),
        runs: threads.length,
        timers: timers.map((timer) => ({ state: timer.state, attempts: timer.attempts })),
      };
    },
    start: async (input: StartInput, cause: readonly SubjectRef[] = []) => {
      const capability = live.testHost.host.capability(owner, ['tasks.start'], { cause });

      const result = await capability.act('tasks.start', input);

      invariant(result.kind === 'done', 'the task started');

      return result.value.taskID;
    },
    listThreads,
    actInCause: (cause: readonly SubjectRef[], name: string, input: Record<string, unknown>) =>
      live.testHost.host
        .capability(owner, ['bench.note', 'tasks.questions', 'kernel.withdraw'], { cause })
        .actByName(name, input),

    // Runs a call, with how many reads the store ran for it.
    countReads: async <T>(run: () => Promise<T>) => {
      const statements = live.testHost.store.recordStatements();

      const result = await run();

      const reads = statements.filter((statement) => statement.sql.startsWith('select'));

      return { result, reads: reads.length };
    },
    damageEvent: async (kind: `tasks.${string}`, subjectID: string) => {
      const row = await live.testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', kind)
          .where('subject_id', '=', subjectID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedPayload(live.testHost.store, row.event_id);
    },
    writeReminder: (key: string, text: string) =>
      live.testHost.write(live.bench.feature, (tx) =>
        live.bench.receive(tx.wired, live.bench.reply, {
          key,
          text,
          source: { type: 'bench.erase', id: 'reminders' },
        }),
      ),
    deliverToTask: (taskID: string, item: DeliveryItem) =>
      live.testHost.write(live.bench.feature, (tx) =>
        live.delegating.threadInbox('reminders').deliver(tx.wired, `tasks/${taskID}`, item),
      ),
    forgetReminder: (key: string) =>
      live.testHost.write(live.bench.feature, (tx) =>
        tx.forget({ type: 'bench.message', id: key }),
      ),
    readEventLog: (subjectIDs: readonly string[]) =>
      live.testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select(['subject_id as subjectID', 'kind', 'erased'])
          .where('subject_id', 'in', [...subjectIDs])
          .orderBy('seq')
          .execute(),
      ),
    countEvents: () =>
      live.testHost.store.withReadTransaction(async (tx) => {
        const row = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select((builder) => builder.fn.countAll<number>().as('count'))
          .executeTakeFirstOrThrow();

        return row.count;
      }),
    readThread,
    reply: (thread: Thread, item: ReplyItem) =>
      live.testHost.write(live.bench.feature, (tx) => thread.deliver(tx.wired, item)),
    endTurn: (thread: Thread, end: TurnEnded) =>
      live.testHost.write(live.bench.feature, async (tx) => {
        invariant(thread.turnEnded !== undefined, 'a task thread hears its turn end');

        await thread.turnEnded(tx.wired, end);
      }),
    endRequest: (thread: Thread, end: RequestEnded) =>
      live.testHost.write(live.bench.feature, (tx) => {
        invariant(thread.requestEnded !== undefined, 'a task thread meters its requests');

        return thread.requestEnded(tx.wired, end);
      }),
    readInbox: (thread: Thread) =>
      live.testHost.write(live.bench.feature, (tx) => thread.read(tx.wired, null, 50)),
    readInboxAfter: (thread: Thread, afterMessageID: string | null) =>
      live.testHost.write(live.bench.feature, (tx) => thread.read(tx.wired, afterMessageID, 50)),
    readForgetMarks: () =>
      live.testHost.store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .where('kind', '=', 'tasks.forgotten')
          .select('clear')
          .execute();

        return rows.map((row): unknown => JSON.parse(row.clear));
      }),
    releasePosts: () => {
      live.bench.releasePosts();
    },
    readPost: () => live.bench.readPost(),

    // Why each skipped slot of a job ran nothing, in log order.
    readSkipReasons: () =>
      live.testHost.store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .where('kind', '=', 'tasks.skipped')
          .select('clear')
          .orderBy('seq')
          .execute();

        return rows.map((row) => {
          const clear: unknown = JSON.parse(row.clear);

          return typeof clear === 'object' && clear !== null && 'reason' in clear
            ? clear.reason
            : null;
        });
      }),
    readForgetSettles: () =>
      live.testHost.store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .where('kind', '=', 'tasks.forget-settled')
          .select('clear')
          .execute();

        return rows.map((row): unknown => JSON.parse(row.clear));
      }),
    readActionPayloads: (actionID: string) => live.testHost.readActionPayloads(actionID),
    readMessages: () => live.testHost.read(live.bench.feature, (tx) => live.bench.readMessages(tx)),
    readTimers: () => live.timing.readTimers(),
    readErased: () => live.testHost.read(live.bench.feature, (tx) => live.bench.readErased(tx)),
    act: (name: string, input: Record<string, unknown>) =>
      live.ownerCapability.actByName(name, input),

    runTimers: () => live.timing.run(),

    // Runs the timers worker at the clock's time, and says what the job did with the timer.
    fireTimer: async (timer: TimerLine) => {
      await live.timing.run();

      const timers = await live.timing.readTimers();

      const after = timers.find((line) => line.key === timer.key);

      if (after?.state !== 'pending') {
        return { kind: 'done' };
      }

      const reason = await live.testHost.readKindPayloads('timers.deferred');

      const last = reason.at(-1);

      return {
        kind: 'retry',
        reason: last?.kind === 'present' ? last.payload['reason'] : null,
      };
    },
    resolveNotice: (notice: LateNotice) =>
      live.testHost.write(live.bench.feature, (tx) =>
        live.delegating.resolveNoticeThread(tx.wired, notice),
      ),
    runWorker: (name: string) => live.testHost.runWorker(name),
    allowJob: (jobID: string) => {
      allowedJobs.add(jobID);
    },
    moveOwner: (to: string) => {
      zone.current = to;
    },
    ownerSpeaks: () => {
      ownerSpoke.atMs = live.testHost.clock.now();
    },
    carryJob: (job: CarriedJob) => {
      carried.job = job;
    },
    removePrices: () => {
      prices.isPriced = false;
    },
    restorePrices: () => {
      prices.isPriced = true;
    },
    changePricesAt: (atMs: number) => {
      prices.changedAtMs = atMs;
    },
    advance: (durationMs: number) => {
      live.testHost.clock.advance(durationMs);
    },
    readJobs: async () => {
      const result = await live.ownerCapability.act('tasks.jobs', { include: 'all' });

      invariant(result.kind === 'done', 'the owner lists jobs');

      return result.value.jobs;
    },
    readOfferedReaches: () => offeredReaches,
    readImpacts: (operation: string) => {
      const impacts = policyInputs
        .filter((input) => input.operation === operation)
        .map((input) => JSON.stringify(input.impact));

      return [...new Set(impacts)].map((impact): unknown => JSON.parse(impact));
    },
    askNotes: (expiresAtMs?: number) => {
      asking.isOn = true;

      if (expiresAtMs !== undefined) {
        asking.expiresAtMs = expiresAtMs;
      }
    },
    readOpenQuestions: async () => {
      const listed = await live.ownerCapability.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the owner reads the open questions');

      return listed.value;
    },
    answerQuestion: async (choice: 'approve' | 'reject') => {
      const listed = await live.ownerCapability.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the owner reads the open questions');

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'one question waits, with a description');

      return live.ownerCapability.act('kernel.answer', {
        questionID: question.id,
        choice,
        seenDescriptionVersion: question.description.version,
      });
    },
    readTasks: async () => {
      const result = await live.ownerCapability.act('tasks.list', { include: 'all' });

      invariant(result.kind === 'done', 'the owner lists tasks');

      return result.value.tasks;
    },
  };
}

test('it runs a started task on its own thread, opened by its brief, and reports its final answer to the main thread', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.start({
    name: 'Kettles',
    brief: 'Compare the two kettles on the shelf.',
  });

  const thread = await ctx.readThread(taskID);
  const read = await ctx.readInbox(thread);

  await ctx.reply(thread, { key: 'reply-1', text: 'The steel kettle boils first.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  const messages = await ctx.readMessages();
  const listed = await ctx.readTasks();

  expect(read).toStrictEqual({
    kind: 'messages',
    messages: [
      {
        messageID: expect.any(String),
        atMs: Date.parse('2026-03-02T08:00:00+11:00'),
        from: 'owner',
        text: 'Compare the two kettles on the shelf.',
        source: { type: 'tasks.task', id: taskID },
      },
    ],
  });

  expect(messages).toStrictEqual([
    {
      key: `${taskID}:turn-1`,
      text: 'Report from the task "Kettles":\n\nThe steel kettle boils first.',
      sourceType: 'tasks.task',
      sourceID: taskID,
    },
  ]);

  expect(listed).toStrictEqual([
    {
      taskID,
      name: 'Kettles',
      state: 'done',
      tools: ['bench_note', 'bench_post'],
      report: 'The steel kettle boils first.',
      createdAtMs: Date.parse('2026-03-02T08:00:00+11:00'),
      endedAtMs: Date.parse('2026-03-02T08:00:00+11:00'),
    },
  ]);
});

test('it stops a run at its dollar limit before the next request, and tells the main thread it paused', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.start({
    name: 'Kettles',
    brief: 'Compare the kettles.',
    limits: { dollars: 1 },
  });

  const thread = await ctx.readThread(taskID);

  const verdict = await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1200 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  await ctx.reply(thread, { key: 'reply-1', text: 'Half way through.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'limit' });

  const listed = await ctx.readTasks();
  const messages = await ctx.readMessages();

  expect({ verdict, tasks: listed, messages }).toStrictEqual({
    verdict: 'limit',
    tasks: [expect.objectContaining({ taskID, state: 'limited', report: 'Half way through.' })],
    messages: [
      {
        key: expect.any(String),
        text: 'The task "Kettles" paused: the run reached its dollar limit. It keeps its work, and goes on only when the owner raises its limits. A limit at the maximum for all tasks needs that maximum raised first.',
        sourceType: 'tasks.task',
        sourceID: taskID,
      },
    ],
  });
});

test.each([
  ['turn', { turns: 1 }, 10],
  ['dollar', { dollars: 1 }, 1200],
])(
  'it ends a run whose final answer came on the request that reached its %s limit, with its report',
  async (_meter, limits, outputTokens) => {
    const ctx = await setupTest();
    const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.', limits });
    const thread = await ctx.readThread(taskID);

    const verdict = await ctx.endRequest(thread, {
      turnID: 'turn-1',
      requestID: 'request-1',
      purpose: 'turn',
      startedAtMs: 0,
      isAnswered: true,
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens },
      source: { provider: 'test', api: 'test', model: 'test' },
    });

    await ctx.reply(thread, { key: 'reply-1', text: 'The blue one boils first.', final: true });
    await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

    const listed = await ctx.readTasks();
    const messages = await ctx.readMessages();

    expect({
      verdict,
      states: listed.map((task) => task.state),
      texts: messages.map((message) => message.text),
    }).toStrictEqual({
      verdict: 'limit',
      states: ['done'],
      texts: ['Report from the task "Kettles":\n\nThe blue one boils first.'],
    });
  },
);

test.each([
  ['turn', { turns: 1 }, 10, 'the run used 1 turns of its limit of 1'],
  ['dollar', { dollars: 1 }, 1200, 'the run reached its dollar limit'],
])(
  'it pauses a run that wanted another call after the request that reached its %s limit',
  async (_meter, limits, outputTokens, reason) => {
    const ctx = await setupTest();
    const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.', limits });
    const thread = await ctx.readThread(taskID);

    await ctx.endRequest(thread, {
      turnID: 'turn-1',
      requestID: 'request-1',
      purpose: 'turn',
      startedAtMs: 0,
      isAnswered: true,
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens },
      source: { provider: 'test', api: 'test', model: 'test' },
    });

    await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'limit' });

    const listed = await ctx.readTasks();
    const messages = await ctx.readMessages();

    expect({
      states: listed.map((task) => task.state),
      texts: messages.map((message) => message.text),
    }).toStrictEqual({
      states: ['limited'],
      texts: [
        `The task "Kettles" paused: ${reason}. It keeps its work, and goes on only when the owner raises its limits. A limit at the maximum for all tasks needs that maximum raised first.`,
      ],
    });
  },
);

test('it tells the main thread why the turn failed too when it pauses a run whose failed turn reached its limit', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.start({
    name: 'Kettles',
    brief: 'Compare the kettles.',
    limits: { turns: 1 },
  });

  const thread = await ctx.readThread(taskID);

  await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: false,
    usage: null,
    source: null,
  });

  await ctx.reply(thread, { key: 'turn-1:failed', text: 'The list is too long.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'failed' });

  const listed = await ctx.readTasks();
  const messages = await ctx.readMessages();

  expect({
    states: listed.map((task) => task.state),
    texts: messages.map((message) => message.text),
  }).toStrictEqual({
    states: ['limited'],
    texts: [
      'The task "Kettles" paused: the run used 1 turns of its limit of 1. It keeps its work, and goes on only when the owner raises its limits. A limit at the maximum for all tasks needs that maximum raised first.\n\nThe list is too long.',
    ],
  });
});

test('it wakes a limited run with a note when the owner raises its limits', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.start({
    name: 'Kettles',
    brief: 'Compare the kettles.',
    limits: { dollars: 1 },
  });

  const thread = await ctx.readThread(taskID);

  await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1200 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'limit' });

  const raised = await ctx.act('tasks.raise-limits', { taskID, dollars: 3 });
  const woken = await ctx.readThread(taskID);
  const read = await ctx.readInbox(woken);

  expect({ raised: raised.kind, read }).toStrictEqual({
    raised: 'done',
    read: {
      kind: 'messages',
      messages: [
        expect.objectContaining({ text: 'Compare the kettles.' }),
        expect.objectContaining({ text: 'The owner raised your limits. Go on with the work.' }),
      ],
    },
  });
});

test('it refuses to raise the limits of a task that is still running', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });
  const raised = await ctx.act('tasks.raise-limits', { taskID, turns: 50 });

  expect(raised).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'not-held' },
  });
});

test('it refuses to start a task with a dollar limit past the max', async () => {
  const ctx = await setupTest();

  const started = await ctx.act('tasks.start', {
    name: 'Kettles',
    brief: 'Compare.',
    limits: { dollars: 6 },
  });

  expect(started).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'over-limit', limit: 'dollars', max: 5 },
  });
});

test("it runs a job's task when its timer is due, on a thread whose cause names the job", async () => {
  const ctx = await setupTest();

  const scheduled = await ctx.act('tasks.schedule', {
    name: 'Kettle check',
    brief: 'Check the kettles.',
    at: '2026-03-02T09:00:00+11:00',
  });

  invariant(scheduled.kind === 'done', 'the job is scheduled');

  const [timer] = await ctx.readTimers();

  invariant(timer !== undefined, 'the job armed a timer');

  ctx.advance(Date.parse('2026-03-02T09:00:00+11:00') - Date.parse('2026-03-02T08:00:00+11:00'));

  await ctx.fireTimer(timer);

  const threads = await ctx.listThreads();

  expect(threads.map((thread) => thread.capability.cause.map((ref) => ref.type))).toStrictEqual([
    ['agent.thread', 'tasks.task', 'tasks.run', 'tasks.job'],
  ]);
});

test('it returns the job already scheduled, with no sentence, to the same call made again', async () => {
  const ctx = await setupTest();

  const first = await ctx.act('tasks.schedule', {
    name: 'Kettle check',
    brief: 'Check the kettles.',
    at: '2026-03-02T09:00:00+11:00',
  });

  invariant(first.kind === 'done', 'the job is scheduled');

  const again = await ctx.act('tasks.schedule', {
    name: 'Kettle check',
    brief: 'Check the kettles.',
    at: '2026-03-02T09:00:00+11:00',
  });

  expect(again).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      kind: 'scheduled',
      jobID: expect.any(String),
      tools: ['bench_note', 'bench_post'],
      nextFireAtMs: Date.parse('2026-03-02T09:00:00+11:00'),
      isRepeat: true,
    },
  });
});

test('it keeps the time of a job scheduled again at a new time, and says to unschedule it first', async () => {
  const ctx = await setupTest();

  const first = await ctx.act('tasks.schedule', {
    name: 'Kettle check',
    brief: 'Check the kettles.',
    at: '2026-03-02T09:00:00+11:00',
  });

  invariant(first.kind === 'done', 'the job is scheduled');

  const again = await ctx.act('tasks.schedule', {
    name: 'Kettle check',
    brief: 'Check the kettles.',
    at: '2026-03-02T10:00:00+11:00',
  });

  expect(again).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      kind: 'scheduled',
      jobID: expect.any(String),
      tools: ['bench_note', 'bench_post'],
      nextFireAtMs: Date.parse('2026-03-02T09:00:00+11:00'),
      isRepeat: true,
      sentence:
        'It is already scheduled as this result shows. Unschedule it first to change the time.',
    },
  });
});

test('it keeps the timer of a job scheduled again at a new time', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Kettle check',
    brief: 'Check the kettles.',
    at: '2026-03-02T09:00:00+11:00',
  });

  await ctx.act('tasks.schedule', {
    name: 'Kettle check',
    brief: 'Check the kettles.',
    at: '2026-03-02T10:00:00+11:00',
  });

  const timers = await ctx.readTimers();

  expect(timers.map((timer) => timer.dueAtMs)).toStrictEqual([
    Date.parse('2026-03-02T09:00:00+11:00'),
  ]);
});

test('it names the tools and limits that a job scheduled again would change', async () => {
  const ctx = await setupTest();

  const first = await ctx.act('tasks.schedule', {
    name: 'Kettle check',
    brief: 'Check the kettles.',
    at: '2026-03-02T09:00:00+11:00',
    tools: ['bench_note'],
  });

  invariant(first.kind === 'done', 'the job is scheduled');

  const again = await ctx.act('tasks.schedule', {
    name: 'Kettle check',
    brief: 'Check the kettles.',
    at: '2026-03-02T09:00:00+11:00',
    tools: ['bench_post'],
    limits: { turns: 3 },
  });

  expect(again).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      kind: 'scheduled',
      jobID: expect.any(String),
      tools: ['bench_note'],
      nextFireAtMs: Date.parse('2026-03-02T09:00:00+11:00'),
      isRepeat: true,
      sentence:
        'It is already scheduled as this result shows. Unschedule it first to change the tools and the limits.',
    },
  });
});

test('it keeps a task running when a message woke it after its thread last read, and reads that message next', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });
  const thread = await ctx.readThread(taskID);
  const first = await ctx.readInbox(thread);

  invariant(first.kind === 'messages', 'the thread opens with its brief');

  await ctx.act('tasks.message', { to: taskID, text: 'Check the blue one too.', wake: true });
  await ctx.reply(thread, { key: 'reply-1', text: 'The steel kettle boils first.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  const reread = await ctx.readThread(taskID);
  const after = await ctx.readInboxAfter(reread, first.messages.at(-1)?.messageID ?? null);
  const listed = await ctx.readTasks();

  expect({ tasks: listed, after }).toStrictEqual({
    tasks: [expect.objectContaining({ taskID, state: 'running' })],
    after: {
      kind: 'messages',
      messages: [
        expect.objectContaining({
          text: 'Check the blue one too.',
          sender: 'the main thread',
          messageType: 'task-messages',
        }),
      ],
    },
  });
});

test('it refuses a start that names a tool a task may not hold, and starts nothing', async () => {
  const ctx = await setupTest();

  const started = await ctx.act('tasks.start', {
    name: 'Tidy',
    brief: 'Tidy up.',
    tools: ['tasks_start'],
  });

  const listed = await ctx.readTasks();

  expect({ started, listed }).toStrictEqual({
    started: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        kind: 'unknown-tools',
        unknown: ['tasks_start'],
        available: ['bench_note', 'bench_post'],
        sentence: 'the tool tasks_start is unknown',
      },
    },
    listed: [],
  });
});

test('it ends a task whose final answer has no text in silence', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Plants', brief: 'Water the plants if the soil is dry.' });
  const thread = await ctx.readThread(taskID);

  await ctx.reply(thread, { key: 'reply-1', text: '', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  const messages = await ctx.readMessages();
  const listed = await ctx.readTasks();

  expect({ messages, states: listed.map((task) => [task.state, task.report]) }).toStrictEqual({
    messages: [],
    states: [['done', null]],
  });
});

test('it tells the main thread when a task fails, and marks it failed', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Table', brief: 'Book the table.' });
  const thread = await ctx.readThread(taskID);

  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'failed' });

  const messages = await ctx.readMessages();
  const listed = await ctx.readTasks();

  expect({
    texts: messages.map((message) => message.text),
    states: listed.map((task) => task.state),
  }).toStrictEqual({
    texts: ['The task "Table" failed and did no more work.'],
    states: ['failed'],
  });
});

test('it returns the running task for a start that repeats its name and brief', async () => {
  const ctx = await setupTest();
  const first = await ctx.start({ name: 'Spoons', brief: 'Count the spoons.' });
  const second = await ctx.start({ name: 'Spoons', brief: 'Count the spoons.' });
  const listed = await ctx.readTasks();

  expect({ second, names: listed.map((task) => task.name) }).toStrictEqual({
    second: first,
    names: ['Spoons'],
  });
});

test('it runs a one-time job at its time, reports it, and ends the job and its task', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Bins',
    brief: 'Say which bins go out tonight.',
    at: '2026-03-02T09:00:00+11:00',
  });

  const [timer] = await ctx.readTimers();

  invariant(timer !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(timer);

  const [listed] = await ctx.readTasks();

  invariant(listed !== undefined, 'the job has a task');

  const thread = await ctx.readThread(listed.taskID);

  await ctx.reply(thread, { key: 'reply-1', text: 'The green bin goes out tonight.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  const jobs = await ctx.act('tasks.jobs', { include: 'all' });
  const messages = await ctx.readMessages();
  const tasksAfter = await ctx.readTasks();

  expect({
    texts: messages.map((message) => message.text),
    jobs,
    states: tasksAfter.map((task) => task.state),
  }).toStrictEqual({
    texts: ['Report from the task "Bins":\n\nThe green bin goes out tonight.'],
    jobs: expect.objectContaining({
      kind: 'done',
      value: { jobs: [expect.objectContaining({ name: 'Bins', state: 'spent', fires: 1 })] },
    }),
    states: ['done'],
  });
});

test('it runs a daily job when it comes due, rests its task, and arms the next day', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
  });

  const [timer] = await ctx.readTimers();

  invariant(timer !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(timer);

  const [listed] = await ctx.readTasks();

  invariant(listed !== undefined, 'the job has a task');

  const thread = await ctx.readThread(listed.taskID);

  await ctx.reply(thread, { key: 'reply-1', text: 'The fern is fine.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  const timers = await ctx.readTimers();
  const tasksAfter = await ctx.readTasks();

  expect({
    states: tasksAfter.map((task) => task.state),
    armed: timers.filter((armed) => armed.state === 'pending').map((armed) => armed.dueAtMs),
  }).toStrictEqual({
    states: ['idle'],
    armed: [Date.parse('2026-03-03T09:00:00+11:00')],
  });
});

test('it skips a slot that comes due while the last run still works, and runs the one after it', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Meter',
    brief: 'Read the gas meter.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
  });

  const [first] = await ctx.readTimers();

  invariant(first !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(first);

  const [listed] = await ctx.readTasks();

  invariant(listed !== undefined, 'the job has a task');

  const thread = await ctx.readThread(listed.taskID);
  const armedTimers = await ctx.readTimers();

  const second = armedTimers.find((armed) => armed.state === 'pending');

  invariant(second !== undefined, 'the job armed its next day');

  ctx.advance(86_400_000);

  await ctx.fireTimer(second);
  await ctx.reply(thread, { key: 'reply-1', text: 'The meter reads 100.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  const [skipped] = await ctx.readJobs();
  const rested = await ctx.listThreads();
  const reasons = await ctx.readSkipReasons();

  ctx.advance(86_400_000);

  const armed = await ctx.readTimers();

  const third = armed.find((timer) => timer.state === 'pending');

  invariant(third !== undefined, 'the job armed the day after');

  await ctx.fireTimer(third);

  const [after] = await ctx.readJobs();

  expect({
    skipped: { fires: skipped?.fires, skips: skipped?.skips },
    rested: rested.length,
    reasons,
    after: { fires: after?.fires, skips: after?.skips },
  }).toStrictEqual({
    skipped: { fires: 1, skips: 1 },
    rested: 0,
    reasons: ['still-running'],
    after: { fires: 2, skips: 1 },
  });
});

test("it gives each run of a job's task its own thread scope", async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Meter',
    brief: 'Read the water meter.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
  });

  const [first] = await ctx.readTimers();

  invariant(first !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(first);

  const [firstThread] = await ctx.listThreads();

  invariant(firstThread !== undefined, 'the first run is listed');

  await ctx.reply(firstThread, { key: 'reply-1', text: 'The meter reads 100.', final: true });
  await ctx.endTurn(firstThread, { turnID: 'turn-1', outcome: 'finished' });

  const armedTimers = await ctx.readTimers();

  const second = armedTimers.find((armed) => armed.state === 'pending');

  invariant(second !== undefined, 'the job armed its next day');

  ctx.advance(86_400_000);

  await ctx.fireTimer(second);

  const [secondThread] = await ctx.listThreads();

  expect({
    first: firstThread.scopeID,
    second: secondThread?.scopeID,
    isNew: secondThread?.scopeID !== firstThread.scopeID,
    threadID: secondThread?.threadID,
  }).toStrictEqual({
    first: expect.stringMatching(/^[\w-]{1,64}$/u),
    second: expect.stringMatching(/^[\w-]{1,64}$/u),
    isNew: true,
    threadID: firstThread.threadID,
  });
});

test('it starts no run of a job taken off its schedule, and ends its idle task', async () => {
  const ctx = await setupTest();

  const scheduled = await ctx.act('tasks.schedule', {
    name: 'Post',
    brief: 'Check the letterbox for a parcel.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
  });

  invariant(scheduled.kind === 'done', 'the job is scheduled');

  const [timer] = await ctx.readTimers();
  const [job] = await ctx.readJobs();

  invariant(timer !== undefined && job !== undefined, 'the job armed a timer');

  await ctx.act('tasks.unschedule', { jobID: job.jobID });

  ctx.advance(3_600_000);

  await ctx.fireTimer(timer);

  const threads = await ctx.listThreads();
  const tasksAfter = await ctx.readTasks();

  expect({ threads, states: tasksAfter.map((task) => task.state) }).toStrictEqual({
    threads: [],
    states: ['done'],
  });
});

test("it keeps a message to a job's resting task for the job's next run", async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Water the garden beds.',
    at: '2026-03-02T09:00:00+11:00',
  });

  const [job] = await ctx.readJobs();
  const [timer] = await ctx.readTimers();

  invariant(job !== undefined && timer !== undefined, 'the job armed a timer');

  const sent = await ctx.act('tasks.message', { to: job.taskID, text: 'Skip the roses.' });

  ctx.advance(3_600_000);

  await ctx.fireTimer(timer);

  const thread = await ctx.readThread(job.taskID);
  const read = await ctx.readInbox(thread);

  expect({ sent, read }).toStrictEqual({
    sent: expect.objectContaining({
      kind: 'done',
      value: { kind: 'sent', messageID: expect.any(String), hop: 1, woke: false, hold: 'next-run' },
    }),
    read: {
      kind: 'messages',
      messages: [
        expect.objectContaining({ from: 'owner', text: 'Water the garden beds.' }),
        expect.objectContaining({ sender: 'the main thread', text: 'Skip the roses.' }),
      ],
    },
  });
});

test("it delivers a task's message to the main thread through the task's own capability", async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Seeds', brief: 'Sort the seed packets.' });
  const thread = await ctx.readThread(taskID);

  const sent = await thread.capability.actByName('tasks.send', {
    to: 'conversation',
    text: 'Halfway.',
  });

  const messages = await ctx.readMessages();

  expect({ sent: sent.kind, texts: messages.map((message) => message.text) }).toStrictEqual({
    sent: 'done',
    texts: [expect.stringContaining('Halfway.')],
  });
});

test('it records nothing when the loop polls the pool and reads a thread with no new message', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });
  const thread = await ctx.readThread(taskID);
  const opened = await ctx.readInbox(thread);

  invariant(opened.kind === 'messages', 'the thread opens with its brief');

  const before = await ctx.countEvents();

  await ctx.listThreads();
  await ctx.readInboxAfter(thread, opened.messages.at(-1)?.messageID ?? null);

  const after = await ctx.countEvents();

  expect({ after, hasStartEvents: before > 0 }).toStrictEqual({
    after: before,
    hasStartEvents: true,
  });
});

test('it lists 3 running tasks in as many reads as 1, and one whose start is damaged by its ID', async () => {
  const ctx = await setupTest();
  const first = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });
  const one = await ctx.countReads(() => ctx.listThreads());
  const second = await ctx.start({ name: 'Ferns', brief: 'Find a fern for the hall.' });
  const third = await ctx.start({ name: 'Paint', brief: 'Match the porch paint.' });

  await ctx.damageEvent('tasks.started', second);

  const three = await ctx.countReads(() => ctx.listThreads());

  const systems = new Map(three.result.map((thread) => [thread.threadID, thread.system]));

  expect({
    systems: [first, second, third].map((taskID) => systems.get(`tasks/${taskID}`)),
    listed: three.result.length,
    reads: three.reads,
  }).toStrictEqual({
    systems: ['Kettles: runs once', `${second}: runs once`, 'Paint: runs once'],
    listed: 3,
    reads: one.reads,
  });
});

test('it lists 3 tasks in as many reads as 1, with a damaged name or report as null', async () => {
  const ctx = await setupTest();

  const finish = async (name: string, report: string) => {
    const taskID = await ctx.start({ name, brief: 'Look into it.' });
    const thread = await ctx.readThread(taskID);

    await ctx.reply(thread, { key: `reply-${name}`, text: report, final: true });
    await ctx.endTurn(thread, { turnID: `turn-${name}`, outcome: 'finished' });

    ctx.advance(1000);

    return taskID;
  };

  const kettles = await finish('Kettles', 'The steel kettle boils first.');
  const one = await ctx.countReads(() => ctx.act('tasks.list', { include: 'all' }));
  const ferns = await finish('Ferns', 'A maidenhair fern suits the hall.');
  const paint = await finish('Paint', 'The porch is eggshell.');

  await ctx.damageEvent('tasks.started', ferns);
  await ctx.damageEvent('tasks.replied', paint);

  const three = await ctx.countReads(() => ctx.act('tasks.list', { include: 'all' }));

  expect(three.result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      tasks: [
        expect.objectContaining({
          taskID: kettles,
          name: 'Kettles',
          report: 'The steel kettle boils first.',
        }),
        expect.objectContaining({
          taskID: ferns,
          name: null,
          report: 'A maidenhair fern suits the hall.',
        }),
        expect.objectContaining({ taskID: paint, name: 'Paint', report: null }),
      ],
    },
    sources: [kettles, ferns, paint].map((taskID) => ({ type: 'tasks.task', id: taskID })),
  });

  expect(three.reads).toBe(one.reads);
});

test('it lists 3 jobs in as many reads as 1, with a damaged name as null', async () => {
  const ctx = await setupTest();

  const schedule = (name: string) =>
    ctx.act('tasks.schedule', {
      name,
      brief: 'Say which bins go out tonight.',
      at: '2026-03-02T09:00:00+11:00',
    });

  await schedule('Bins');

  const one = await ctx.countReads(() => ctx.act('tasks.jobs', {}));

  ctx.advance(1000);

  await schedule('Papers');

  ctx.advance(1000);

  await schedule('Glass');

  const jobs = await ctx.readJobs();

  const jobIDs = jobs.map((job) => job.jobID);

  await ctx.damageEvent('tasks.scheduled', jobIDs[1] ?? '');

  const three = await ctx.countReads(() => ctx.act('tasks.jobs', {}));

  expect(three.result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      jobs: [
        expect.objectContaining({ jobID: jobIDs[0], name: 'Bins' }),
        expect.objectContaining({ jobID: jobIDs[1], name: null }),
        expect.objectContaining({ jobID: jobIDs[2], name: 'Glass' }),
      ],
    },
    sources: jobIDs.map((jobID) => ({ type: 'tasks.job', id: jobID })),
  });

  expect(three.reads).toBe(one.reads);
});

test('it reads an inbox of 4 messages in as many reads as 1, naming each sender it can still read', async () => {
  const ctx = await setupTest();
  const receiver = await ctx.start({ name: 'Mugs', brief: 'Count the mugs.' });
  const thread = await ctx.readThread(receiver);

  const send = async (name: string, text: string) => {
    const sender = await ctx.start({ name, brief: 'Look into it.' });
    const from = await ctx.readThread(sender);

    await from.capability.actByName('tasks.send', { to: receiver, text });

    return sender;
  };

  const kettles = await send('Kettles', 'Two mugs chipped.');
  const one = await ctx.countReads(() => ctx.readInbox(thread));
  const ferns = await send('Ferns', 'One mug holds a fern.');
  const paint = await send('Paint', 'One mug holds a brush.');

  await ctx.act('tasks.message', { to: receiver, text: 'Count the blue one too.' });
  await ctx.act('tasks.forget', { taskID: ferns });
  await ctx.damageEvent('tasks.started', paint);

  const four = await ctx.countReads(() => ctx.readInbox(thread));

  invariant(four.result.kind === 'messages', 'the receiver still runs');

  expect(
    four.result.messages.map((message) => ({
      sender: message.from === 'sender' ? message.sender : null,
      text: message.text,
      source: message.source,
    })),
  ).toStrictEqual([
    {
      sender: null,
      text: 'Count the mugs.',
      source: { type: 'tasks.task', id: receiver },
    },
    {
      sender: 'the task "Kettles"',
      text: 'Two mugs chipped.',
      source: { type: 'tasks.task', id: kettles },
    },
    {
      sender: `the task "${ferns}"`,
      text: '(This message was forgotten.)',
      source: { type: 'tasks.task', id: receiver },
    },
    {
      sender: `the task "${paint}"`,
      text: 'One mug holds a brush.',
      source: { type: 'tasks.task', id: paint },
    },
    {
      sender: 'the main thread',
      text: 'Count the blue one too.',
      source: { type: 'tasks.task', id: receiver },
    },
  ]);

  expect(four.reads).toBe(one.reads);
});

test('it records nothing when the loop polls an empty pool', async () => {
  const ctx = await setupTest();
  const before = await ctx.countEvents();
  const threads = await ctx.listThreads();
  const after = await ctx.countEvents();

  expect({ threads, after }).toStrictEqual({ threads: [], after: before });
});

test("it re-arms a job that follows the owner's zone when the owner moves", async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
  });

  ctx.moveOwner('Europe/London');

  await ctx.runWorker('tasks.zone-rearm');

  const timers = await ctx.readTimers();

  expect(
    timers.filter((timer) => timer.state === 'pending').map((timer) => timer.dueAtMs),
  ).toStrictEqual([Date.parse('2026-03-02T09:00:00Z')]);
});

test("it sends a late outcome of a running task's call to the task's own thread", async () => {
  const ctx = await setupTest();

  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' }, [
    { type: 'agent.thread', id: 'main' },
  ]);

  const thread = await ctx.readThread(taskID);

  const result = await thread.capability.actByName('tasks.send', {
    to: 'conversation',
    text: 'Hi.',
  });

  invariant(result.kind === 'done', 'the task sent its message');

  const heard = await ctx.resolveNotice({
    actionID: result.actionID,
    operation: 'tasks.send',
    once: null,
    cause: thread.capability.cause,
    result,
    hasSend: false,
  });

  expect(heard).toBe(`tasks/${taskID}`);
});

test("it sends a late outcome of an ended task's call to the thread that started the task", async () => {
  const ctx = await setupTest();

  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' }, [
    { type: 'agent.thread', id: 'main' },
  ]);

  const thread = await ctx.readThread(taskID);

  const result = await thread.capability.actByName('tasks.send', {
    to: 'conversation',
    text: 'Hi.',
  });

  invariant(result.kind === 'done', 'the task sent its message');

  await ctx.reply(thread, { key: 'reply-1', text: 'Done.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  const heard = await ctx.resolveNotice({
    actionID: result.actionID,
    operation: 'tasks.send',
    once: null,
    cause: thread.capability.cause,
    result,
    hasSend: false,
  });

  expect(heard).toBe('main');
});

test('it ends a task after a restart once its turn ends, counting the wake read before the restart as read', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });

  await ctx.act('tasks.message', { to: taskID, text: 'Check the blue one too.', wake: true });

  const before = await ctx.readThread(taskID);
  const read = await ctx.readInbox(before);

  invariant(read.kind === 'messages', 'the thread reads its brief and the wake');

  await ctx.restart();

  const after = await ctx.readThread(taskID);
  const rest = await ctx.readInboxAfter(after, read.messages.at(-1)?.messageID ?? null);

  await ctx.reply(after, { key: 'reply-1', text: 'The blue one boils first.', final: true });
  await ctx.endTurn(after, { turnID: 'turn-2', outcome: 'finished' });

  const listed = await ctx.readTasks();

  expect({ rest, states: listed.map((task) => task.state) }).toStrictEqual({
    rest: { kind: 'messages', messages: [] },
    states: ['done'],
  });
});

test('it lets only the job a rule allows make its call, though two jobs hold the same tool', async () => {
  const ctx = await setupTest();

  for (const name of ['Allowed', 'Other']) {
    await ctx.act('tasks.schedule', {
      name,
      brief: 'Note the weather.',
      tools: ['bench_note'],
      at: '2026-03-02T09:00:00+11:00',
    });
  }

  const jobs = await ctx.readJobs();

  const allowed = jobs.find((job) => job.name === 'Allowed');

  invariant(allowed !== undefined, 'the allowed job is listed');

  ctx.allowJob(allowed.jobID);
  ctx.advance(3_600_000);

  for (const timer of await ctx.readTimers()) {
    await ctx.fireTimer(timer);
  }

  const threads = await ctx.listThreads();

  const results = await Promise.all(
    threads.map(async (thread) => {
      const result = await thread.capability.actByName('bench.note', { text: 'Sunny.' });

      const job = jobs.find((listed) => `tasks/${listed.taskID}` === thread.threadID);

      return [job?.name, result.kind];
    }),
  );

  expect(results).toIncludeSameMembers([
    ['Allowed', 'done'],
    ['Other', 'denied'],
  ]);
});

test("it gives each run of a job the job's ID and a run ID of its own", async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
  });

  const [job] = await ctx.readJobs();
  const [first] = await ctx.readTimers();

  invariant(job !== undefined && first !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(first);

  const firstRun = await ctx.readThread(job.taskID);

  await ctx.reply(firstRun, { key: 'reply-1', text: 'Fine.', final: true });
  await ctx.endTurn(firstRun, { turnID: 'turn-1', outcome: 'finished' });

  const armed = await ctx.readTimers();

  const second = armed.find((timer) => timer.state === 'pending');

  invariant(second !== undefined, 'the job armed its next day');

  ctx.advance(86_400_000);

  await ctx.fireTimer(second);

  const secondRun = await ctx.readThread(job.taskID);

  const causes = [firstRun.capability.cause, secondRun.capability.cause];
  const jobIDs = causes.map((cause) => cause.find((ref) => ref.type === 'tasks.job')?.id);
  const runIDs = causes.map((cause) => cause.find((ref) => ref.type === 'tasks.run')?.id);

  expect({ jobIDs, isNewRun: runIDs[0] !== runIDs[1] }).toStrictEqual({
    jobIDs: [job.jobID, job.jobID],
    isNewRun: true,
  });
});

test('it keeps tasks.start out of the reach of a task', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });
  const thread = await ctx.readThread(taskID);

  const started = await thread.capability.actByName('tasks.start', {
    name: 'Nested',
    brief: 'Start more.',
  });

  expect(started.kind).toBe('unreachable');
});

test('it pauses a run at its turn limit and tells the main thread once the turn ends', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { turns: 1 } });
  const thread = await ctx.readThread(taskID);

  await ctx.readInbox(thread);

  await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'limit' });

  const listed = await ctx.readTasks();
  const messages = await ctx.readMessages();

  expect({
    states: listed.map((task) => task.state),
    texts: messages.map((message) => message.text),
  }).toStrictEqual({
    states: ['limited'],
    texts: [
      'The task "Kettles" paused: the run used 1 turns of its limit of 1. It keeps its work, and goes on only when the owner raises its limits. A limit at the maximum for all tasks needs that maximum raised first.',
    ],
  });
});

test('it stops a run with a dollar limit when an answer has no price', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { dollars: 1 } });
  const thread = await ctx.readThread(taskID);

  const verdict = await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    source: { provider: 'test', api: 'test', model: 'unpriced-model' },
  });

  const listed = await ctx.readTasks();

  expect({ verdict, states: listed.map((task) => task.state) }).toStrictEqual({
    verdict: 'limit',
    states: ['limited'],
  });
});

test('it counts the usage of a failed request toward the dollar limit', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { dollars: 1 } });
  const thread = await ctx.readThread(taskID);

  const usage = { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 600 };
  const source = { provider: 'test', api: 'test', model: 'test' };

  const verdicts = [
    await ctx.endRequest(thread, {
      turnID: 'turn-1',
      requestID: 'request-1',
      purpose: 'turn',
      startedAtMs: 0,
      isAnswered: false,
      usage,
      source,
    }),
    await ctx.endRequest(thread, {
      turnID: 'turn-1',
      requestID: 'request-2',
      purpose: 'turn',
      startedAtMs: 0,
      isAnswered: true,
      usage,
      source,
    }),
  ];

  expect(verdicts).toStrictEqual(['go-on', 'limit']);
});

test('it counts nothing toward the dollar limit for a failed request that reported no usage', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { dollars: 1 } });
  const thread = await ctx.readThread(taskID);

  const verdict = await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: false,
    usage: null,
    source: { provider: 'test', api: 'test', model: 'unpriced-model' },
  });

  const listed = await ctx.readTasks();

  expect({ verdict, states: listed.map((task) => task.state) }).toStrictEqual({
    verdict: 'go-on',
    states: ['running'],
  });
});

test('it stops a run with a dollar limit when a failed request used a model with no price', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { dollars: 1 } });
  const thread = await ctx.readThread(taskID);

  const verdict = await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: false,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    source: { provider: 'test', api: 'test', model: 'unpriced-model' },
  });

  const listed = await ctx.readTasks();

  expect({ verdict, states: listed.map((task) => task.state) }).toStrictEqual({
    verdict: 'limit',
    states: ['limited'],
  });
});

test('it refuses a start and holds messages past the hop limit, and tells the owner once', async () => {
  const ctx = await setupTest();

  const taskIDs: string[] = [];

  for (let count = 0; count < 10; count += 1) {
    const taskID = await ctx.start({ name: `Seeds ${count}`, brief: `Sort packet ${count}.` });
    const thread = await ctx.readThread(taskID);

    await thread.capability.actByName('tasks.send', { to: 'conversation', text: 'Sorted.' });

    taskIDs.push(taskID);
  }

  const refused = await ctx.act('tasks.start', { name: 'Seeds 10', brief: 'Sort packet 10.' });

  const last = taskIDs.at(-1) ?? 'no task';

  const held = [
    await ctx.act('tasks.message', { to: last, text: 'And the rest.' }),
    await ctx.act('tasks.message', { to: last, text: 'And the rest again.' }),
  ];

  const messages = await ctx.readMessages();

  const notices = messages.filter((message) => !message.text.endsWith('Sorted.'));

  expect({
    refused,
    held: held.map((result) => (result.kind === 'done' ? result.value : result.kind)),
    notices: notices.map((message) => message.text),
  }).toStrictEqual({
    refused: expect.objectContaining({ refusal: { kind: 'hop-limit', hopLimit: 20 } }),
    held: [
      expect.objectContaining({ woke: false, hold: 'hop-limit' }),
      expect.objectContaining({ woke: false, hold: 'hop-limit' }),
    ],
    notices: [
      'Tasks and you passed 20 messages in a row without the owner writing. Until the owner writes, nixie keeps task messages from you and wakes no task with a message. Tell the owner, and ask whether the work should go on.',
    ],
  });
});

test('it keeps a fired owner-zone job firing when the owner moves to an earlier zone', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
  });

  const [job] = await ctx.readJobs();
  const [first] = await ctx.readTimers();

  invariant(job !== undefined && first !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(first);

  const thread = await ctx.readThread(job.taskID);

  await ctx.reply(thread, { key: 'reply-1', text: 'Fine.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  ctx.moveOwner('Europe/London');

  await ctx.runWorker('tasks.zone-rearm');

  const timers = await ctx.readTimers();

  expect(
    timers.filter((timer) => timer.state === 'pending').map((timer) => timer.dueAtMs),
  ).toStrictEqual([Date.parse('2026-03-03T09:00:00Z')]);
});

test('it ends a task whose wake it read in one round of loop work and whose turn ended in the next', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });
  const firstRound = await ctx.readThread(taskID);

  await ctx.readInbox(firstRound);
  await ctx.act('tasks.message', { to: taskID, text: 'Check the blue one too.', wake: true });

  const opened = await ctx.readInbox(firstRound);

  invariant(opened.kind === 'messages', 'the thread reads the wake');

  const secondRound = await ctx.readThread(taskID);

  await ctx.reply(secondRound, { key: 'reply-1', text: 'The blue one boils first.', final: true });
  await ctx.endTurn(secondRound, { turnID: 'turn-1', outcome: 'finished' });

  const listed = await ctx.readTasks();

  expect(listed.map((task) => task.state)).toStrictEqual(['done']);
});

test.each([
  { title: "the job's own", limits: { dollars: 1 }, ownerDefault: null },
  { title: 'the default', limits: undefined, ownerDefault: 2 },
])(
  'it holds a due job whose run would have $title dollar limit while there are no prices, across a restart, and tells the main thread once',
  async (row) => {
    const ctx = await setupTest();

    await ctx.act('tasks.set-limits', { default: { dollars: row.ownerDefault } });

    await ctx.act('tasks.schedule', {
      name: 'Fern',
      brief: 'Check whether the fern needs water.',
      at: '2026-03-02T09:00:00+11:00',
      ...(row.limits === undefined ? {} : { limits: row.limits }),
    });

    ctx.removePrices();

    const [job] = await ctx.readJobs();
    const [timer] = await ctx.readTimers();

    invariant(job !== undefined && timer !== undefined, 'the job armed a timer');

    ctx.advance(3_600_000);

    await ctx.fireTimer(timer);
    await ctx.restart();

    ctx.advance(60_000);

    const result = await ctx.fireTimer(timer);
    const threads = await ctx.listThreads();
    const messages = await ctx.readMessages();
    const jobs = await ctx.readJobs();

    expect({
      result,
      threads,
      messages,
      jobStates: jobs.map((listed) => listed.state),
    }).toStrictEqual({
      result: {
        kind: 'retry',
        reason: 'the run has a dollar limit and the task model has no prices',
      },
      threads: [],
      messages: [
        {
          key: `${job.jobID}:unpriced:${String(Date.parse('2026-03-02T09:00:00+11:00'))}`,
          text:
            'The job "Fern" is due, but its run has a dollar limit and the task model has no ' +
            'prices, so it runs nothing until the owner sets the prices.',
          sourceType: 'tasks.task',
          sourceID: job.taskID,
        },
      ],
      jobStates: ['scheduled'],
    });
  },
);

test("it runs a held job with its dollar limit once prices are set, at the timer's next try", async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    at: '2026-03-02T09:00:00+11:00',
    limits: { dollars: 1 },
  });

  ctx.removePrices();

  const [job] = await ctx.readJobs();
  const [timer] = await ctx.readTimers();

  invariant(job !== undefined && timer !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(timer);

  ctx.restorePrices();
  ctx.advance(60_000);

  await ctx.fireTimer(timer);

  const thread = await ctx.readThread(job.taskID);

  const verdict = await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: Date.parse('2026-03-02T10:01:00+11:00'),
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 2000 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  expect(verdict).toBe('limit');
});

test.each([
  {
    title: 'the default the owner set after scheduling, for a meter the job left out',
    limits: undefined,
    ownerLimits: { default: { turns: 1 } },
  },
  {
    title: 'the max the owner lowered after scheduling, over the limit the job named',
    limits: { turns: 5 },
    ownerLimits: { default: { turns: null }, max: { turns: 1 } },
  },
])("it opens a job's run with $title", async (row) => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    at: '2026-03-02T09:00:00+11:00',
    ...(row.limits === undefined ? {} : { limits: row.limits }),
  });

  await ctx.act('tasks.set-limits', row.ownerLimits);

  const [job] = await ctx.readJobs();
  const [timer] = await ctx.readTimers();

  invariant(job !== undefined && timer !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(timer);

  const thread = await ctx.readThread(job.taskID);

  const verdict = await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  expect(verdict).toBe('limit');
});

test('it stops a run at its turn limit within one turn, a turn being one model request', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { turns: 2 } });
  const thread = await ctx.readThread(taskID);

  const usage = { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };
  const source = { provider: 'test', api: 'test', model: 'test' };

  const verdicts = [
    await ctx.endRequest(thread, {
      turnID: 'turn-1',
      requestID: 'request-1',
      purpose: 'turn',
      startedAtMs: 0,
      isAnswered: true,
      usage,
      source,
    }),
    await ctx.endRequest(thread, {
      turnID: 'turn-1',
      requestID: 'request-2',
      purpose: 'turn',
      startedAtMs: 0,
      isAnswered: true,
      usage,
      source,
    }),
  ];

  expect(verdicts).toStrictEqual(['go-on', 'limit']);
});

test("it leaves a run going when the loop ends an earlier run's turn on its thread", async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });
  const thread = await ctx.readThread(taskID);

  await ctx.endTurn(thread, { turnID: 'turn-0', outcome: 'interrupted', scopeID: 'earlier-run' });

  const listed = await ctx.readTasks();
  const messages = await ctx.readMessages();

  expect({ states: listed.map((task) => task.state), messages }).toStrictEqual({
    states: ['running'],
    messages: [],
  });
});

test("it charges a run nothing for a request of an earlier run's turn", async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { turns: 1 } });
  const thread = await ctx.readThread(taskID);

  const usage = { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };
  const source = { provider: 'test', api: 'test', model: 'test' };

  const earlier = await ctx.endRequest(thread, {
    turnID: 'turn-0',
    requestID: 'request-0',
    purpose: 'turn',
    startedAtMs: 0,
    scopeID: 'earlier-run',
    isAnswered: true,
    usage,
    source,
  });

  const listed = await ctx.readTasks();

  expect({ earlier, states: listed.map((task) => task.state) }).toStrictEqual({
    earlier: 'limit',
    states: ['running'],
  });
});

test('it stops a dollar-limited run at a request that started before the prices changed', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { dollars: 3 } });
  const thread = await ctx.readThread(taskID);

  ctx.changePricesAt(Date.parse('2026-03-02T08:00:00+11:00'));

  const verdict = await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: Date.parse('2026-03-02T07:59:00+11:00'),
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  expect(verdict).toBe('limit');
});

test("it tells a job's task that it rests between runs, and a started task that it runs once", async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });

  await ctx.act('tasks.schedule', {
    name: 'Meter',
    brief: 'Read the water meter.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
  });

  const [timer] = await ctx.readTimers();

  invariant(timer !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(timer);

  const threads = await ctx.listThreads();

  expect(
    threads.map((thread) => ({
      isStarted: thread.threadID === `tasks/${taskID}`,
      system: thread.system,
    })),
  ).toStrictEqual([
    { isStarted: true, system: 'Kettles: runs once' },
    { isStarted: false, system: 'Meter: rests between runs' },
  ]);
});

test("it tells the main thread a run paused because a request couldn't be priced, not at its dollar limit", async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { dollars: 3 } });
  const thread = await ctx.readThread(taskID);

  ctx.changePricesAt(Date.parse('2026-03-02T08:00:00+11:00'));

  await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: Date.parse('2026-03-02T07:59:00+11:00'),
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'limit' });

  const messages = await ctx.readMessages();

  expect(messages.map((message) => message.text)).toStrictEqual([
    'The task "Kettles" paused: it has a dollar limit, and its model has no price for its last request, so nixie can\'t count what it spends. It keeps its work, and goes on once the model has a price in the model settings and the owner then raises its limits. A limit at the maximum for all tasks needs that maximum raised first.',
  ]);
});

test('it runs a one-shot once that fell due since the time new jobs count from', async () => {
  const ctx = await setupTest();

  ctx.carryJob({ afterMs: Date.parse('2026-03-01T12:00:00+11:00'), taskID: null });

  const scheduled = await ctx.act('tasks.schedule', {
    name: 'Bins',
    brief: 'Check the bins went out.',
    tools: [],
    at: '2026-03-01T18:00:00+11:00',
  });

  const [timer] = await ctx.readTimers();

  invariant(timer !== undefined, 'the job armed its one slot');

  await ctx.fireTimer(timer);

  const [job] = await ctx.readJobs();
  const threads = await ctx.listThreads();

  expect({
    scheduled: scheduled.kind,
    dueAtMs: timer.dueAtMs,
    fires: job?.fires,
    skips: job?.skips,
    runs: threads.length,
  }).toStrictEqual({
    scheduled: 'done',
    dueAtMs: Date.parse('2026-03-01T18:00:00+11:00'),
    fires: 1,
    skips: 0,
    runs: 1,
  });
});

test('it keeps a job that already ran spent, with its one run, after a crash inside the write that ran a later job', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Bins',
    brief: 'Check the bins went out.',
    at: '2026-03-02T09:00:00+11:00',
  });

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    at: '2026-03-02T09:30:00+11:00',
    limits: { dollars: 1 },
  });

  ctx.advance(3_600_000);

  await ctx.runTimers();

  const crashed = ctx.crashAtPriceCheck();

  ctx.advance(1_800_000);
  void ctx.runTimers();

  await crashed;

  const before = await ctx.readRunState();

  await ctx.runTimers();

  ctx.advance(86_400_000);

  await ctx.runTimers();

  const after = await ctx.readRunState();

  expect({ before, after }).toStrictEqual({
    before: {
      jobs: expect.toIncludeSameMembers([
        { name: 'Bins', state: 'spent', fires: 1 },
        { name: 'Fern', state: 'scheduled', fires: 0 },
      ]),
      runs: 1,
      timers: [
        { state: 'fired', attempts: 1 },
        { state: 'pending', attempts: 0 },
      ],
    },
    after: {
      jobs: expect.toIncludeSameMembers([
        { name: 'Bins', state: 'spent', fires: 1 },
        { name: 'Fern', state: 'spent', fires: 1 },
      ]),
      runs: 2,
      timers: [
        { state: 'fired', attempts: 1 },
        { state: 'fired', attempts: 1 },
      ],
    },
  });
});

test('it runs a repeating job once for the slots that fell due since the time new jobs count from', async () => {
  const ctx = await setupTest();

  ctx.carryJob({ afterMs: Date.parse('2026-02-27T12:00:00+11:00'), taskID: null });

  await ctx.act('tasks.schedule', {
    name: 'Meter',
    brief: 'Read the water meter.',
    tools: [],
    schedule: { repeat: { frequency: 'daily', at: ['07:00'] }, zone: 'owner', catchUp: 'once' },
  });

  const [first] = await ctx.readTimers();

  invariant(first !== undefined, 'the job armed its first slot');

  await ctx.fireTimer(first);

  const [job] = await ctx.readJobs();
  const threads = await ctx.listThreads();
  const timers = await ctx.readTimers();

  expect({
    firstDueAtMs: first.dueAtMs,
    fires: job?.fires,
    runs: threads.length,
    nextDueAtMs: timers.find((timer) => timer.state === 'pending')?.dueAtMs,
  }).toStrictEqual({
    firstDueAtMs: Date.parse('2026-02-28T07:00:00+11:00'),
    fires: 1,
    runs: 1,
    nextDueAtMs: Date.parse('2026-03-03T07:00:00+11:00'),
  });
});

test("it gives a carried-over job's task the ID the import carries", async () => {
  const ctx = await setupTest();

  ctx.carryJob({ afterMs: Date.parse('2026-03-02T08:00:00+11:00'), taskID: 'kept-task-1' });

  await ctx.act('tasks.schedule', {
    name: 'Meter',
    brief: 'Read the water meter.',
    tools: [],
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
  });

  const [timer] = await ctx.readTimers();

  invariant(timer !== undefined, 'the job armed its first slot');

  ctx.advance(3_600_000);

  await ctx.fireTimer(timer);

  const [job] = await ctx.readJobs();
  const threads = await ctx.listThreads();

  expect({
    taskID: String(job?.taskID),
    threads: threads.map((thread) => thread.threadID),
  }).toStrictEqual({
    taskID: 'kept-task-1',
    threads: ['tasks/kept-task-1'],
  });
});

test('it holds a run at the default turn limit the owner set, when its start set none', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.set-limits', { default: { turns: 1 } });

  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  await ctx.readInbox(thread);

  const verdict = await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  expect(verdict).toBe('limit');
});

test('it lets a run go on with no limit on a meter the owner cleared', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.set-limits', {
    default: { turns: null, dollars: null },
    max: { turns: null, dollars: null },
  });

  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { turns: 500 } });
  const thread = await ctx.readThread(taskID);

  await ctx.readInbox(thread);

  const verdict = await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  expect(verdict).not.toBe('limit');
});

test('it refuses a default above its max and keeps the limits as they were', async () => {
  const ctx = await setupTest();
  const set = await ctx.act('tasks.set-limits', { default: { turns: 200 } });
  const read = await ctx.act('tasks.limits', {});

  expect({ set, read }).toStrictEqual({
    set: expect.objectContaining({
      kind: 'refused',
      refusal: { kind: 'over-max', limit: 'turns', max: 100 },
    }),
    read: expect.objectContaining({
      kind: 'done',
      value: {
        limits: {
          default: { turns: 40, dollars: null },
          max: { turns: 100, dollars: 5 },
        },
        version: 1,
      },
    }),
  });
});

test('it refuses a change made from an older version of the limits', async () => {
  const ctx = await setupTest();
  const set = await ctx.act('tasks.set-limits', { default: { turns: 10 }, base: 0 });

  expect(set).toMatchObject({ kind: 'refused', refusal: { kind: 'stale', current: 1 } });
});

test('it marks a forget made while a turn runs with the boot ID its ID source drew for this process', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  await ctx.readInbox(thread);

  const forgotten = await ctx.act('tasks.forget', { taskID });
  const marks = await ctx.readForgetMarks();

  expect({ forgotten: forgotten.kind, marks }).toStrictEqual({
    forgotten: 'done',
    marks: [{ taskID, bootID: createTestIDs().uuid() }],
  });
});

test('it refuses a message to a task that has ended, and says to start a new one', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  await ctx.readInbox(thread);
  await ctx.reply(thread, { key: 'reply-1', text: 'The steel kettle boils first.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  const sent = await ctx.act('tasks.message', { to: taskID, text: 'Check the blue one too.' });

  expect(sent).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'ended',
      sentence: 'That task has ended and takes no messages; start a new task for more work',
    },
  });
});

test("it stops a running task's run, so an act its thread makes after the stop is refused", async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  await ctx.readInbox(thread);

  const stopped = await ctx.act('tasks.stop', { taskID });
  const late = await thread.capability.actByName('bench.note', { text: 'The kettle is steel.' });
  const listed = await ctx.readTasks();

  expect({ stopped, late, states: listed.map((task) => task.state) }).toStrictEqual({
    stopped: expect.objectContaining({ kind: 'done', value: { kind: 'stopped' } }),
    late: { kind: 'revoked', cause: { type: 'tasks.run', id: expect.any(String) } },
    states: ['stopped'],
  });
});

test('it leaves a send a task committed running after the task finishes, so the send still goes out', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  await ctx.readInbox(thread);
  await thread.capability.actByName('bench.post', { text: 'The steel kettle boils first.' });
  await ctx.reply(thread, { key: 'reply-1', text: 'Posted.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  ctx.releasePosts();

  const post = await ctx.readPost();

  expect(post).toStrictEqual({
    text: 'The steel kettle boils first.',
    outcome: 'done',
  });
});

test("it lets a forget's mark go once the process its turn ran in has stopped, so cleanup stops erasing", async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  await ctx.readInbox(thread);
  await ctx.act('tasks.forget', { taskID });
  await ctx.runWorker('tasks.cleanup');

  const beforeRestart = await ctx.readForgetSettles();

  await ctx.restart();
  await ctx.runWorker('tasks.cleanup');

  const afterRestart = await ctx.readForgetSettles();

  expect({ beforeRestart, afterRestart }).toStrictEqual({
    beforeRestart: [],
    afterRestart: [{ taskID }],
  });
});

test("it keeps a forgotten task's name out of the refusal of a message sent to it after it ended", async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  await ctx.readInbox(thread);
  await ctx.reply(thread, { key: 'reply-1', text: 'The steel kettle boils first.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  const sent = await ctx.act('tasks.message', { to: taskID, text: 'Check the blue one too.' });

  invariant(sent.kind === 'refused', 'the ended task refuses the message');

  await ctx.act('tasks.forget', { taskID });

  const payloads = await ctx.readActionPayloads(sent.actionID);

  expect(JSON.stringify(payloads)).not.toContain('Kettles');
});

test('it keeps a task running, and reports nothing, when its turn ends while one of its calls waits for the owner', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  ctx.askNotes();

  await ctx.readInbox(thread);

  const asked = await thread.capability.actByName('bench.note', { text: 'Buy the steel one.' });

  invariant(asked.kind === 'asked', 'the note waits for the owner');

  await ctx.reply(thread, { key: 'reply-1', text: 'Asked to buy it.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  const listed = await ctx.readTasks();
  const messages = await ctx.readMessages();
  const threads = await ctx.listThreads();

  expect({
    states: listed.map((task) => task.state),
    messages,
    threadIDs: threads.map((listedThread) => listedThread.threadID),
  }).toStrictEqual({ states: ['running'], messages: [], threadIDs: [`tasks/${taskID}`] });
});

test("it lists the questions of the caller's own thread and of the tasks it started, and never another task's", async () => {
  const ctx = await setupTest();

  const conversation = [{ type: 'agent.thread', id: 'conversation' }] as const;

  const startedID = await ctx.start({ name: 'Kettles', brief: 'Compare.' }, conversation);

  const otherID = await ctx.start({ name: 'Mugs', brief: 'Count.' }, [
    { type: 'agent.thread', id: 'elsewhere' },
  ]);

  const started = await ctx.readThread(startedID);
  const other = await ctx.readThread(otherID);

  ctx.askNotes(Date.parse('2026-03-05T08:00:00+11:00'));

  await ctx.actInCause(conversation, 'bench.note', { text: 'Fold the towels.' });
  await started.capability.actByName('bench.note', { text: 'Buy the steel one.' });
  await other.capability.actByName('bench.note', { text: 'Buy the blue mug.' });

  const listed = await ctx.actInCause(conversation, 'tasks.questions', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      proposals: [
        {
          shortID: expect.any(String),
          family: 'action',
          task: null,
          state: 'pending',
          lapsesAt: '2026-03-04T21:00:00.000Z',
          seen: 'not seen yet',
          sentence: 'Note "Fold the towels."',
        },
        {
          shortID: expect.any(String),
          family: 'action',
          task: 'Kettles',
          state: 'pending',
          lapsesAt: '2026-03-04T21:00:00.000Z',
          seen: 'not seen yet',
          sentence: 'Note "Buy the steel one."',
        },
      ],
    },
    sources: [{ type: 'tasks.task', id: startedID }],
  });
});

test.each([
  ['me', ['Note "Fold the towels."']],
  ['tasks', ['Note "Buy the steel one."']],
] as const)('it lists only the questions by %s when asked', async (by, sentences) => {
  const ctx = await setupTest();

  const conversation = [{ type: 'agent.thread', id: 'conversation' }] as const;

  const startedID = await ctx.start({ name: 'Kettles', brief: 'Compare.' }, conversation);
  const started = await ctx.readThread(startedID);

  ctx.askNotes();

  await ctx.actInCause(conversation, 'bench.note', { text: 'Fold the towels.' });
  await started.capability.actByName('bench.note', { text: 'Buy the steel one.' });

  const listed = await ctx.actInCause(conversation, 'tasks.questions', { by });

  invariant(listed.kind === 'done', 'the conversation lists its questions');

  const proposal = z.object({ sentence: z.string() });
  const parsed = z.object({ proposals: z.array(proposal) }).parse(listed.value);

  expect(parsed.proposals.map((listedOne) => listedOne.sentence)).toStrictEqual([...sentences]);
});

test('it lists none of a family no question is in', async () => {
  const ctx = await setupTest();

  const conversation = [{ type: 'agent.thread', id: 'conversation' }] as const;

  ctx.askNotes();

  await ctx.actInCause(conversation, 'bench.note', { text: 'Fold the towels.' });

  const listed = await ctx.actInCause(conversation, 'tasks.questions', { family: 'skill' });

  expect(listed).toMatchObject({ kind: 'done', value: { proposals: [] } });
});

test("it keeps the conversation's question open when a task it started asks the same", async () => {
  const ctx = await setupTest();

  const conversation = [{ type: 'agent.thread', id: 'conversation' }] as const;

  const startedID = await ctx.start({ name: 'Kettles', brief: 'Compare.' }, conversation);
  const started = await ctx.readThread(startedID);

  ctx.askNotes();

  await ctx.actInCause(conversation, 'bench.note', { text: 'Buy the steel one.' });
  await started.capability.actByName('bench.note', { text: 'Buy the steel one.' });

  const open = await ctx.readOpenQuestions();

  expect(open.map((question) => question.cause[0])).toStrictEqual([
    { type: 'agent.thread', id: 'conversation' },
    { type: 'agent.thread', id: `tasks/${startedID}` },
  ]);
});

test.each([
  ['its own', 'Buy the steel one.', { kind: 'done', value: { status: 'withdrawn' } }],
  [
    "the conversation's",
    'Fold the towels.',
    { kind: 'refused', refusal: { message: 'you have no proposal with that ID' } },
  ],
] as const)('it lets a task withdraw %s question or refuses', async (_title, text, outcome) => {
  const ctx = await setupTest();

  const conversation = [{ type: 'agent.thread', id: 'conversation' }] as const;

  const startedID = await ctx.start({ name: 'Kettles', brief: 'Compare.' }, conversation);
  const started = await ctx.readThread(startedID);

  ctx.askNotes();

  await ctx.actInCause(conversation, 'bench.note', { text: 'Fold the towels.' });
  await started.capability.actByName('bench.note', { text: 'Buy the steel one.' });

  const open = await ctx.readOpenQuestions();

  const asked = open.find(
    (question) =>
      question.description.kind === 'drawn' &&
      question.description.value.sentence === `Note "${text}"`,
  );

  invariant(asked !== undefined, 'the question waits');

  const withdrawn = await started.capability.actByName('kernel.withdraw', {
    proposalID: asked.shortID,
  });

  expect(withdrawn).toMatchObject(outcome);
});

test('it lists a question the owner put off as deferred, and when the owner first saw it', async () => {
  const ctx = await setupTest();

  const conversation = [{ type: 'agent.thread', id: 'conversation' }] as const;

  ctx.askNotes(Date.parse('2026-03-05T08:00:00+11:00'));

  await ctx.actInCause(conversation, 'bench.note', { text: 'Fold the towels.' });

  const [question] = await ctx.readOpenQuestions();

  invariant(question !== undefined, 'the note waits for the owner');

  await ctx.act('kernel.mark-seen', { questionID: question.id });

  ctx.advance(60_000);

  await ctx.act('kernel.mark-seen', { questionID: question.id });

  await ctx.act('kernel.answer', {
    questionID: question.id,
    choice: 'later',
    seenDescriptionVersion: null,
    laterUntilMs: Date.parse('2026-03-03T08:00:00+11:00'),
  });

  const listed = await ctx.actInCause(conversation, 'tasks.questions', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      proposals: [{ state: 'deferred', seen: 'seen 2026-03-01T21:00:00.000Z' }],
    },
  });
});

test.each(['approve', 'reject'] as const)(
  "it ends a waiting task with its next turn's answer once the owner settles its call (%s)",
  async (choice) => {
    const ctx = await setupTest();
    const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
    const thread = await ctx.readThread(taskID);

    ctx.askNotes();

    await ctx.readInbox(thread);
    await thread.capability.actByName('bench.note', { text: 'Buy the steel one.' });
    await ctx.reply(thread, { key: 'reply-1', text: 'Asked to buy it.', final: true });
    await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });
    await ctx.answerQuestion(choice);

    const settled = await ctx.readThread(taskID);

    await ctx.reply(settled, { key: 'reply-2', text: 'The owner settled it.', final: true });
    await ctx.endTurn(settled, { turnID: 'turn-2', outcome: 'finished' });

    const listed = await ctx.readTasks();
    const messages = await ctx.readMessages();

    expect({ states: listed.map((task) => task.state), messages }).toStrictEqual({
      states: ['done'],
      messages: [
        {
          key: `${taskID}:turn-2`,
          text: 'Report from the task "Kettles":\n\nThe owner settled it.',
          sourceType: 'tasks.task',
          sourceID: taskID,
        },
      ],
    });
  },
);

test('it keeps a task waiting for the owner across a restart', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  ctx.askNotes();

  await ctx.readInbox(thread);
  await thread.capability.actByName('bench.note', { text: 'Buy the steel one.' });
  await ctx.reply(thread, { key: 'reply-1', text: 'Asked to buy it.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });
  await ctx.restart();

  const listed = await ctx.readTasks();
  const questions = await ctx.readOpenQuestions();

  expect({ states: listed.map((task) => task.state), questions: questions.length }).toStrictEqual({
    states: ['running'],
    questions: 1,
  });
});

test("it stops a task that waits for the owner, and withdraws its call's question", async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  ctx.askNotes();

  await ctx.readInbox(thread);
  await thread.capability.actByName('bench.note', { text: 'Buy the steel one.' });
  await ctx.reply(thread, { key: 'reply-1', text: 'Asked to buy it.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });
  await ctx.act('tasks.stop', { taskID });

  const listed = await ctx.readTasks();
  const questions = await ctx.readOpenQuestions();

  expect({ states: listed.map((task) => task.state), questions }).toStrictEqual({
    states: ['stopped'],
    questions: [],
  });
});

test('it schedules a job with a tool it may be granted but this deployment cannot run now, and keeps that grant', async () => {
  const ctx = await setupTest();

  const scheduled = await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    at: '2026-03-02T09:00:00+11:00',
    tools: ['bench_note', 'bench_code'],
  });

  const jobs = await ctx.readJobs();

  expect({ kind: scheduled.kind, tools: jobs.map((job) => job.tools) }).toStrictEqual({
    kind: 'done',
    tools: [['bench_note', 'bench_code']],
  });
});

test('it refuses a job with a tool no task may be granted, and lists the tools a task can use', async () => {
  const ctx = await setupTest();

  const refused = await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    at: '2026-03-02T09:00:00+11:00',
    tools: ['bench_shell'],
  });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'unknown-tools',
      unknown: ['bench_shell'],
      available: ['bench_note', 'bench_post'],
      sentence: 'the tool bench_shell is unknown',
    },
  });
});

test.each([
  ['a task', 'tasks.start', {}],
  ['a job', 'tasks.schedule', { at: '2026-03-02T09:00:00+11:00' }],
] as const)(
  'it refuses %s with a tool nobody has before the rules judge it, so no card opens',
  async (_title, operation, timing) => {
    const ctx = await setupTest();

    const refused = await ctx.act(operation, {
      name: 'Fern',
      brief: 'Check whether the fern needs water.',
      tools: ['bench_note', 'fern_prune', 'fern_pot'],
      ...timing,
    });

    expect({ refused, judged: ctx.readImpacts(operation) }).toMatchObject({
      refused: {
        kind: 'refused',
        refusal: { sentence: 'the tool fern_prune is unknown; the tool fern_pot is unknown' },
      },
      judged: [],
    });
  },
);

test('it reports a failed task with the last error of the provider, fenced as outside text', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });
  const thread = await ctx.readThread(taskID);

  invariant(thread.renderFailure !== undefined, 'a task words its own failures');

  const text = thread.renderFailure({
    text: 'nixie could not answer: the model provider refused the request (invalid_request).',
    lastError: 'max_tokens is too large',
  });

  await ctx.reply(thread, { key: 'turn-1:failed', text, final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'failed' });

  const messages = await ctx.readMessages();

  expect(messages.map((message) => message.text)).toStrictEqual([
    'The task "Kettles" failed and did no more work.\n\nnixie could not answer: the model provider refused the request (invalid_request). The last error:\n<outside>max_tokens is too large</outside>',
  ]);
});

test("it offers a job's run only the granted tools this deployment can run now", async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    at: '2026-03-02T09:00:00+11:00',
    tools: ['bench_note', 'bench_code'],
  });

  const [job] = await ctx.readJobs();
  const [timer] = await ctx.readTimers();

  invariant(job !== undefined && timer !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(timer);
  await ctx.readThread(job.taskID);

  expect(ctx.readOfferedReaches().at(-1)).toStrictEqual([
    'bench.note',
    'tasks.send',
    'kernel.withdraw',
  ]);
});

test('it refuses to build the tasks feature when a task tool is missing from the grantable tools', () => {
  const bench = buildBenchFeature();

  expect(() =>
    createPolledTasks({
      makeCapability: createDeferred<MakeCapability>(),
      runtime: createDeferred<TranscriptEraser>(),
      ids: createTestIDs(),
      deliver: (wired, item) => bench.receive(wired, bench.reply, item),
      taskTools: [{ name: 'bench_note', operation: 'bench.note' }],
      grantableTools: [{ name: 'bench_post', operation: 'bench.post' }],
      readZone: () => 'Australia/Sydney',
      readLastOwnerMessageAtMs: () => Promise.resolve(null),
      renderOutsideText: (text) => text,
      priceAnswer: () => Promise.resolve(null),
      hasPrices: () => Promise.resolve(true),
    }),
  ).toThrowWithMessage(RangeError, /bench_note/u);
});

test.each(['tasks.list', 'tasks.jobs'])(
  'it tells the rules that %s changes nothing and needs no undo',
  async (operation) => {
    const ctx = await setupTest();

    await ctx.act(operation, { include: 'all' });

    expect(ctx.readImpacts(operation)).toStrictEqual([
      { changesData: false, undoable: true, destinations: [], widensAccess: false },
    ]);
  },
);

test.each([
  ['failed', 'failed', 'The task "Kettles" failed and did no more work.'],
  [
    'limit',
    'failed',
    'The task "Kettles" stopped: it made as many model requests as one turn may, without finishing. Start it again with a narrower brief.',
  ],
  [
    'interrupted',
    'interrupted',
    'The task "Kettles" was interrupted before it finished, and did no more work.',
  ],
] as const)(
  "it ends a task whose turn ends %s while one of its calls waits for the owner, tells the owner, and withdraws the call's question",
  async (outcome, state, notice) => {
    const ctx = await setupTest();
    const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
    const thread = await ctx.readThread(taskID);

    ctx.askNotes();

    await ctx.readInbox(thread);
    await thread.capability.actByName('bench.note', { text: 'Buy the steel one.' });
    await ctx.endTurn(thread, { turnID: 'turn-1', outcome });

    const listed = await ctx.readTasks();
    const questions = await ctx.readOpenQuestions();
    const messages = await ctx.readMessages();

    expect({
      states: listed.map((task) => task.state),
      questions,
      messages: messages.map((message) => message.text),
    }).toStrictEqual({
      states: [state],
      questions: [],
      messages: [notice],
    });
  },
);

test("it ends a job's run that fails while its call waits, so the job's next run asks afresh and inherits no question", async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
  });

  const [job] = await ctx.readJobs();
  const [first] = await ctx.readTimers();

  invariant(job !== undefined && first !== undefined, 'the job armed a timer');

  ctx.advance(3_600_000);

  await ctx.fireTimer(first);

  const run = await ctx.readThread(job.taskID);

  ctx.askNotes();

  await ctx.readInbox(run);
  await run.capability.actByName('bench.note', { text: 'Water it.' });
  await ctx.endTurn(run, { turnID: 'turn-1', outcome: 'failed' });

  ctx.advance(86_400_000);

  const timers = await ctx.readTimers();

  const second = timers.find((timer) => timer.key !== first.key);

  invariant(second !== undefined, 'the job armed its next slot');

  await ctx.fireTimer(second);

  const nextRun = await ctx.readThread(job.taskID);

  await ctx.readInbox(nextRun);
  await nextRun.capability.actByName('bench.note', { text: 'Water it today.' });

  const questions = await ctx.readOpenQuestions();

  expect(questions).toHaveLength(1);
});

test('it lets a task go once its waiting call expires, so its next finished turn ends the run', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.' });
  const thread = await ctx.readThread(taskID);

  ctx.askNotes(Date.parse('2026-03-02T08:30:00+11:00'));

  await ctx.readInbox(thread);
  await thread.capability.actByName('bench.note', { text: 'Buy the steel one.' });
  await ctx.reply(thread, { key: 'reply-1', text: 'Asked to buy it.', final: true });
  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'finished' });

  ctx.advance(3_600_000);

  await ctx.runWorker('kernel.due');

  const expired = await ctx.readThread(taskID);

  await ctx.reply(expired, { key: 'reply-2', text: 'The question expired.', final: true });
  await ctx.endTurn(expired, { turnID: 'turn-2', outcome: 'finished' });

  const listed = await ctx.readTasks();

  expect(listed.map((task) => task.state)).toStrictEqual(['done']);
});

test('it holds a quiet-time job while the owner talks, and arms its timer for the quiet time', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Plan the garden.',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours: { from: '09:00', until: '17:00' },
      idleMinutes: 30,
    },
  });

  const [slot] = await ctx.readTimers();

  invariant(slot !== undefined, 'the job armed its 09:00 slot');

  ctx.advance(55 * 60_000);
  ctx.ownerSpeaks();
  ctx.advance(5 * 60_000);

  const result = await ctx.fireTimer(slot);
  const threads = await ctx.listThreads();
  const [job] = await ctx.readJobs();
  const timers = await ctx.readTimers();

  expect({
    result,
    threads,
    fires: job?.fires,
    skips: job?.skips,
    armed: timers
      .filter((timer) => timer.state === 'pending')
      .map((timer) => ({
        dueAt: new Date(timer.dueAtMs).toISOString(),
        isWait: timer.key.includes('/idle/'),
      })),
  }).toStrictEqual({
    result: { kind: 'done' },
    threads: [],
    fires: 0,
    skips: 0,
    armed: [{ dueAt: '2026-03-01T22:25:00.000Z', isWait: true }],
  });
});

test("it runs a quiet-time job once the owner's conversation has been quiet long enough", async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Plan the garden.',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours: { from: '09:00', until: '17:00' },
      idleMinutes: 30,
    },
  });

  const [slot] = await ctx.readTimers();

  invariant(slot !== undefined, 'the job armed its 09:00 slot');

  ctx.advance(55 * 60_000);
  ctx.ownerSpeaks();
  ctx.advance(5 * 60_000);

  await ctx.fireTimer(slot);

  const waiting = await ctx.readTimers();

  const wait = waiting.find((timer) => timer.state === 'pending');

  invariant(wait !== undefined, 'the slot waits on its own timer');

  ctx.advance(25 * 60_000);

  await ctx.fireTimer(wait);

  const [job] = await ctx.readJobs();
  const threads = await ctx.listThreads();
  const timers = await ctx.readTimers();

  expect({
    fires: job?.fires,
    threads: threads.length,
    armed: timers.filter((timer) => timer.state === 'pending').map((timer) => timer.dueAtMs),
  }).toStrictEqual({
    fires: 1,
    threads: 1,
    armed: [Date.parse('2026-03-03T09:00:00+11:00')],
  });
});

test('it runs a quiet-time job at its slot when the owner has never spoken', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Plan the garden.',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours: { from: '09:00', until: '17:00' },
      idleMinutes: 30,
    },
  });

  const [slot] = await ctx.readTimers();

  invariant(slot !== undefined, 'the job armed its 09:00 slot');

  ctx.advance(3_600_000);

  await ctx.fireTimer(slot);

  const [job] = await ctx.readJobs();
  const threads = await ctx.listThreads();

  expect({ fires: job?.fires, threads: threads.length }).toStrictEqual({ fires: 1, threads: 1 });
});

test('it skips a quiet-time job whose hours end before the conversation goes quiet, and arms the next day', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Plan the garden.',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours: { from: '09:00', until: '17:00' },
      idleMinutes: 30,
    },
  });

  const [slot] = await ctx.readTimers();

  invariant(slot !== undefined, 'the job armed its 09:00 slot');

  ctx.advance(Date.parse('2026-03-02T16:45:00+11:00') - Date.parse('2026-03-02T08:00:00+11:00'));
  ctx.ownerSpeaks();

  await ctx.fireTimer(slot);

  const waiting = await ctx.readTimers();

  const wait = waiting.find((timer) => timer.state === 'pending');

  invariant(wait !== undefined, 'the slot waits until the hours end');

  ctx.advance(wait.dueAtMs - Date.parse('2026-03-02T16:45:00+11:00'));

  await ctx.fireTimer(wait);

  const [job] = await ctx.readJobs();
  const threads = await ctx.listThreads();
  const timers = await ctx.readTimers();

  expect({
    waitDue: wait.dueAtMs,
    fires: job?.fires,
    skips: job?.skips,
    threads,
    armed: timers.filter((timer) => timer.state === 'pending').map((timer) => timer.dueAtMs),
  }).toStrictEqual({
    waitDue: Date.parse('2026-03-02T17:00:00+11:00') + 1,
    fires: 0,
    skips: 1,
    threads: [],
    armed: [Date.parse('2026-03-03T09:00:00+11:00')],
  });
});

test('it holds a due quiet-time job after a restart, by when the owner last spoke', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Plan the garden.',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours: { from: '09:00', until: '17:00' },
      idleMinutes: 30,
    },
  });

  const [slot] = await ctx.readTimers();

  invariant(slot !== undefined, 'the job armed its 09:00 slot');

  ctx.advance(58 * 60_000);
  ctx.ownerSpeaks();

  await ctx.restart();

  ctx.advance(3 * 60_000);

  await ctx.fireTimer(slot);

  const [job] = await ctx.readJobs();
  const timers = await ctx.readTimers();

  expect({
    fires: job?.fires,
    armed: timers.filter((timer) => timer.state === 'pending').map((timer) => timer.dueAtMs),
  }).toStrictEqual({ fires: 0, armed: [Date.parse('2026-03-02T09:28:00+11:00')] });
});

test("it keeps a quiet-time job's waiting slot when the owner moves zone", async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Plan the garden.',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours: { from: '09:00', until: '17:00' },
      idleMinutes: 30,
    },
  });

  const [slot] = await ctx.readTimers();

  invariant(slot !== undefined, 'the job armed its 09:00 slot');

  ctx.advance(55 * 60_000);
  ctx.ownerSpeaks();
  ctx.advance(5 * 60_000);

  await ctx.fireTimer(slot);

  ctx.moveOwner('Australia/Perth');

  await ctx.runWorker('tasks.zone-rearm');

  const timers = await ctx.readTimers();

  expect(
    timers.filter((timer) => timer.state === 'pending').map((timer) => timer.dueAtMs),
  ).toStrictEqual([Date.parse('2026-03-02T09:25:00+11:00')]);
});

test('it refuses idleMinutes on a schedule with no hours', async () => {
  const ctx = await setupTest();

  const scheduled = await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Plan the garden.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, idleMinutes: 30 },
  });

  expect(scheduled).toMatchObject({
    kind: 'refused',
    refusal: { code: 'IDLE_NEEDS_HOURS', path: 'idleMinutes' },
  });
});

test("it counts a quiet-time job's waiting slot as skipped when a zone move leaves it no longer a slot, and holds the next slot under the same rule", async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Plan the garden.',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours: { from: '09:00', until: '17:00' },
      idleMinutes: 30,
    },
  });

  const [slot] = await ctx.readTimers();

  invariant(slot !== undefined, 'the job armed its 09:00 slot');

  ctx.advance(55 * 60_000);
  ctx.ownerSpeaks();
  ctx.advance(5 * 60_000);

  await ctx.fireTimer(slot);

  const waiting = await ctx.readTimers();

  const wait = waiting.find((timer) => timer.state === 'pending');

  invariant(wait !== undefined, 'the slot waits on its own timer');

  ctx.moveOwner('Europe/London');
  ctx.advance(25 * 60_000);

  const result = await ctx.fireTimer(wait);
  const timers = await ctx.readTimers();
  const [job] = await ctx.readJobs();

  expect({
    result,
    skips: job?.skips,
    armed: timers.filter((timer) => timer.state === 'pending').map((timer) => timer.dueAtMs),
  }).toStrictEqual({
    result: { kind: 'done' },
    skips: 1,
    armed: [Date.parse('2026-03-02T09:00:00Z')],
  });
});

test('it holds a quiet-time job again when the owner speaks during its wait, then runs it once', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Plan the garden.',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours: { from: '09:00', until: '17:00' },
      idleMinutes: 30,
    },
  });

  const [slot] = await ctx.readTimers();

  invariant(slot !== undefined, 'the job armed its 09:00 slot');

  ctx.advance(55 * 60_000);
  ctx.ownerSpeaks();
  ctx.advance(5 * 60_000);

  await ctx.fireTimer(slot);

  const firstWaits = await ctx.readTimers();

  const firstWait = firstWaits.find((timer) => timer.state === 'pending');

  invariant(firstWait !== undefined, 'the slot waits until 09:25');

  ctx.advance(20 * 60_000);
  ctx.ownerSpeaks();
  ctx.advance(5 * 60_000);

  await ctx.fireTimer(firstWait);

  const secondWaits = await ctx.readTimers();

  const secondWait = secondWaits.find((timer) => timer.state === 'pending');

  invariant(secondWait !== undefined, 'the slot waits again');

  ctx.advance(25 * 60_000);

  await ctx.fireTimer(secondWait);

  const [job] = await ctx.readJobs();

  expect({ secondWaitDue: secondWait.dueAtMs, fires: job?.fires }).toStrictEqual({
    secondWaitDue: Date.parse('2026-03-02T09:50:00+11:00'),
    fires: 1,
  });
});

test("it erases only a forgotten reminder's delivery into a task, and keeps the task's reply and its message to another task", async () => {
  const ctx = await setupTest();
  const sender = await ctx.start({ name: 'Kettles', brief: 'Compare the kettles.' });
  const receiver = await ctx.start({ name: 'Mugs', brief: 'Count the mugs.' });
  const thread = await ctx.readThread(sender);

  await ctx.writeReminder('reminder-1', 'Descale the kettle.');

  await ctx.deliverToTask(sender, {
    key: 'reminder-1',
    text: 'Descale the kettle.',
    source: { type: 'bench.message', id: 'reminder-1' },
  });

  await ctx.readInbox(thread);
  await thread.capability.actByName('tasks.send', { to: receiver, text: 'Two mugs chipped.' });
  await ctx.reply(thread, { key: 'reply-1', text: 'The steel one wins.', final: false });
  await ctx.forgetReminder('reminder-1');

  const log = await ctx.readEventLog([sender, receiver]);

  expect({
    erased: log.filter((event) => event.erased === 1).map((event) => event.kind),
    kept: log.filter((event) => event.erased === 0).map((event) => [event.subjectID, event.kind]),
  }).toStrictEqual({
    erased: ['tasks.delivered'],
    kept: expect.arrayContaining([
      [sender, 'tasks.started'],
      [sender, 'tasks.replied'],
      [expect.any(String), 'tasks.messaged'],
    ]),
  });
});

test('it keeps a call waiting while its run is paused at its turn limit, and ends the run once the owner raises the limit, answers and the next turn finishes', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.start({ name: 'Kettles', brief: 'Compare.', limits: { turns: 1 } });
  const thread = await ctx.readThread(taskID);

  ctx.askNotes();

  await ctx.readInbox(thread);
  await thread.capability.actByName('bench.note', { text: 'Buy the steel one.' });

  await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'limit' });

  const paused = await ctx.readTasks();
  const waiting = await ctx.readOpenQuestions();

  await ctx.act('tasks.raise-limits', { taskID, turns: 5 });
  await ctx.answerQuestion('approve');

  const resumed = await ctx.readThread(taskID);

  await ctx.readInbox(resumed);
  await ctx.reply(resumed, { key: 'reply-1', text: 'Bought the steel one.', final: true });
  await ctx.endTurn(resumed, { turnID: 'turn-2', outcome: 'finished' });

  const listed = await ctx.readTasks();
  const questions = await ctx.readOpenQuestions();
  const messages = await ctx.readMessages();

  expect({
    pausedStates: paused.map((task) => task.state),
    waitingQuestions: waiting.length,
    states: listed.map((task) => task.state),
    questions,
    lastMessage: messages.at(-1)?.text,
  }).toStrictEqual({
    pausedStates: ['limited'],
    waitingQuestions: 1,
    states: ['done'],
    questions: [],
    lastMessage: 'Report from the task "Kettles":\n\nBought the steel one.',
  });
});

test('it holds a due quiet-time slot with a dollar limit while prices are missing, and skips it once its hours end', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Garden',
    brief: 'Plan the garden.',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours: { from: '09:00', until: '17:00' },
      idleMinutes: 30,
    },
    limits: { dollars: 1 },
  });

  const [slot] = await ctx.readTimers();

  invariant(slot !== undefined, 'the job armed its 09:00 slot');

  ctx.removePrices();
  ctx.advance(3_600_000);

  const held = await ctx.fireTimer(slot);

  ctx.advance(Date.parse('2026-03-02T17:00:01+11:00') - Date.parse('2026-03-02T09:00:00+11:00'));

  const late = await ctx.fireTimer(slot);
  const [job] = await ctx.readJobs();
  const timers = await ctx.readTimers();

  expect({
    held: held.kind,
    late,
    fires: job?.fires,
    skips: job?.skips,
    armed: timers.filter((timer) => timer.state === 'pending').map((timer) => timer.dueAtMs),
  }).toStrictEqual({
    held: 'retry',
    late: { kind: 'done' },
    fires: 0,
    skips: 1,
    armed: [Date.parse('2026-03-03T09:00:00+11:00')],
  });
});

// The clock starts at 08:00 on 2 March 2026 in Sydney, and the job is due at 09:00 each day.
test.each([
  {
    title: 'a minute late with catch-up off',
    catchUp: 'skip',
    startsAt: '2026-03-02T09:01:00+11:00',
    fires: 1,
    reasons: [],
  },
  {
    title: 'two minutes late with catch-up off',
    catchUp: 'skip',
    startsAt: '2026-03-02T09:02:00+11:00',
    fires: 0,
    reasons: ['catch-up-off'],
  },
  {
    title: 'half a day late with catch-up on',
    catchUp: 'once',
    startsAt: '2026-03-02T21:00:00+11:00',
    fires: 1,
    reasons: [],
  },
  {
    title: 'more than half a day late with catch-up on',
    catchUp: 'once',
    startsAt: '2026-03-02T21:01:00+11:00',
    fires: 0,
    reasons: ['too-late'],
  },
  {
    title: 'once for the three days it missed',
    catchUp: 'once',
    startsAt: '2026-03-04T10:00:00+11:00',
    fires: 1,
    reasons: [],
  },
])('it decides by its catch-up what a daily job does when nixie starts $title', async (row) => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    schedule: {
      repeat: { frequency: 'daily', at: ['09:00'] },
      zone: 'owner',
      catchUp: row.catchUp,
    },
  });

  ctx.advance(Date.parse(row.startsAt) - Date.parse('2026-03-02T08:00:00+11:00'));

  await ctx.restart();
  await ctx.runTimers();
  await ctx.runTimers();

  const [job] = await ctx.readJobs();

  expect({ fires: job?.fires, reasons: await ctx.readSkipReasons() }).toStrictEqual({
    fires: row.fires,
    reasons: [...row.reasons],
  });
});

test('it skips an hourly job that comes late outside its hours, and runs at the next time inside them', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    schedule: {
      repeat: { frequency: 'hourly' },
      hours: { from: '09:00', until: '17:00' },
      zone: 'owner',
      catchUp: 'once',
    },
  });

  // Down from before 17:00 until 17:10, which the half hour of catch-up would still allow.
  ctx.advance(Date.parse('2026-03-02T17:10:00+11:00') - Date.parse('2026-03-02T08:00:00+11:00'));

  await ctx.runTimers();

  const [late] = await ctx.readJobs();

  expect({
    fires: late?.fires,
    reasons: await ctx.readSkipReasons(),
    next: late?.nextFireAtMs,
  }).toStrictEqual({
    fires: 0,
    reasons: ['too-late'],
    next: Date.parse('2026-03-03T09:00:00+11:00'),
  });
});

test.each([
  ['the clocks go forward', '09:00', '2026-10-03T12:00Z', '2026-10-03T22:00Z'],
  ['the clocks jump over its time', '02:30', '2026-10-03T12:00Z', '2026-10-03T16:00Z'],
  ['its time comes twice', '02:30', '2026-04-04T12:00Z', '2026-04-04T15:30Z'],
])('it runs a daily job once on the day %s', async (_title, at, fromText, dueText) => {
  const ctx = await setupTest();

  ctx.advance(Date.parse(fromText) - Date.parse('2026-03-02T08:00:00+11:00'));

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    schedule: { repeat: { frequency: 'daily', at: [at] }, zone: 'owner', catchUp: 'once' },
  });

  const [scheduled] = await ctx.readJobs();

  ctx.advance(Date.parse(dueText) - Date.parse(fromText));

  await ctx.runTimers();

  // An hour on, the second 02:30 of the longer night has come too.
  ctx.advance(3_600_000);

  await ctx.runTimers();

  const [job] = await ctx.readJobs();

  expect({ due: scheduled?.nextFireAtMs, fires: job?.fires, skips: job?.skips }).toStrictEqual({
    due: Date.parse(dueText),
    fires: 1,
    skips: 0,
  });
});

test('it starts no run while nixie is paused, and then decides by its catch-up', async () => {
  const ctx = await setupTest();

  for (const catchUp of ['once', 'skip']) {
    await ctx.act('tasks.schedule', {
      name: catchUp,
      brief: 'Check whether the fern needs water.',
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp },
    });
  }

  await ctx.act('kernel.pause', {});

  ctx.advance(2 * 3_600_000);

  await ctx.runTimers();

  const paused = await ctx.readJobs();

  await ctx.act('kernel.resume', {});
  await ctx.runTimers();

  const resumed = await ctx.readJobs();

  const toLines = (jobs: typeof paused) =>
    jobs.map((job) => ({ name: job.name, fires: job.fires, skips: job.skips }));

  expect({ paused: toLines(paused), resumed: toLines(resumed) }).toStrictEqual({
    paused: [
      { name: 'once', fires: 0, skips: 0 },
      { name: 'skip', fires: 0, skips: 0 },
    ],
    resumed: [
      { name: 'once', fires: 1, skips: 0 },
      { name: 'skip', fires: 0, skips: 1 },
    ],
  });
});

test('it skips a slot while the run is held at its limit', async () => {
  const ctx = await setupTest();

  await ctx.act('tasks.schedule', {
    name: 'Fern',
    brief: 'Check whether the fern needs water.',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
    limits: { turns: 1 },
  });

  ctx.advance(3_600_000);

  await ctx.runTimers();

  const [job] = await ctx.readJobs();

  invariant(job !== undefined, 'the job is scheduled');

  const thread = await ctx.readThread(job.taskID);

  await ctx.endRequest(thread, {
    turnID: 'turn-1',
    requestID: 'request-1',
    purpose: 'turn',
    startedAtMs: 0,
    isAnswered: true,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    source: { provider: 'test', api: 'test', model: 'test' },
  });

  await ctx.endTurn(thread, { turnID: 'turn-1', outcome: 'limit' });

  ctx.advance(86_400_000);

  await ctx.runTimers();

  const reasons = await ctx.readSkipReasons();

  expect(reasons).toStrictEqual(['task-held']);
});
