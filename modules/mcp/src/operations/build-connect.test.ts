import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { createStandIn } from '../test-utils/create-stand-in.ts';
import { startOrchardHost } from '../test-utils/start-orchard-host.ts';
import { withSignInSites } from '../test-utils/with-sign-in-sites.ts';

async function setupTest() {
  const server = createStandIn({
    key: 'pear-pear-pear-pear',
    tools: [
      {
        listing: { name: 'prune', inputSchema: { type: 'object' } },
        answer: () => ({ content: [{ type: 'text', text: 'Pruned.' }] }),
      },
    ],
  });

  const contacts: unknown[] = [];
  const rules = { asksToConnect: false };

  const ctx = await startOrchardHost({
    findSite: withSignInSites(() => server.answerRequest),
    policy: (_wired, input) => {
      if (input.operation === 'mcp.list-tools' || input.operation === 'mcp.connect') {
        contacts.push(JSON.stringify(input.impact.contacts));
      }

      const reason = { text: 'ruled', credits: [] };

      const kind =
        rules.asksToConnect && input.operation === 'mcp.connect' && input.check.kind === 'new'
          ? 'ask'
          : 'allow';

      return Promise.resolve({ kind, reason });
    },
    mcp: { localOrigins: ['https://shed.example'] },
  });

  const connect = async (given: Record<string, unknown> = {}) => {
    const connected = await ctx.you().actByName('mcp.connect', {
      server: 'orchard',
      url: 'https://orchard.example/mcp',
      ...(given['key'] === undefined
        ? { signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'] } }
        : {}),
      ...given,
    });

    await waitForQuiet();

    return connected;
  };

  return {
    ...ctx,
    server,
    contacts,
    rules,
    connect,
    disconnect: () => ctx.you().actByName('mcp.disconnect', { server: 'orchard' }),
  };
}

test('it connects a server that waits for a sign-in, and asks nothing of it before that', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect();
  const [server] = await ctx.readServers();

  expect({ connected, server, requests: ctx.server.countRefused() }).toMatchObject({
    connected: { kind: 'done', value: { server: 'orchard', state: 'needs-sign-in' } },
    server: {
      access: 'needs-sign-in',
      signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'], isEnded: false },
      tools: null,
      trouble: null,
    },
    requests: 0,
  });
});

test('it lists the tools of a server under its description once the user has signed in', async () => {
  const ctx = await setupTest();

  await ctx.connectServer('orchard', { about: 'The old orchard.' });

  const [server] = await ctx.readServers();

  expect(server).toMatchObject({
    about: 'The old orchard.',
    access: 'signed-in',
    tools: [{ name: 'prune' }],
  });
});

test('it holds an HTTP server key for approval, then lists and calls its tools', async () => {
  const ctx = await setupTest();

  ctx.rules.asksToConnect = true;

  const asked = await ctx.connect({
    url: 'http://192.168.4.12:8100/mcp',
    key: 'pear-pear-pear-pear',
  });

  const started = await ctx.host.readKindPayloads('kernel.action-started');

  const requestsBefore = ctx.server.requests.length;

  await ctx.you().act('kernel.answer', { ...(await ctx.readCard()), choice: 'approve' });
  await ctx.restart();

  const [server] = await ctx.readServers();
  const pruned = await ctx.you().actByName('orchard.prune', {});

  expect({
    asked: asked.kind,
    keptKeyInStart: JSON.stringify(started).includes('pear-pear-pear-pear'),
    requestsBefore,
    server,
    pruned,
  }).toMatchObject({
    asked: 'asked',
    keptKeyInStart: false,
    requestsBefore: 0,
    server: { access: 'key', signIn: null, within: '192.168.4.12/32', tools: [{ name: 'prune' }] },
    pruned: { kind: 'done', value: { text: 'Pruned.', pictures: [] } },
  });
});

test('it says when the server rejects a pasted key', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect({ server: 'meadow', key: 'wrong-orchard-key' });
  const [server] = await ctx.readServers();

  expect({ connected, trouble: server?.trouble }).toStrictEqual({
    connected: {
      kind: 'done',
      actionID: expect.any(String),
      sources: expect.any(Array),
      value: { server: 'meadow', state: 'listing' },
    },
    trouble: {
      reason: 'the server rejected its key',
      nextTryAtMs: expect.any(Number),
    },
  });
});

test('it keeps the sign-in and the tools through a change of the description alone', async () => {
  const ctx = await setupTest();

  await ctx.connectServer();

  const changed = await ctx.connect({ about: 'The new orchard.', replaces: true });
  const pruned = await ctx.you().actByName('orchard.prune', {});
  const [server] = await ctx.readServers();
  const listed = await ctx.host.readKindPayloads('mcp.listed');

  expect({ changed, pruned, server, listed: listed.length }).toMatchObject({
    changed: { kind: 'done', value: { state: 'listing' } },
    pruned: { kind: 'done', value: { text: 'Pruned.' } },
    server: { about: 'The new orchard.', access: 'signed-in' },
    listed: 1,
  });
});

test.each([
  ['a new address', { url: 'https://orchard.example/other' }],
  ['a new range', { within: '10.0.0.0/8' }],
  ['a new client', { signIn: { clientID: 'nixie-meadow', scopes: ['trees.read'] } }],
  ['a scope less', { signIn: { clientID: 'nixie-orchard', scopes: [] } }],
])('it needs the user to sign in again after a change to %s', async (_name, changes) => {
  const ctx = await setupTest();

  await ctx.connectServer();

  const changed = await ctx.connect({ ...changes, replaces: true });

  expect(changed).toMatchObject({ kind: 'done', value: { state: 'needs-sign-in' } });
});

test('it refuses a name that is taken, and a change of a server that is not connected', async () => {
  const ctx = await setupTest();
  const unknown = await ctx.connect({ replaces: true });

  await ctx.connect();

  const taken = await ctx.connect();

  expect({ unknown, taken }).toMatchObject({
    unknown: { kind: 'refused', refusal: { kind: 'not-connected', server: 'orchard' } },
    taken: { kind: 'refused', refusal: { kind: 'name-taken', server: 'orchard' } },
  });
});

test('it takes the name of a disconnected server for one at another address, which starts with no sign-in', async () => {
  const ctx = await setupTest();

  await ctx.connectServer();
  await ctx.disconnect();

  const again = await ctx.connect({ url: 'https://meadow.example/mcp' });

  expect(again).toMatchObject({
    kind: 'done',
    value: { server: 'orchard', state: 'needs-sign-in' },
  });
});

test("it refuses a server at an address of nixie's own machine that other work may reach", async () => {
  const ctx = await setupTest();
  const refused = await ctx.connect({ url: 'https://shed.example/mcp' });

  expect({ refused, servers: await ctx.readServers() }).toMatchObject({
    refused: { kind: 'refused', refusal: { kind: 'own-machine', server: 'orchard' } },
    servers: [],
  });
});

test('it names the range beside the address to the rules, in the form that it keeps', async () => {
  const ctx = await setupTest();

  await ctx.connectServer('orchard', { within: ' 10.4.7.9/8 ' });

  const [server] = await ctx.readServers();

  const place = { origin: 'https://orchard.example', within: '10.0.0.0/8' };

  expect({ within: server?.within, contacts: [...new Set(ctx.contacts)] }).toStrictEqual({
    within: '10.0.0.0/8',
    contacts: [JSON.stringify([place])],
  });
});
