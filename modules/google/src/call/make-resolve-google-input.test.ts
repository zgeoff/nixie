import { expect, test } from 'bun:test';
import {
  googleScopes,
  seedConnectionStatus,
  startGoogleConnections,
} from '@heynixie/connections/test-utils';
import { makeResolveGoogleInput } from './make-resolve-google-input';

async function setupTest() {
  const ctx = await startGoogleConnections();

  ctx.google.accounts.set('code-club', {
    sub: 'sub-club',
    email: 'club@example.test',
    scopes: googleScopes,
    hasRefreshToken: true,
  });

  const reads: (string | undefined)[] = [];
  const opened: string[] = [];

  const access = {
    readLiveContexts: async (wanted?: string) => {
      reads.push(wanted);

      const found = await ctx.connections.readLiveContexts(wanted);

      opened.push(...found.map((entry) => entry.account));

      return found;
    },
    readPolledConnections: () => Promise.resolve([]),
    probeLive: () => Promise.resolve(true),
  };

  const resolve = makeResolveGoogleInput(access, ['event']);

  return {
    ...ctx,
    reads,
    opened,
    resolve: (input: Record<string, string | string[]>, pinned?: readonly string[]) =>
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

test('it names the only live connection in the input', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');

  const [work] = await ctx.connections.list();
  const outcome = await ctx.resolve({ query: 'x' });

  expect(outcome).toStrictEqual({
    status: 'ok',
    input: { query: 'x', connection: work?.connection ?? '' },
  });
});

test('it takes the connection from the prefix of an item ID', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');
  await ctx.connect('code-home');

  const [, home] = await ctx.connections.list();
  const outcome = await ctx.resolve({ event: `${home?.connection}.18c2f0` });

  expect(outcome).toStrictEqual({
    status: 'ok',
    input: {
      event: `${home?.connection}.18c2f0`,
      connection: home?.connection ?? '',
    },
  });
});

test('it ends a call as connection_unavailable with the reconnect page when no Google account is connected', async () => {
  const ctx = await setupTest();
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

test('it ends a call as connection_unavailable with no fields when every pinned connection is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-home');

  const outcome = await ctx.resolve({ calendar: 'x' }, ['gone']);

  expect(outcome).toStrictEqual({
    status: 'error',
    message: '{"origin":"nixie","kind":"connection_unavailable"}',
    failure: { code: 'connection_unavailable' },
  });
});

test('it ends a call as connection_unavailable with no fields for a connection that was forgotten', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');

  const [work] = await ctx.connections.list();

  await ctx.connections.forgetConnection(work?.connection ?? '');

  const outcome = await ctx.resolve({ query: 'x', connection: work?.connection ?? '' });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: '{"origin":"nixie","kind":"connection_unavailable"}',
    failure: { code: 'connection_unavailable' },
  });
});

test('it ends a call as connection_unavailable that lists the connections to name when 2 are live and the call names none', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');
  await ctx.connect('code-home');

  const [work, home] = await ctx.connections.list();
  const outcome = await ctx.resolve({ query: 'x' });

  const detail = `name one of these in the connection argument: ${work?.connection} (work@example.test), ${home?.connection} (home@example.test)`;

  expect(outcome).toStrictEqual({
    status: 'error',
    message: JSON.stringify({ origin: 'nixie', kind: 'connection_unavailable', detail }),
    failure: { code: 'connection_unavailable', detail },
  });
});

test('it asks for the connection when several pinned connections are live', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');
  await ctx.connect('code-home');
  await ctx.connect('code-club');

  const [work, home] = await ctx.connections.list();

  const outcome = await ctx.resolve({ query: 'x' }, [
    work?.connection ?? '',
    home?.connection ?? '',
  ]);

  expect(outcome).toMatchObject({
    status: 'error',
    failure: {
      code: 'connection_unavailable',
      detail: `name one of these in the connection argument: ${work?.connection} (work@example.test), ${home?.connection} (home@example.test)`,
    },
  });
});

test('it names the one pinned connection when 2 are live and the call names none', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');
  await ctx.connect('code-home');

  const [work] = await ctx.connections.list();
  const outcome = await ctx.resolve({ query: 'x' }, [work?.connection ?? '']);

  expect(outcome).toStrictEqual({
    status: 'ok',
    input: { query: 'x', connection: work?.connection ?? '' },
  });
});

test('it resolves a connection argument outside the pins, which the decision point denies', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');
  await ctx.connect('code-home');

  const [work, home] = await ctx.connections.list();

  const outcome = await ctx.resolve({ query: 'x', connection: home?.connection ?? '' }, [
    work?.connection ?? '',
  ]);

  expect([outcome, ctx.reads]).toStrictEqual([
    { status: 'ok', input: { query: 'x', connection: home?.connection ?? '' } },
    [],
  ]);
});

test('it opens no account outside the pins when the call names no connection', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');
  await ctx.connect('code-home');

  const [work] = await ctx.connections.list();
  const outcome = await ctx.resolve({ query: 'x' }, [work?.connection ?? '']);

  expect([outcome, ctx.opened]).toStrictEqual([
    { status: 'ok', input: { query: 'x', connection: work?.connection ?? '' } },
    ['work@example.test'],
  ]);
});

test('it refuses an ID with no connection prefix', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');

  const outcome = await ctx.resolve({ event: '18c2f0' });

  expect(outcome).toMatchObject({
    status: 'error',
    message: expect.stringContaining('BAD_ITEM_ID'),
  });
});

test('it refuses items of 2 connections', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');
  await ctx.connect('code-home');

  const [work, home] = await ctx.connections.list();

  const outcome = await ctx.resolve({
    event: `${work?.connection}.a1`,
    connection: home?.connection ?? '',
  });

  expect(outcome).toMatchObject({
    status: 'error',
    message: expect.stringContaining('mixed_connections'),
  });
});

test('it ends a call as connection_unavailable with the status and reconnectUrl of a connection that needs consent', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');

  const [work] = await ctx.connections.list();
  const [row] = await ctx.readRows();

  await seedConnectionStatus(ctx, row?.connection_id ?? '', {
    status: 'needs_consent',
    sinceMs: Date.parse('2026-03-01T08:00:00Z'),
  });

  const outcome = await ctx.resolve({ query: 'x' });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: `{"origin":"nixie","kind":"connection_unavailable","status":"needs_consent","since":"2026-03-01T08:00:00.000Z","reconnectUrl":"/settings/connections/${work?.connection}"}`,
    failure: {
      code: 'connection_unavailable',
      unavailable: {
        status: 'needs_consent',
        sinceMs: Date.parse('2026-03-01T08:00:00Z'),
        reconnectPath: `/settings/connections/${work?.connection}`,
      },
    },
  });
});

test('it notes the call that a connection needing consent stops as a failed call', async () => {
  const ctx = await setupTest();

  await ctx.connect('code-work');

  const [row] = await ctx.readRows();

  await seedConnectionStatus(ctx, row?.connection_id ?? '', { status: 'needs_consent' });

  await ctx.resolve({ query: 'x' });

  const notes = await ctx.readRecordPayloads('connection.call_failed');

  expect(notes).toStrictEqual([{ connection: row?.connection_id, callAtMs: ctx.clock.now() }]);
});
