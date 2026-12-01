import { expect, test } from 'bun:test';
import { startGoogleConnections } from '@heynixie/connections/test-utils';
import invariant from 'tiny-invariant';
import { callGoogle } from './call-google';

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

  ctx.google.apiAnswers.set('/calendar/v3/calendars/primary/events/e1', {
    status: 401,
    body: '{}',
  });

  return { ...ctx, context, hosts, connection: listed?.connection ?? '' };
}

test('it reports an answer of 401 as a refusal while the refresh of the credential saves', async () => {
  const ctx = await setupTest();

  const reply = await callGoogle(ctx.hosts, ctx.context, {
    path: '/calendar/v3/calendars/primary/events/e1',
  });

  expect(reply).toStrictEqual({
    kind: 'error',
    status: 401,
    reason: 'Google answered 401',
    isRateLimit: false,
    retryAfterMs: null,
  });
});

test('it reports the reconnect page when a refresh after a 401 finds the grant revoked', async () => {
  const ctx = await setupTest();

  ctx.google.isGrantRevoked = true;

  const reply = await callGoogle(ctx.hosts, ctx.context, {
    path: '/calendar/v3/calendars/primary/events/e1',
  });

  expect(reply).toStrictEqual({
    kind: 'error',
    status: 401,
    reason: 'Google answered 401',
    isRateLimit: false,
    retryAfterMs: null,
    unavailable: {
      status: 'needs_consent',
      sinceMs: expect.any(Number),
      reconnectPath: `/settings/connections/${ctx.connection}`,
    },
  });
});
