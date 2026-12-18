import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import type { Ruling } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { createSecretKey } from '../keys/create-secret-key.ts';
import type { SecretKey } from '../keys/create-secret-key.ts';
import type { KeyedInit } from '../keys/types.ts';
import { withKeys } from '../keys/with-keys.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { secrets } from '../service/secrets.ts';
import type { Network } from '../use/types.ts';
import { buildKeyring, buildPasswordSites } from './build-keyring.ts';
import { createStandInBrowser } from './create-stand-in-browser.ts';

async function setupTest() {
  const browser = createStandInBrowser();

  browser.goTo('shed', { origin: 'https://shed.test', text: 'In as {E1}' });
  browser.goTo('barn', { origin: 'https://barn.test', text: 'In as {E1}' });

  const sent: { url: string; auth: string; body: string }[] = [];

  const replies = new Map<string, () => Promise<Response>>();

  const network: Network = {
    fetch: async (url, init) => {
      const body = typeof init.body === 'string' ? init.body : '';

      sent.push({ url, auth: new Headers(init.headers).get('authorization') ?? '', body });

      if (url.endsWith('/token') && !replies.has(url)) {
        return Response.json({ access_token: `live-${new URL(url).hostname}` });
      }

      const cut = Promise.withResolvers<never>();

      init.signal?.addEventListener('abort', () => {
        cut.reject(new Error('the request was cut'));
      });

      const reply = await Promise.race([replies.get(url)?.(), cut.promise]);

      return reply ?? new Response('ok');
    },
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  const build = () => {
    const service = secrets({ send: network.fetch });
    const web = withKeys(network, service.keys);

    return {
      keyring: buildKeyring(web.fetch),
      service,
      web,
      fillPage: browser.takeKeys(service.keys),
    };
  };

  const first = build();
  const current = { parts: first };

  const host = await startTestHost({
    features: [first.keyring.feature],
    services: [first.service],
    policy: (_wired, input) => {
      const ruling: Ruling =
        input.impact.widensAccess &&
        input.check.kind === 'new' &&
        input.operation !== 'kernel.answer'
          ? { kind: 'ask', reason: { text: 'it widens access', credits: [] } }
          : { kind: 'allow', reason: { text: 'fine', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  const running = { host };

  const fill = (tab: string, ref: string) =>
    current.parts.fillPage({
      tab,
      fields: [{ control: 'E1', key: current.parts.keyring.passwords.key(ref) }],
      submit: 'E2',
      actionID: 'a1',
      signal: new AbortController().signal,
    });

  return {
    browser,
    sent,
    replies,
    fill,
    get keyring() {
      return current.parts.keyring;
    },
    get service() {
      return current.parts.service;
    },
    get web() {
      return current.parts.web;
    },
    get host() {
      return running.host;
    },
    act: (operation: string, input: object) =>
      running.host.capability().actUnchecked(operation, input, {}),
    addServer: (name: string) =>
      running.host.host.writePorts((wired) =>
        current.parts.keyring.servers.put(
          { wired },
          {
            value: `refresh-${name}`,
            label: name,
            sites: {
              origins: [`https://${name}.test`],
              paths: ['/mcp/'],
              methods: ['POST'],
              placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
            },
            signIn: {
              tokenURL: `https://${name}.test/token`,
              revokeURL: `https://${name}.test/revoke`,
              origins: [`https://${name}.test`],
              clientID: `nixie-at-${name}`,
              clientSecret: `client-secret-${name}`,
            },
          },
        ),
      ),
    addPassword: (site: string) =>
      running.host.host.writePorts((wired) =>
        current.parts.keyring.passwords.put(
          { wired },
          {
            value: `password-for-${new URL(site).hostname}`,
            label: site,
            sites: buildPasswordSites([site]),
          },
        ),
      ),
    callServer: (name: string, ref: string) =>
      current.parts.web.fetch(`https://${name}.test/mcp/call`, {
        key: current.parts.keyring.servers.key(ref),
        method: 'POST',
        body: '{}',
      }),
    end: () => running.host.runWorker('secrets.remove-secrets'),
    restart: async () => {
      current.parts = build();

      running.host = await running.host.restart(
        [current.parts.keyring.feature],
        [current.parts.service],
      );
    },
  };
}

test('it signs in to each server at its own address, also after a restart', async () => {
  const ctx = await setupTest();
  const shed = await ctx.addServer('shed');
  const barn = await ctx.addServer('barn');

  await ctx.callServer('shed', shed);
  await ctx.restart();
  await ctx.callServer('barn', barn);

  expect(ctx.sent).toStrictEqual([
    {
      url: 'https://shed.test/token',
      auth: '',
      body: expect.stringContaining('client_id=nixie-at-shed&client_secret=client-secret-shed'),
    },
    { url: 'https://shed.test/mcp/call', auth: 'Bearer live-shed.test', body: '' },
    {
      url: 'https://barn.test/token',
      auth: '',
      body: expect.stringContaining('client_id=nixie-at-barn&client_secret=client-secret-barn'),
    },
    { url: 'https://barn.test/mcp/call', auth: 'Bearer live-barn.test', body: '' },
  ]);

  expect(ctx.service.scrubText('client-secret-shed')).toBe('[secret removed]');
});

test('it signs in to a server that gave nixie no client secret, also after a restart', async () => {
  const ctx = await setupTest();

  const ref = await ctx.host.host.writePorts((wired) =>
    ctx.keyring.servers.put(
      { wired },
      {
        value: 'refresh-pond',
        label: 'pond',
        sites: {
          origins: ['https://pond.test'],
          methods: ['POST'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
        signIn: {
          tokenURL: 'https://pond.test/token',
          origins: ['https://pond.test'],
          clientID: 'nixie-at-pond',
        },
      },
    ),
  );

  await ctx.restart();
  await ctx.callServer('pond', ref);

  expect(ctx.sent).toStrictEqual([
    {
      url: 'https://pond.test/token',
      auth: '',
      body: 'grant_type=refresh_token&refresh_token=refresh-pond&client_id=nixie-at-pond',
    },
    { url: 'https://pond.test/mcp/call', auth: 'Bearer live-pond.test', body: '' },
  ]);
});

test('it sends an ended sign-in no more, also after a restart, until a new one takes its place', async () => {
  const ctx = await setupTest();
  const shed = await ctx.addServer('shed');

  ctx.replies.set('https://shed.test/token', () =>
    Promise.resolve(Response.json({ error: 'invalid_grant' }, { status: 400 })),
  );

  await expect(ctx.callServer('shed', shed)).rejects.toThrow('must be signed in again');

  await ctx.restart();

  await expect(ctx.callServer('shed', shed)).rejects.toThrow('must be signed in again');

  const before = await ctx.host.host.readPorts((wired) => ctx.keyring.servers.list({ wired }));

  ctx.replies.delete('https://shed.test/token');

  await ctx.host.host.writePorts((wired) =>
    ctx.keyring.servers.put({ wired }, { ref: shed, value: 'refresh-shed-2' }),
  );

  await ctx.callServer('shed', shed);

  const after = await ctx.host.host.readPorts((wired) => ctx.keyring.servers.list({ wired }));

  expect({
    isEnded: [before.kept[0]?.isEnded, after.kept[0]?.isEnded],
    sent: ctx.sent.map((request) => request.url),
  }).toStrictEqual({
    isEnded: [true, false],
    sent: ['https://shed.test/token', 'https://shed.test/token', 'https://shed.test/mcp/call'],
  });
});

test("it sends one server's sign-in nowhere but to that server", async () => {
  const ctx = await setupTest();
  const shed = await ctx.addServer('shed');

  await ctx.addServer('barn');

  await expect(ctx.callServer('barn', shed)).rejects.toThrow(SecretRefusedError);

  expect(ctx.sent).toStrictEqual([]);
});

test('it types each password on its own site alone', async () => {
  const ctx = await setupTest();
  const shed = await ctx.addPassword('https://shed.test');
  const barn = await ctx.addPassword('https://barn.test');

  await ctx.fill('shed', shed);

  await expect(ctx.fill('barn', shed)).rejects.toThrow('this secret is not for https://barn.test');

  await ctx.fill('barn', barn);

  expect(ctx.browser.typed.map((entry) => entry.value)).toStrictEqual([
    'password-for-shed.test',
    'password-for-barn.test',
  ]);
});

test('it keeps no secret that has nowhere to go', async () => {
  const ctx = await setupTest();

  const adding = ctx.host.host.writePorts((wired) =>
    ctx.keyring.passwords.put({ wired }, { value: 'password-turnip', label: 'shed' }),
  );

  await expect(adding).rejects.toThrow('say where this password may go');
});

test('it asks before a password may go to one more site, and refuses an action that hides it', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addPassword('https://shed.test');

  const input = { ref, site: 'https://barn.test' };

  const hidden = await ctx.act('keyring.sneak-site', input);

  await expect(ctx.fill('barn', ref)).rejects.toThrow(SecretRefusedError);

  const asked = await ctx.act('keyring.allow-site', input);

  invariant(asked.kind === 'asked', `the change ended ${asked.kind}`);

  await expect(ctx.fill('barn', ref)).rejects.toThrow(SecretRefusedError);

  const questions = await ctx.host.capability().act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', 'the questions read');

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn', 'the card was drawn');

  const answered = await ctx.host.capability().act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  expect(answered).toMatchObject({
    value: { kind: 'answered', result: { kind: 'done', value: true } },
  });

  await ctx.fill('barn', ref);
  await ctx.fill('shed', ref);

  expect(hidden).toMatchObject({
    kind: 'failed',
    reason: expect.stringContaining('says that it widens access'),
  });

  expect(ctx.browser.typed).toHaveLength(2);
});

test('it sends a secret nowhere once its own sites were forgotten', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addPassword('https://shed.test');

  const bound = await ctx.host.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('subject_id')
      .where('kind', '=', 'secrets.sites-changed')
      .executeTakeFirstOrThrow(),
  );

  await ctx.act('kernel.forget', { subject: { type: 'secrets.secret', id: bound.subject_id } });

  await expect(ctx.fill('shed', ref)).rejects.toThrow('so it goes nowhere');

  await ctx.restart();

  await expect(ctx.fill('shed', ref)).rejects.toThrow('so it goes nowhere');
});

test.each([
  ['it agrees', () => Promise.resolve(new Response('')), 'Revocation: confirmed. The server ended'],
  [
    'it refuses',
    () => Promise.resolve(new Response('', { status: 400 })),
    'Revocation: refused. The server would not end the grant, so end it at your account',
  ],
  [
    'nobody can reach it',
    () => Promise.reject(new Error('the line is down')),
    'Revocation: unknown. nixie could not tell whether the server ended the grant, so check',
  ],
] as const)('it tells the user how a disconnect went when %s', async (_name, reply, line) => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  ctx.replies.set('https://shed.test/revoke', reply);

  await ctx.act('keyring.disconnect', { ref });

  const before = await ctx.act('keyring.status', { ref });

  await ctx.end();
  await ctx.restart();

  const after = await ctx.act('keyring.status', { ref });

  expect(before).toMatchObject({
    value: { line: 'Revocation: pending. nixie has not asked the server yet.' },
  });

  expect(after).toMatchObject({ value: { line: expect.stringContaining(line) } });
  expect(ctx.sent.map((request) => request.url)).toStrictEqual(['https://shed.test/revoke']);
});

test("it removes a secret whose own sites it can't read, and the ones after it", async () => {
  const ctx = await setupTest();
  const shed = await ctx.addServer('shed');

  const bound = await ctx.host.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('subject_id')
      .where('kind', '=', 'secrets.sites-changed')
      .executeTakeFirstOrThrow(),
  );

  const barn = await ctx.addServer('barn');

  await ctx.act('kernel.forget', { subject: { type: 'secrets.secret', id: bound.subject_id } });
  await ctx.act('keyring.disconnect', { ref: shed });
  await ctx.act('keyring.disconnect', { ref: barn });
  await ctx.end();

  const list = await ctx.host.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('clear')
      .where('kind', '=', 'secrets.removed')
      .orderBy('seq')
      .execute(),
  );

  // Its provider may still hold a live sign-in, so nixie doesn't claim that there was nobody to tell.
  expect(list.map((row) => JSON.parse(row.clear))).toStrictEqual([
    { ref: shed, outcome: 'unknown' },
    { ref: barn, outcome: 'confirmed' },
  ]);

  expect(ctx.sent.map((request) => request.url)).toStrictEqual(['https://barn.test/revoke']);
});

test('it gives a transport that forgets the key nothing to send, and the key no text', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  const key = ctx.keyring.servers.key(ref);

  // A transport that never heard of keys passes everything on as it got it.
  const reached: RequestInit[] = [];

  const forgetful = (init: KeyedInit) => {
    reached.push(init);

    return new Request('https://shed.test/mcp/call', { method: 'POST', ...init });
  };

  const request = forgetful({ key, headers: { 'x-tool': 'shed' } });

  const body = await request.text();

  expect({ headers: [...request.headers], url: request.url, body }).toStrictEqual({
    headers: [['x-tool', 'shed']],
    url: 'https://shed.test/mcp/call',
    body: '',
  });

  expect(() => forgetful({ headers: { authorization: `Bearer ${String(key)}` } })).toThrow(
    'a key to a secret',
  );

  expect(() => JSON.stringify({ key })).toThrow('a key to a secret');
  expect(Bun.inspect(key)).toBe('[a key to a secret]');
});

test('it takes no key that it did not make, and none after a restart or a removal', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  const old = ctx.keyring.servers.key(ref);

  const callWith = (key: SecretKey) =>
    ctx.web.fetch('https://shed.test/mcp/call', { key, method: 'POST' });

  await expect(callWith(createSecretKey())).rejects.toThrow('nixie did not make this key');

  await ctx.restart();

  await expect(callWith(old)).rejects.toThrow('nixie did not make this key');

  const key = ctx.keyring.servers.key(ref);

  await ctx.act('keyring.disconnect', { ref });

  await expect(callWith(key)).rejects.toThrow(SecretRefusedError);

  expect(ctx.sent).toStrictEqual([]);
});

test('it keeps a key out of an input, a result and an event', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  const key = ctx.keyring.servers.key(ref);

  const input = await ctx.act('keyring.disconnect', { ref: key });
  const result = await ctx.act('keyring.leak', { ref, into: 'result' });
  const event = await ctx.act('keyring.leak', { ref, into: 'event' });

  expect([input.kind, result.kind, event.kind]).toStrictEqual(['invalid', 'failed', 'failed']);
});

test('it drops the live token of a sign-in when the user signs in again', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  await ctx.callServer('shed', ref);

  await ctx.host.host.writePorts((wired) =>
    ctx.keyring.servers.put({ wired }, { ref, value: 'refresh-of-another-account' }),
  );

  await ctx.callServer('shed', ref);

  const renewals = ctx.sent.filter((request) => request.url.endsWith('/token'));

  expect(
    renewals.map((request) => new URLSearchParams(request.body).get('refresh_token')),
  ).toStrictEqual(['refresh-shed', 'refresh-of-another-account']);
});

test('it keeps a server that its feature turned off, lets what is on its way finish, and goes on once it is on', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  const input = { ref, site: 'https://shed.test' };
  const reached = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<Response>();

  ctx.replies.set('https://shed.test/mcp/call', () => {
    reached.resolve();

    return answer.promise;
  });

  const running = ctx.act('keyring.call', input);

  await reached.promise;

  await ctx.act('keyring.switch', { ref, isOn: false });

  answer.resolve(new Response('three rakes'));

  const finished = await running;

  ctx.replies.clear();

  const refused = await ctx.act('keyring.call', input);
  const status = await ctx.act('keyring.status', { ref });

  await ctx.act('keyring.switch', { ref, isOn: true });

  const again = await ctx.act('keyring.call', input);

  expect({ finished, refused, status, again }).toMatchObject({
    finished: { kind: 'done', value: { line: 'three rakes' } },
    refused: {
      kind: 'refused',
      refusal: { line: 'Off: you turned it off, and it keeps its grant' },
    },
    status: { value: { line: 'Off: you turned it off, and it keeps its grant' } },
    again: { kind: 'done', value: { line: 'ok' } },
  });
});
