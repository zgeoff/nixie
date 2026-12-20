import { onTestFinished } from 'bun:test';
import { AGENT_SUBJECTS } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import { createTestIDs, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { modelLoop } from '@heynixie/model-loop';
import { buildScriptedProvider, buildScriptedSurface } from '@heynixie/model-loop/test-utils';
import { timers } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { buildNixieTasks } from '../build-nixie-tasks.ts';

const OWNER = { id: 'owner', label: 'Owner' };

// The tasks pool on the model loop with two slots, beside a garden whose commits touch nothing of
// the tasks. One slot holds a running task's request open, so only the other slot lists the pool,
// once a round, and each list records the clock's time since the start.
export async function startTaskPoolHost() {
  const garden = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed' } },
    migrations: [],
  });

  const weedings = garden.projection({
    name: 'weedings',
    version: '1',
    kinds: ['garden.weeded'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  const weedPort = garden.port(async (tx) => {
    await tx.append({ kind: 'garden.weeded', subject: tx.newSubject('garden.bed') });
  });

  const gardening = garden.feature({ operations: {}, projections: [weedings] });

  const tasked = buildNixieTasks({
    deliver: () => Promise.resolve({ kind: 'accepted', receipt: 'delivered' }),
    taskTools: [],
    grantableTools: [],
    system: (task) => task.name,
    readZone: () => 'UTC',
    readLastOwnerMessageAtMs: () => Promise.resolve(null),
    prices: { priceAnswer: () => Promise.resolve(null), hasPrices: () => Promise.resolve(false) },
    ids: createTestIDs(),
  });

  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  const scripted = buildScriptedProvider();

  scripted.push({
    text: 'Sorting.',
    gate: gate.promise,
    when: () => {
      entered.resolve();

      return true;
    },
  });

  const listedAtMs: number[] = [];
  const clock = { sinceStartMs: () => 0 };

  const loop = modelLoop({
    provider: scripted.provider,
    threads: [],
    pools: [
      {
        ...tasked.pool,
        slots: 2,
        list: (wired) => {
          listedAtMs.push(clock.sinceStartMs());

          return tasked.pool.list(wired);
        },
      },
    ],
    tools: buildScriptedSurface([]).tools,
    system: '',
    timeZone: 'UTC',
    ownerName: 'Robin',
  });

  const startMs = Date.parse('2026-03-02T08:00:00Z');

  const testHost = await startTestHost({
    startMs,
    coreSubjects: [AGENT_SUBJECTS],
    features: [tasked.feature, loop.feature, gardening],
    services: [timers.create()],
    workers: 'running',
  });

  onTestFinished(async () => {
    gate.resolve();

    await testHost.host.stop();
  });

  clock.sinceStartMs = () => testHost.clock.now() - startMs;

  tasked.bindRuntime(loop.runtime);
  tasked.bindCapability((_reach, cause) => testHost.host.capability(OWNER, [], { cause }));

  const started = await testHost
    .capability(['tasks.start'])
    .act('tasks.start', { name: 'Sort the photos', brief: 'Sort the holiday photos.' });

  invariant(started.kind === 'done', `the start ended ${started.kind}`);

  const taskID = started.value.taskID;

  await entered.promise;
  await waitForQuiet();

  return {
    readListedAtMs: () => [...listedAtMs],

    // Meters a request of the running task through its thread, which commits on its run alone.
    meterRun: () =>
      testHost.host.writePorts(async (wired) => {
        const [thread] = await tasked.pool.list(wired);

        invariant(thread?.requestEnded !== undefined, 'the running task meters its requests');

        await thread.requestEnded(wired, {
          turnID: 'turn-1',
          requestID: 'request-1',
          startedAtMs: testHost.clock.now(),
          purpose: 'turn',
          isAnswered: true,
          usage: null,
          source: null,
        });
      }),
    weed: () => testHost.host.writePorts((wired) => weedPort(wired)),
    pauseTask: () =>
      testHost
        .capability(['kernel.pause'])
        .act('kernel.pause', { only: { type: 'tasks.task', id: taskID } }),
    resumeTask: () =>
      testHost
        .capability(['kernel.resume'])
        .act('kernel.resume', { only: { type: 'tasks.task', id: taskID } }),

    // Waits until every loop sleeps before and after the move, so each round shows its own time.
    advance: async (durationMs: number) => {
      await waitForQuiet();

      testHost.clock.advance(durationMs);

      await waitForQuiet();
    },
  };
}
