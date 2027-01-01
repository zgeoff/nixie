import { expect, test } from 'bun:test';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { GOOGLE } from './constants.ts';
import { startGoogleHost } from './test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  return {
    ...host,
    robin: { subject: '1001', address: 'robin@library.example' },
    kit: { subject: '1002', address: 'kit@example.org' },

    // Begins a sign-in, and gives the address of Google's page.
    begin: async (input: object = {}) => {
      const begun = await host.actInBrowser('google.connect', input);

      invariant(
        begun.kind === 'done' &&
          typeof begun.value === 'object' &&
          begun.value !== null &&
          'authorizeURL' in begun.value,
        'the sign-in began',
      );

      return String(begun.value.authorizeURL);
    },
    listSent: (address: string) =>
      host.google.requests
        .filter((request) => request.address === address)
        .map((request) => request.body),
  };
}

test('it connects an account, with its address and what you granted', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { leftOut: ['drive'] });
  const listed = await ctx.listAccounts();

  expect(listed).toStrictEqual({
    accounts: [
      {
        accountID,
        shortID: expect.any(String),
        address: 'robin@library.example',
        isOn: true,
        state: 'working',
        why: null,
        brokenSinceMs: null,
        lastWorkedAtMs: Date.parse('2027-03-01T09:00:00Z'),
        endsAtMs: null,
        permissions: {
          gmail: 'granted',
          calendar: 'granted',
          'calendar-list': 'granted',
          drive: 'left-out',
        },
      },
    ],
    forgotten: [],
  });
});

test('it asks Google for a lasting sign-in with every permission and the scopes granted before', async () => {
  const ctx = await setupTest();
  const authorizeURL = await ctx.begin();

  const query = Object.fromEntries(new URL(authorizeURL).searchParams);

  expect(query).toMatchObject({
    client_id: 'plots-1.apps.googleusercontent.com',
    redirect_uri: 'https://nixie.example.org/sign-in/return',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    scope: [
      'openid',
      'email',
      'https://www.googleapis.com/auth/gmail.modify',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
      'https://www.googleapis.com/auth/drive',
    ].join(' '),
  });
});

test('it declares wider access when you connect an account or sign in to it again', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.connect(ctx.robin, { accountID });

  const judged = ctx.judged.filter((one) => one.operation === 'google.connect');

  // The rules are asked as the action is made, and again as it is saved.
  expect(judged.map((one) => one.widensAccess)).toStrictEqual([true, true, true, true]);
});

test('it keeps the ID of an account that you sign in to again', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { leftOut: ['gmail'] });
  const again = await ctx.connect(ctx.robin, { accountID });
  const listed = await ctx.listAccounts();

  expect(again).toBe(accountID);
  expect(listed.accounts).toMatchObject([{ accountID, permissions: { gmail: 'granted' } }]);
});

test('it keeps the ID of an account that you connect as a new one, and ends no grant of it', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);
  const again = await ctx.connect(ctx.robin);
  const listed = await ctx.listAccounts();

  expect({ again, listed }).toMatchObject({
    again: accountID,
    listed: { accounts: [{ accountID, state: 'working' }], forgotten: [] },
  });

  expect(listed.accounts).toHaveLength(1);
  expect(ctx.listSent(GOOGLE.revokeURL)).toStrictEqual([]);
});

test('it leaves an account off that you sign in to again', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.act('google.turn-off', { accountID });
  await ctx.connect(ctx.robin, { accountID });

  const listed = await ctx.listAccounts();

  expect(listed.accounts).toMatchObject([{ accountID, isOn: false }]);
});

test("it refuses another account's answer to signing in again, and keeps the account", async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);
  const authorizeURL = await ctx.begin({ accountID });
  const finished = await ctx.finish(authorizeURL, ctx.kit);
  const listed = await ctx.listAccounts();

  expect(finished).toStrictEqual({ kind: 'refused', reason: 'other-account' });
  expect(listed.accounts).toMatchObject([{ accountID, address: 'robin@library.example' }]);
  expect(listed.accounts).toHaveLength(1);
});

test('it keeps nothing of a sign-in that names no address', async () => {
  const ctx = await setupTest();
  const authorizeURL = await ctx.begin();
  const finished = await ctx.finish(authorizeURL, { subject: '1003', address: '' });
  const listed = await ctx.listAccounts();

  expect(finished).toStrictEqual({ kind: 'refused', reason: 'not-kept' });
  expect(listed.accounts).toStrictEqual([]);
});

test('it connects only from your browser', async () => {
  const ctx = await setupTest();
  const connected = await ctx.act('google.connect');

  expect(connected).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'not-begun' },
    sentence:
      'The sign-in did not begin: a sign-in starts from a browser that you signed in to nixie.',
  });
});

test.each([['google.connect'], ['google.turn-off'], ['google.turn-on'], ['google.forget-account']])(
  'it refuses %s for an account that nixie does not have',
  async (operation) => {
    const ctx = await setupTest();
    const result = await ctx.actInBrowser(operation, { accountID: 'not-there' });

    expect(result).toMatchObject({
      kind: 'refused',
      refusal: { kind: 'no-account' },
      sentence: 'nixie has no such Google account.',
    });
  },
);

test('it turns an account off and on with the sign-in it has, and tells of each once', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.act('google.turn-off', { accountID });
  await ctx.act('google.turn-off', { accountID });

  const off = await ctx.listAccounts();
  const usableWhileOff = await ctx.readUsable();

  await ctx.act('google.turn-on', { accountID });

  const on = await ctx.listAccounts();
  const usable = await ctx.readUsable();
  const news = await ctx.readNews();

  expect({ off, usableWhileOff, on, usable }).toMatchObject({
    off: { accounts: [{ accountID, isOn: false, state: 'working' }] },
    usableWhileOff: [],
    on: { accounts: [{ accountID, isOn: true, state: 'working' }] },
    usable: [
      {
        type: 'google.account',
        id: accountID,
        name: 'robin@library.example',
        connectedAtMs: Date.parse('2027-03-01T09:00:00Z'),
      },
    ],
  });

  expect(news).toStrictEqual([
    "Wren turned a Google account off. The gmail_, calendar_ and drive_ tools don't work for it now. The account: robin@library.example",
    'Wren turned a Google account on again. The account: robin@library.example',
  ]);
});

test('it forgets an account but keeps deliveries and earlier activity, and tells Google', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.listAccounts();
  await ctx.act('google.turn-off', { accountID });

  const traces = await forgetAndReadTraces(ctx.getHost(), {
    words: 'robin@library.example',
    forget: async () => {
      await ctx.act('google.forget-account', { accountID });
      await ctx.settle();
    },
  });

  const listed = await ctx.listAccounts();
  const news = await ctx.readNews();

  const revoked = ctx.listSent(GOOGLE.revokeURL);

  expect(traces.after).toStrictEqual([
    'log: kernel.action-settled',
    'log: threads.delivered',
    'log: kernel.action-described',
  ]);

  expect(listed).toStrictEqual({ accounts: [], forgotten: [{ googleAnswer: 'confirmed' }] });

  expect(news).toStrictEqual([
    expect.stringContaining('turned a Google account off'),
    'Wren removed a Google account from nixie.',
  ]);

  expect(revoked).toHaveLength(1);
});

test('it says that Google has yet to answer about an account that you forgot', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  const answer = Promise.withResolvers<Response>();

  ctx.google.answers.set(GOOGLE.revokeURL, () => answer.promise);

  await ctx.act('google.forget-account', { accountID });

  const listed = await ctx.listAccounts();
  const removed = await ctx.act('google.remove-client');

  expect(listed).toStrictEqual({ accounts: [], forgotten: [{ googleAnswer: 'waiting' }] });

  expect(removed).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'client-in-use', by: 'removal' },
  });

  answer.resolve(Response.json({}));

  await ctx.settle();

  const after = await ctx.listAccounts();

  expect(after.forgotten).toStrictEqual([{ googleAnswer: 'confirmed' }]);
});

test('it says what Google answered of an account that you connected twice and then forgot', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin);

  const accountID = await ctx.connect(ctx.robin);

  await ctx.act('google.forget-account', { accountID });
  await ctx.settle();

  const listed = await ctx.listAccounts();

  expect(listed).toStrictEqual({ accounts: [], forgotten: [{ googleAnswer: 'confirmed' }] });
});

test('it gives an account that you forgot a new ID when you connect it again', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.act('google.forget-account', { accountID });
  await ctx.settle();

  const again = await ctx.connect(ctx.robin);

  expect(again).not.toBe(accountID);
});

test('it lists your addresses as places of yours, with those of accounts that are off', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.connect(ctx.kit);
  await ctx.act('google.turn-off', { accountID });

  const places = await ctx.readOwnPlaces();

  expect(places).toStrictEqual([
    { place: 'robin@library.example', sinceSeq: expect.any(Number) },
    { place: 'kit@example.org', sinceSeq: expect.any(Number) },
  ]);
});

test('it keeps the accounts over a crash', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.crash();

  const listed = await ctx.listAccounts();

  expect(listed.accounts).toMatchObject([{ accountID, state: 'working' }]);
});

test('it keeps account history across sign-in and after you forget the account', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  const host = ctx.getHost();
  const you = host.capability();

  const listed = await you.act('google.list-accounts', {});

  invariant(listed.kind === 'done');

  const activity = await you.act('kernel.activity', {});

  invariant(activity.kind === 'done');

  const readHistory = async () => {
    const list = await host.readActionPayloads(listed.actionID);
    const page = await host.readActionPayloads(activity.actionID);

    return { list: list.settled?.kind, activity: page.settled?.kind };
  };

  await ctx.connect(ctx.robin, { accountID });

  const reconnected = await readHistory();
  const forgotten = await ctx.act('google.forget-account', { accountID });

  await ctx.settle();

  expect({
    copied: activity.value.records,
    reconnected,
    forgotten: forgotten.kind,
    removed: await readHistory(),
  }).toStrictEqual({
    copied: expect.arrayContaining([
      expect.objectContaining({ operation: 'google.list-accounts' }),
    ]),
    reconnected: { list: 'present', activity: 'present' },
    forgotten: 'done',
    removed: { list: 'present', activity: 'present' },
  });
});
