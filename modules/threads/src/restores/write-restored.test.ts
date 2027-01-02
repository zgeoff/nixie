import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildBench, buildDesk, buildYard } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  // The keys that the next steps plant peas under. isHung keeps a step from ever ending.
  // hangsFirst keeps it from taking what woke it.
  // retryAtMs ends a step with its turn open until then.
  const script: {
    keys: readonly string[];
    isHung: boolean;
    hangsFirst: boolean;
    retryAtMs: number | null;
  } = {
    keys: [],
    isHung: false,
    hangsFirst: false,
    retryAtMs: null,
  };

  const hung = Promise.withResolvers<void>();
  let kernelPorts: ReturnType<typeof createKernelPorts>;

  const createParts = () => {
    kernelPorts = createKernelPorts();

    const desk = buildDesk({ model: () => Promise.resolve({ text: '' }) });

    const bench = buildBench({
      runStep: async (step) => {
        if (script.hangsFirst) {
          hung.resolve();

          await Promise.withResolvers<void>().promise;
        }

        const unread = await step.unread();

        await step.commit((tx) => tx.take(unread));

        for (const key of script.keys) {
          await step.act(key, 'yard.plant', { seed: 'peas' });
        }

        if (script.isHung) {
          hung.resolve();

          await Promise.withResolvers<void>().promise;
        }

        return script.retryAtMs === null
          ? undefined
          : { nextAtMs: script.retryAtMs, isTurnOpen: true };
      },
    });

    const yard = buildYard({
      dig: (bed) => Promise.resolve(bed),
      fetch: (page) => Promise.resolve(page),
      plant: () => {},
    });

    const service = threads.create({
      capability: kernelPorts.capability,
      worker: assistant.id,
      isUserMessage: (id) => id === user.id,
      operationsFor: () => ['yard.plant'],
      isKindNamed: () => true,
      wakeLimit: { times: 4 },
    });

    return { desk, bench, service, features: [desk.feature, bench.feature, yard] };
  };

  const first = createParts();

  const host = await startTestHost({
    get ports() {
      return kernelPorts;
    },
    features: first.features,
    services: [first.service],
    actors: [user, assistant],
    policy: (_wired, action) =>
      Promise.resolve({
        kind: action.operation === 'yard.plant' ? 'ask' : 'allow',
        reason: { text: 'the garden has rules', credits: [] },
      }),
  });

  const running = { host, parts: first };

  const act = (operation: string, input: object) =>
    running.host.capability().actByName(operation, input);

  return {
    script,
    hung: hung.promise,

    // Opens a thread, with a run, and lets it step on a message.
    startJob: async (id: string) => {
      const bench = running.parts.bench;

      await running.host.write(bench.feature, async (tx) => {
        await bench.work.open(tx.wired, { id, cause: [] });
        await bench.work.begin(tx.wired, id, { run: { type: 'bench.job', id: `run-${id}` } });
      });

      await act('desk.post', { threadID: id, words: 'go on' });
    },

    // Opens a thread that has no run, with a message to step on.
    openChat: async (id: string) => {
      const bench = running.parts.bench;

      await running.host.write(bench.feature, (tx) => bench.work.open(tx.wired, { id, cause: [] }));

      await act('desk.post', { threadID: id, words: 'go on' });
    },
    step: () => running.host.runWorker('threads.bench-1'),
    finish: (id: string) => {
      const bench = running.parts.bench;

      return running.host.write(bench.feature, (tx) => bench.work.finish(tx.wired, id));
    },
    crash: async () => {
      const parts = createParts();
      const crashed = running.host.crash(parts.features, [parts.service]);

      running.parts = parts;

      running.host = await crashed;
    },
    restore: (copyID: string, takenAtMs: number) =>
      running.host.writeRestored({ copyID, takenAtMs }),
    resume: () => act('kernel.resume', {}),
    readRestored: async () => {
      const read = await act('threads.read-restored', {});

      return read.kind === 'done' ? read.value : read;
    },
  };
}

test('it lists a thread with a started step, and one with neither a run nor a step by its pending actions', async () => {
  const ctx = await setupTest();

  ctx.script.keys = ['a', 'b'];

  await ctx.startJob('done');
  await ctx.step();
  await ctx.finish('done');

  ctx.script.keys = [];
  ctx.script.isHung = true;

  await ctx.startJob('cut');

  void ctx.step();

  await ctx.hung;

  await ctx.crash();
  await ctx.restore('copy-1', 500);

  const restored = await ctx.readRestored();

  expect(restored).toStrictEqual({
    copiedAtMs: 500,
    threads: [
      { threadID: 'cut', kind: 'bench', hasOpenRun: true, hasOpenStep: true, openActions: 0 },
      { threadID: 'done', kind: 'bench', hasOpenRun: false, hasOpenStep: false, openActions: 2 },
    ],
  });
});

test('it lists a step that was cut before it took what woke it', async () => {
  const ctx = await setupTest();

  ctx.script.hangsFirst = true;

  await ctx.startJob('cut');

  void ctx.step();

  await ctx.hung;

  await ctx.crash();
  await ctx.restore('copy-1', 500);

  const restored = await ctx.readRestored();

  expect(restored).toMatchObject({ threads: [{ threadID: 'cut', hasOpenStep: true }] });
});

test('it lists the same threads after the resume, a later step and a restart', async () => {
  const ctx = await setupTest();

  await ctx.startJob('job');
  await ctx.restore('copy-1', 500);

  const before = await ctx.readRestored();

  await ctx.resume();
  await ctx.step();
  await ctx.finish('job');
  await ctx.crash();

  expect({ before, after: await ctx.readRestored() }).toStrictEqual({
    before: {
      copiedAtMs: 500,
      threads: [
        { threadID: 'job', kind: 'bench', hasOpenRun: true, hasOpenStep: false, openActions: 0 },
      ],
    },
    after: before,
  });
});

test('it lists what a restore cut when the user resumes at once', async () => {
  const ctx = await setupTest();

  await ctx.startJob('job');
  await ctx.restore('copy-1', 500);
  await ctx.resume();

  const restored = await ctx.readRestored();

  expect(restored).toMatchObject({ copiedAtMs: 500, threads: [{ threadID: 'job' }] });
});

test('it lists a thread whose turn waited to go on, with no run', async () => {
  const ctx = await setupTest();

  ctx.script.retryAtMs = 60_000;

  await ctx.openChat('chat');
  await ctx.step();
  await ctx.restore('copy-1', 500);

  const restored = await ctx.readRestored();

  expect(restored).toMatchObject({
    threads: [{ threadID: 'chat', hasOpenRun: false, hasOpenStep: true }],
  });
});

test('it answers null for a store that was never restored', async () => {
  const ctx = await setupTest();
  const restored = await ctx.readRestored();

  expect(restored).toBeNull();
});
