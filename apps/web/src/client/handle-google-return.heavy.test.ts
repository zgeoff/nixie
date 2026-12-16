import { expect, test } from 'bun:test';
import { connectionStore } from '../test-utils/mocks/connection-store';
import { featureStore } from '../test-utils/mocks/feature-store';
import { store } from '../test-utils/mocks/store';
import { sendTestRequest } from '../test-utils/send-test-request';
import { startStubAPI } from '../test-utils/start-stub-api';
import { handleGoogleReturn } from './handle-google-return';

async function setupTest() {
  const api = startStubAPI();
  const sent: string[] = [];

  const session = await store.sessions.create({});

  return {
    api,
    sent,
    cookie: `nixie_session=${session.token}`,
    token: session.token,
    sessionID: session.sessionID,
    handleReturn: (query: string, cookie: string | null) =>
      handleGoogleReturn(
        api.url,
        new Request(`http://web.test/connections/google/return${query}`, {
          headers: cookie === null ? {} : { cookie },
        }),
        (url, init) => {
          sent.push(new URL(url).pathname);

          return sendTestRequest(url, init);
        },
      ),
  };
}

test('it forwards the session of the browser to the API as a bearer token', async () => {
  const ctx = await setupTest();

  await ctx.handleReturn('?state=abc&code=4%2F0Ab', ctx.cookie);

  expect(ctx.api.requests).toStrictEqual([
    { authorization: `Bearer ${ctx.token}`, cookie: null, path: '/rpc/nixie/read' },
    {
      authorization: `Bearer ${ctx.token}`,
      cookie: null,
      path: '/rpc/connections/finishConsent',
    },
  ]);
});

test('it answers a page with the error code when the API refuses, with no store and no referrer', async () => {
  const ctx = await setupTest();
  const response = await ctx.handleReturn('?state=abc&code=4%2F0Ab', ctx.cookie);
  const page = await response.text();

  expect([
    response.status,
    response.headers.get('cache-control'),
    response.headers.get('referrer-policy'),
    page.includes('CONSENT_NOT_FOUND'),
    page.includes('4/0Ab'),
  ]).toStrictEqual([400, 'no-store', 'no-referrer', true, false]);
});

test('it answers the feature-off page when the browser has no session, so a nixie with Google off never shows an error', async () => {
  const ctx = await setupTest();
  const response = await ctx.handleReturn('?state=abc&code=4%2F0Ab', null);
  const page = await response.text();

  expect([
    response.status,
    page.includes('This feature is off in this nixie'),
    ctx.api.requests.map((request) => request.path),
  ]).toStrictEqual([404, true, ['/rpc/nixie/read']]);
});

test.each([
  { session: 'no session', cookie: null },
  { session: 'a session that nixie refuses', cookie: 'nixie_session=unknown-token' },
])(
  'it answers the feature-off page, and never finishes a consent, when google is off and the browser has $session',
  async (row) => {
    const ctx = await setupTest();

    await featureStore.featuresOff.create({ feature: 'google' });

    const response = await ctx.handleReturn('?state=abc&code=4%2F0Ab', row.cookie);
    const page = await response.text();

    expect([
      response.status,
      page.includes('This feature is off in this nixie'),
      page.includes('4/0Ab'),
      ctx.api.requests.map((request) => request.path),
    ]).toStrictEqual([404, true, false, ['/rpc/nixie/read']]);
  },
);

test('it answers 400 without calling the API when the state is missing', async () => {
  const ctx = await setupTest();
  const response = await ctx.handleReturn('?code=4%2F0Ab', ctx.cookie);

  expect(response.status).toBe(400);
  expect(ctx.api.requests.map((request) => request.path)).toStrictEqual(['/rpc/nixie/read']);
});

test('it finishes the sign-in of an MCP server when the state carries the MCP prefix', async () => {
  const ctx = await setupTest();

  await ctx.handleReturn('?state=mcp.abc&code=4%2F0Ab&iss=https%3A%2F%2Fauth.example', ctx.cookie);

  expect(ctx.api.requests).toStrictEqual([
    {
      authorization: `Bearer ${ctx.token}`,
      cookie: null,
      path: '/rpc/mcp/finishSignIn',
    },
  ]);
});

test('it answers the feature-off page, and never finishes a consent, when google is off', async () => {
  const ctx = await setupTest();

  await featureStore.featuresOff.create({ feature: 'google' });

  const response = await ctx.handleReturn('?state=abc&code=4%2F0Ab', ctx.cookie);
  const page = await response.text();

  expect([
    response.status,
    page.includes('This feature is off in this nixie'),
    page.includes('4/0Ab'),
    ctx.api.requests.map((request) => request.path),
  ]).toStrictEqual([404, true, false, ['/rpc/nixie/read']]);
});

test('it sends the browser to the page that asks for a tap, with the state and the code in the fragment, when a new connection needs one', async () => {
  const ctx = await setupTest();

  await store.passkeyRows.create({});

  await connectionStore.consents.create({
    state: 'abc',
    sessionID: ctx.sessionID,
    connection: null,
  });

  const response = await ctx.handleReturn('?state=abc&code=4%2F0Ab', ctx.cookie);

  expect([
    response.status,
    response.headers.get('location'),
    response.headers.get('cache-control'),
    response.headers.get('referrer-policy'),
    connectionStore.consents.all().length,
  ]).toStrictEqual([
    303,
    '/settings/connections/finish#state=abc&code=4%2F0Ab',
    'no-store',
    'no-referrer',
    1,
  ]);
});

test('it sends the browser to the page that asks for a tap when no passkey is set up yet', async () => {
  const ctx = await setupTest();

  await connectionStore.consents.create({
    state: 'abc',
    sessionID: ctx.sessionID,
    connection: null,
  });

  const response = await ctx.handleReturn('?state=abc&code=4%2F0Ab', ctx.cookie);

  expect([response.status, response.headers.get('location')]).toStrictEqual([
    303,
    '/settings/connections/finish#state=abc&code=4%2F0Ab',
  ]);
});

test('it finishes the sign-in of a new connection when the passkey window is open', async () => {
  const ctx = await setupTest();

  await store.passkeyRows.create({});

  await store.passkeyChecks.create({
    challenge: 'earlier',
    choice: 'approve',
    credentialID: 'credential',
    proposalID: 'earlier',
  });

  await connectionStore.consents.create({
    state: 'abc',
    sessionID: ctx.sessionID,
    connection: null,
  });

  const response = await ctx.handleReturn('?state=abc&code=4%2F0Ab', ctx.cookie);

  expect([
    response.status,
    response.headers.get('location')?.startsWith('/settings/connections/finish'),
    connectionStore.connections.all().length,
  ]).toStrictEqual([303, false, 1]);
});

test('it finishes the sign-in of a connection that exists with no tap', async () => {
  const ctx = await setupTest();

  await store.passkeyRows.create({});

  const existing = await connectionStore.connections.create({ connection: 'k3x9m2p7qa' });

  await connectionStore.consents.create({
    state: 'abc',
    sessionID: ctx.sessionID,
    connection: existing.connection,
  });

  const response = await ctx.handleReturn('?state=abc&code=4%2F0Ab', ctx.cookie);

  expect([response.status, response.headers.get('location')]).toStrictEqual([
    303,
    '/settings/connections/k3x9m2p7qa',
  ]);
});

test('it sends every request through the fetch it is given', async () => {
  const ctx = await setupTest();

  await ctx.handleReturn('?state=abc&code=4%2F0Ab', ctx.cookie);

  expect(ctx.sent).toStrictEqual(['/rpc/nixie/read', '/rpc/connections/finishConsent']);
});
