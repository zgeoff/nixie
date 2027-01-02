import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';
import type { OfferedModel } from '../types.ts';

async function setupTest() {
  let models = createModels({ providers: [buildTestProvider({ id: 'orchard' })] });

  const ctx = await startTestDistribution(
    () => ({ features: [models.withInspection(EMPTY_MODEL_INSPECTION)] as const }),
    {
      startsAt: 1_000_000,
    },
  );

  const connected = await ctx.owner.act('models.connect', {
    provider: 'orchard',
    key: 'garden-key-1',
    label: 'Pears',
  });

  const connectionID = connected.connectionID;

  await ctx.owner.act('models.allow', { connectionID, purpose: 'conversation' });

  return Object.assign(ctx, {
    connectionID,

    // Starts a release whose list for the provider is another.
    restartWith: async (listed: readonly OfferedModel[]) => {
      models = createModels({ providers: [buildTestProvider({ id: 'orchard', models: listed })] });

      await ctx.restart();
    },
    readRefusal: async (input: Parameters<typeof ctx.owner.attempt<'models.set-model'>>[1]) => {
      const result = await ctx.owner.attempt('models.set-model', input);

      return result.kind === 'refused' ? result.refusal : result.kind;
    },
    readModel: () =>
      ctx.kernel.host.readPorts((wired) => models.readModel(wired, { role: 'conversation' })),
    readPrice: (model: string) =>
      ctx.kernel.host.readPorts((wired) =>
        models.findPrice(
          wired,
          { provider: 'orchard', model },
          { inputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
        ),
      ),
    readOffered: async () => {
      const read = await ctx.owner.act('models.read', {});

      return read.providers[0]?.models;
    },
  });
}

test('it offers a model that you typed in, which then answers and is priced', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('models.set-model', {
    provider: 'orchard',
    id: 'thistle-2',
    model: { contextWindow: 256_000, efforts: ['high', 'low'], prices: { input: 1.5, output: 6 } },
  });

  await ctx.owner.act('models.choose', {
    conversation: { connectionID: ctx.connectionID, provider: 'orchard', model: 'thistle-2' },
  });

  const model = await ctx.readModel();

  expect({ model, price: await ctx.readPrice('thistle-2') }).toStrictEqual({
    model: expect.objectContaining({
      kind: 'ready',
      model: 'thistle-2',
      contextWindow: 256_000,
      profile: { provider: 'orchard', model: 'thistle-2', effort: 'high', addedWindow: 256_000 },
    }),
    price: 1.5,
  });
});

test('it takes the space off an ID that you pasted, and keeps one entry for it', async () => {
  const ctx = await setupTest();

  const model = { contextWindow: 256_000, efforts: ['high'] } as const;

  await ctx.owner.act('models.set-model', { provider: 'orchard', id: ' thistle-2\n', model });

  await ctx.owner.act('models.set-model', {
    provider: 'orchard',
    id: 'thistle-2',
    model: { ...model, contextWindow: 128_000 },
  });

  const offered = await ctx.readOffered();

  expect(offered).toMatchObject([
    { id: 'pear-1', isYours: false },
    { id: 'thistle-2', contextWindow: 128_000, isYours: true },
  ]);
});

test('it refuses a model that the list has, to add it or to take it away', async () => {
  const ctx = await setupTest();

  const added = await ctx.readRefusal({
    provider: 'orchard',
    id: 'pear-1',
    model: { contextWindow: 50_000, efforts: ['low'] },
  });

  const removed = await ctx.readRefusal({
    provider: 'orchard',
    id: 'pear-1',
    model: null,
  });

  const refusal = { kind: 'is-listed', name: 'The orchard', model: 'pear-1' } as const;

  expect([added, removed]).toStrictEqual([refusal, refusal]);
});

test('it goes by the list, and sends the usual effort, once a release lists a model that you typed in', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('models.set-model', {
    provider: 'orchard',
    id: 'thistle-2',
    model: { contextWindow: 256_000, efforts: ['xhigh'], prices: { input: 9, output: 9 } },
  });

  await ctx.owner.act('models.choose', {
    conversation: { connectionID: ctx.connectionID, provider: 'orchard', model: 'thistle-2' },
  });

  await ctx.restartWith([
    {
      id: 'thistle-2',
      name: 'Thistle 2',
      contextWindow: 400_000,
      efforts: ['medium'],
      prices: { input: 1, output: 2, cachedInput: 1, cacheWrite: 1, cacheWrite1h: 1 },
    },
  ]);

  const model = await ctx.readModel();

  expect({
    model,
    price: await ctx.readPrice('thistle-2'),
    offered: await ctx.readOffered(),
  }).toMatchObject({
    model: {
      contextWindow: 400_000,
      choice: { provider: 'orchard', model: 'thistle-2', effort: 'medium' },
      profile: { provider: 'orchard', model: 'thistle-2', effort: 'medium' },
    },
    price: 1,
    offered: [{ id: 'thistle-2', name: 'Thistle 2', isYours: false }],
  });
});

test('it refuses to remove a model that a choice names, and removes it once none does', async () => {
  const ctx = await setupTest();

  const removal = { provider: 'orchard', id: 'thistle-2', model: null };
  const choice = { provider: 'orchard', model: 'thistle-2' };

  await ctx.owner.act('models.set-model', {
    ...removal,
    model: { contextWindow: 256_000, efforts: ['high'] },
  });

  await ctx.owner.act('models.choose', {
    agentModels: { careful: { choice, about: 'For research.' } },
  });

  const used = await ctx.readRefusal(removal);

  await ctx.owner.act('models.choose', { agentModels: { careful: null } });

  const removed = await ctx.readRefusal(removal);

  expect({ used, removed, offered: await ctx.readOffered() }).toMatchObject({
    used: { kind: 'in-use', model: 'thistle-2' },
    removed: 'done',
    offered: [{ id: 'pear-1' }],
  });
});

test.each([
  ['a window of nothing', { contextWindow: 0, efforts: ['high'] }],
  ['a word that nixie doesn’t know', { contextWindow: 256_000, efforts: ['high'], tokens: 1 }],
  ['no effort', { contextWindow: 256_000, efforts: [] }],
  ['an effort twice', { contextWindow: 256_000, efforts: ['high', 'high'] }],
  [
    'a price below nothing',
    { contextWindow: 256_000, efforts: ['high'], prices: { input: -1, output: 1 } },
  ],
  [
    'more bytes of pictures than a sandbox holds',
    {
      contextWindow: 256_000,
      efforts: ['high'],
      pictures: { count: 1, bytes: 24 * 1024 * 1024 + 1 },
    },
  ],
])('it takes no entry with %s', async (_name, model) => {
  const ctx = await setupTest();

  const result = await ctx.kernel
    .capability()
    .actByName('models.set-model', { provider: 'orchard', id: 'thistle-2', model });

  expect(result.kind).toBe('invalid');
});
