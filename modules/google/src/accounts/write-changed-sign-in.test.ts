import { expect, test } from 'bun:test';
import { DAY_MS, GOOGLE } from '../constants.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';
import { writeFailedCall } from './write-failed-call.ts';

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
    failCall: () =>
      host.getHost().write(host.getFeature().feature, (tx) => writeFailedCall(tx, accountID)),
    startRun: (id: string) => host.act('google.read-status', {}, [{ type: 'bench.job', id }]),
    listStates: async () => {
      const listed = await host.listAccounts();

      return listed.accounts.map((account) => account.state);
    },
  };
}

test('it tells once that Google ended the sign-in of an account', async () => {
  const ctx = await setupTest();

  await ctx.breakGrant();
  await ctx.advance(DAY_MS);

  const states = await ctx.listStates();
  const news = await ctx.readNews();

  expect(states).toStrictEqual(['ended']);

  expect(news).toStrictEqual([
    "A Google account stopped working. Google ended its sign-in, so only a new sign-in helps. It broke at 2027-03-02T09:00:00.000Z. It last worked at 2027-03-01T09:00:00.000Z. The gmail_, calendar_ and drive_ tools don't work for it now. Wren can sign in to it again on the Google page, at /google. The account: robin@library.example",
  ]);
});

test('it tells once more after 2 days, of an account that is still broken', async () => {
  const ctx = await setupTest();

  await ctx.breakGrant();
  await ctx.advance(2 * DAY_MS - 1);

  const before = await ctx.readNews();

  await ctx.advance(1);
  await ctx.advance(3 * DAY_MS);

  const news = await ctx.readNews();

  expect(before).toHaveLength(1);
  expect(news).toHaveLength(2);

  expect(news[1]).toStartWith(
    "A Google account still doesn't work after 2 days. Google ended its sign-in, so only a new sign-in helps. It broke at 2027-03-02T09:00:00.000Z.",
  );
});

test('it counts what went without an account in the break, and tells when it works again', async () => {
  const ctx = await setupTest();

  await ctx.failCall();
  await ctx.startRun('run-1');
  await ctx.breakGrant();
  await ctx.failCall();
  await ctx.failCall();
  await ctx.startRun('run-2');
  await ctx.startRun('run-2');
  await ctx.connect(ctx.robin, { accountID: ctx.accountID });

  const news = await ctx.readNews();

  await ctx.advance(3 * DAY_MS);

  const later = await ctx.readNews();

  expect(news[1]).toBe(
    "A Google account works again. While it didn't, 2 calls failed and 1 task run went without it. The account: robin@library.example",
  );

  expect(later).toHaveLength(2);
});

test('it starts the counts afresh with each break', async () => {
  const ctx = await setupTest();

  await ctx.breakGrant();
  await ctx.failCall();
  await ctx.startRun('run-1');
  await ctx.connect(ctx.robin, { accountID: ctx.accountID });
  await ctx.breakGrant();
  await ctx.connect(ctx.robin, { accountID: ctx.accountID });

  const news = await ctx.readNews();

  expect(news).toHaveLength(4);

  expect(news[3]).toBe(
    "A Google account works again. While it didn't, 0 calls failed and 0 task runs went without it. The account: robin@library.example",
  );
});

test('it tells of an account whose sign-in Google no longer renews, and of its return by itself', async () => {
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
  const news = await ctx.readNews();

  expect({ broken, back }).toStrictEqual({ broken: ['failing'], back: ['working'] });
  expect(news).toHaveLength(2);

  expect(news[0]).toStartWith(
    'A Google account stopped working. Google is too busy to renew its sign-in, and nixie keeps trying.',
  );

  expect(news[1]).toStartWith('A Google account works again.');
});

test('it gives no news of a break while the account is off, and tells of it once you turn it on', async () => {
  const ctx = await setupTest();

  await ctx.act('google.turn-off', { accountID: ctx.accountID });

  ctx.google.endGrants(ctx.robin.address);

  await ctx.advance(3 * DAY_MS);

  const whileOff = await ctx.readNews();

  await ctx.act('google.turn-on', { accountID: ctx.accountID });
  await ctx.settle();

  const news = await ctx.readNews();

  expect(whileOff).toHaveLength(1);

  expect(news.map((words) => words.split('. ')[0])).toStrictEqual([
    'Wren turned a Google account off',
    'Wren turned a Google account on again',
    'A Google account stopped working',
  ]);
});

test('it gives no news of the return of an account that is off', async () => {
  const ctx = await setupTest();

  await ctx.breakGrant();
  await ctx.act('google.turn-off', { accountID: ctx.accountID });
  await ctx.connect(ctx.robin, { accountID: ctx.accountID });

  const news = await ctx.readNews();

  expect(news.map((words) => words.split('. ')[0])).toStrictEqual([
    'A Google account stopped working',
    'Wren turned a Google account off',
  ]);
});

test('it keeps the time an account last worked over a crash, from the last daily check', async () => {
  const ctx = await setupTest();

  await ctx.advance(DAY_MS);
  await ctx.crash();
  await ctx.breakGrant();

  const news = await ctx.readNews();

  expect(news[0]).toContain('It last worked at 2027-03-02T09:00:00.000Z.');
});
