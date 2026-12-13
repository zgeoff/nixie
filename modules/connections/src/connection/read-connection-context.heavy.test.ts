import { expect, test } from 'bun:test';
import { seedConnectionStatus } from '../test-utils/seed-connection-status';
import { startGoogleConnections } from '../test-utils/start-google-connections';

async function setupTest() {
  const ctx = await startGoogleConnections();

  await ctx.connect('code-work');

  const [row] = await ctx.readRows();
  const context = await ctx.connections.readContext(row?.connection_id ?? '');

  return { ...ctx, context, connectionID: row?.connection_id ?? '' };
}

test('it gives a live connection its short ID, its account and a fetcher that adds the token', async () => {
  const ctx = await setupTest();

  await ctx.context?.fetch(`${ctx.provider.apiOrigin}/gmail/v1/users/me/messages`);

  const sent = ctx.provider.requests.at(-1);

  expect([
    ctx.context?.account,
    ctx.context?.connection.length,
    sent?.path,
    sent?.authorization,
  ]).toStrictEqual([
    'work@example.test',
    10,
    '/gmail/v1/users/me/messages',
    'Bearer google-access-1',
  ]);
});

test.each([
  { title: 'the token endpoint', path: '/token' },
  { title: 'the revoke endpoint', path: '/revoke' },
  { title: 'a path under /oauth2/', path: '/oauth2/v1/tokeninfo' },
])('it refuses a request of the fetcher to $title', async (row) => {
  const ctx = await setupTest();

  const origin = row.path === '/oauth2/v1/tokeninfo' ? ctx.provider.apiOrigin : ctx.provider.origin;
  const sending = ctx.context?.fetch(`${origin}${row.path}`);

  expect(sending).rejects.toThrow(
    /(?:is an OAuth endpoint|is not an origin this credential may reach)/u,
  );
});

test('it refuses the authorize host to the fetcher', async () => {
  const ctx = await setupTest();

  const sending = ctx.context?.fetch(
    `${ctx.provider.origin.replace('auth.test', 'accounts.test')}/o`,
  );

  expect(sending).rejects.toThrow(
    /(?:is an OAuth endpoint|is not an origin this credential may reach)/u,
  );
});

test('it answers null for a connection that is forgotten', async () => {
  const ctx = await setupTest();
  const [listed] = await ctx.connections.list();

  await ctx.connections.forgetConnection(listed?.connection ?? '');

  const context = await ctx.connections.readContext(ctx.connectionID);

  expect(context).toBeNull();
});

test('it explains how to restore access after a connection disappears', async () => {
  const ctx = await setupTest();
  const [live] = await ctx.connections.readLiveContexts();

  await ctx.connections.forgetConnection(live?.connection ?? '');

  const sending = live?.fetch(`${ctx.provider.apiOrigin}/gmail/v1/users/me/labels`);

  const [outcome] = await Promise.allSettled([sending]);

  expect(outcome).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('Ask the user to reconnect the account') },
  });
});

test('it tells the caller to reconnect when consent expired before a read', async () => {
  const ctx = await setupTest();
  const [live] = await ctx.connections.readLiveContexts();

  await seedConnectionStatus(ctx, ctx.connectionID, { status: 'needs_consent' });

  const sending = live?.fetch(`${ctx.provider.apiOrigin}/gmail/v1/users/me/labels`);

  const [outcome] = await Promise.allSettled([sending]);

  expect(outcome).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('Ask the user to reconnect the account') },
  });
});

test('it answers null for an ID that is no connection', async () => {
  const ctx = await setupTest();
  const context = await ctx.connections.readContext('no-such-connection');

  expect(context).toBeNull();
});

test('it gives a connection that needs consent the status, its start and the page to reconnect it', async () => {
  const ctx = await setupTest();
  const [listed] = await ctx.connections.list();

  await seedConnectionStatus(ctx, ctx.connectionID, { status: 'needs_consent', sinceMs: 5000 });

  const unavailable = await ctx.context?.readUnavailable();

  expect(unavailable).toStrictEqual({
    status: 'needs_consent',
    sinceMs: 5000,
    reconnectPath: `/settings/connections/${listed?.connection}`,
  });
});

test('it gives a failing connection no unavailable fields, because its calls still run', async () => {
  const ctx = await setupTest();

  await seedConnectionStatus(ctx, ctx.connectionID, { status: 'failing', reason: 'no_answer' });

  const unavailable = await ctx.context?.readUnavailable();

  expect(unavailable).toBeNull();
});

test('it notes a call that a connection needing consent stops, once however often it asks', async () => {
  const ctx = await setupTest();
  const [live] = await ctx.connections.readLiveContexts();

  await seedConnectionStatus(ctx, ctx.connectionID, { status: 'needs_consent' });

  await live?.readUnavailable();
  await live?.readUnavailable();

  const notes = await ctx.readRecordPayloads('connection.call_failed');

  expect(notes).toStrictEqual([{ connection: ctx.connectionID, callAtMs: ctx.clock.now() }]);
});

test('it notes no call for a context that is not a tool call', async () => {
  const ctx = await setupTest();

  await seedConnectionStatus(ctx, ctx.connectionID, { status: 'needs_consent' });

  await ctx.context?.readUnavailable();

  const notes = await ctx.readRecordPayloads('connection.call_failed');

  expect(notes).toStrictEqual([]);
});
