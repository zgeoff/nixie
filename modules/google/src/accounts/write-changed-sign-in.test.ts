import { expect, test } from 'bun:test';
import { DAY_MS, GOOGLE } from '../constants.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const robin = { subject: '1001', address: 'robin@library.example' };

  const accountID = await host.connect(robin);

  return {
    ...host,
    robin,
    accountID,

    // Ends the grant on Google's side, which the next daily check hears.
    breakGrant: async () => {
      host.google.endGrants(robin.address);

      await host.advance(DAY_MS);
    },
    listStates: async () => {
      const listed = await host.listAccounts();

      return listed.accounts.map((account) => account.state);
    },
  };
}

test('it notes once that Google ended the sign-in of an account', async () => {
  const ctx = await setupTest();

  await ctx.breakGrant();
  await ctx.advance(3 * DAY_MS);

  const states = await ctx.listStates();
  const changes = await ctx.countEvents('google.account-changed');

  expect({ states, changes }).toStrictEqual({ states: ['ended'], changes: 1 });
});

test('it notes that Google no longer renews a sign-in, and its return by itself', async () => {
  const ctx = await setupTest();

  ctx.google.answers.set(GOOGLE.tokenURL, () => new Response('', { status: 503 }));

  await ctx.advance(DAY_MS);
  await ctx.advance(DAY_MS / 24);
  await ctx.advance(DAY_MS / 24);
  await ctx.advance(DAY_MS / 24);

  const broken = await ctx.listStates();

  ctx.google.answers.delete(GOOGLE.tokenURL);

  await ctx.advance(DAY_MS / 24);

  const back = await ctx.listStates();

  expect({ broken, back }).toStrictEqual({ broken: ['failing'], back: ['working'] });
});

test('it reports no issue with an account that is off, and one once you turn it on', async () => {
  const ctx = await setupTest();

  await ctx.act('google.turn-off', { accountID: ctx.accountID });

  ctx.google.endGrants(ctx.robin.address);

  await ctx.advance(DAY_MS);

  const whileOff = await ctx.checkHealth();

  await ctx.act('google.turn-on', { accountID: ctx.accountID });
  await ctx.settle();

  expect({ whileOff, on: await ctx.checkHealth() }).toStrictEqual({
    whileOff: { isReady: true },
    on: {
      isReady: false,
      issues: [
        {
          key: ctx.accountID,
          text: expect.stringMatching(/^The Google account \S+ needs a new sign-in\.$/u),
          needsUser: true,
        },
      ],
    },
  });
});

test('it keeps the time an account last worked over a crash, from the last daily check', async () => {
  const ctx = await setupTest();

  await ctx.advance(DAY_MS);
  await ctx.crash();
  await ctx.breakGrant();

  const listed = await ctx.listAccounts();

  expect(listed.accounts.map((account) => account.lastWorkedAtMs)).toStrictEqual([
    Date.parse('2027-03-02T09:00:00Z'),
  ]);
});
