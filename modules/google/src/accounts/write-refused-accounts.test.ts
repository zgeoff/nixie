import { expect, test } from 'bun:test';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const accountID = await host.connect({ subject: '1001', address: 'robin@library.example' });

  return {
    ...host,
    accountID,

    // Google takes no token on these, though it still gives new ones.
    refuse: (addresses: readonly string[]) => {
      for (const address of addresses) {
        host.google.answers.set(address, () => new Response('', { status: 401 }));
      }
    },
    readAccount: async () => {
      const listed = await host.listAccounts();

      return listed.accounts.map((account) => ({ state: account.state, why: account.why }));
    },
  };
}

test('it tells once of an account that Gmail refuses though its sign-in renews, and of its return', async () => {
  const ctx = await setupTest();

  ctx.refuse([
    'https://gmail.googleapis.com/gmail/v1/users/me/history',
    'https://gmail.googleapis.com/gmail/v1/users/me/labels',
  ]);

  await ctx.advance(120_000);
  await ctx.advance(60_000);
  await ctx.advance(120_000);

  const broken = await ctx.readAccount();
  const news = await ctx.readNews();

  ctx.google.answers.clear();

  await ctx.advance(240_000);

  const back = await ctx.readAccount();
  const later = await ctx.readNews();

  expect({ broken, back }).toStrictEqual({
    broken: [{ state: 'failing', why: 'unauthorised' }],
    back: [{ state: 'working', why: null }],
  });

  expect(news).toHaveLength(1);

  expect(news[0]).toStartWith(
    'A Google account stopped working. Google refuses its sign-in, though it still renews, and nixie keeps trying.',
  );

  expect(later).toHaveLength(2);
  expect(later[1]).toStartWith('A Google account works again.');
});

test('it hears of the refusal from a call of a tool too', async () => {
  const ctx = await setupTest();

  ctx.refuse([
    'https://www.googleapis.com/drive/v3/files',
    'https://www.googleapis.com/calendar/v3/users/me/calendarList',
  ]);

  await ctx.actOverTime('google.calendar-list', {});
  await ctx.advance(120_000);

  const accounts = await ctx.readAccount();

  expect(accounts).toStrictEqual([{ state: 'failing', why: 'unauthorised' }]);
});

test('it tells of no break when Google takes the sign-in again by the next call', async () => {
  const ctx = await setupTest();

  ctx.refuse(['https://www.googleapis.com/calendar/v3/users/me/calendarList']);

  await ctx.actOverTime('google.calendar-list', {});

  ctx.google.answers.clear();

  await ctx.actOverTime('google.calendar-list', {});
  await ctx.advance(120_000);

  const accounts = await ctx.readAccount();
  const news = await ctx.readNews();

  expect(accounts).toStrictEqual([{ state: 'working', why: null }]);
  expect(news).toStrictEqual([]);
});

test('it goes on looking for new mail while another service refuses the sign-in', async () => {
  const ctx = await setupTest();

  ctx.refuse(['https://www.googleapis.com/calendar/v3/users/me/calendarList']);

  await ctx.actOverTime('google.calendar-list', {});
  await ctx.advance(120_000);

  const before = ctx.google.requests.length;

  await ctx.advance(120_000);

  const accounts = await ctx.readAccount();

  const asked = ctx.google.requests.slice(before).map((request) => request.address);

  expect(accounts).toStrictEqual([{ state: 'failing', why: 'unauthorised' }]);
  expect(asked).toContain('https://gmail.googleapis.com/gmail/v1/users/me/history');
});

test('it forgets a refusal of the sign-in that you replaced', async () => {
  const ctx = await setupTest();

  ctx.refuse(['https://www.googleapis.com/calendar/v3/users/me/calendarList']);

  await ctx.actOverTime('google.calendar-list', {});

  ctx.google.answers.clear();

  await ctx.connect(
    { subject: '1001', address: 'robin@library.example' },
    { accountID: ctx.accountID },
  );

  await ctx.advance(120_000);

  const accounts = await ctx.readAccount();
  const news = await ctx.readNews();

  expect(accounts).toStrictEqual([{ state: 'working', why: null }]);
  expect(news).toStrictEqual([]);
});
