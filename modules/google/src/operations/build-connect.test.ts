import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { readAccount } from '../state/read-account.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest(options: { readonly returnURL?: null } = {}) {
  const host = await startGoogleHost(options);

  return {
    ...host,
    robin: { subject: '1001', address: 'robin@library.example' },

    // Makes the latest sign-in of the account one from an earlier nixie, which no action made.
    signInFromEarlier: (accountID: string) =>
      host.getHost().write(host.getFeature().feature, async (tx) => {
        const account = await readAccount(tx, accountID);

        invariant(account !== null, 'the account is connected');

        await tx.append({
          kind: 'google.signed-in',
          subject: { type: 'google.account', id: accountID },
          clear: {
            signIn: 'sign-in-1',
            signInRef: account.signInRef,
            identityDigest: tx.fingerprint('1001'),
            actionID: null,
            scopes: [...account.scopes],
            endsAtMs: null,
          },
          payload: { address: account.address },
        });
      }),
  };
}

test('it asks the rules to widen access each time you sign in again and keeps the account ID', async () => {
  const ctx = await setupTest();

  await ctx.setClient();

  const accountID = await ctx.connect(ctx.robin);

  await ctx.signInFromEarlier(accountID);

  const before = ctx.judged.length;

  const again = await ctx.connect(ctx.robin, { accountID });

  await ctx.connect(ctx.robin, { accountID });

  const judged = ctx.judged.slice(before).filter((one) => one.operation === 'google.connect');

  // The rules are asked as the action is made, and again as it is saved.
  expect({ widensAccess: judged.map((one) => one.widensAccess), accountID: again }).toStrictEqual({
    widensAccess: [true, true, true, true],
    accountID,
  });
});

test('it refuses while nixie has no web address', async () => {
  const ctx = await setupTest({ returnURL: null });

  await ctx.setClient();

  const connected = await ctx.actInBrowser('google.connect');
  const setup = await ctx.act('google.read-setup');

  expect({ connected, setup }).toMatchObject({
    connected: {
      kind: 'refused',
      refusal: { kind: 'no-web-address' },
      sentence: 'nixie has no web address that Google could send your browser back to.',
    },
    setup: { kind: 'done', value: { returnURL: null, origin: null } },
  });
});
