import { expect, test } from 'bun:test';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { createRequestsInFlight } from './create-requests-in-flight.ts';
import { createTokenRenewals } from './create-token-renewals.ts';

function setupTest(answer: () => Promise<Response>) {
  const sent: string[] = [];

  const renewals = createTokenRenewals({
    clock: manualClock(0),
    scrub: createSecretScrub({ minChars: 8 }),
    requests: createRequestsInFlight(),
    network: {
      fetch: (url) => {
        sent.push(url);

        return answer();
      },
    },
  });

  return {
    sent,
    read: (tokenURL: string) =>
      renewals.read('account', {
        tokenURL,
        revokeURL: 'https://login.test/revoke',
        origins: ['https://login.test'],
        clientID: 'nixie-garden',
        clientSecret: {
          read: () => Promise.resolve({ kind: 'present', value: 'client-marrow-1' }),
        },
        slot: {
          read: () =>
            Promise.resolve({
              kind: 'present',
              value: 'refresh-onion-1',
              version: 1,
              isUnsure: false,
              isEnded: false,
            }),
          write: () => Promise.resolve('saved'),
          mark: () => Promise.resolve(true),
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

  await Promise.allSettled([reading]);

  expect(reading).rejects.toThrow('the account names a sign-in address that nixie may not use');
  expect(ctx.sent).toStrictEqual([]);
});

test('it cuts the tokens and the client secret from a failed renewal', async () => {
  const ctx = setupTest(() =>
    Promise.reject(new Error('reset after refresh-onion-1 and client-marrow-1')),
  );

  const reading = ctx.read('https://login.test/token');

  await Promise.allSettled([reading]);

  expect(reading).rejects.toThrow('reset after [secret removed] and [secret removed]');
});

test.each([
  { name: 'a string', status: 400, body: { error: 'invalid_grant' } },
  { name: "an object's code", status: 401, body: { error: { code: 'refresh_token_reused' } } },
])('it asks for a new sign-in when the provider ends it in $name', async (row) => {
  const ctx = setupTest(() => Promise.resolve(Response.json(row.body, { status: row.status })));
  const reading = ctx.read('https://login.test/token');

  await Promise.allSettled([reading]);

  expect(reading).rejects.toThrow('the account must be signed in again');
});

test('it reads a busy provider as no word on the account, whatever code it answers', async () => {
  const ctx = setupTest(() =>
    Promise.resolve(Response.json({ error: 'invalid_grant' }, { status: 429 })),
  );

  const reading = ctx.read('https://login.test/token');

  await Promise.allSettled([reading]);

  expect(reading).rejects.toThrow('the account service did not renew the sign-in');
});
