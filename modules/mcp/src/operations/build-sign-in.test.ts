import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { MCPOptions } from '../create-mcp.ts';
import { buildHistoricalConnection } from '../test-utils/build-historical-connection.ts';
import { createSignInSite } from '../test-utils/create-sign-in-site.ts';
import type { SignInSiteOptions } from '../test-utils/create-sign-in-site.ts';
import { createStandIn } from '../test-utils/create-stand-in.ts';
import { startOrchardHost } from '../test-utils/start-orchard-host.ts';

async function setupTest(
  options: Omit<SignInSiteOptions, 'serverURL'> & {
    readonly serverURL?: string;
    readonly challenge?: string;
    readonly mcp?: Partial<MCPOptions>;
  } = {},
) {
  const site = createSignInSite({ serverURL: 'https://orchard.example/mcp', ...options });

  const server = createStandIn({
    key: site.readToken(),
    ...(options.challenge === undefined ? {} : { challenge: options.challenge }),
    tools: [
      {
        listing: { name: 'prune', inputSchema: { type: 'object' } },
        answer: () => ({ content: [{ type: 'text', text: 'Pruned.' }] }),
      },
    ],
  });

  // The origins that the rules keep nixie from, and the works that they ask about.
  const denied = new Set<string>();
  const asking = new Set<string>();
  const contacts = new Map<string, unknown>();

  // Each address that nixie asked, and whether the site stays silent from now on.
  const asked: string[] = [];
  const silence = { isOn: false };

  const answerRequest = async (request: Request): Promise<Response> => {
    asked.push(request.url);

    if (silence.isOn) {
      return new Promise(() => {});
    }

    const answer = await site.answerRequest(request);

    // The server takes the site's latest token.
    server.setKey(site.readToken());

    return answer ?? server.answerRequest(request);
  };

  const ctx = await startOrchardHost({
    findSite: () => answerRequest,
    ...(options.mcp === undefined ? {} : { mcp: options.mcp }),
    policy: (_wired, input) => {
      const places = input.impact.contacts;

      contacts.set(input.operation, places);

      const origins = JSON.stringify(places);
      const isDenied = [...denied].some((origin) => origins.includes(origin));
      const isAsked = asking.has(input.operation);
      const kind = isAsked ? 'ask' : 'allow';

      return Promise.resolve({
        kind: isDenied ? 'deny' : kind,
        reason: { text: 'ruled', credits: [] },
      });
    },
  });

  const connect = async (given: Record<string, unknown> = {}) => {
    const connected = await ctx.you().actByName('mcp.connect', {
      server: 'orchard',
      url: options.serverURL ?? 'https://orchard.example/mcp',
      signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'] },
      ...given,
    });

    await waitForQuiet();

    return connected;
  };

  const find = () => ctx.inBrowser().actByName('mcp.find-sign-in', { server: 'orchard' });

  const begin = async () => {
    const begun = await ctx.inBrowser().actByName('mcp.sign-in', { server: 'orchard' });

    invariant(begun.kind === 'done', JSON.stringify(begun));

    const value = z.object({ authorizeURL: z.string() }).parse(begun.value);

    return new URL(value.authorizeURL);
  };

  // The browser comes back from the site with a code.
  const finish = async (page: URL) => {
    const finished = await ctx.parts.secretsService.finishSignIn({
      sessionID: 'laptop',
      state: page.searchParams.get('state') ?? '',
      code: 'code-1',
      error: null,
      issuer: site.issuer,
    });

    await waitForQuiet();

    return finished;
  };

  return {
    ...ctx,
    site,
    server,
    denied,
    asking,
    contacts,
    asked,
    silence,
    connect,
    find,
    begin,
    finish,
    signIn: async () => {
      await find();

      const page = await begin();

      return finish(page);
    },
    readServer: async () => {
      const [first] = await ctx.readServers();

      return first;
    },
  };
}

test('it signs in over HTTPS and lists a private HTTP server’s tools', async () => {
  const ctx = await setupTest({ serverURL: 'http://192.168.4.12:8100/mcp' });

  await ctx.connect();
  await ctx.signIn();

  const server = await ctx.readServer();

  expect(server).toMatchObject({ access: 'signed-in', tools: [{ name: 'prune' }] });
});

test('it finds the site, signs in there with what the server needs, and lists the tools', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const found = await ctx.find();
  const page = await ctx.begin();
  const finished = await ctx.finish(page);

  expect({
    found,
    page: [page.origin, page.pathname],
    params: Object.fromEntries(page.searchParams),
    finished,
    form: ctx.site.forms[0],
    server: await ctx.readServer(),
  }).toMatchObject({
    found: { kind: 'done', value: { site: 'accounts.example' } },
    page: ['https://accounts.example', '/authorize'],
    params: {
      client_id: 'nixie-orchard',
      scope: 'trees.read',
      resource: 'https://orchard.example/mcp',
      code_challenge_method: 'S256',
    },
    finished: { kind: 'finished', to: '/servers' },
    form: {
      to: '/token',
      grant_type: 'authorization_code',
      resource: 'https://orchard.example/mcp',
    },
    server: { access: 'signed-in', tools: [{ name: 'prune' }] },
  });
});

test('it names the server, the token site and the site that ends a sign-in to the rules', async () => {
  const ctx = await setupTest({ site: { revocation_endpoint: 'https://out.example/revoke' } });

  await ctx.connect({ within: '10.0.0.0/8' });
  await ctx.find();
  await ctx.begin();

  expect(ctx.contacts.get('mcp.sign-in')).toStrictEqual([
    { origin: 'https://orchard.example', within: '10.0.0.0/8' },
    { origin: 'https://accounts.example', within: null },
    { origin: 'https://out.example', within: null },
  ]);
});

test('it signs in at a site that has no address for ending a sign-in', async () => {
  const ctx = await setupTest({ site: { revocation_endpoint: null } });

  await ctx.connect();

  const finished = await ctx.signIn();

  expect(finished).toStrictEqual({ kind: 'finished', to: '/servers' });
});

test("it lists a server where the rules ask, because the user's sign-in stands in for their answer", async () => {
  const ctx = await setupTest();

  ctx.asking.add('mcp.list-tools');

  await ctx.connect();
  await ctx.signIn();

  expect(ctx.listTools()).toStrictEqual(['orchard.prune']);
});

test('it lists the tools of an imported server after a sign-in when a rule asks about its origin', async () => {
  const ctx = await setupTest();

  ctx.asking.add('mcp.list-tools');

  const payload = buildHistoricalConnection({
    name: 'orchard',
    url: 'https://orchard.example/mcp',
    about: null,
    clientID: 'nixie-orchard',
    scopes: ['trees.read'],
  });

  await ctx.host.write(ctx.parts.mcp.feature, (tx) =>
    tx.append({
      kind: MCP_KINDS.connected,
      subject: { type: SERVER_SUBJECT_TYPE, id: 'server-9' },
      payload,
    }),
  );

  const before = await ctx.readServer();

  await ctx.signIn();

  expect({ before, tools: ctx.listTools() }).toMatchObject({
    before: { access: 'needs-sign-in' },
    tools: ['orchard.prune'],
  });
});

test.each([
  [
    'the server describes another address',
    { server: { resource: 'https://meadow.example/mcp' } },
    'the server describes another address than its own',
  ],
  [
    'the server names no site',
    { server: { authorization_servers: [] } },
    'the server does not say where to sign in',
  ],
  [
    'the site names another issuer',
    { site: { issuer: 'https://meadow.example' } },
    'the sign-in site gives another name than the server does',
  ],
  [
    'the site says too little',
    { site: { token_endpoint: null } },
    'the sign-in site does not describe itself',
  ],
  [
    'the site offers no S256',
    { site: { code_challenge_methods_supported: ['plain'] } },
    'the sign-in site does not offer PKCE with S256, which keeps a code safe',
  ],
  [
    'an address of the site is too long to keep',
    { site: { token_endpoint: `https://accounts.example/${'t'.repeat(2048)}` } },
    'an address that a sign-in needs is too long',
  ],
  [
    'an address of the site grows too long as nixie writes it',
    { site: { token_endpoint: `https://accounts.example/${'梨'.repeat(500)}` } },
    'an address that a sign-in needs is too long',
  ],
  [
    'an address of the site is not https',
    { site: { token_endpoint: 'http://accounts.example/token' } },
    'an address that a sign-in needs is not https',
  ],
])('it finds no site when %s', async (_name, options, reason) => {
  const ctx = await setupTest(options);

  await ctx.connect();

  const found = await ctx.find();
  const signedIn = await ctx.inBrowser().actByName('mcp.sign-in', { server: 'orchard' });

  expect({ found, signedIn }).toMatchObject({
    found: { kind: 'sent', outcome: { kind: 'failed', reason } },
    signedIn: { kind: 'refused', refusal: { kind: 'no-site', server: 'orchard' } },
  });
});

test.each([
  ['the server names a site', { server: { authorization_servers: ['https://model.example'] } }],
  ['the site hands out its tokens', { site: { token_endpoint: 'https://model.example/token' } }],
  ['the site ends a sign-in', { site: { revocation_endpoint: 'https://model.example/end' } }],
])(
  "it takes no site when %s on nixie's own machine, and sends nothing there",
  async (_name, options) => {
    const ctx = await setupTest({
      ...options,
      mcp: { localOrigins: ['https://model.example'] },
    });

    await ctx.connect();

    const found = await ctx.find();

    const asked = ctx.asked.filter((one) => one.includes('model.example'));

    expect({ found, asked }).toMatchObject({
      found: {
        kind: 'sent',
        outcome: {
          kind: 'failed',
          reason: "the sign-in site model.example is on nixie's own machine",
        },
      },
      asked: [],
    });
  },
);

test.each([
  [
    'the server writes its address with a slash at the end',
    {
      server: { resource: 'https://orchard.example/mcp/' },
    },
  ],
  [
    'the server writes its host in capitals',
    {
      server: { resource: 'https://ORCHARD.example:443/mcp' },
    },
  ],
  [
    'the server writes the site with a slash at the end',
    {
      server: { authorization_servers: ['https://ACCOUNTS.example/'] },
    },
  ],
])('it finds the site when %s', async (_name, options) => {
  const ctx = await setupTest(options);

  await ctx.connect();

  const found = await ctx.find();

  expect(found).toMatchObject({ kind: 'done', value: { site: 'accounts.example' } });
});

test.each([
  [
    'in quotes',
    'Bearer resource_metadata="https://orchard.example/.well-known/oauth-protected-resource/here"',
  ],
  [
    'with no quotes',
    'Bearer error=none, resource_metadata=https://orchard.example/.well-known/oauth-protected-resource/here',
  ],
])(
  'it reads the description of the server where the server names it %s',
  async (_name, challenge) => {
    const ctx = await setupTest({ challenge });

    await ctx.connect();
    await ctx.find();

    expect(ctx.asked).toContain(
      'https://orchard.example/.well-known/oauth-protected-resource/here',
    );
  },
);

test('it says that it found no site in time, and that nothing came of it', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.silence.isOn = true;

  const finding = ctx.find();

  await waitForQuiet();

  await ctx.advance(30_000);

  const found = await finding;

  expect(found).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'finding the sign-in site took more than 30 seconds' },
  });
});

test('it lists no return address and refuses a sign-in while nixie has no web address', async () => {
  const ctx = await setupTest({ mcp: { returnURL: null } });

  await ctx.connect();
  await ctx.find();

  const listed = await ctx.you().act('mcp.list-servers', {});
  const signedIn = await ctx.inBrowser().actByName('mcp.sign-in', { server: 'orchard' });

  expect({ listed, signedIn }).toMatchObject({
    listed: { kind: 'done', value: { returnURL: null } },
    signedIn: { kind: 'refused', refusal: { kind: 'no-address', server: 'orchard' } },
  });
});

test('it asks the sign-in site nothing when the rules keep nixie from it', async () => {
  const ctx = await setupTest();

  ctx.denied.add('https://accounts.example');

  await ctx.connect();

  const found = await ctx.find();

  expect(found).toMatchObject({
    kind: 'sent',
    outcome: {
      kind: 'failed',
      reason: 'your rules keep nixie from the sign-in site accounts.example',
    },
  });
});

test('it finds the site and signs in during a pause', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.you().act('kernel.pause', {});

  const finished = await ctx.signIn();

  expect(finished).toStrictEqual({ kind: 'finished', to: '/servers' });
});

test('it refuses to sign in to a server that is not connected', async () => {
  const ctx = await setupTest();
  const missing = await ctx.find();

  expect(missing).toMatchObject({ kind: 'refused', refusal: { kind: 'not-connected' } });
});

test('it keeps no token of a sign-in whose server was disconnected meanwhile', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.find();

  const page = await ctx.begin();

  await ctx.you().act('mcp.disconnect', { server: 'orchard' });

  const finished = await ctx.finish(page);

  expect(finished).toStrictEqual({ kind: 'refused', reason: 'not-kept' });
});

test('it refuses calls as needing a sign-in once the site ended it, and works again after the next', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.signIn();

  ctx.site.endSignIns();

  // The token has run out by then, so the next listing asks the site for another.
  await ctx.advance(60 * 60_000);
  await ctx.lookAgain();

  const ended = await ctx.readServer();
  const refused = await ctx.you().actByName('orchard.prune', {});

  await ctx.signIn();

  const pruned = await ctx.you().actByName('orchard.prune', {});

  expect({ ended, refused, pruned }).toMatchObject({
    ended: { access: 'needs-sign-in', signIn: { isEnded: true }, trouble: null },
    refused: { kind: 'refused', refusal: { why: 'needs-sign-in', nextTryAtMs: null } },
    pruned: { kind: 'done', value: { text: 'Pruned.' } },
  });
});

test('it keeps the sign-in through a change that only adds a scope', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.signIn();

  const changed = await ctx.connect({
    signIn: { clientID: 'nixie-orchard', scopes: ['trees.read', 'trees.write'] },
    replaces: true,
  });

  expect(changed).toMatchObject({ kind: 'done', value: { state: 'listing' } });
});

test.each([
  ['the client ID', { signIn: { clientID: 'nixie-meadow', scopes: ['trees.read'] } }],
  ['the address', { url: 'https://orchard.example/other' }],
  ['the range', { within: '10.0.0.0/8' }],
  ['a scope less', { signIn: { clientID: 'nixie-orchard', scopes: [] } }],
])('it ends the sign-in, also at the site, when a change is about %s', async (_name, changes) => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.signIn();

  const changed = await ctx.connect({ ...changes, replaces: true });
  const server = await ctx.readServer();

  expect({ changed, server, forms: ctx.site.forms.at(-1)?.to }).toMatchObject({
    changed: { kind: 'done', value: { state: 'needs-sign-in' } },
    server: { access: 'needs-sign-in', signIn: { isEnded: true } },
    forms: '/revoke',
  });
});

test('it says that a server was never signed in to after a change before the first sign-in', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.connect({ signIn: { clientID: 'nixie-meadow', scopes: [] }, replaces: true });

  const server = await ctx.readServer();

  expect(server).toMatchObject({ access: 'needs-sign-in', signIn: { isEnded: false } });
});

test('it still says that the sign-in ended after a second change', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.signIn();
  await ctx.connect({ signIn: { clientID: 'nixie-meadow', scopes: [] }, replaces: true });
  await ctx.connect({ signIn: { clientID: 'nixie-marsh', scopes: [] }, replaces: true });

  const server = await ctx.readServer();

  expect(server).toMatchObject({ access: 'needs-sign-in', signIn: { isEnded: true } });
});

test('it signs in again after a change that ended the sign-in', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.signIn();
  await ctx.connect({ signIn: { clientID: 'nixie-orchard', scopes: [] }, replaces: true });

  const finished = await ctx.signIn();
  const pruned = await ctx.you().actByName('orchard.prune', {});

  expect({ finished, pruned: pruned.kind }).toStrictEqual({
    finished: { kind: 'finished', to: '/servers' },
    pruned: 'done',
  });
});
