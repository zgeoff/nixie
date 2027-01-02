import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { buildMarket, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { buildBench, buildDesk, buildScripts, buildYard } from '../test-utils/index.ts';
import type { ScriptsScope } from '../test-utils/index.ts';
import { threads } from '../threads.ts';
import type { Step } from '../types.ts';

// An action's key, its operation and its input.
type Call = readonly [key: string, operation: string, input: object];

async function setupTest() {
  // How each action that the script asked for ended, in one word.
  const kernelPorts = createKernelPorts();
  const results: string[] = [];
  const script: { calls: readonly Call[] } = { calls: [] };

  // The names in the bench's column, which a test may change.
  const table: { bench: readonly string[] } = {
    bench: ['yard.plant', 'yard.dig', 'what market brings'],
  };

  const bench = buildBench({});
  const desk = buildDesk({ model: () => Promise.resolve({ text: '' }) });

  const scripts = buildScripts(async (step: Step<ScriptsScope>) => {
    for (const call of script.calls) {
      const result = await step.act(...call);

      results.push(result.kind);
    }

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === 'user',
    operationsFor: (kind) => (kind === 'bench' ? table.bench : []),
    isKindNamed: (kind) => kind !== 'scripts',
    wakeLimit: { times: 4 },
  });

  const yard = buildYard({
    dig: (bed) => Promise.resolve(`dug ${bed}`),
    fetch: (page) => Promise.resolve(page),
    plant: () => {},
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: [bench.feature, scripts.feature, desk.feature, yard, buildMarket()],
    services: [service],
    actors: [
      { id: 'user', label: 'User' },
      { id: 'assistant', label: 'Assistant' },
    ],
    workers: 'running',
  });

  return {
    script,
    results,
    table,
    openJob: () =>
      host.write(bench.feature, (tx) => bench.work.open(tx.wired, { id: 'job', cause: [] })),

    // Opens the thread of a script that another thread started.
    openScript: (startedBy?: string, id = 'script') =>
      host.write(scripts.feature, (tx) =>
        scripts.work.open(tx.wired, {
          id,
          cause: [],
          ...(startedBy === undefined ? {} : { startedBy }),
        }),
      ),
    openStall: () =>
      host.capability().actByName('market.open', { name: 'stall', words: ['greet'] }),
    runScript: async () => {
      await host.capability().actByName('desk.post', { threadID: 'script', words: 'go on' });

      await waitForQuiet();
      await waitForQuiet();
    },
  };
}

test('it gives a script the column of the thread that started it, by the table as it is at each step', async () => {
  const ctx = await setupTest();

  await ctx.openJob();
  await ctx.openScript('job');

  ctx.script.calls = [
    ['a', 'yard.plant', { seed: 'peas' }],
    ['b', 'yard.dig', { bed: 'north' }],
  ];

  await ctx.runScript();

  ctx.table.bench = ['yard.dig'];

  ctx.script.calls = [
    ['c', 'yard.plant', { seed: 'peas' }],
    ['d', 'yard.dig', { bed: 'north' }],
  ];

  await ctx.runScript();

  expect(ctx.results).toStrictEqual(['done', 'done', 'unreachable', 'done']);
});

test('it gives a script that another script started the column of the thread that started the first', async () => {
  const ctx = await setupTest();

  await ctx.openJob();
  await ctx.openScript('job', 'outer');
  await ctx.openScript('outer');

  ctx.script.calls = [['a', 'yard.plant', { seed: 'peas' }]];

  await ctx.runScript();

  expect(ctx.results).toStrictEqual(['done']);
});

test('it lets a script use an operation that a feature brought, with no row for it', async () => {
  const ctx = await setupTest();

  await ctx.openStall();
  await ctx.openJob();
  await ctx.openScript('job');

  ctx.script.calls = [['a', 'stall.greet', {}]];

  await ctx.runScript();

  expect(ctx.results).toStrictEqual(['done']);
});

test('it refuses to open the thread of a script that no thread started', async () => {
  const ctx = await setupTest();

  await expect(ctx.openScript()).rejects.toThrowWithMessage(Error, /follows its starter/u);
});
