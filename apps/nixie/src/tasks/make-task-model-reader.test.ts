import { expect, test } from 'bun:test';
import type { AgentModel } from '@heynixie/agent';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { ReadModel } from '@heynixie/models';
import { makeTaskModelReader } from './make-task-model-reader.ts';

async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const usual = {
    kind: 'ready',
    provider: 'orchard',
    choice: { provider: 'orchard', model: 'apple-1', effort: 'low' },
    profile: null,
    isPriced: true,
    model: 'apple-1',
    contextWindow: 100_000,
    reaches: [{ origin: 'https://orchard.test' }],
    send: () => Promise.reject(new Error('the test sends nothing')),
  } as const;

  const cheap = { ...usual, model: 'pear-1', isPriced: false };
  const task = { model: 'cheap', hasLimit: false };

  // The model that the user marked for tasks by each name.
  const models = new Map<string, ReadModel<unknown>>([
    ['cheap', cheap],
    [
      'dear',
      { kind: 'waiting', provider: null, reason: 'model-gone', text: 'The model dear is gone.' },
    ],
  ]);

  const makeReader = (readUsual: AgentModel<unknown>['readModel']) =>
    makeTaskModelReader<unknown>(readUsual, {
      readTaskModel: (_wired, threadID) => {
        const named = threadID === 'tasks/plain' ? null : task.model;

        return Promise.resolve(named);
      },
      needsPrice: () => Promise.resolve(task.hasLimit),
      readModel: (_wired, asked) => Promise.resolve(models.get(asked.taskModel) ?? null),
    });

  const readModel = makeReader(() => Promise.resolve(usual));
  const readHostless = makeReader(() => Promise.resolve({ kind: 'sandbox-host' }));

  return {
    usual,
    cheap,
    task,
    read: (feature: string, threadID: string) =>
      testHost.host.readPorts((wired) => readModel(wired, { feature, threadID })),
    readHostless: () =>
      testHost.host.readPorts((wired) =>
        readHostless(wired, { feature: 'tasks', threadID: 'tasks/sow' }),
      ),
  };
}

test('it runs a task on the model that it asked for by name', async () => {
  const ctx = await setupTest();
  const model = await ctx.read('tasks', 'tasks/sow');

  expect(model).toBe(ctx.cheap);
});

test.each([
  ['a task that asked for none', 'tasks', 'tasks/plain'],
  ['the conversation', 'conversation', 'conversation'],
])('it runs %s on the usual model', async (_who, feature, threadID) => {
  const ctx = await setupTest();
  const model = await ctx.read(feature, threadID);

  expect(model).toBe(ctx.usual);
});

test('it has a task wait while the model that it asked for is gone', async () => {
  const ctx = await setupTest();

  ctx.task.model = 'dear';

  const model = await ctx.read('tasks', 'tasks/sow');

  expect(model).toStrictEqual({ kind: 'model', provider: null, text: 'The model dear is gone.' });
});

test('it has a task with a dollar limit wait while the price of its model is not known', async () => {
  const ctx = await setupTest();

  ctx.task.hasLimit = true;

  const model = await ctx.read('tasks', 'tasks/sow');

  expect(model).toStrictEqual({
    kind: 'model',
    provider: 'orchard',
    text: expect.stringMatching(/dollar limit.*the model cheap costs/u),
  });
});

test('it has a task wait while no host of a sandbox is ready', async () => {
  const ctx = await setupTest();
  const model = await ctx.readHostless();

  expect(model).toStrictEqual({ kind: 'sandbox-host' });
});
