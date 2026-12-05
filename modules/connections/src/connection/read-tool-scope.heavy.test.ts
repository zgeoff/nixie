import { expect, test } from 'bun:test';
import { buildMockToolDefinition } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import type { ConnectorAction } from '../connector/types';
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
