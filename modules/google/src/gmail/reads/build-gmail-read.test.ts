import { expect, test } from 'bun:test';
import { DAY_MS } from '../../constants.ts';
import { startGoogleHost } from '../../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const accountID = await host.connect(
    { subject: '1001', address: 'robin@library.example' },
    { leftOut: ['calendar', 'calendar-list', 'drive'] },
  );

  return {
    ...host,
    accountID,
    mailbox: host.google.gmail.open('robin@library.example'),
    listAddress: 'https://gmail.googleapis.com/gmail/v1/users/me/messages',
    countFailedCalls: async () => {
      const events = await host.getHost().readOpenedLog();

      return events.filter((event) => event.envelope.kind === 'google.call-failed').length;
    },
  };
}

test('it says that no answer came when Google stays silent, and whoever asked hears so', async () => {
  const ctx = await setupTest();

  ctx.google.hooks.isSilent = (request, when) =>
    when === 'before' && request.address === ctx.listAddress;

  const ended = await ctx.actOverTime('google.mail-search', { query: 'ladder' });

  expect(ended.result).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'it got no answer' },
  });
});

test('it reads again within seconds after an error of Google', async () => {
  const ctx = await setupTest();

  const tries = { count: 0 };

  ctx.google.answers.set(ctx.listAddress, () => {
    tries.count += 1;

    return tries.count === 1
      ? new Response('', { status: 503 })
      : Response.json({ messages: [], resultSizeEstimate: 0 });
  });

  const ended = await ctx.actOverTime('google.mail-search', { query: 'ladder' });

  expect(ended.result).toMatchObject({ kind: 'done', value: { messages: [] } });
  expect(ended.tookMs).toBeWithin(1000, 3000);
});

test('it waits out a short wait that Google asks for, and ends at a long one with its length', async () => {
  const ctx = await setupTest();

  const waits = ['25', '600'];

  ctx.google.answers.set(ctx.listAddress, () => {
    const wait = waits.shift();

    return wait === undefined
      ? Response.json({ messages: [] })
      : new Response('', { status: 429, headers: { 'retry-after': wait } });
  });

  const ended = await ctx.actOverTime('google.mail-search', { query: 'ladder' });

  expect(ended.result).toMatchObject({
    kind: 'sent',
    outcome: {
      kind: 'failed',
      reason: 'Google asks to wait 600 seconds before the next request.',
    },
  });

  expect(ended.tookMs).toBe(30_000);
});

test('it asks for a new sign-in when Google ended this one, and counts the call that failed', async () => {
  const ctx = await setupTest();

  ctx.google.endGrants('robin@library.example');

  await ctx.advance(DAY_MS);

  const ended = await ctx.act('google.mail-search', { query: 'ladder' });
  const count = await ctx.countFailedCalls();

  expect(ended).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'sign-in-again', accountID: ctx.accountID },
  });

  expect(count).toBe(1);
});

test('it reads nothing of an account that is off, and says so', async () => {
  const ctx = await setupTest();

  await ctx.act('google.turn-off', { accountID: ctx.accountID });

  const before = ctx.google.requests.length;

  const ended = await ctx.act('google.mail-search', { query: 'ladder' });

  expect(ended).toMatchObject({ kind: 'refused', refusal: { kind: 'account-off' } });
  expect(ctx.google.requests.slice(before)).toStrictEqual([]);
});

test('it stops halfway when you turn the account off between two requests', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver();

  ctx.google.hooks.onRequest = async (request) => {
    if (request.address === ctx.listAddress) {
      await ctx.act('google.turn-off', { accountID: ctx.accountID });
    }
  };

  const ended = await ctx.act('google.mail-search', { query: 'ladder' });

  const last = ctx.google.requests.at(-1);

  expect(ended).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'This Google account is turned off in nixie.' },
  });

  expect(last?.address).toBe(ctx.listAddress);
});

test('it shows nothing of an account that you forgot while the read was out', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver({ subject: 'The marrow ladder' });

  ctx.google.hooks.onRequest = async (request) => {
    if (request.address === ctx.listAddress) {
      await ctx.act('google.forget-account', { accountID: ctx.accountID });
    }
  };

  const ended = await ctx.act('google.mail-search', { query: 'ladder' });

  expect(JSON.stringify(ended)).not.toContain('marrow');
  expect(ended).toMatchObject({ kind: 'sent', outcome: {} });
});
