import { expect, test } from 'bun:test';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import type { EndedRequest } from './write-request-ended.ts';

async function setupTest() {
  const offered = { contextWindow: 100_000, efforts: ['medium'], prices: null };

  const models = createModels({
    providers: [
      buildTestProvider({
        id: 'orchard',
        models: [
          { ...offered, id: 'pear-1', name: 'Pear 1' },
          { ...offered, id: 'fig-mini', name: 'Fig Mini' },
        ],
      }),
      buildTestProvider({ id: 'meadow', connect: { kind: 'none' } }),
    ],
  });

  const testHost = await startTestHost({
    features: [models.feature],
    services: [secrets.create({ alsoKnown: new Set() })],
    startMs: 1_000_000,
  });

  await waitForQuiet();

  const act = (operation: string, input: object) =>
    testHost.capability().actByName(operation, input);

  await act('models.connect', { provider: 'orchard', key: 'key-1' });

  await act('models.choose', {
    conversation: { provider: 'orchard', model: 'pear-1' },
    small: { provider: 'orchard', model: 'fig-mini' },
  });

  return {
    act,

    // Ends a request that went out a second after whatever came before it.
    endRequest: async (end: Partial<EndedRequest> = {}) => {
      testHost.clock.advance(1000);

      await testHost.host.writePorts((wired) =>
        models.noteRequestEnded(wired, {
          provider: 'orchard',
          model: 'pear-1',
          startedAtMs: testHost.clock.now(),
          startedSeq: Number.MAX_SAFE_INTEGER,
          error: null,
          ...end,
        }),
      );
    },
    readWaiting: async () => {
      const waiting = await testHost.host.readPorts((wired) => models.readWaiting.read(wired));

      return waiting.items.map((item) => ({ level: item.level, sinceMs: item.sinceMs }));
    },
    readCap: async () => {
      const read = await act('models.read', {});

      return /"cap":(?<cap>[^,]+)/u.exec(JSON.stringify(read))?.groups?.['cap'];
    },
  };
}

test.each(['billing', 'quota'] as const)(
  'it alerts once for a provider that refuses for %s, until a request succeeds',
  async (by) => {
    const ctx = await setupTest();

    await ctx.endRequest({ error: by });
    await ctx.endRequest({ error: by });

    const capped = { waiting: await ctx.readWaiting(), cap: await ctx.readCap() };

    await ctx.endRequest();

    expect({
      capped,
      after: { waiting: await ctx.readWaiting(), cap: await ctx.readCap() },
    }).toStrictEqual({
      capped: { waiting: [{ level: 'urgent', sinceMs: 1_001_000 }], cap: `"${by}"` },
      after: { waiting: [], cap: 'null' },
    });
  },
);

test('it alerts for no rate limit, which passes by itself', async () => {
  const ctx = await setupTest();

  await ctx.endRequest({ error: 'rate_limit' });

  const waiting = await ctx.readWaiting();

  expect(waiting).toStrictEqual([]);
});

test.each([
  { title: 'another model answers', end: { model: 'fig-mini' } },
  { title: 'a request is cut off', end: { cutBy: 'restart' as const } },
  { title: 'a request that went out before it answers', end: { startedAtMs: 1_000_500 } },
])('it stays at the cap when $title', async (row) => {
  const ctx = await setupTest();

  await ctx.endRequest({ error: 'quota' });
  await ctx.endRequest(row.end);

  const waiting = await ctx.readWaiting();

  expect(waiting).toStrictEqual([{ level: 'urgent', sinceMs: 1_001_000 }]);
});

test('it ends a cap with a new key, which no request of the old one brings back', async () => {
  const ctx = await setupTest();

  await ctx.endRequest({ error: 'billing' });
  await ctx.act('models.connect', { provider: 'orchard', key: 'key-2' });
  await ctx.endRequest({ error: 'billing', startedSeq: 1 });

  const waiting = await ctx.readWaiting();

  expect(waiting).toStrictEqual([]);
});

test('it drops the cap of a model that you no longer use', async () => {
  const ctx = await setupTest();

  await ctx.endRequest({ error: 'quota' });
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'fig-mini' } });

  expect({ waiting: await ctx.readWaiting(), cap: await ctx.readCap() }).toStrictEqual({
    waiting: [],
    cap: 'null',
  });
});

test('it marks no provider that you disconnected while the request ran', async () => {
  const ctx = await setupTest();

  await ctx.act('models.disconnect', { provider: 'orchard' });
  await ctx.endRequest({ error: 'billing' });

  const cap = await ctx.readCap();

  expect(cap).toBe('null');
});

test('it alerts again for a provider that takes no key, once it answered in between', async () => {
  const ctx = await setupTest();

  await ctx.act('models.choose', { conversation: { provider: 'meadow', model: 'pear-1' } });
  await ctx.endRequest({ provider: 'meadow', error: 'quota' });
  await ctx.endRequest({ provider: 'meadow' });
  await ctx.endRequest({ provider: 'meadow', error: 'quota' });

  const waiting = await ctx.readWaiting();

  expect(waiting).toStrictEqual([{ level: 'urgent', sinceMs: 1_003_000 }]);
});
