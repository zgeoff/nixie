import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { createStandIn } from '../test-utils/create-stand-in.ts';
import { startOrchardHost } from '../test-utils/start-orchard-host.ts';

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

  const ctx = await startOrchardHost({
    findSite: () => server.answerRequest,
    policy: (_wired, input) => {
      if (input.operation === 'mcp.list-tools' || input.operation === 'mcp.connect') {
        contacts.push(JSON.stringify(input.impact.contacts));
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'ruled', credits: [] } });
    },
  });

  const act = async (input: Record<string, unknown>) => {
    const connected = await ctx.you().actByName('mcp.connect', { server: 'orchard', ...input });

    await waitForQuiet();

    return connected;
  };

  return { ...ctx, server, contacts, act };
}

test('it connects a server under a description that heads its tools', async () => {
  const ctx = await setupTest();

  const connected = await ctx.act({
    url: 'https://orchard.example/mcp',
    key: 'pear-pear-pear-pear',
    about: 'The old orchard.',
  });

  const [server] = await ctx.readServers();

  expect({ connected, server }).toMatchObject({
    connected: { kind: 'done', value: { server: 'orchard', state: 'listing' } },
    server: { about: 'The old orchard.', access: 'key', tools: [{ name: 'prune' }] },
  });
});

test('it keeps the key and the tools through a change of the description alone', async () => {
  const ctx = await setupTest();

  await ctx.act({ url: 'https://orchard.example/mcp', key: 'pear-pear-pear-pear' });

  const changed = await ctx.act({
    url: 'https://orchard.example/mcp',
    about: 'The new orchard.',
    replaces: true,
  });

  const pruned = await ctx.you().actByName('orchard.prune', {});
  const [server] = await ctx.readServers();
  const listed = await ctx.host.readKindPayloads('mcp.listed');

  expect({ changed, pruned, server, listed: listed.length }).toMatchObject({
    changed: { kind: 'done', value: { state: 'listing' } },
    pruned: { kind: 'done', value: { text: 'Pruned.' } },
    server: { about: 'The new orchard.' },
    listed: 1,
  });
});

test('it takes a new key in place of the old one', async () => {
  const ctx = await setupTest();

  await ctx.act({ url: 'https://orchard.example/mcp', key: 'pear-pear-pear-pear' });

  ctx.server.setKey('plum-plum-plum-plum');

  await ctx.act({ url: 'https://orchard.example/mcp', key: 'plum-plum-plum-plum', replaces: true });

  const pruned = await ctx.you().actByName('orchard.prune', {});

  expect(pruned).toMatchObject({ kind: 'done', value: { text: 'Pruned.' } });
});

test.each([
  ['a new address', { url: 'https://orchard.example/other' }],
  ['a new range', { url: 'https://orchard.example/mcp', within: '10.0.0.0/8' }],
])('it asks for the key again with %s', async (_name, changes) => {
  const ctx = await setupTest();

  await ctx.act({ url: 'https://orchard.example/mcp', key: 'pear-pear-pear-pear' });

  const changed = await ctx.act({ ...changes, replaces: true });

  expect(changed).toMatchObject({ kind: 'invalid', issues: [{ path: ['key'] }] });
});

test('it refuses a change with no key when another change takes the key away at the same time', async () => {
  const ctx = await setupTest();

  await ctx.act({ url: 'https://orchard.example/mcp', key: 'pear-pear-pear-pear' });

  const [, changed] = await Promise.all([
    ctx.act({
      url: 'https://orchard.example/mcp',
      signIn: { clientID: 'nixie-orchard', scopes: [] },
      replaces: true,
    }),
    ctx.act({ url: 'https://orchard.example/mcp', about: 'The new orchard.', replaces: true }),
  ]);

  const [server] = await ctx.readServers();

  expect({ changed, access: server?.access }).toMatchObject({
    changed: { kind: 'refused', refusal: { kind: 'needs-a-key', server: 'orchard' } },
    access: 'needs-sign-in',
  });
});

test('it refuses a name that is taken, and a change of a server that is not connected', async () => {
  const ctx = await setupTest();

  const unknown = await ctx.act({
    url: 'https://orchard.example/mcp',
    key: 'pear-pear-pear-pear',
    replaces: true,
  });

  await ctx.act({ url: 'https://orchard.example/mcp', key: 'pear-pear-pear-pear' });

  const taken = await ctx.act({ url: 'https://orchard.example/mcp', key: 'pear-pear-pear-pear' });

  expect({ unknown, taken }).toMatchObject({
    unknown: { kind: 'refused', refusal: { kind: 'not-connected', server: 'orchard' } },
    taken: { kind: 'refused', refusal: { kind: 'name-taken', server: 'orchard' } },
  });
});

test('it names the range beside the address to the rules, in the form that it keeps', async () => {
  const ctx = await setupTest();

  await ctx.act({
    url: 'https://orchard.example/mcp',
    key: 'pear-pear-pear-pear',
    within: ' 10.4.7.9/8 ',
  });

  const [server] = await ctx.readServers();

  const place = { origin: 'https://orchard.example', within: '10.0.0.0/8' };

  expect({ within: server?.within, contacts: [...new Set(ctx.contacts)] }).toStrictEqual({
    within: '10.0.0.0/8',
    contacts: [JSON.stringify([place])],
  });
});

test('it waits for a sign-in when it is given a client and no key', async () => {
  const ctx = await setupTest();

  const connected = await ctx.act({
    url: 'https://orchard.example/mcp',
    signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'] },
  });

  const [server] = await ctx.readServers();

  expect({ connected, server, requests: ctx.server.countRefused() }).toMatchObject({
    connected: { kind: 'done', value: { state: 'needs-sign-in' } },
    server: {
      access: 'needs-sign-in',
      signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'], isEnded: false },
      tools: null,
      trouble: null,
    },
    requests: 0,
  });
});
