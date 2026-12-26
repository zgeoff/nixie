import { expect, test } from 'bun:test';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  return {
    ...host,
    robin: { subject: '1001', address: 'robin@library.example' },
    kit: { subject: '1002', address: 'kit@example.org' },
  };
}

test('it lists the accounts in the order you first connected them', async () => {
  const ctx = await setupTest();
  const robinID = await ctx.connect(ctx.robin);
  const kitID = await ctx.connect(ctx.kit);

  await ctx.connect(ctx.robin, { accountID: robinID });

  const listed = await ctx.listAccounts();

  expect(listed.accounts.map((account) => account.accountID)).toStrictEqual([robinID, kitID]);
});

test('it lists each account with the short ID that the assistant reads for it', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin);

  const listed = await ctx.listAccounts();

  expect(listed.accounts[0]?.shortID).toStartWith('gac_');
});

test('it lists a task run only the accounts that it may use', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin);

  const kitID = await ctx.connect(ctx.kit);

  const listed = await ctx.actInRun('run-1', 'google.list-accounts', [
    { type: 'google.account', in: [kitID] },
  ]);

  expect(listed).toMatchObject({ kind: 'done', value: { accounts: [{ accountID: kitID }] } });
  expect(listed).not.toHaveProperty('value.accounts.1');
});
