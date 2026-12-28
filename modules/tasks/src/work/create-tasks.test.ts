import { expect, test } from 'bun:test';
import { agent, createModelWords } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { startTestDistribution } from '@heynixie/test-distribution';
import { threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { seedSettingsFault } from '../test-utils/seed-settings-fault.ts';
import { createTasks } from './create-tasks.ts';
import { readOpenRuns } from './state/read-open-runs.ts';
import { buildMockTasksOptions } from './test-utils/build-mock-tasks-options.ts';

async function setupTest() {
  const scripted = buildScriptedProvider();

  // Tasks with the services they run on, and a model that is never chosen.
  const createParts = () => {
    const tasks = createTasks(buildMockTasksOptions());

    const service = threads.create({
      actorID: 'assistant',
      userID: 'owner',
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: tasks.readWakeLimit, tells: 'conversation' },
    });

    const running = agent.create({
      harness: () => scripted.provider,
      model: {
        readModel: () =>
          Promise.resolve({ kind: 'model', provider: null, text: 'No model is chosen yet.' }),
      },
      scrubber: { scrubText: (text) => text, scanText: () => null },
      watchedThreadID: 'conversation',
      startsLoaded: 'all',
      surfaces: [],
      readContext: () => Promise.resolve([]),
      words: createModelWords({ readZone: () => Promise.resolve('UTC'), files: null }),
      ownerName: 'Robin',
      appVersion: '2.0.0',
      outage: null,
    });

    return { tasks, services: [service, running] };
  };

  const first = createParts();

  const current = {
    tasks: first.tasks,
    host: await startTestHost({ features: [first.tasks.feature], services: first.services }),
  };

  const you = () => current.host.capability(['tasks.read-wake-limit', 'tasks.set-wake-limit']);

  // What the user reads, and what threads get.
  const read = async () => {
    const shown = await you().act('tasks.read-wake-limit', {});
    const times = await current.host.host.readPorts((wired) => current.tasks.readWakeLimit(wired));

    return { shown: shown.kind === 'done' ? shown.value : shown, times };
  };

  // Each start reads the log's first event, which in a real log is no change of a setting.
  await read();

  return {
    read,
    set: (times: number) => you().act('tasks.set-wake-limit', { times }),
    leaveFault: (fault: 'skipped' | 'damaged') => seedSettingsFault(current.host.store, fault),
    restart: async () => {
      const next = createParts();

      current.host = await current.host.restart([next.tasks.feature], next.services);

      current.tasks = next.tasks;
    },
  };
}

test('it recovers missing task stops and transcript cleanup once after restoring a legacy copy with later keys', async () => {
  const current: { feature?: ReturnType<typeof createTasks>['feature'] } = {};

  const ctx = await startTestDistribution((given) => {
    const tasks = createTasks(
      buildMockTasksOptions({
        threadID: given.threadID,
        isOwner: (actor) => actor.id === given.owner.id,
      }),
    );

    const feature = tasks.feature;

    current.feature = feature;

    return {
      features: [
        {
          ...feature,
          operations: {
            'tasks.create': feature.operations['tasks.create'],
            'tasks.send': feature.operations['tasks.send'],
          },
        },
      ],
    };
  });

  const running = await ctx.owner.act('tasks.create', { name: 'Peas', brief: 'Sow peas.' });

  const resting = await ctx.owner.act('tasks.create', {
    name: 'Beans',
    brief: 'Sow beans.',
    ongoing: true,
  });

  const asker = await ctx.owner.act('tasks.create', { name: 'Mint', brief: 'Sow mint.' });

  invariant(current.feature, 'tasks started');

  const [run] = await ctx.kernel.read(current.feature, (tx) => readOpenRuns(tx, running.taskID));
  const [waiting] = await ctx.kernel.read(current.feature, (tx) => readOpenRuns(tx, asker.taskID));

  invariant(run && waiting, 'both one-off tasks have open runs');

  const caller = ctx.kernel.capability(['tasks.send'], {
    cause: [
      { type: 'tasks.task', id: asker.taskID },
      { type: 'tasks.run', id: waiting.run_id },
      { type: 'threads.thread', id: waiting.thread_id },
    ],
  });

  const sent = await caller.act('tasks.send', {
    to: running.taskID,
    text: 'Which bed is free?',
    asks: true,
  });

  invariant(sent.kind === 'done', 'the task asked its question');

  // The later keys erase both tasks, but the legacy copy lacks the stops and cleanup events.
  await ctx.kernel.write(current.feature, async (tx) => {
    await tx.forget({ type: 'tasks.task', id: running.taskID });
    await tx.forget({ type: 'tasks.task', id: resting.taskID });
  });

  await ctx.kernel.writeRestored({ copyID: 'older-copy', takenAtMs: ctx.kernel.clock.now() });
  await ctx.restart();
  await ctx.advanceTo(5000);
  await ctx.restart();
  await ctx.advanceTo(10_000);

  const log = await ctx.kernel.readOpenedLog();

  const notices = log.filter(
    (event) =>
      event.envelope.kind === 'threads.delivered' &&
      event.envelope.clear['type'] === 'tasks.askEnded',
  );

  const notice = z.object({ value: z.json() });

  const delivered = notices.map((event) => ({
    threadID: event.envelope.clear['threadID'],
    wakes: event.envelope.clear['wakes'],
    value: notice.parse(JSON.parse(event.texts[0] ?? 'null')).value,
  }));

  expect(delivered).toStrictEqual([
    { threadID: waiting.thread_id, wakes: true, value: { name: null, state: 'forgotten' } },
  ]);

  const envelopes = log.map((event) => event.envelope);
  const finished = envelopes.filter((envelope) => envelope.kind === 'threads.finished');

  const cleanup = envelopes.filter(
    (envelope) =>
      envelope.kind === 'tasks.run-ended' || envelope.kind.startsWith('tasks.transcript-'),
  );

  expect(finished.map((envelope) => envelope.subject.id)).toIncludeSameMembers([
    run.thread_id,
    `tasks/${resting.taskID}`,
  ]);

  const events = cleanup.map((event) => [event.kind, event.subject.id, event.clear]);

  expect(events).toStrictEqual([
    ['tasks.run-ended', run.run_id, { outcome: 'stopped' }],
    ['tasks.transcript-queued', run.run_id, { threadID: run.thread_id }],
    ['tasks.transcript-erased', run.run_id, { threadID: run.thread_id }],
  ]);
});

test('it lets threads wake each other 20 times in a row until the user sets a number', async () => {
  const ctx = await setupTest();
  const limit = await ctx.read();

  expect(limit).toStrictEqual({ shown: { times: 20, isDamaged: false }, times: 20 });
});

test('it holds a number that the user sets at once, and after a restart', async () => {
  const ctx = await setupTest();

  await ctx.set(3);

  const set = await ctx.read();

  await ctx.restart();

  const restarted = await ctx.read();

  const held = { shown: { times: 3, isDamaged: false }, times: 3 };

  expect({ set, restarted }).toStrictEqual({ set: held, restarted: held });
});

test.each([0, 1.5, 1001])('it refuses to let threads wake each other %p times', async (times) => {
  const ctx = await setupTest();
  const refused = await ctx.set(times);
  const limit = await ctx.read();

  expect({ kind: refused.kind, times: limit.times }).toStrictEqual({ kind: 'invalid', times: 20 });
});

test('it goes back to 20 while the number that the user set is damaged, until they set one again', async () => {
  const ctx = await setupTest();

  await ctx.set(900);
  await ctx.leaveFault('damaged');
  await ctx.restart();

  const damaged = await ctx.read();

  await ctx.set(5);

  const again = await ctx.read();

  expect({ damaged, again }).toStrictEqual({
    damaged: { shown: { times: 20, isDamaged: true }, times: 20 },
    again: { shown: { times: 5, isDamaged: false }, times: 5 },
  });
});

test('it goes back to 20 while nixie missed a change, until the user sets a number again', async () => {
  const ctx = await setupTest();

  await ctx.set(900);
  await ctx.leaveFault('skipped');

  const missed = await ctx.read();

  await ctx.set(5);

  const again = await ctx.read();

  expect({ missed, again }).toStrictEqual({
    missed: { shown: { times: 20, isDamaged: true }, times: 20 },
    again: { shown: { times: 5, isDamaged: false }, times: 5 },
  });
});

test('it goes back to 20 for damage that comes after a restart healed an earlier fault', async () => {
  const ctx = await setupTest();

  await ctx.leaveFault('skipped');
  await ctx.set(900);
  await ctx.restart();
  await ctx.set(800);
  await ctx.set(700);
  await ctx.leaveFault('damaged');
  await ctx.restart();

  const limit = await ctx.read();

  expect(limit).toStrictEqual({ shown: { times: 20, isDamaged: true }, times: 20 });
});
