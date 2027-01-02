import { expect, test } from 'bun:test';
import { DAY_MS } from '../constants.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';
import { PROBE_REQUESTS } from './probe-requests.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  return {
    ...host,
    robin: { subject: '1001', address: 'robin@library.example' },
    kit: { subject: '1002', address: 'kit@example.org' },

    // The addresses that a check asked for an account since the last call, in order. The poll for new
    // mail asks Gmail for others meanwhile.
    takeAsked: (() => {
      const checked = new Set<string>(Object.values(PROBE_REQUESTS).map((request) => request.url));

      let seen = 0;

      return (address: string) => {
        const fresh = host.google.requests.slice(seen);

        seen = host.google.requests.length;

        return fresh
          .filter((one) => one.account === address && checked.has(one.address))
          .map((one) => one.address);
      };
    })(),
    readPermissions: async (address: string) => {
      const listed = await host.listAccounts();

      return listed.accounts.find((account) => account.address === address)?.permissions ?? null;
    },
    check: () => host.checkHealth(),
  };
}

test('it reads each permission right after a sign-in and then once a day', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin);

  const first = ctx.takeAsked(ctx.robin.address);

  await ctx.advance(DAY_MS - 1);

  const early = ctx.takeAsked(ctx.robin.address);

  await ctx.advance(1);

  const daily = ctx.takeAsked(ctx.robin.address);

  const every = [
    'https://gmail.googleapis.com/gmail/v1/users/me/labels',
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    'https://www.googleapis.com/calendar/v3/users/me/calendarList',
    'https://www.googleapis.com/drive/v3/files',
  ];

  expect({ first, early, daily }).toStrictEqual({ first: every, early: [], daily: every });
});

test('it stops halfway through an account that you turn off', async () => {
  const ctx = await setupTest();

  ctx.google.hooks.onRequest = async (request) => {
    if (request.address === PROBE_REQUESTS.calendar.url) {
      const accountID = await ctx.readAccountID(ctx.robin.address);

      await ctx.act('google.turn-off', { accountID });
    }
  };

  await ctx.connect(ctx.robin);

  const asked = ctx.takeAsked(ctx.robin.address);

  const health = await ctx.check();

  expect(asked).toStrictEqual([
    'https://gmail.googleapis.com/gmail/v1/users/me/labels',
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
  ]);

  expect(health).toStrictEqual({ isReady: true });
});

test('it asks nothing for an account that is off, and checks it as you turn it on', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.act('google.turn-off', { accountID });

  ctx.takeAsked(ctx.robin.address);

  await ctx.advance(2 * DAY_MS);

  const whileOff = ctx.takeAsked(ctx.robin.address);

  await ctx.act('google.turn-on', { accountID });
  await ctx.settle();

  const after = ctx.takeAsked(ctx.robin.address);

  expect(whileOff).toStrictEqual([]);
  expect(after).toHaveLength(4);
});

test('it sees an API that is off, and that you turned it on, within a day', async () => {
  const ctx = await setupTest();

  ctx.google.offAPIs.add('drive');

  await ctx.connect(ctx.robin);

  const off = await ctx.readPermissions(ctx.robin.address);

  ctx.google.offAPIs.delete('drive');

  await ctx.advance(DAY_MS);

  const on = await ctx.readPermissions(ctx.robin.address);

  expect({ off, on }).toMatchObject({
    off: { gmail: 'granted', drive: 'api-off' },
    on: { gmail: 'granted', drive: 'granted' },
  });
});

test('it asks for no permission that you left out, until you sign in again and grant it', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin, { leftOut: ['drive'] });

  // A narrower permission can pass the read, so its answer would say too much.
  ctx.google.answers.set(PROBE_REQUESTS.drive.url, () => Response.json({ files: [] }));

  await ctx.advance(DAY_MS);

  const leftOut = await ctx.readPermissions(ctx.robin.address);

  const asked = ctx.takeAsked(ctx.robin.address);

  await ctx.connect(ctx.robin, { accountID });

  const granted = await ctx.readPermissions(ctx.robin.address);

  expect(asked).not.toContain('https://www.googleapis.com/drive/v3/files');

  expect({ leftOut, granted }).toMatchObject({
    leftOut: { drive: 'left-out' },
    granted: { drive: 'granted' },
  });
});

test.each([
  ['a limit', 429, {}],
  ['a used-up quota', 403, { error: { errors: [{ reason: 'quotaExceeded' }] } }],
  ['an error of its servers', 503, {}],
])('it keeps the last result when Google answers with %s', async (_title, status, body) => {
  const ctx = await setupTest();

  ctx.google.offAPIs.add('drive');

  await ctx.connect(ctx.robin);

  ctx.google.answers.set(PROBE_REQUESTS.drive.url, () => Response.json(body, { status }));

  await ctx.advance(DAY_MS);

  const kept = await ctx.readPermissions(ctx.robin.address);

  expect(kept).toMatchObject({ gmail: 'granted', drive: 'api-off' });
});

test('it tries an account again a minute after a failure, and checks the others meanwhile', async () => {
  const ctx = await setupTest();

  await ctx.connect(ctx.robin);

  ctx.google.answers.set(PROBE_REQUESTS.gmail.url, () => new Response('', { status: 503 }));

  await ctx.advance(DAY_MS / 2);
  await ctx.connect(ctx.kit);

  ctx.google.answers.delete(PROBE_REQUESTS.gmail.url);
  ctx.takeAsked(ctx.kit.address);

  await ctx.advance(59_999);

  const early = ctx.takeAsked(ctx.kit.address);

  await ctx.advance(1);

  const retried = ctx.takeAsked(ctx.kit.address);

  const health = await ctx.check();

  expect(early).toStrictEqual([]);
  expect(retried).toHaveLength(4);
  expect(health).toStrictEqual({ isReady: true });
});

test('it waits as long as Google asks', async () => {
  const ctx = await setupTest();

  ctx.google.answers.set(
    PROBE_REQUESTS.gmail.url,
    () => new Response('', { status: 429, headers: { 'retry-after': '600' } }),
  );

  await ctx.connect(ctx.robin);

  ctx.takeAsked(ctx.robin.address);

  await ctx.advance(599_999);

  const early = ctx.takeAsked(ctx.robin.address);

  await ctx.advance(1);

  const retried = ctx.takeAsked(ctx.robin.address);

  expect(early).toStrictEqual([]);
  expect(retried).toHaveLength(1);
});

test('it reports an account that keeps failing to the health of nixie', async () => {
  const ctx = await setupTest();

  ctx.google.answers.set(PROBE_REQUESTS.gmail.url, () => new Response('', { status: 503 }));

  await ctx.connect(ctx.robin);

  const first = await ctx.check();

  await ctx.advance(60_000);
  await ctx.advance(120_000);

  const third = await ctx.check();
  const listed = await ctx.listAccounts();

  expect(first).toStrictEqual({ isReady: true });

  expect(third).toStrictEqual({
    isReady: false,
    issues: [
      {
        key: String(listed.accounts[0]?.accountID),
        text: `The Google account ${String(listed.accounts[0]?.shortID)} keeps failing.`,
        needsUser: false,
      },
    ],
  });
});
