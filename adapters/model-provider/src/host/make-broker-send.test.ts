import { expect, test } from 'bun:test';
import { CREDENTIAL_STAND_IN } from '../constants.ts';
import { buildScriptedFetch } from '../test-utils/build-scripted-fetch.ts';
import type { ProviderAPI, ProviderCredential, ProviderProfile } from '../types.ts';
import { makeBrokerSend } from './make-broker-send.ts';

function setupTest(api: ProviderAPI, credential: ProviderCredential) {
  const secret = 'garden-secret-value';
  const scripted = buildScriptedFetch([{ kind: 'error', status: 418, body: {} }]);

  const profile: ProviderProfile = {
    api,
    model: 'claude-haiku-5-5',
    baseURL: 'https://model.test/v1',
    credential,
    effort: 'medium',
    cacheLifetime: 'short',
  };

  const send = makeBrokerSend({
    profile,
    readSecret: () => Promise.resolve(secret),
    send: scripted.send,
    scrubReply: (reply, value) =>
      new Response(reply.body, { headers: { 'x-scrubbed-of': value }, status: reply.status }),
  });

  return { secret, scripted, send };
}

test.each<{
  api: ProviderAPI;
  credential: ProviderCredential;
  header: string;
  carried: string;
  bearer: boolean;
}>([
  {
    api: 'anthropic-messages',
    credential: { kind: 'api_key' },
    header: 'x-api-key',
    carried: CREDENTIAL_STAND_IN,
    bearer: false,
  },
  {
    api: 'anthropic-messages',
    credential: { kind: 'claude_plan' },
    header: 'authorization',
    carried: `Bearer sk-ant-oat-${CREDENTIAL_STAND_IN}`,
    bearer: true,
  },
  {
    api: 'openai-responses',
    credential: { kind: 'api_key' },
    header: 'authorization',
    carried: `Bearer ${CREDENTIAL_STAND_IN}`,
    bearer: true,
  },
])('it swaps the $credential.kind stand-in for the secret in $header', async (row) => {
  const ctx = setupTest(row.api, row.credential);

  const reply = await ctx.send('https://model.test/v1/messages', {
    method: 'POST',
    headers: { [row.header]: row.carried },
    body: '{}',
  });

  const expected = row.bearer ? `Bearer ${ctx.secret}` : ctx.secret;

  expect({
    sent: ctx.scripted.requests[0]?.headers[row.header],
    scrubbedOf: reply.headers.get('x-scrubbed-of'),
  }).toStrictEqual({ sent: expected, scrubbedOf: ctx.secret });
});

test.each([
  'https://elsewhere.test/v1/messages',
  'https://model.test/v2/messages',
  'https://model.test/v10/messages',
  'http://model.test/v1/messages',
  'https://model.test:8443/v1/messages',
  'https://model.test@elsewhere.test/v1/messages',
  'https://model.test/v1/../admin/messages',
])('it refuses to send to %s, outside the base URL', async (url) => {
  const ctx = setupTest('anthropic-messages', { kind: 'api_key' });
  const sent = ctx.send(url, { headers: { 'x-api-key': CREDENTIAL_STAND_IN } });

  expect({ error: await sent.catch(String), requests: ctx.scripted.requests.length }).toMatchObject(
    {
      error: expect.stringContaining('outside the profile'),
      requests: 0,
    },
  );
});

test('it refuses a request whose header carries no stand-in, so the secret goes nowhere else', async () => {
  const ctx = setupTest('anthropic-messages', { kind: 'api_key' });

  const sent = ctx.send('https://model.test/v1/messages', {
    headers: { authorization: `Bearer ${CREDENTIAL_STAND_IN}` },
  });

  expect({ error: await sent.catch(String), requests: ctx.scripted.requests.length }).toMatchObject(
    {
      error: expect.stringContaining('no credential stand-in in its x-api-key header'),
      requests: 0,
    },
  );
});
