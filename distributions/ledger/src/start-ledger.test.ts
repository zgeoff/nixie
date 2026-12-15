import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { fixedPolicy } from '@heynixie/fixtures';
import { z } from 'zod';
import { startLedger } from './start-ledger.ts';

async function setupTest() {
  const server = startLedger({
    policy: fixedPolicy({ 'ledger.record': 'allow', 'ledger.list': 'allow' }),
    actor: { id: 'bookkeeper', role: 'owner' },
  });

  onTestFinished(async () => {
    await server.stop();
  });

  const ready = await server.ready;

  return { manual: ready.manual, app: ready.app };
}

test('it records and lists a manual entry with no purchasing, vault or browser package', async () => {
  const ctx = await setupTest();

  const run = await ctx.manual.run(async (api) => {
    await api.ledger.record({ memo: 'Seed trays', amount: 12 });

    return api.ledger.list({});
  });

  expect(run).toStrictEqual({
    kind: 'done',
    result: [{ id: expect.any(String), memo: 'Seed trays', amount: 12 }],
    steps: [
      expect.objectContaining({ operation: 'ledger.record', outcome: 'done' }),
      expect.objectContaining({ operation: 'ledger.list', outcome: 'done' }),
    ],
  });
});

test('it has no purchasing operation in the ledger client type', async () => {
  const ctx = await setupTest();

  type Api = Parameters<Parameters<typeof ctx.manual.run>[0]>[0];

  expectTypeOf<Api>().not.toHaveProperty('purchasing');
});

test('it fails a guessed purchasing operation at dispatch in the ledger build', async () => {
  const ctx = await setupTest();

  const run = await ctx.manual.run(async (api) => {
    const client = z
      .custom<object>(
        (value) => (typeof value === 'object' || typeof value === 'function') && value !== null,
      )
      .parse(Reflect.get(api, 'purchasing'));

    const buy = z
      .custom<(input: unknown) => Promise<unknown>>((value) => typeof value === 'function')
      .parse(Reflect.get(client, 'buy'));

    await Promise.allSettled([buy({})]);

    return 'unreached';
  });

  expect(run).toMatchObject({
    kind: 'stopped',
    steps: [{ operation: 'purchasing.buy', outcome: 'failed' }],
  });
});
