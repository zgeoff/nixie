import { expect, test } from 'bun:test';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';

async function setupTest() {
  const secretsService = secrets.create({ alsoKnown: new Set() });

  const models = createModels({
    providers: [buildTestProvider({ id: 'orchard' }), buildTestProvider({ id: 'meadow' })],
  });

  const testHost = await startTestHost({
    features: [models.feature],
    services: [secretsService],
    startMs: Date.parse('2027-03-01T00:00:00Z'),
  });

  await waitForQuiet();

  const capability = testHost.capability();

  return {
    act: (operation: string, input: object) => capability.actByName(operation, input),
    readWaiting: () => testHost.host.readPorts((wired) => models.readWaiting.read(wired)),
    refuse: () =>
      testHost.host.writePorts((wired) =>
        models.noteRequestEnded(wired, {
          provider: 'orchard',
          model: 'pear-1',
          startedAtMs: testHost.clock.now(),
          startedSeq: Number.MAX_SAFE_INTEGER,
          error: 'auth',
        }),
      ),
  };
}

test('it names a provider in use that is near its last day, and leaves out one that nothing uses', async () => {
  const ctx = await setupTest();

  const key = 'a-key-for-the-test';

  await ctx.act('models.connect', { provider: 'orchard', key, lastDay: '2027-03-10' });
  await ctx.act('models.connect', { provider: 'meadow', key, lastDay: '2027-03-02' });
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });

  const waiting = await ctx.readWaiting();

  expect(waiting).toStrictEqual({
    items: [
      {
        subject: { type: 'models.provider', id: expect.any(String) },
        sinceMs: Date.parse('2027-02-24T00:00:00Z'),
        level: 'alert',
      },
    ],
    nextAtMs: null,
  });
});

test('it says when a last day comes near', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', {
    provider: 'orchard',
    key: 'a-key-for-the-test',
    lastDay: '2027-04-15',
  });

  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });

  const waiting = await ctx.readWaiting();

  expect(waiting).toStrictEqual({ items: [], nextAtMs: Date.parse('2027-04-01T00:00:00Z') });
});

test('it names a provider that refused its key until nixie tries it again', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'a-key-for-the-test' });
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });
  await ctx.refuse();

  const waiting = await ctx.readWaiting();

  expect(waiting).toStrictEqual({
    items: [
      {
        subject: { type: 'models.provider', id: expect.any(String) },
        sinceMs: Date.parse('2027-03-01T00:00:00Z'),
        level: 'alert',
      },
    ],
    nextAtMs: Date.parse('2027-03-01T01:00:00Z'),
  });
});
