import { expect, test } from 'bun:test';
import { buildMCPImportEvents } from './build-mcp-import-events.ts';
import type { MCPImportServer } from './build-mcp-import-events.ts';

function setupTest() {
  const server: MCPImportServer = {
    serverID: 'server-1',
    shortID: 'mcp_4k2p',
    name: 'orchard',
    url: 'HTTPS://Orchard.example/mcp',
    within: null,
    about: 'Counts trees.',
    clientID: 'nixie-orchard',
    scopes: ['trees.read'],
    atMs: 1000,
    actorID: 'actor-you',
  };

  return {
    server,
    build: (servers: readonly MCPImportServer[]) => buildMCPImportEvents(servers, () => 'event-1'),
  };
}

test('it gives a server that nobody connected here, with the address in the form that nixie sends to', () => {
  const ctx = setupTest();

  expect(ctx.build([ctx.server])).toStrictEqual({
    records: [
      {
        eventID: 'event-1',
        atMs: 1000,
        actorID: 'actor-you',
        kind: 'mcp.connected',
        subject: { type: 'mcp.server', id: 'server-1' },
        shortID: 'mcp_4k2p',
        content: {
          kind: 'present',
          payload: {
            name: 'orchard',
            about: 'Counts trees.',
            connectedBy: null,
            address: {
              url: 'https://orchard.example/mcp',
              origin: 'https://orchard.example',
              path: '/mcp',
              within: null,
            },
            access: {
              kind: 'sign-in',
              clientID: 'nixie-orchard',
              scopes: ['trees.read'],
              keepsSignIn: false,
            },
          },
        },
      },
    ],
    leftOut: [],
  });
});

test('it leaves out a server that a connect would refuse, with the reason', () => {
  const ctx = setupTest();

  expect(ctx.build([{ ...ctx.server, within: '127.0.0.0/8' }])).toStrictEqual({
    records: [],
    leftOut: [{ name: 'orchard', reason: expect.stringContaining('a network of your own') }],
  });
});
