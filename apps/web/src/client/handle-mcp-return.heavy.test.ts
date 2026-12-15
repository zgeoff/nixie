import { expect, test } from 'bun:test';
import { mcpStore } from '../test-utils/mocks/mcp-store';
import { store } from '../test-utils/mocks/store';
import { sendTestRequest } from '../test-utils/send-test-request';
import { startStubAPI } from '../test-utils/start-stub-api';
import { handleMcpReturn } from './handle-mcp-return';

async function setupTest() {
  const api = startStubAPI();
  const sent: string[] = [];

  const session = await store.sessions.create({});

  return {
    api,
    sent,
    cookie: `nixie_session=${session.token}`,
    token: session.token,
    handleReturn: (query: string, cookie: string | null) =>
      handleMcpReturn(
        api.url,
        (url, init) => {
          sent.push(new URL(url).pathname);

          return sendTestRequest(url, init);
        },
        new Request(`http://web.test/connections/google/return${query}`, {
          headers: cookie === null ? {} : { cookie },
        }),
      ),
  };
}

test('it forwards the session of the browser to the API as a bearer token', async () => {
  const ctx = await setupTest();

  await ctx.handleReturn('?state=abc&code=4%2F0Ab', ctx.cookie);

  expect(ctx.api.requests).toStrictEqual([
    {
      authorization: `Bearer ${ctx.token}`,
      cookie: null,
      path: '/rpc/mcp/finishSignIn',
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
    page.includes('SIGN_IN_NOT_FOUND'),
    page.includes('4/0Ab'),
  ]).toStrictEqual([400, 'no-store', 'no-referrer', true, false]);
});

test('it answers 400 with the error code when the browser has no session', async () => {
  const ctx = await setupTest();
  const response = await ctx.handleReturn('?state=abc&code=4%2F0Ab', null);
  const page = await response.text();

  expect([response.status, page.includes('UNAUTHORIZED')]).toStrictEqual([400, true]);
});

test('it answers 400 without calling the API when the state is missing', async () => {
  const ctx = await setupTest();
  const response = await ctx.handleReturn('?code=4%2F0Ab', ctx.cookie);

  expect([response.status, ctx.api.requests]).toStrictEqual([400, []]);
});

test('it redirects to the servers page when the sign-in finishes', async () => {
  const ctx = await setupTest();

  mcpStore.add({ server: 'tracker', signIn: 'no_grant' });
  mcpStore.connects.push({ server: 'tracker', origin: 'http://web.test' });

  const response = await ctx.handleReturn('?state=tracker&code=4%2F0Ab', ctx.cookie);

  expect([
    response.status,
    response.headers.get('location'),
    response.headers.get('cache-control'),
    mcpStore.finishes,
  ]).toStrictEqual([303, '/settings/mcp', 'no-store', ['tracker']]);
});

test('it sends every request through the fetch it is given', async () => {
  const ctx = await setupTest();

  await ctx.handleReturn('?state=abc&code=4%2F0Ab', ctx.cookie);

  expect(ctx.sent).toStrictEqual(['/rpc/mcp/finishSignIn']);
});
