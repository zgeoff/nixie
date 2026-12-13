import { expect, test } from 'bun:test';
import { startGoogleConnections } from '@heynixie/connections/test-utils';
import invariant from 'tiny-invariant';
import { callGmail } from './call-gmail';

async function setupTest() {
  const ctx = await startGoogleConnections();

  await ctx.connect('code-work');

  const [context] = await ctx.connections.readLiveContexts();
  const [listed] = await ctx.connections.list();

  invariant(context, 'the connected account is live');

  const hosts = {
    authorizeURL: `${ctx.provider.origin}/authorize`,
    tokenURL: ctx.provider.tokenURL,
    revokeURL: ctx.provider.revokeURL,
    issuer: ctx.provider.origin,
    gmailOrigin: ctx.provider.apiOrigin,
    apisOrigin: ctx.provider.apiOrigin,
  };

  ctx.google.apiAnswers.set('/gmail/v1/users/me/messages/m1', { status: 401, body: '{}' });

  return { ...ctx, context, hosts, connection: listed?.connection ?? '' };
}

test('it reports an answer of 401 as a refusal while the refresh of the credential saves', async () => {
  const ctx = await setupTest();
  const reply = await callGmail(ctx.hosts, ctx.context, { path: '/messages/m1' });

  expect(reply).toStrictEqual({
    kind: 'error',
    status: 401,
    reason: 'Gmail answered 401',
    isRateLimit: false,
    retryAfterMs: null,
  });
});

test('it reports a temporary refresh outage without asking to reconnect', async () => {
  const ctx = await setupTest();

  ctx.provider.answerToken((request) =>
    request.path === '/token'
      ? Response.json({}, { status: 503 })
      : Response.json({}, { status: 401 }),
  );

  const reply = await callGmail(ctx.hosts, ctx.context, { path: '/messages/m1' });

  expect(reply).toStrictEqual({
    kind: 'error',
    status: 401,
    reason: 'Google could not refresh this connection. Try again later.',
    isRateLimit: false,
    retryAfterMs: null,
  });
});

test('it reports the reconnect page when a refresh after a 401 finds the grant revoked', async () => {
  const ctx = await setupTest();

  ctx.google.isGrantRevoked = true;

  const reply = await callGmail(ctx.hosts, ctx.context, { path: '/messages/m1' });

  expect(reply).toStrictEqual({
    kind: 'error',
    status: 401,
    reason: 'Gmail answered 401',
    isRateLimit: false,
    retryAfterMs: null,
    unavailable: {
      status: 'needs_consent',
      sinceMs: expect.any(Number),
      reconnectPath: `/settings/connections/${ctx.connection}`,
    },
  });
});
