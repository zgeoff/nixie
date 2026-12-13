import { expect, test } from 'bun:test';
import { googleScopes, startGoogleConnections } from '@heynixie/connections/test-utils';
import { withWriteTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { readOwnerEmails } from './read-owner-emails';

async function setupTest() {
  const ctx = await startGoogleConnections();

  return {
    ...ctx,
    readEmails: () => withWriteTransaction(ctx.log.writer, (tx) => readOwnerEmails(ctx.log, tx)),
  };
}

test('it follows renewal, keeps the identity while access is off and drops it on forget', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');

  const [work] = await ctx.connections.list();

  invariant(work);

  await ctx.connect('code-home');

  const before = await ctx.readEmails();

  ctx.google.accounts.set('code-renamed', {
    sub: 'sub-work',
    email: 'orchard@example.test',
    scopes: googleScopes,
    hasRefreshToken: true,
  });

  await ctx.connect('code-renamed', work.connection);

  const renamed = await ctx.readEmails();
  const off = await ctx.connections.turnConnectionOff(work.connection);
  const disabled = await ctx.readEmails();
  const on = await ctx.connections.turnConnectionOn(work.connection);
  const enabled = await ctx.readEmails();

  await ctx.connections.forgetConnection(work.connection);

  const forgotten = await ctx.readEmails();

  expect(before.toSorted()).toStrictEqual(['home@example.test', 'work@example.test']);
  expect(renamed.toSorted()).toStrictEqual(['home@example.test', 'orchard@example.test']);
  expect([off.kind, on.kind]).toStrictEqual(['changed', 'changed']);
  expect(disabled.toSorted()).toStrictEqual(renamed.toSorted());
  expect(enabled.toSorted()).toStrictEqual(renamed.toSorted());
  expect(forgotten).toStrictEqual(['home@example.test']);
});
