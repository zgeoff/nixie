import { expect, test } from 'bun:test';
import { DAY_MS } from '../constants.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const robinID = await host.connect({ subject: '1001', address: 'robin@library.example' });
  const kitID = await host.connect({ subject: '1002', address: 'kit@example.org' });

  return {
    ...host,
    robinID,
    kitID,
    countTold: async () => {
      const events = await host.getHost().readOpenedLog();

      return events.filter((event) => event.envelope.kind === 'google.run-told').length;
    },
  };
}

test('it gives a task run only the accounts that it may use, and counts it for those', async () => {
  const ctx = await setupTest();

  await ctx.act('google.turn-off', { accountID: ctx.robinID });
  await ctx.act('google.turn-off', { accountID: ctx.kitID });

  const read = await ctx.actInRun('run-1', 'google.read-status', [
    { type: 'google.account', in: [ctx.kitID] },
  ]);

  const told = await ctx.countTold();

  expect(read).toMatchObject({
    kind: 'done',
    value: { accounts: [{ accountID: ctx.kitID, isOn: false, isNew: true }] },
  });

  expect(read).not.toHaveProperty('value.accounts.1');
  expect(told).toBe(1);
});

test('it counts nothing for a read in no task run', async () => {
  const ctx = await setupTest();

  ctx.google.endGrants('kit@example.org');

  await ctx.advance(DAY_MS);

  const read = await ctx.act('google.read-status');
  const told = await ctx.countTold();

  expect(read).toMatchObject({
    kind: 'done',
    value: { accounts: [{ accountID: ctx.kitID, state: 'ended', isNew: false }] },
  });

  expect(told).toBe(0);
});
