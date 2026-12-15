import { expect, test } from 'bun:test';
import { buildMockToolDefinition } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import type { ConnectorAction } from '../connector/types';
import { seedConnectionStatus } from '../test-utils/seed-connection-status';
import { startGoogleConnections } from '../test-utils/start-google-connections';

function setupTest() {
  const action: ConnectorAction = {
    tool: buildMockToolDefinition({ name: 'stub.read_file' }),
    scopes: ['drive'],
    reconcile: { kind: 'none' },
  };

  return startGoogleConnections({ actions: [action] });
}

test('#readToolScope holds back a tool whose scope no live connection has, and offers each live connection with its account', async () => {
  const ctx = await setupTest();

  ctx.google.apiAnswers.set('/drive/v3/files', {
    status: 403,
    body: '{"error":{"errors":[{"reason":"accessNotConfigured"}]}}',
  });

  const connected = await ctx.connect('code-work');

  invariant(connected.kind === 'finished', 'the consent finishes');

  const [listed] = await ctx.connections.list();

  invariant(listed, 'the connection is listed');

  const scope = await ctx.connections.readToolScope();

  expect(scope).toStrictEqual({
    heldBack: ['stub.read_file'],
    connections: [
      {
        connection: listed.connection,
        label: listed.label ?? listed.connector,
        account: 'work@example.test',
      },
    ],
  });
});

test('#readToolScope leaves out a forgotten connection, and holds nothing back without a live one', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect('code-work');

  invariant(connected.kind === 'finished', 'the consent finishes');

  const [listed] = await ctx.connections.list();

  invariant(listed, 'the connection is listed');

  await ctx.connections.forgetConnection(listed.connection);

  const scope = await ctx.connections.readToolScope();

  expect(scope).toStrictEqual({ heldBack: [], connections: [] });
});

test('it holds back a tool whose scope the owner left out, and lists it again once the scope returns', async () => {
  const ctx = await setupTest();

  ctx.google.apiAnswers.set('/drive/v3/files', {
    status: 403,
    body: '{"error":{"errors":[{"reason":"accessNotConfigured"}]}}',
  });

  const connected = await ctx.connect('code-work');

  invariant(connected.kind === 'finished', 'the consent finishes');

  const before = await ctx.connections.readToolScope();

  ctx.google.apiAnswers.delete('/drive/v3/files');

  await ctx.connections.runDailyChecks();

  const after = await ctx.connections.readToolScope();

  expect([before.heldBack, after.heldBack]).toStrictEqual([['stub.read_file'], []]);
});

test('it holds nothing back before any connection exists', async () => {
  const ctx = await setupTest();
  const scope = await ctx.connections.readToolScope();

  expect(scope).toStrictEqual({ heldBack: [], connections: [] });
});

test('it holds back the same tools and keeps the same connections listed when a status changes', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect('code-work');

  invariant(connected.kind === 'finished', 'the consent finishes');

  const [row] = await ctx.readRows();

  invariant(row, 'the connection is stored');

  const readList = async () => {
    const scope = await ctx.connections.readToolScope();
    const states = await ctx.connections.readStates();
    const live = await ctx.connections.readLiveContexts();

    return {
      held: scope.heldBack,
      states: states.map((state) => state.connection),
      live: live.map((entry) => entry.connection),
    };
  };

  const before = await readList();

  await seedConnectionStatus(ctx, row.connection_id, { status: 'needs_consent' });

  const during = await readList();

  await seedConnectionStatus(ctx, row.connection_id, { status: 'failing', reason: 'no_answer' });

  const failing = await readList();

  expect([during, failing]).toStrictEqual([before, before]);
});
