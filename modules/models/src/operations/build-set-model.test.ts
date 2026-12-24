import { expect, test } from 'bun:test';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { z } from 'zod';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';

async function setupTest() {
  const models = createModels({ providers: [buildTestProvider({ id: 'orchard' })] });

  const testHost = await startTestHost({
    features: [models.feature],
    services: [secrets.create({ alsoKnown: new Set() })],
    startMs: 1_000_000,
  });

  await waitForQuiet();

  const act = (operation: string, input: object) =>
    testHost.capability().actByName(operation, input);

  await act('models.connect', { provider: 'orchard', key: 'key-1' });

  const provider = z.looseObject({ models: z.array(z.unknown()) });
  const readShown = z.object({ value: z.object({ providers: z.array(provider) }) });

  return {
    act,
    readRefusal: async (operation: string, input: object) => {
      const result = await act(operation, input);

      return result.kind === 'refused' ? result.refusal : result.kind;
    },
    readModel: () =>
      testHost.host.readPorts((wired) => models.readModel(wired, { role: 'conversation' })),
    readPrice: (model: string) =>
      testHost.host.readPorts((wired) =>
        models.findPrice(
          wired,
          { provider: 'orchard', model },
          { inputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
        ),
      ),
    readOffered: async () => {
      const read = await act('models.read', {});

      return readShown.parse(read).value.providers[0]?.models;
    },
  };
}

test('it offers a model that you typed in, which then answers and is priced', async () => {
  const ctx = await setupTest();

  await ctx.act('models.set-model', {
    provider: 'orchard',
    id: 'thistle-2',
    model: { contextWindow: 256_000, efforts: ['high', 'low'], prices: { input: 1.5, output: 6 } },
  });

  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'thistle-2' } });

  const model = await ctx.readModel();

  expect({ model, price: await ctx.readPrice('thistle-2') }).toStrictEqual({
    model: expect.objectContaining({
      kind: 'ready',
      model: 'thistle-2',
      contextWindow: 256_000,
      isPriced: true,
      profile: { provider: 'orchard', model: 'thistle-2', effort: 'high', addedWindow: 256_000 },
    }),
    price: 1.5,
  });
});

test('it takes the space off an ID that you pasted, and keeps one entry for it', async () => {
  const ctx = await setupTest();

  const model = { contextWindow: 256_000, efforts: ['high'] };

  await ctx.act('models.set-model', { provider: 'orchard', id: ' thistle-2\n', model });

  await ctx.act('models.set-model', {
    provider: 'orchard',
    id: 'thistle-2',
    model: { ...model, contextWindow: 128_000 },
  });

  const offered = await ctx.readOffered();

  expect(offered).toMatchObject([
    { id: 'pear-1', isYours: false, isListed: true },
    { id: 'thistle-2', contextWindow: 128_000, isYours: true, isListed: false },
  ]);
});

test('it puts your entry in the place of a listed model, price included, until you take it away', async () => {
  const ctx = await setupTest();

  await ctx.act('models.set-model', {
    provider: 'orchard',
    id: 'pear-1',
    model: { contextWindow: 50_000, efforts: ['low'] },
  });

  const changed = { offered: await ctx.readOffered(), price: await ctx.readPrice('pear-1') };

  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });
  await ctx.act('models.set-model', { provider: 'orchard', id: 'pear-1', model: null });

  const back = await ctx.readOffered();

  expect({ changed, back }).toMatchObject({
    changed: {
      offered: [{ name: 'Pear 1', contextWindow: 50_000, prices: null, isYours: true }],
      price: null,
    },
    back: [{ name: 'Pear 1', contextWindow: 100_000, isYours: false }],
  });
});

test('it sends the usual effort, and shows it, once your entry no longer has the one that was chosen', async () => {
  const ctx = await setupTest();

  await ctx.act('models.choose', {
    conversation: { provider: 'orchard', model: 'pear-1', effort: 'high' },
  });

  await ctx.act('models.set-model', {
    provider: 'orchard',
    id: 'pear-1',
    model: { contextWindow: 50_000, efforts: ['low'] },
  });

  const model = await ctx.readModel();
  const shown = await ctx.act('models.read', {});

  expect({ model, shown }).toMatchObject({
    model: { kind: 'ready', profile: { effort: 'low' } },
    shown: { value: { conversation: { choice: { effort: 'low' } } } },
  });
});

test('it refuses to remove a model that a choice names, and removes it once none does', async () => {
  const ctx = await setupTest();

  const removal = { provider: 'orchard', id: 'thistle-2', model: null };
  const choice = { provider: 'orchard', model: 'thistle-2' };

  await ctx.act('models.set-model', {
    ...removal,
    model: { contextWindow: 256_000, efforts: ['high'] },
  });

  await ctx.act('models.choose', { taskModels: { careful: { choice, about: 'For research.' } } });

  const used = await ctx.readRefusal('models.set-model', removal);

  await ctx.act('models.choose', { taskModels: { careful: null } });

  const removed = await ctx.readRefusal('models.set-model', removal);

  expect({ used, removed, gone: await ctx.readRefusal('models.set-model', removal) }).toStrictEqual(
    {
      used: { kind: 'in-use', model: 'thistle-2' },
      removed: 'done',
      gone: { kind: 'no-model', name: 'The orchard', model: 'thistle-2' },
    },
  );
});

test.each([
  ['a window that is a slip', { contextWindow: 256, efforts: ['high'] }],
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
  const result = await ctx.act('models.set-model', { provider: 'orchard', id: 'thistle-2', model });

  expect(result.kind).toBe('invalid');
});
