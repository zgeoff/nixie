import { expect, test } from 'bun:test';
import type { ToolRun } from '@heynixie/tools/definition';
import {
  buildMockToolCall,
  buildMockToolContext,
  buildMockToolDefinition,
} from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import type { ConnectorAction } from '../connector/types';
import { startGoogleConnections } from '../test-utils/start-google-connections';
import { buildConnectionListTool } from './build-connection-list-tool';

async function setupTest() {
  const actions: ConnectorAction[] = Object.entries({
    'gmail.search': 'gmail.modify',
    'gmail.read': 'gmail.modify',
    'calendar.list_events': 'calendar.events',
    'drive.read': 'drive',
  }).map(([name, scope]) => ({
    tool: buildMockToolDefinition({ name }),
    scopes: [scope],
    reconcile: { kind: 'none' },
  }));

  const ctx = await startGoogleConnections({ actions });

  const tool = buildConnectionListTool(() => ctx.connections);

  return {
    ...ctx,
    list: (tools: string[], connectionPins: ToolRun['connectionPins'] = {}) =>
      tool.run(
        buildMockToolCall({ tool: 'connection.list' }),
        buildMockToolContext({ run: { tools: ['connection.list', ...tools], connectionPins } }),
      ),
  };
}

test('#connection.list shows each service once for the accounts the task can reach through that service', async () => {
  const ctx = await setupTest();
  const work = await ctx.connect('code-work');

  ctx.clock.advance(1000);

  const home = await ctx.connect('code-home');

  invariant(work.kind === 'finished' && home.kind === 'finished');

  const result = await ctx.list(['gmail.search', 'gmail.read', 'calendar.list_events'], {
    'gmail.search': [work.connection],
    mcp__nixie__gmail_read: [work.connection],
    'calendar.list_events': [home.connection],
  });

  expect(result).toStrictEqual({
    status: 'ok',
    result: {
      connections: [
        {
          id: work.connection,
          provider: 'google',
          account: 'work@example.test',
          services: ['gmail'],
          status: 'active',
        },
        {
          id: home.connection,
          provider: 'google',
          account: 'home@example.test',
          services: ['calendar'],
          status: 'active',
        },
      ],
    },
  });
});

test('#connection.list limits the list even when the task can read mail in both accounts', async () => {
  const ctx = await setupTest();
  const work = await ctx.connect('code-work');
  const home = await ctx.connect('code-home');

  invariant(work.kind === 'finished' && home.kind === 'finished');

  const result = await ctx.list(['gmail.read'], {
    'connection.list': [home.connection],
    'gmail.read': [work.connection, home.connection],
  });

  expect(result).toStrictEqual({
    status: 'ok',
    result: {
      connections: [
        {
          id: home.connection,
          provider: 'google',
          account: 'home@example.test',
          services: ['gmail'],
          status: 'active',
        },
      ],
    },
  });
});

test('#connection.list reveals no account when the task lacks a matching tool, account or grant', async () => {
  const ctx = await setupTest();

  ctx.google.apiAnswers.set('/drive/v3/files', {
    status: 403,
    body: '{"error":{"errors":[{"reason":"accessNotConfigured"}]}}',
  });

  const work = await ctx.connect('code-work');

  invariant(work.kind === 'finished');

  const empty = { status: 'ok' as const, result: { connections: [] } };

  const noTools = await ctx.list([]);
  const disabled = await ctx.list(['drive.read']);
  const noMail = await ctx.list(['gmail.read'], { 'gmail.read': [] });
  const noList = await ctx.list(['gmail.read'], { 'connection.list': [] });

  expect(noTools).toStrictEqual(empty);
  expect(disabled).toStrictEqual(empty);
  expect(noMail).toStrictEqual(empty);
  expect(noList).toStrictEqual(empty);
});

test('#connection.list shows a disconnected account until the owner forgets it', async () => {
  const ctx = await setupTest();
  const work = await ctx.connect('code-work');

  invariant(work.kind === 'finished');

  await ctx.connections.turnConnectionOff(work.connection);

  const disconnected = await ctx.list(['gmail.read', 'drive.read']);

  expect(disconnected).toStrictEqual({
    status: 'ok',
    result: {
      connections: [
        {
          id: work.connection,
          provider: 'google',
          account: 'work@example.test',
          services: ['gmail', 'drive'],
          status: 'disconnected',
        },
      ],
    },
  });

  await ctx.connections.forgetConnection(work.connection);

  const forgotten = await ctx.list(['gmail.read']);

  expect(forgotten).toStrictEqual({
    status: 'ok',
    result: { connections: [] },
  });
});
