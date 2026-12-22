import { expect, onTestFinished, test } from 'bun:test';
import { CredentialRefusalError, buildValueForms, scrubText } from '@heynixie/egress/credential';
import { buildStubResolver, startTestSite } from '@heynixie/egress/test-utils';
import type { SecretSpec } from '@heynixie/sandbox';
import { createCredentialStore } from './create-credential-store';
import { deriveFingerprintKey } from './fingerprint/derive-fingerprint-key';
import { buildHostHeldName } from './grant/build-host-held-name';
import { createOwnValueSet } from './own-values/create-own-value-set';
import type { CredentialSpec, FileCredentialRef } from './types';

interface TestStoreOptions {
  readonly ca: string;
}

interface LeakingSiteOptions {
  readonly reply: (value: string) => string | ReadableStream<Uint8Array>;
}

async function setupTest(answers: Readonly<Record<string, readonly (readonly string[])[]>> = {}) {
  const value = 'fake-service-value-0001';

  const ref: FileCredentialRef = {
    backend: 'file',
    group: 'connector_credentials',
    name: 'service',
  };

  const settingRef: FileCredentialRef = { backend: 'file', group: 'settings', name: 'gateway' };

  const site = await startTestSite({
    names: ['service.test', 'other.test'],
    respond: () => new Response('ok'),
  });

  const values = new Map([
    [ref.name, value],
    [settingRef.name, 'fake-gateway-value-0002'],
  ]);

  const ownValues = createOwnValueSet();

  const fingerprintKey = await deriveFingerprintKey(Buffer.alloc(32, 9));

  const resolver = buildStubResolver({
    answers: {
      'service.test': Array.from({ length: 8 }, () => ['127.0.0.1']),
      'other.test': Array.from({ length: 8 }, () => ['127.0.0.1']),
      ...answers,
    },
  });

  const secrets = {
    readFileValue: (found: FileCredentialRef) => values.get(found.name) ?? '',
    fingerprintKey,
    ownValues,
  };

  const createStore = (options?: TestStoreOptions) =>
    createCredentialStore({
      secrets,
      resolveHost: () => Promise.resolve(['127.0.0.1']),
      denied: [],
      ...(options === undefined ? {} : { test: { checkAddress: () => true, ca: options.ca } }),
    });

  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const serveLocal = (answer: () => Response, hostname = '127.0.0.1') => {
    const server = Bun.serve({ hostname, port: 0, fetch: answer });

    stack.defer(() => server.stop(true));

    return server;
  };

  const startLeakingSite = (options: LeakingSiteOptions) =>
    serveLocal(() => {
      const current = values.get(ref.name) ?? value;

      return new Response(options.reply(current), {
        headers: { 'x-echo': `seen ${current}`, 'content-type': 'text/plain' },
      });
    });

  return {
    value,
    ref,
    settingRef,
    site,
    ownValues,
    values,
    secrets,
    createStore,
    startLeakingSite,
    serveLocal,
    resolveHost: resolver.resolveHost,
    production: createCredentialStore({
      secrets,
      resolveHost: resolver.resolveHost,
      denied: [],
    }),
    store: createCredentialStore({
      secrets,
      resolveHost: resolver.resolveHost,
      denied: [],
      test: { checkAddress: (address) => address === '127.0.0.1', ca: site.ca },
    }),
    origin: `https://service.test:${site.port}`,
    otherOrigin: `https://other.test:${site.port}`,
    spec: (
      origins: readonly string[],
      placement?: CredentialSpec['placement'],
    ): CredentialSpec => ({
      kind: 'static',
      label: 'Service',
      origins,
      ...(placement === undefined ? {} : { placement }),
    }),
  };
}

test('it adds the credential as a bearer header on a request to an allowed origin', async () => {
  const ctx = await setupTest();

  const binding = ctx.store.register(ctx.ref, ctx.spec([ctx.origin]));
  const fetchWith = ctx.store.fetcher(binding, [ctx.origin]);

  const response = await fetchWith(`${ctx.origin}/search`, { method: 'POST', body: 'query' });
  const text = await response.text();

  expect(text).toBe('ok');
  expect(ctx.site.requests).toMatchObject([{ headers: { authorization: `Bearer ${ctx.value}` } }]);
});

test('it places the value in a header of its own, with or without a scheme', async () => {
  const ctx = await setupTest();

  const raw = ctx.store.register(ctx.ref, ctx.spec([ctx.origin], { header: 'x-api-key' }));

  const bearer = ctx.store.register(
    ctx.settingRef,
    ctx.spec([ctx.origin], { header: 'x-token', scheme: 'Bearer' }),
  );

  await ctx.store.fetcher(raw, [ctx.origin])(`${ctx.origin}/a`);
  await ctx.store.fetcher(bearer, [ctx.origin])(`${ctx.origin}/b`);

  expect(ctx.site.requests).toMatchObject([
    { headers: { 'x-api-key': ctx.value } },
    { headers: { 'x-token': 'Bearer fake-gateway-value-0002' } },
  ]);
});

test('it places the value as the password of HTTP Basic', async () => {
  const ctx = await setupTest();

  const binding = ctx.store.register(
    ctx.ref,
    ctx.spec([ctx.origin], { basic: { user: 'account' } }),
  );

  await ctx.store.fetcher(binding, [ctx.origin])(`${ctx.origin}/a`);

  const pair = Buffer.from(`account:${ctx.value}`).toString('base64');

  expect(ctx.site.requests).toMatchObject([{ headers: { authorization: `Basic ${pair}` } }]);
});

test('it places the value in the URL path where {credential} stands', async () => {
  const ctx = await setupTest();

  const binding = ctx.store.register(ctx.ref, ctx.spec([ctx.origin], { path: true }));

  await ctx.store.fetcher(binding, [ctx.origin])(`${ctx.origin}/bot{credential}/send`);

  expect(ctx.site.requests).toMatchObject([{ url: `${ctx.origin}/bot${ctx.value}/send` }]);
});

test('it refuses a request to an origin the caller did not pass, and sends nothing', async () => {
  const ctx = await setupTest();

  const binding = ctx.store.register(ctx.ref, ctx.spec([ctx.origin, ctx.otherOrigin]));
  const fetchWith = ctx.store.fetcher(binding, [ctx.origin]);

  await expect(fetchWith(`${ctx.otherOrigin}/x`)).rejects.toThrow(CredentialRefusalError);

  expect(ctx.site.requests).toStrictEqual([]);
});

test('it refuses an origin the credential spec lacks when the fetcher is made', async () => {
  const ctx = await setupTest();

  const binding = ctx.store.register(ctx.ref, ctx.spec([ctx.origin]));

  expect(() => ctx.store.fetcher(binding, [ctx.otherOrigin])).toThrow(
    `${ctx.otherOrigin} is not an origin of the credential Service`,
  );
});

test('it refuses http for a service that is not the deployment own', async () => {
  const ctx = await setupTest();

  const binding = ctx.store.register(ctx.ref, ctx.spec(['http://service.test:80']));

  await expect(
    ctx.store.fetcher(binding, ['http://service.test:80'])('http://service.test/'),
  ).rejects.toThrow(CredentialRefusalError);
});

test('it takes http to the host that a pairing names in a test build', async () => {
  const ctx = await setupTest();

  const local = ctx.serveLocal(() => new Response('paired'));
  const origin = `http://127.0.0.1:${local.port}`;

  const fetchWith = ctx.store.fetcher(null, [origin], {
    pairing: { host: '127.0.0.1', range: '127.0.0.0/8' },
  });

  const reply = await fetchWith(`${origin}/x`);
  const text = await reply.text();

  expect(text).toBe('paired');
});

test('it refuses http to a host that a pairing names when the host is not loopback', async () => {
  const ctx = await setupTest();

  const fetchWith = ctx.store.fetcher(null, ['http://paired.example.test'], {
    pairing: { host: 'paired.example.test', range: '127.0.0.0/8' },
  });

  await expect(fetchWith('http://paired.example.test/x')).rejects.toThrowWithMessage(
    CredentialRefusalError,
    'http://paired.example.test is not an https origin',
  );
});

test.each(['Authorization', 'proxy-authorization', 'Cookie', 'X-Api-Key'])(
  'it refuses a request that sets the %s header',
  async (header) => {
    const ctx = await setupTest();

    const binding = ctx.store.register(ctx.ref, ctx.spec([ctx.origin], { header: 'x-api-key' }));
    const fetchWith = ctx.store.fetcher(binding, [ctx.origin]);

    await expect(
      fetchWith(`${ctx.origin}/x`, { headers: { [header]: 'caller-value' } }),
    ).rejects.toThrow(CredentialRefusalError);

    expect(ctx.site.requests).toStrictEqual([]);
  },
);

test('it refuses a URL that holds a user name or a password', async () => {
  const ctx = await setupTest();

  const binding = ctx.store.register(ctx.ref, ctx.spec([ctx.origin]));
  const fetchWith = ctx.store.fetcher(binding, [ctx.origin]);

  await expect(
    fetchWith(`https://name:word@service.test:${ctx.site.port}/x`),
  ).rejects.toThrowWithMessage(
    CredentialRefusalError,
    'the request URL holds a user name or a password',
  );
});

test('it refuses a redirect to a URL that holds a user name or a password', async () => {
  const ctx = await setupTest();

  const site = await startTestSite({
    names: ['service.test'],
    respond: () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://name:word@service.test/next' },
      }),
  });

  const store = ctx.createStore({ ca: site.ca });
  const origin = `https://service.test:${site.port}`;
  const fetchWith = store.fetcher(store.register(ctx.ref, ctx.spec([origin])), [origin]);

  await expect(fetchWith(`${origin}/x`)).rejects.toThrowWithMessage(
    CredentialRefusalError,
    'the redirect holds a user name or a password',
  );
});

test('it keeps the credential on a redirect to the same origin', async () => {
  const ctx = await setupTest();

  const site = await startTestSite({
    names: ['service.test'],
    respond: (request) =>
      new URL(request.url).pathname === '/start'
        ? new Response(null, { status: 302, headers: { location: '/landed' } })
        : new Response('landed'),
  });

  const store = ctx.createStore({ ca: site.ca });
  const origin = `https://service.test:${site.port}`;
  const binding = store.register(ctx.ref, ctx.spec([origin]));

  const response = await store.fetcher(binding, [origin])(`${origin}/start`);
  const text = await response.text();

  expect(text).toBe('landed');

  expect(site.requests).toMatchObject([
    { headers: { authorization: `Bearer ${ctx.value}` } },
    { url: `${origin}/landed`, headers: { authorization: `Bearer ${ctx.value}` } },
  ]);
});

test('it drops the credential on a redirect to another origin the caller allowed', async () => {
  const ctx = await setupTest();

  const site = await startTestSite({
    names: ['service.test', 'other.test'],
    respond: (request) => {
      const url = new URL(request.url);

      return url.hostname === 'service.test'
        ? new Response(null, {
            status: 302,
            headers: { location: `https://other.test:${url.port}/landed` },
          })
        : new Response('landed');
    },
  });

  const store = ctx.createStore({ ca: site.ca });
  const origin = `https://service.test:${site.port}`;
  const other = `https://other.test:${site.port}`;
  const binding = store.register(ctx.ref, ctx.spec([origin, other]));

  const response = await store.fetcher(binding, [origin, other])(`${origin}/start`);
  const text = await response.text();

  expect(text).toBe('landed');

  expect(site.requests.map((request) => request.headers['authorization'])).toStrictEqual([
    `Bearer ${ctx.value}`,
    undefined,
  ]);
});

test('it refuses a redirect to an origin the caller did not pass', async () => {
  const ctx = await setupTest();

  const site = await startTestSite({
    names: ['service.test'],
    respond: () =>
      new Response(null, { status: 302, headers: { location: 'https://stray.test/' } }),
  });

  const store = ctx.createStore({ ca: site.ca });
  const origin = `https://service.test:${site.port}`;
  const binding = store.register(ctx.ref, ctx.spec([origin]));

  await expect(store.fetcher(binding, [origin])(`${origin}/start`)).rejects.toThrow(
    'https://stray.test is not an origin this credential may reach',
  );
});

test('it sends the credential to a host under a suffix of the spec, beside its origins', async () => {
  const ctx = await setupTest();

  const site = await startTestSite({
    names: ['service.test', 'eu.api.service.test'],
    respond: () => new Response('ok'),
  });

  const store = ctx.createStore({ ca: site.ca });
  const origin = `https://service.test:${site.port}`;

  const binding = store.register(ctx.ref, {
    ...ctx.spec([origin]),
    hostSuffixes: ['.api.service.test'],
  });

  const response = await store.fetcher(binding, [origin])(
    `https://eu.api.service.test:${site.port}/x`,
  );

  await response.text();

  expect(site.requests).toMatchObject([
    {
      url: `https://eu.api.service.test:${site.port}/x`,
      headers: { authorization: `Bearer ${ctx.value}` },
    },
  ]);
});

test.each([
  ['a host whose last label only ends in the suffix', 'https://evilapi.service.test/x'],
  [
    'a host that holds the suffix before a domain of its own',
    'https://eu.api.service.test.example/x',
  ],
  ['the host the suffix names after its dot', 'https://api.service.test/x'],
  ['http to a host under the suffix', 'http://eu.api.service.test/x'],
])('it refuses %s, naming its origin', async (_case, url) => {
  const ctx = await setupTest();

  const store = ctx.createStore({ ca: ctx.site.ca });

  const binding = store.register(ctx.ref, {
    ...ctx.spec([ctx.origin]),
    hostSuffixes: ['.api.service.test'],
  });

  await expect(store.fetcher(binding, [ctx.origin])(url)).rejects.toThrowWithMessage(
    CredentialRefusalError,
    `${new URL(url).origin} is not an origin this credential may reach`,
  );
});

test.each([
  ['api.service.test'],
  ['.test'],
  ['.API.service.test'],
  ['.api..test'],
  ['.co.uk'],
  ['.github.io'],
  ['.amazonaws.com'],
  ['.service.test'],
])('it refuses to register the host suffix %s', async (suffix) => {
  const ctx = await setupTest();

  expect(() =>
    ctx.store.register(ctx.ref, { ...ctx.spec([ctx.origin]), hostSuffixes: [suffix] }),
  ).toThrow(`${suffix} is not a host suffix`);
});

test('it returns a redirect unfollowed when redirects is none', async () => {
  const ctx = await setupTest();

  const site = await startTestSite({
    names: ['service.test'],
    respond: () => new Response(null, { status: 302, headers: { location: '/elsewhere' } }),
  });

  const store = ctx.createStore({ ca: site.ca });
  const origin = `https://service.test:${site.port}`;
  const binding = store.register(ctx.ref, ctx.spec([origin]));

  const response = await store.fetcher(binding, [origin], { redirects: 'none' })(`${origin}/start`);

  expect([response.status, response.headers.get('location')]).toStrictEqual([302, '/elsewhere']);
});

test('it refuses a host that resolves to a non-public address, and connects to nothing', async () => {
  const ctx = await setupTest({ 'service.test': [['10.0.0.5']] });

  const binding = ctx.production.register(ctx.ref, ctx.spec([ctx.origin]));

  await expect(ctx.production.fetcher(binding, [ctx.origin])(`${ctx.origin}/x`)).rejects.toThrow(
    'service.test resolves to 10.0.0.5, which is not a public address',
  );

  expect(ctx.site.requests).toStrictEqual([]);
});

test('it checks the address of every hop, so a redirect into a private host is refused', async () => {
  const ctx = await setupTest({ 'other.test': [['169.254.169.254']] });

  const site = await startTestSite({
    names: ['service.test'],
    respond: () =>
      new Response(null, { status: 302, headers: { location: 'https://other.test/meta' } }),
  });

  const store = createCredentialStore({
    secrets: ctx.secrets,
    resolveHost: buildStubResolver({
      answers: { 'service.test': [['127.0.0.1']], 'other.test': [['169.254.169.254']] },
    }).resolveHost,
    denied: [],
    test: { checkAddress: (address) => address === '127.0.0.1', ca: site.ca },
  });

  const origin = `https://service.test:${site.port}`;
  const binding = store.register(ctx.ref, ctx.spec([origin, 'https://other.test']));

  await expect(
    store.fetcher(binding, [origin, 'https://other.test'])(`${origin}/x`),
  ).rejects.toThrow('other.test resolves to 169.254.169.254, which is not a public address');
});

test('it lets a deployment service use http and a private address', async () => {
  const ctx = await setupTest();

  const server = ctx.serveLocal(() => new Response('control'));
  const origin = `http://gateway.test:${server.port}`;
  const store = ctx.createStore();

  const fetchWith = store.fetcher(store.register(ctx.settingRef, ctx.spec([origin])), [origin], {
    deploymentService: true,
  });

  const response = await fetchWith(`${origin}/status`);
  const text = await response.text();

  expect(text).toBe('control');
});

test.each([
  {
    form: 'plain',
    value: 'fake-service-value-0001',
    format: (value: string) => `key=${value}`,
  },
  {
    form: 'URL-encoded',
    value: "fake/service+value 0001=!'",
    format: (value: string) => `key=${encodeURIComponent(value)}`,
  },
  {
    form: 'URL-encoded with lower-case hex',
    value: 'fake/service+value 0001=',
    format: (value: string) =>
      `key=${encodeURIComponent(value).replaceAll(/%[\dA-F]{2}/gu, (escape) => escape.toLowerCase())}`,
  },
  {
    form: 'form-encoded',
    value: 'fake/service+value 0001=',
    format: (value: string) => `key=${encodeURIComponent(value).replaceAll('%20', '+')}`,
  },
  {
    form: 'base64',
    value: 'fake-service-value-0001',
    format: (value: string) => `key=${Buffer.from(`user:${value}`).toString('base64')}`,
  },
  {
    form: 'URL-encoded with mixed-case hex',
    value: 'fake/service+value 0001=',
    format: () => 'key=fake%2fservice%2Bvalue%200001%3d',
  },
  {
    form: 'base64 of a 4-byte value',
    value: 'ab12',
    format: (value: string) => `key=${Buffer.from(`xx${value}-tail`).toString('base64')}`,
  },
])('it removes the $form form of the value from a body and a header', async (row) => {
  const ctx = await setupTest();

  ctx.values.set(ctx.ref.name, row.value);

  const server = ctx.startLeakingSite({ reply: row.format });
  const origin = `http://gateway.test:${server.port}`;
  const store = ctx.createStore();

  const fetchWith = store.fetcher(store.register(ctx.ref, ctx.spec([origin])), [origin], {
    deploymentService: true,
  });

  const response = await fetchWith(`${origin}/x`);
  const text = await response.text();

  expect(response.headers.get('x-echo')).toBe('seen [secret removed]');
  expect(text).toStartWith('key=');
  expect(text).toContain('[secret removed]');
  expect(scrubText(text, buildValueForms(row.value))).toBe(text);
});

test('it removes a value that the service sends split across stream chunks', async () => {
  const ctx = await setupTest();

  const halves = [`before ${ctx.value.slice(0, 9)}`, `${ctx.value.slice(9)} after`];

  const server = ctx.startLeakingSite({
    reply: () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          const half = halves.shift();

          if (half === undefined) {
            controller.close();
          } else {
            controller.enqueue(new TextEncoder().encode(half));
          }
        },
      }),
  });

  const origin = `http://gateway.test:${server.port}`;
  const store = ctx.createStore();

  const fetchWith = store.fetcher(store.register(ctx.ref, ctx.spec([origin])), [origin], {
    deploymentService: true,
  });

  const response = await fetchWith(`${origin}/x`);
  const text = await response.text();

  expect(text).toBe('before [secret removed] after');
});

test('it removes the value from an error message', async () => {
  const ctx = await setupTest();

  ctx.values.set(ctx.ref.name, 'fakehostvalue0003');

  const site = await startTestSite({
    names: ['service.test'],
    respond: () =>
      new Response(null, { status: 302, headers: { location: 'https://fakehostvalue0003.test/' } }),
  });

  const store = ctx.createStore({ ca: site.ca });
  const origin = `https://service.test:${site.port}`;
  const fetchWith = store.fetcher(store.register(ctx.ref, ctx.spec([origin])), [origin]);

  await expect(fetchWith(`${origin}/x`)).rejects.toThrowWithMessage(
    CredentialRefusalError,
    'https://[secret removed].test is not an origin this credential may reach',
  );
});

test('it refuses a response larger than 32 MiB', async () => {
  const ctx = await setupTest();

  const server = ctx.serveLocal(() => new Response(new Uint8Array(32 * 1024 * 1024 + 1)));
  const origin = `http://gateway.test:${server.port}`;
  const store = ctx.createStore();

  const fetchWith = store.fetcher(store.register(ctx.ref, ctx.spec([origin])), [origin], {
    deploymentService: true,
  });

  await expect(fetchWith(`${origin}/x`)).rejects.toThrow(CredentialRefusalError);
});

test('it removes a mixed-case value from the name of a response header', async () => {
  const ctx = await setupTest();

  ctx.values.set(ctx.ref.name, 'Fake-Mixed-Value-0001');

  const server = ctx.serveLocal(
    () =>
      new Response('ok', { headers: { 'x-Fake-Mixed-Value-0001': 'kept-out', 'x-other': 'kept' } }),
  );

  const origin = `http://gateway.test:${server.port}`;
  const store = ctx.createStore();

  const fetchWith = store.fetcher(store.register(ctx.ref, ctx.spec([origin])), [origin], {
    deploymentService: true,
  });

  const response = await fetchWith(`${origin}/x`);

  expect([...response.headers.keys()].join(' ').toLowerCase()).not.toContain('fake-mixed-value');
  expect(response.headers.get('x-other')).toBe('kept');
});

test('it removes the value from the name of a response header', async () => {
  const ctx = await setupTest();

  const server = ctx.serveLocal(
    () => new Response('ok', { headers: { [`x-${ctx.value}`]: 'kept-out', 'x-other': 'kept' } }),
  );

  const origin = `http://gateway.test:${server.port}`;
  const store = ctx.createStore();

  const fetchWith = store.fetcher(store.register(ctx.ref, ctx.spec([origin])), [origin], {
    deploymentService: true,
  });

  const response = await fetchWith(`${origin}/x`);

  expect(Object.fromEntries(response.headers)).toMatchObject({ 'x-other': 'kept' });
  expect([...response.headers.keys()].join(' ')).not.toContain(ctx.value);
});

test.each([
  {
    kind: 'an abort',
    reason: (value: string) => new Error(`stopped ${value}`, { cause: value }),
    expected: { name: 'Error', message: 'stopped [secret removed]' },
  },
  {
    kind: 'a timeout',
    reason: (value: string) => new DOMException(`slow ${value}`, 'TimeoutError'),
    expected: { name: 'TimeoutError', message: 'slow [secret removed]' },
  },
])('it removes the value from the reason of $kind the caller passes', async (row) => {
  const ctx = await setupTest();

  const binding = ctx.store.register(ctx.ref, ctx.spec([ctx.origin]));
  const fetchWith = ctx.store.fetcher(binding, [ctx.origin]);

  const failure = await fetchWith(`${ctx.origin}/x`, {
    signal: AbortSignal.abort(row.reason(ctx.value)),
  }).catch((error: unknown) => error);

  expect(failure).toMatchObject(row.expected);
  expect(failure).not.toHaveProperty('cause');
});

test('it removes the value from a compressed JSON body that a service echoes it in', async () => {
  const ctx = await setupTest();

  const echoed = JSON.stringify({ title: `Ferry times for ${ctx.value}`, other: 'kept' });

  const server = ctx.serveLocal(
    () =>
      new Response(Bun.gzipSync(Buffer.from(echoed)), {
        headers: { 'content-encoding': 'gzip', 'content-type': 'application/json' },
      }),
  );

  const origin = `http://gateway.test:${server.port}`;
  const store = ctx.createStore();

  const fetchWith = store.fetcher(store.register(ctx.ref, ctx.spec([origin])), [origin], {
    deploymentService: true,
  });

  const response = await fetchWith(`${origin}/x`);
  const body = await response.json();

  expect(body).toStrictEqual({
    title: 'Ferry times for [secret removed]',
    other: 'kept',
  });
});

test('it refuses a compressed response that expands past 32 MiB', async () => {
  const ctx = await setupTest();

  const bomb = Bun.gzipSync(new Uint8Array(40 * 1024 * 1024));

  const server = ctx.serveLocal(
    () => new Response(bomb, { headers: { 'content-encoding': 'gzip' } }),
  );

  const origin = `http://gateway.test:${server.port}`;
  const store = ctx.createStore();

  const fetchWith = store.fetcher(store.register(ctx.ref, ctx.spec([origin])), [origin], {
    deploymentService: true,
  });

  await expect(fetchWith(`${origin}/x`)).rejects.toThrowWithMessage(
    CredentialRefusalError,
    'the response is larger than the 32 MiB the fetcher buffers',
  );
});

test('it reaches a deployment service that has only an IPv6 address', async () => {
  const ctx = await setupTest();

  const server = ctx.serveLocal(() => new Response('control'), '::1');
  const origin = `http://[::1]:${server.port}`;
  const store = ctx.createStore();

  const fetchWith = store.fetcher(store.register(ctx.settingRef, ctx.spec([origin])), [origin], {
    deploymentService: true,
  });

  const response = await fetchWith(`${origin}/status`);
  const text = await response.text();

  expect(text).toBe('control');
});

test('it plans the address of each hop before a test transport sends it', async () => {
  const ctx = await setupTest();

  const sent: string[] = [];

  const store = createCredentialStore({
    secrets: ctx.secrets,
    resolveHost: () => Promise.resolve(['10.0.0.7']),
    denied: [],
    test: {
      transport: (url) => {
        sent.push(url);

        return Promise.resolve(new Response('ok'));
      },
    },
  });

  const binding = store.register(ctx.ref, ctx.spec(['https://service.test']));
  const fetchWith = store.fetcher(binding, ['https://service.test']);

  await expect(fetchWith('https://service.test/x')).rejects.toThrowWithMessage(
    CredentialRefusalError,
    'service.test resolves to 10.0.0.7, which is not a public address',
  );

  expect(sent).toStrictEqual([]);
});

test('it refuses a test transport response larger than 32 MiB', async () => {
  const ctx = await setupTest();

  const store = createCredentialStore({
    secrets: ctx.secrets,
    resolveHost: () => Promise.resolve(['93.184.216.34']),
    denied: [],
    test: {
      transport: () => Promise.resolve(new Response(new Uint8Array(32 * 1024 * 1024 + 1))),
    },
  });

  const binding = store.register(ctx.ref, ctx.spec(['https://service.test']));
  const fetchWith = store.fetcher(binding, ['https://service.test']);

  await expect(fetchWith('https://service.test/x')).rejects.toThrowWithMessage(
    CredentialRefusalError,
    'the response is larger than the 32 MiB the fetcher buffers',
  );
});

test('it adds a registered value to the live set, and a setting joins every scan', async () => {
  const ctx = await setupTest();

  ctx.store.register(ctx.ref, ctx.spec([ctx.origin]));
  ctx.store.register(ctx.settingRef, ctx.spec([ctx.origin]));

  expect(ctx.ownValues.read({ entries: ['connector_credentials'], minChars: 8 })).toStrictEqual([
    ctx.value,
    'fake-gateway-value-0002',
  ]);
});

test('it reuses the binding of one reference and one spec', async () => {
  const ctx = await setupTest();

  expect(ctx.store.register(ctx.ref, ctx.spec([ctx.origin]))).toStrictEqual(
    ctx.store.register(ctx.ref, ctx.spec([ctx.origin])),
  );
});

test('it grants a host-held credential under the name of its credential', async () => {
  const ctx = await setupTest();

  const added: SecretSpec[] = [];

  const granted = await ctx.store.grant(
    { hostHeld: true },
    {
      probeSecret: () => Promise.resolve(false),
      addSecret: (secret) => {
        added.push(secret);

        return Promise.resolve();
      },
    },
    {
      profileID: 'opus',
      credential: 'deployment:anthropic',
      heldBy: 'credential',
      header: 'bearer',
      host: 'api.anthropic.com',
    },
  );

  expect(granted).toStrictEqual({ secret: 'nixie-model-dff366a9c212bbaa9b0' });

  expect(added).toStrictEqual([
    {
      name: 'nixie-model-dff366a9c212bbaa9b0',
      value: null,
      host: 'api.anthropic.com',
      header: 'bearer',
    },
  ]);
});

test('it grants a host-held credential under the profile name that earlier releases gave, when only that is held', async () => {
  const ctx = await setupTest();

  const granted = await ctx.store.grant(
    { hostHeld: true },
    {
      probeSecret: (name) => Promise.resolve(name === 'nixie-model-528d8dae09a6d4f1e0e'),
      addSecret: () => Promise.resolve(),
    },
    {
      profileID: 'opus',
      credential: 'deployment:anthropic',
      heldBy: 'credential',
      header: 'bearer',
      host: 'api.anthropic.com',
    },
  );

  expect(granted).toStrictEqual({ secret: 'nixie-model-528d8dae09a6d4f1e0e' });
});

test('it names a held credential by a keyed digest and records its reference and fingerprint', async () => {
  const ctx = await setupTest();

  const added: SecretSpec[] = [];

  const request = {
    profileID: 'opus',
    credential: 'deployment:anthropic',
    heldBy: 'credential',
    header: 'bearer',
    host: 'api.anthropic.com',
  } as const;

  const binding = ctx.store.register(ctx.ref, { ...ctx.spec([ctx.origin]), kind: 'model' });

  const granted = await ctx.store.grant(
    binding,
    {
      probeSecret: () => Promise.resolve(false),
      addSecret: (secret) => {
        added.push(secret);

        return Promise.resolve();
      },
    },
    request,
  );

  expect(granted).toStrictEqual({
    secret: expect.stringMatching(/^nixie-model-[0-9a-f]{19}$/u),
    reference: 'deployment:service',
    fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
  });

  expect(granted.secret).not.toBe(buildHostHeldName(request));

  expect(added).toStrictEqual([
    {
      name: granted.secret,
      value: ctx.value,
      host: 'api.anthropic.com',
      header: 'bearer',
      reference: 'deployment:service',
      fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
    },
  ]);
});

test('it gives a rotated value a new broker name', async () => {
  const ctx = await setupTest();

  const sandboxes = {
    probeSecret: () => Promise.resolve(false),
    addSecret: () => Promise.resolve(),
  };

  const request = {
    profileID: 'opus',
    credential: 'deployment:anthropic',
    heldBy: 'credential',
    header: 'bearer',
    host: 'api.anthropic.com',
  } as const;

  const binding = ctx.store.register(ctx.ref, ctx.spec([ctx.origin]));

  const before = await ctx.store.grant(binding, sandboxes, request);

  ctx.values.set(ctx.ref.name, 'fake-rotated-value-0003');

  const after = await ctx.store.grant(binding, sandboxes, request);

  expect(after.secret).not.toBe(before.secret);
});

test('it opens a socket with the credential in the handshake, and refuses an origin outside the binding', async () => {
  const ctx = await setupTest();

  const site = await startTestSite({
    names: ['service.test'],
    respond: () => new Response('no'),
    socket: {},
  });

  const store = ctx.createStore({ ca: site.ca });
  const origin = `https://service.test:${site.port}`;
  const binding = store.register(ctx.ref, ctx.spec([origin]));

  const socket = await store
    .fetcher(binding, [origin])
    .openSocket(`wss://service.test:${site.port}/live`);

  socket.close();

  expect(site.requests[0]?.headers['authorization']).toBe(`Bearer ${ctx.value}`);

  expect(() => store.fetcher(binding, ['https://other.test'])).toThrow(
    'https://other.test is not an origin of the credential',
  );
});

test('it refuses a socket on a fetcher with no credential', async () => {
  const ctx = await setupTest();

  await expect(
    ctx.store.fetcher(null, ['https://service.test']).openSocket('wss://service.test/live'),
  ).rejects.toThrow('a socket takes a file credential');
});
