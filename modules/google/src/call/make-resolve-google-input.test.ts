import { expect, test } from 'bun:test';
import type { ConnectorContext } from '@heynixie/connections/connector';
import { makeResolveGoogleInput } from './make-resolve-google-input';

function setupTest(live: readonly string[], stopped: readonly string[] = []) {
  const answerNothing = () => Promise.resolve(new Response(live.join(',')));

  const buildContext = (connection: string): ConnectorContext => ({
    connectionID: `${connection}-id`,
    connection,
    account: `${connection}@example.test`,
    fetch: answerNothing,
    ...(stopped.includes(connection)
      ? {
          unavailable: {
            status: 'needs_consent' as const,
            sinceMs: Date.parse('2026-03-01T08:00:00Z'),
            reconnectPath: `/settings/connections/${connection}`,
          },
        }
      : {}),
  });

  const resolve = makeResolveGoogleInput(
    {
      readLiveContexts: (wanted) =>
        Promise.resolve(
          live
            .filter((connection) => wanted === undefined || wanted === connection)
            .map((connection) => buildContext(connection)),
        ),
      readPolledConnections: () => Promise.resolve(live),
      probeLive: () => Promise.resolve(true),
    },
    ['event'],
  );

  return {
    resolve: (input: Record<string, string>, pinned?: readonly string[]) =>
      resolve(input, {
        ...(pinned === undefined ? {} : { pinned }),
        run: {
          runID: 'run-1',
          thread: 'conversation',
          logThread: 'conversation',
          tools: [],
          model: { model: 'model-a', profile: 'chat-direct' },
        },
      }),
  };
}

test('it refuses a call when no Google account is connected', async () => {
  const ctx = setupTest([]);

  const outcome = await ctx.resolve({ calendar: 'x' });

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      '{"origin":"nixie","kind":"connection_unavailable","reconnectUrl":"/settings/connections"}',
    failure: {
      code: 'connection_unavailable',
      unavailable: { reconnectPath: '/settings/connections' },
    },
  });
});

test('it ends a call as connection_unavailable when every pinned connection is forgotten', async () => {
  const ctx = setupTest(['homemail']);

  const outcome = await ctx.resolve({ calendar: 'x' }, ['gone']);

  expect(outcome).toStrictEqual({
    status: 'error',
    message: '{"origin":"nixie","kind":"connection_unavailable"}',
    failure: { code: 'connection_unavailable' },
  });
});

test('it ends a call as connection_unavailable with the status and reconnectUrl of a connection that needs consent', async () => {
  const ctx = setupTest(['workmail'], ['workmail']);

  const outcome = await ctx.resolve({ calendar: 'x' });

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      '{"origin":"nixie","kind":"connection_unavailable","status":"needs_consent","since":"2026-03-01T08:00:00.000Z","reconnectUrl":"/settings/connections/workmail"}',
    failure: {
      code: 'connection_unavailable',
      unavailable: {
        status: 'needs_consent',
        sinceMs: Date.parse('2026-03-01T08:00:00Z'),
        reconnectPath: '/settings/connections/workmail',
      },
    },
  });
});
