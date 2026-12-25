import { expect, test } from 'bun:test';
import { SendRefusedError } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { buildMarket, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { buildBench, buildDesk, buildScripts, buildYard } from '../test-utils/index.ts';
import type { BenchScope, ScriptsScope } from '../test-utils/index.ts';
import { threads } from '../threads.ts';
import type { NewRun, Step } from '../types.ts';

// An action's key, its operation and its input.
type Call = readonly [key: string, operation: string, input: object];

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const planted: string[] = [];

  // Runs inside the transaction of each planting.
  const hooks = {
    onPlant: (): void => {},
    onDig: (): void => {},
    onFetch: (): Promise<void> => Promise.resolve(),
  };

  // How each action that a step asked for ended, in one word.
  const results: string[] = [];

  // The actions that the next steps ask for, by their runner. The bench has a column, and scripts follow
  // whoever started them. isHung keeps a step from ever ending.
  const script: { bench: readonly Call[]; scripts: readonly Call[]; isHung: boolean } = {
    bench: [],
    scripts: [],
    isHung: false,
  };

  const hung = Promise.withResolvers<void>();

  const runCalls = async (step: Pick<Step, 'act'>, calls: readonly Call[]) => {
    for (const call of calls) {
      const result = await step.act(...call);

      const ending =
        result.kind === 'over-limit'
          ? `over-limit ${result.operation} ${String(result.max)}`
          : result.kind;

      results.push(ending);
    }

    if (script.isHung) {
      hung.resolve();

      await Promise.withResolvers<void>().promise;
    }
  };

  // The names in the bench's column, which a test may change.
  const table: { bench: readonly string[] } = {
    bench: ['yard.plant', 'yard.dig', 'yard.fetch', 'what market brings'],
  };

  const createParts = () => {
    const bench = buildBench({
      runStep: async (step: Step<BenchScope>) => {
        await runCalls(step, script.bench);

        const unread = await step.unread();

        await step.commit((tx) => tx.take(unread));
      },
    });

    const scripts = buildScripts(async (step: Step<ScriptsScope>) => {
      await runCalls(step, script.scripts);

      const unread = await step.unread();

      await step.commit((tx) => tx.take(unread));
    });

    const service = threads.create({
      actorID: assistant.id,
      userID: user.id,
      operationsFor: (kind) => (kind === 'bench' ? table.bench : []),
      isKindNamed: (kind) => kind !== 'scripts',
      wakeLimit: { times: 4, tells: 'job' },
    });

    const yard = buildYard({
      dig: (bed) => {
        hooks.onDig();

        return bed === 'rock'
          ? Promise.reject(new Error('the spade broke'))
          : Promise.resolve(`dug ${bed}`);
      },

      // The service has no page that is gone, and changed something before it failed on a torn one.
      fetch: async (page) => {
        await hooks.onFetch();

        if (page === 'gone') {
          throw new SendRefusedError('no such page', { changed: 'nothing' });
        }

        if (page === 'torn') {
          throw new SendRefusedError('the page tore', { changed: 'unknown' });
        }

        return page;
      },
      plant: (seed) => {
        hooks.onPlant();
        planted.push(seed);
      },
    });

    const desk = buildDesk({ model: () => Promise.resolve({ text: '' }) });
    const features = [bench.feature, scripts.feature, desk.feature, yard, buildMarket()];

    return { bench, scripts, service, features };
  };

  const first = createParts();

  const host = await startTestHost({
    features: first.features,
    services: [first.service],
    actors: [user, assistant],

    // The rules refuse weeds and ask about an oak.
    policy: (_wired, action) => {
      const input = JSON.stringify(action.input);
      const reason = { text: 'the garden has rules', credits: [] };

      if (input.includes('weeds')) {
        return Promise.resolve({ kind: 'deny', reason });
      }

      return Promise.resolve({ kind: input.includes('oak') ? 'ask' : 'allow', reason });
    },
    workers: 'running',
  });

  const running = { host, parts: first };

  return {
    script,
    results,
    hung: hung.promise,
    table,
    planted,
    hooks,
    settle: async () => {
      await waitForQuiet();
      await waitForQuiet();
    },

    // Opens the job of the bench with a run that has these limits.
    start: async (limits: Pick<NewRun, 'maxActions' | 'operations'>) => {
      const bench = running.parts.bench;

      await running.host.write(bench.feature, async (tx) => {
        await bench.work.open(tx.wired, { id: 'job', cause: [] });

        await bench.work.begin(tx.wired, 'job', {
          run: { type: 'bench.job', id: 'run-1' },
          ...limits,
        });
      });
    },

    // Opens the thread of a script that another thread started.
    startScript: (id: string, startedBy?: string) => {
      const scripts = running.parts.scripts;

      return running.host.write(scripts.feature, (tx) =>
        scripts.work.open(tx.wired, {
          id,
          cause: [],
          ...(startedBy === undefined ? {} : { startedBy }),
        }),
      );
    },
    finishJob: () => {
      const bench = running.parts.bench;

      return running.host.write(bench.feature, (tx) =>
        bench.work.finish(tx.wired, 'job', { leave: 'ended' }),
      );
    },
    wake: (threadID: string) =>
      running.host.capability().actByName('desk.post', { threadID, words: 'go on' }),
    advance: (waitMs: number) => {
      running.host.clock.advance(waitMs);
    },
    openStall: () =>
      running.host.capability().actByName('market.open', { name: 'stall', words: ['greet'] }),
    crash: async () => {
      const parts = createParts();
      const crashed = running.host.crash(parts.features, [parts.service]);

      running.parts = parts;

      running.host = await crashed;
    },
  };
}

test('it refuses the call one past the limit of its run and never runs it, and goes on with the others', async () => {
  const ctx = await setupTest();

  ctx.script.bench = [
    ['a', 'yard.plant', { seed: 'peas' }],
    ['b', 'yard.plant', { seed: 'beans' }],
    ['c', 'yard.plant', { seed: 'leeks' }],
    ['d', 'yard.dig', { bed: 'north' }],

    // The same key never counts again.
    ['a', 'yard.plant', { seed: 'peas' }],
  ];

  await ctx.start({ maxActions: { 'yard.plant': 2 } });
  await ctx.wake('job');
  await ctx.settle();

  expect({ results: ctx.results, planted: ctx.planted }).toStrictEqual({
    results: ['done', 'done', 'over-limit yard.plant 2', 'done', 'done'],
    planted: ['peas', 'beans'],
  });
});

test('it counts no call that came back invalid', async () => {
  const ctx = await setupTest();

  ctx.script.bench = [
    ['a', 'yard.plant', { seeds: 'peas' }],
    ['b', 'yard.plant', { seed: 'beans' }],
  ];

  await ctx.start({ maxActions: { 'yard.plant': 1 } });
  await ctx.wake('job');
  await ctx.settle();

  expect(ctx.results).toStrictEqual(['invalid', 'done']);
});

test('it counts no call that came back with an error, or that the rules denied', async () => {
  const ctx = await setupTest();

  ctx.script.bench = [
    ['a', 'yard.dig', { bed: 'rock' }],
    ['b', 'yard.dig', { bed: 'weeds' }],
    ['c', 'yard.dig', { bed: 'north' }],
    ['d', 'yard.dig', { bed: 'south' }],
  ];

  await ctx.start({ maxActions: { 'yard.dig': 1 } });
  await ctx.wake('job');
  await ctx.settle();

  expect(ctx.results).toStrictEqual(['failed', 'denied', 'done', 'over-limit yard.dig 1']);
});

test('it counts no call whose send failed while the step waited for it', async () => {
  const ctx = await setupTest();

  ctx.script.bench = [
    ['a', 'yard.fetch', { page: 'gone' }],
    ['b', 'yard.fetch', { page: 'ferns' }],
    ['c', 'yard.fetch', { page: 'moss' }],
  ];

  await ctx.start({ maxActions: { 'yard.fetch': 1 } });
  await ctx.wake('job');
  await ctx.settle();

  expect(ctx.results).toStrictEqual(['sent', 'done', 'over-limit yard.fetch 1']);
});

test('it counts a call whose send failed and may have changed something', async () => {
  const ctx = await setupTest();

  ctx.script.bench = [
    ['a', 'yard.fetch', { page: 'torn' }],
    ['b', 'yard.fetch', { page: 'ferns' }],
  ];

  await ctx.start({ maxActions: { 'yard.fetch': 1 } });
  await ctx.wake('job');
  await ctx.settle();

  expect(ctx.results).toStrictEqual(['sent', 'over-limit yard.fetch 1']);
});

test('it counts a call that waits for the user', async () => {
  const ctx = await setupTest();

  ctx.script.bench = [
    ['a', 'yard.plant', { seed: 'oak' }],
    ['b', 'yard.plant', { seed: 'peas' }],
  ];

  await ctx.start({ maxActions: { 'yard.plant': 1 } });
  await ctx.wake('job');
  await ctx.settle();

  expect(ctx.results).toStrictEqual(['asked', 'over-limit yard.plant 1']);
});

test('it counts nothing twice when a crash cuts a step and it runs again', async () => {
  const ctx = await setupTest();

  ctx.script.bench = [['a', 'yard.plant', { seed: 'peas' }]];
  ctx.script.isHung = true;

  await ctx.start({ maxActions: { 'yard.plant': 2 } });
  await ctx.wake('job');

  await ctx.hung;

  ctx.script.bench = [
    ['a', 'yard.plant', { seed: 'peas' }],
    ['b', 'yard.plant', { seed: 'beans' }],
    ['c', 'yard.plant', { seed: 'leeks' }],
  ];

  ctx.script.isHung = false;

  await ctx.crash();
  await ctx.settle();

  expect({ results: ctx.results, planted: ctx.planted }).toStrictEqual({
    results: ['done', 'done', 'done', 'over-limit yard.plant 2'],
    planted: ['peas', 'beans'],
  });
});

test('it counts nothing twice when a crash cuts the action that took the last place', async () => {
  const ctx = await setupTest();

  const crashed = Promise.withResolvers<void>();

  ctx.script.bench = [
    ['a', 'yard.plant', { seed: 'peas' }],
    ['b', 'yard.plant', { seed: 'beans' }],
  ];

  ctx.hooks.onPlant = () => {
    ctx.hooks.onPlant = () => {};

    crashed.resolve(ctx.crash());
  };

  await ctx.start({ maxActions: { 'yard.plant': 1 } });
  await ctx.wake('job');

  await crashed.promise;

  await ctx.settle();

  expect(ctx.results).toStrictEqual(['done', 'over-limit yard.plant 1']);
});

test('it keeps the place of an action that a crash cut as it reached outside', async () => {
  const ctx = await setupTest();

  const crashed = Promise.withResolvers<void>();

  ctx.script.bench = [
    ['a', 'yard.dig', { bed: 'north' }],
    ['b', 'yard.dig', { bed: 'south' }],
  ];

  ctx.hooks.onDig = () => {
    ctx.hooks.onDig = () => {};

    crashed.resolve(ctx.crash());
  };

  await ctx.start({ maxActions: { 'yard.dig': 1 } });
  await ctx.wake('job');

  await crashed.promise;

  await ctx.settle();

  expect(ctx.results).toStrictEqual(['failed', 'over-limit yard.dig 1']);
});

test('it gives a place back once when a crash cuts a step after its send failed', async () => {
  const ctx = await setupTest();

  ctx.script.bench = [
    ['a', 'yard.fetch', { page: 'gone' }],
    ['b', 'yard.fetch', { page: 'ferns' }],
  ];

  ctx.script.isHung = true;

  await ctx.start({ maxActions: { 'yard.fetch': 1 } });
  await ctx.wake('job');

  await ctx.hung;

  ctx.script.bench = [...ctx.script.bench, ['c', 'yard.fetch', { page: 'moss' }]];
  ctx.script.isHung = false;

  await ctx.crash();
  await ctx.settle();

  expect(ctx.results).toStrictEqual(['sent', 'done', 'sent', 'done', 'over-limit yard.fetch 1']);
});

test('it keeps the place of a send that a crash cut and the service then refused', async () => {
  const ctx = await setupTest();

  const crashed = Promise.withResolvers<void>();

  ctx.script.bench = [
    ['a', 'yard.fetch', { page: 'gone' }],
    ['b', 'yard.fetch', { page: 'ferns' }],
  ];

  ctx.hooks.onFetch = () => {
    ctx.hooks.onFetch = () => Promise.resolve();

    crashed.resolve(ctx.crash());

    return Promise.resolve();
  };

  await ctx.start({ maxActions: { 'yard.fetch': 1 } });
  await ctx.wake('job');

  await crashed.promise;

  await ctx.settle();

  // The kernel waits this long before it sends again.
  ctx.advance(30_000);

  await ctx.settle();

  expect(ctx.results).toStrictEqual(['sent', 'over-limit yard.fetch 1']);
});

test('it counts what a script does toward the run of the thread that started it, after that run ended too', async () => {
  const ctx = await setupTest();

  ctx.script.bench = [['a', 'yard.plant', { seed: 'peas' }]];

  await ctx.start({ maxActions: { 'yard.plant': 3 } });
  await ctx.wake('job');
  await ctx.settle();
  await ctx.startScript('script', 'job');

  // A script that a script starts passes on the same count.
  await ctx.startScript('inner', 'script');
  await ctx.finishJob();

  ctx.script.scripts = [['a', 'yard.plant', { seed: 'beans' }]];

  await ctx.wake('inner');
  await ctx.settle();

  ctx.script.scripts = [
    ['a', 'yard.plant', { seed: 'leeks' }],
    ['b', 'yard.plant', { seed: 'chard' }],
  ];

  await ctx.wake('script');
  await ctx.settle();

  expect(ctx.results).toStrictEqual(['done', 'done', 'done', 'over-limit yard.plant 3']);
});

test('it gives a script what the run that started it was given, by the table as it is at each step', async () => {
  const ctx = await setupTest();

  ctx.script.scripts = [
    ['a', 'yard.plant', { seed: 'peas' }],
    ['b', 'yard.dig', { bed: 'north' }],
  ];

  await ctx.start({ operations: ['yard.plant'] });
  await ctx.startScript('script', 'job');
  await ctx.wake('script');
  await ctx.settle();

  ctx.table.bench = ['yard.dig'];

  ctx.script.scripts = [
    ['c', 'yard.plant', { seed: 'peas' }],
    ['d', 'yard.dig', { bed: 'north' }],
  ];

  await ctx.wake('script');
  await ctx.settle();

  expect(ctx.results).toStrictEqual(['done', 'unreachable', 'unreachable', 'unreachable']);
});

test('it lets a script use an operation that a feature brought, with no row for it, and counts it', async () => {
  const ctx = await setupTest();

  ctx.script.scripts = [
    ['a', 'stall.greet', {}],
    ['b', 'stall.greet', {}],
  ];

  await ctx.openStall();
  await ctx.start({ maxActions: { 'stall.greet': 1 } });
  await ctx.startScript('script', 'job');
  await ctx.wake('script');
  await ctx.settle();

  expect(ctx.results).toStrictEqual(['done', 'over-limit stall.greet 1']);
});

test('it holds a run to its limit on an operation that a feature brings only once the run works', async () => {
  const ctx = await setupTest();

  ctx.script.scripts = [
    ['a', 'stall.greet', {}],
    ['b', 'stall.greet', {}],
  ];

  await ctx.start({ maxActions: { 'stall.greet': 1 } });
  await ctx.openStall();
  await ctx.startScript('script', 'job');
  await ctx.wake('script');
  await ctx.settle();

  expect(ctx.results).toStrictEqual(['done', 'over-limit stall.greet 1']);
});

test('it refuses to open the thread of a script that no thread started', async () => {
  const ctx = await setupTest();

  await expect(ctx.startScript('script')).rejects.toThrowWithMessage(Error, /follows its starter/u);
});
