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

test('it notes once that Gmail refuses an account though its sign-in renews, and its return', async () => {
  const ctx = await setupTest();

  ctx.refuse([
    'https://gmail.googleapis.com/gmail/v1/users/me/history',
    'https://gmail.googleapis.com/gmail/v1/users/me/labels',
  ]);

  await ctx.advance(120_000);
  await ctx.advance(60_000);
  await ctx.advance(120_000);

  const broken = await ctx.readAccount();
  const changesWhileBroken = await ctx.countEvents('google.account-changed');

  ctx.google.answers.clear();

  await ctx.advance(240_000);

  expect({ broken, changesWhileBroken, back: await ctx.readAccount() }).toStrictEqual({
    broken: [{ state: 'failing', why: 'unauthorised' }],
    changesWhileBroken: 1,
    back: [{ state: 'working', why: null }],
  });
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

test.each([
  [
    'google.mail-search',
    { query: 'pears' },
    'https://gmail.googleapis.com/gmail/v1/users/me/messages',
  ],
  [
    'google.mail-send',
    { to: ['sam@example.org'], subject: 'Pears', text: 'Ripe.' },
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
  ],
  [
    'google.calendar-list-events',
    { from: '2027-03-01T00:00:00Z', to: '2027-03-02T00:00:00Z' },
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
  ],
  [
    'google.calendar-create-event',
    { title: 'Fair', start: '2027-03-04T10:00:00Z', end: '2027-03-04T11:00:00Z' },
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
  ],
  ['google.drive-search', { query: 'pears' }, 'https://www.googleapis.com/drive/v3/files'],
  [
    'google.drive-create',
    { name: 'Pears', text: 'Prune them.', as: 'text' },
    'https://www.googleapis.com/upload/drive/v3/files',
  ],
])(
  'it asks to try %s again later while Google refuses a sign-in that renews',
  async (operation, input, address) => {
    const ctx = await setupTest();

    ctx.refuse([address]);

    const heard = await ctx.actOverTime(operation, input);

    expect(heard.result).toMatchObject({
      outcome: {
        kind: 'failed',
        reason:
          'Google refuses the sign-in of this account for now. nixie keeps trying, so try again later.',
      },
    });
  },
);

test('it notes no break when Google takes the sign-in again by the next call', async () => {
  const ctx = await setupTest();

  ctx.refuse(['https://www.googleapis.com/calendar/v3/users/me/calendarList']);

  await ctx.actOverTime('google.calendar-list', {});

  ctx.google.answers.clear();

  await ctx.actOverTime('google.calendar-list', {});
  await ctx.advance(120_000);

  const accounts = await ctx.readAccount();
  const changes = await ctx.countEvents('google.account-changed');

  expect(accounts).toStrictEqual([{ state: 'working', why: null }]);
  expect(changes).toBe(0);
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
  const changes = await ctx.countEvents('google.account-changed');

  expect(accounts).toStrictEqual([{ state: 'working', why: null }]);
  expect(changes).toBe(0);
});
