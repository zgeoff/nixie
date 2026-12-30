import { expect, test } from 'bun:test';
import { SendRefusedError } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { createRequestsInFlight } from './create-requests-in-flight.ts';
import { createTokenRenewals } from './create-token-renewals.ts';

function setupTest(answer: (signal: AbortSignal | null | undefined) => Promise<Response>) {
  const sent: string[] = [];
  const failing: string[] = [];
  const stored = { isForgotten: false, handleRenewed: () => {} };
  const clock = manualClock(0);
  const scrub = createSecretScrub();

  const renewals = createTokenRenewals({
    clock,
    scrub,
    requests: createRequestsInFlight(),
  });

  return {
    sent,
    failing,
    stored,
    clock,
    scrub,
    read: (tokenURL: string) =>
      renewals.read('account', {
        tokenURL,
        revokeURL: 'https://login.test/revoke',
        origins: ['https://login.test'],
        clientID: 'nixie-garden',
        clientSecret: {
          read: () => Promise.resolve({ kind: 'present', value: 'client-marrow-1' }),
        },
        openNetwork: () =>
          Promise.resolve({
            network: {
              fetch: (url, init) => {
                sent.push(url);

                return answer(init?.signal);
              },
              connect: () => Promise.reject(new Error('a provider has no socket')),
            },
            refused: [],
            close: () => {},
          }),
        readIsShared: () => Promise.resolve(false),
        noteFailing: (reason) => {
          failing.push(reason);

          return Promise.resolve();
        },
        slot: {
          read: () => {
            if (stored.isForgotten) {
              return Promise.resolve({ kind: 'missing' });
            }

            return Promise.resolve({
              kind: 'present',
              value: 'refresh-onion-1',
              version: 1,
              isUnsure: false,
              isEnded: false,
            });
          },
          write: () => Promise.resolve('saved'),
          mark: (_base, mark) => {
            if (!mark.isUnsure) {
              stored.handleRenewed();
            }

            return Promise.resolve(true);
          },
        },
      }),
  };
}

test.each([
  { name: 'an address with no encryption', tokenURL: 'http://login.test/token' },
  { name: 'a site the user never signed in with', tokenURL: 'https://elsewhere.test/token' },
])('it sends no token to $name', async (row) => {
  const ctx = setupTest(() => Promise.resolve(Response.json({ access_token: 'access-turnip-1' })));
  const reading = ctx.read(row.tokenURL);

  await expect(reading).rejects.toThrow(
    'the account names a sign-in address that nixie may not use',
  );

  expect(ctx.sent).toStrictEqual([]);
});

test('it scrubs the tokens and the client secret from a failed renewal', async () => {
  const ctx = setupTest(() =>
    Promise.reject(new Error('reset after refresh-onion-1 and client-marrow-1')),
  );

  const reading = ctx.read('https://login.test/token');

  await expect(reading).rejects.toThrow('reset after [secret removed] and [secret removed]');
});

test.each([
  { name: 'a string', status: 400, body: { error: 'invalid_grant' } },
  { name: "an object's code", status: 401, body: { error: { code: 'refresh_token_reused' } } },
])('it asks for a new sign-in when the provider ends it in $name', async (row) => {
  const ctx = setupTest(() => Promise.resolve(Response.json(row.body, { status: row.status })));
  const reading = ctx.read('https://login.test/token');

  await expect(reading).rejects.toThrow('the account must be signed in again');
});

test('it counts a 429, a 200 with no access token and an unknown 4xx code as service errors, never as a refusal', async () => {
  const answers = [
    Response.json({ error: 'invalid_grant' }, { status: 429 }),
    Response.json({}),
    Response.json({ error: 'unknown' }, { status: 400 }),
  ];

  const ctx = setupTest(() =>
    Promise.resolve(answers.shift() ?? Response.json({ access_token: 'access-turnip-1' })),
  );

  const failed = {
    message: 'the account service did not renew the sign-in',
    why: 'renewal-failed',
  };

  await expect(ctx.read('https://login.test/token')).rejects.toMatchObject(failed);

  ctx.clock.advance(60_000);

  await expect(ctx.read('https://login.test/token')).rejects.toMatchObject(failed);

  ctx.clock.advance(60_000);

  await expect(ctx.read('https://login.test/token')).rejects.toMatchObject(failed);

  expect({ asked: ctx.sent.length, failing: ctx.failing }).toStrictEqual({
    asked: 3,
    failing: ['refused'],
  });
});

test.each([
  {
    name: 'a provider that is busy',
    answer: () => Promise.resolve(new Response('', { status: 503 })),
    reason: 'busy',
  },
  {
    name: 'a provider that says no',
    answer: () => Promise.resolve(Response.json({ error: 'invalid_request' }, { status: 400 })),
    reason: 'refused',
  },
  {
    name: 'a provider that never answers',
    answer: () => Promise.reject(new Error('connection reset')),
    reason: 'no-answer',
  },
  {
    name: 'a network that refuses the address',
    answer: () =>
      Promise.reject(
        new SendRefusedError('login.test has a private address', { changed: 'nothing' }),
      ),
    reason: 'denied',
  },
])('it says why renewals keep failing with $name, from the third failure', async (row) => {
  const ctx = setupTest(row.answer);

  await Promise.allSettled([ctx.read('https://login.test/token')]);

  ctx.clock.advance(60_000);

  await Promise.allSettled([ctx.read('https://login.test/token')]);

  const early = [...ctx.failing];

  ctx.clock.advance(60_000);

  await Promise.allSettled([ctx.read('https://login.test/token')]);

  expect({ early, failing: ctx.failing }).toStrictEqual({ early: [], failing: [row.reason] });
});

test('it gives up on a provider that holds the renewal for 30 seconds', async () => {
  const ctx = setupTest(
    (signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          const reason = signal.reason instanceof Error ? signal.reason : new Error('cut');

          reject(reason);
        });
      }),
  );

  const reading = ctx.read('https://login.test/token');
  const settled = Promise.allSettled([reading]);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  ctx.clock.advance(30_000);

  await settled;

  await expect(reading).rejects.toThrow('the account service gave no answer within 30000 ms');
});

test('it refreshes before the token expires, and not before', async () => {
  const ctx = setupTest(() =>
    Promise.resolve(Response.json({ access_token: 'access-turnip-1', expires_in: 3600 })),
  );

  await ctx.read('https://login.test/token');

  ctx.clock.advance(3600 * 1000 - 5 * 60_000 - 1);

  await ctx.read('https://login.test/token');

  const sentOutside = ctx.sent.length;

  ctx.clock.advance(1);

  await ctx.read('https://login.test/token');

  expect({ sentOutside, sentInside: ctx.sent.length }).toStrictEqual({
    sentOutside: 1,
    sentInside: 2,
  });
});

test('it refreshes a token at least every 7 days', async () => {
  const ctx = setupTest(() =>
    Promise.resolve(
      Response.json({ access_token: 'access-turnip-1', expires_in: 30 * 24 * 60 * 60 }),
    ),
  );

  await ctx.read('https://login.test/token');

  ctx.clock.advance(7 * 24 * 60 * 60_000 - 1);

  await ctx.read('https://login.test/token');

  const sentBefore = ctx.sent.length;

  ctx.clock.advance(1);

  await ctx.read('https://login.test/token');

  expect({ sentBefore, sentAfter: ctx.sent.length }).toStrictEqual({ sentBefore: 1, sentAfter: 2 });
});

test('it forgets a replaced token a day after its end, and not before', async () => {
  const answers = ['access-turnip-1', 'access-turnip-2', 'access-turnip-3'];

  const ctx = setupTest(() =>
    Promise.resolve(Response.json({ access_token: answers.shift(), expires_in: 3600 })),
  );

  await ctx.read('https://login.test/token');

  ctx.clock.advance(25 * 60 * 60_000 - 1);

  await ctx.read('https://login.test/token');

  const before = ctx.scrub.scrubText('access-turnip-1 access-turnip-2');

  ctx.clock.advance(60 * 60_000);

  await ctx.read('https://login.test/token');

  const after = ctx.scrub.scrubText('access-turnip-1 access-turnip-2 access-turnip-3');

  expect({ before, after }).toStrictEqual({
    before: '[secret removed] [secret removed]',
    after: 'access-turnip-1 [secret removed] [secret removed]',
  });
});

test.each([
  { name: 'no end', first: {}, second: { expires_in: 60 } },
  { name: 'a later end', first: { expires_in: 30 * 24 * 60 * 60 }, second: { expires_in: 60 } },
])('it goes on scrubbing a token that an earlier answer gave $name', async (row) => {
  const answers = [
    { access_token: 'access-turnip-1', ...row.first },
    { access_token: 'access-turnip-1', ...row.second },
    { access_token: 'access-turnip-2' },
  ];

  const ctx = setupTest(() => Promise.resolve(Response.json(answers.shift())));

  await ctx.read('https://login.test/token');

  ctx.clock.advance(7 * 24 * 60 * 60_000);

  await ctx.read('https://login.test/token');

  ctx.clock.advance(2 * 24 * 60 * 60_000);

  await ctx.read('https://login.test/token');

  expect(ctx.scrub.scrubText('access-turnip-1 access-turnip-2')).toBe(
    '[secret removed] [secret removed]',
  );
});

test('it hands out no token when a forget lands as the renewal is stored', async () => {
  const ctx = setupTest(() => Promise.resolve(Response.json({ access_token: 'access-turnip-1' })));

  ctx.stored.handleRenewed = () => {
    ctx.stored.isForgotten = true;
  };

  const read = await ctx.read('https://login.test/token');

  expect(read).toStrictEqual({ kind: 'missing' });
});
