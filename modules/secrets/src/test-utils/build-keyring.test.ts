import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import type { Ruling } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { createSealedSecret } from '../sealed/create-sealed-secret.ts';
import type { SealedSecret } from '../sealed/create-sealed-secret.ts';
import type { FetchInitWithSecret } from '../sealed/types.ts';
import { withSecrets } from '../sealed/with-secrets.ts';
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
    const service = secrets.create({ send: network.fetch });
    const web = withSecrets(network, service.unsealing);

    return {
      keyring: buildKeyring(web.fetch),
      service,
      web,
      fillPage: browser.takeSecrets(service.unsealing),
    };
  };

  const first = build();
  const current = { parts: first };

  const host = await startTestHost({
    features: [first.keyring.feature],
    services: [first.service],
    scrubText: (text) => current.parts.service.scrubText(text),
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
      fields: [{ control: 'E1', secret: current.parts.keyring.passwords.seal(ref) }],
      submit: 'E2',
      signal: new AbortController().signal,
    });

  const readFirstEvent = (kind: string) =>
    running.host.store.withReadTransaction((tx) =>
      EVENTS_OWNER.toTables(tx)
        .selectFrom('events_log')
        .select(['subject_id', 'event_id'])
        .where('kind', '=', kind)
        .orderBy('seq')
        .executeTakeFirstOrThrow(),
    );

  return {
    browser,
    sent,
    replies,
    fill,
    readFirstEvent,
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
      running.host.capability().actByName(operation, input, {}),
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
        secret: current.parts.keyring.servers.seal(ref),
        method: 'POST',
        body: '{}',
      }),
    callWith: (secret: SealedSecret) =>
      current.parts.web.fetch('https://shed.test/mcp/call', { secret, method: 'POST' }),
    readRemoved: () =>
      running.host.store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('clear')
          .where('kind', '=', 'secrets.removed')
          .orderBy('seq')
          .execute();

        return rows.map((row): unknown => JSON.parse(row.clear));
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

// v1: create-vault-procedures, it saves a 1-character password, says nixie cannot redact it, and
// lists the warning
test('it lists a value too short to scrub, so the feature can warn in v1’s words', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.keyring.passwords.put(
      { wired },
      { value: 'p', label: 'shed', sites: buildPasswordSites(['https://shed.test']) },
    ),
  );

  await ctx.addPassword('https://barn.test');

  const listed = await ctx.act('keyring.passwords', {});

  expect({ listed, scrubbed: ctx.service.scrubText('the code is p') }).toMatchObject({
    listed: {
      kind: 'done',
      value: [
        {
          label: 'shed',
          warning: "its password is shorter than 8 characters, so nixie can't redact it",
        },
        { label: 'https://barn.test', warning: null },
      ],
    },
    scrubbed: 'the code is p',
  });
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
  const bound = await ctx.readFirstEvent('secrets.sites-changed');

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
  const bound = await ctx.readFirstEvent('secrets.sites-changed');
  const barn = await ctx.addServer('barn');

  await ctx.act('kernel.forget', { subject: { type: 'secrets.secret', id: bound.subject_id } });
  await ctx.act('keyring.disconnect', { ref: shed });
  await ctx.act('keyring.disconnect', { ref: barn });
  await ctx.end();

  const removed = await ctx.readRemoved();

  // Its provider may still hold a live sign-in, so nixie doesn't claim that there was nobody to
  // tell.
  expect(removed).toStrictEqual([
    { ref: shed, outcome: 'unknown' },
    { ref: barn, outcome: 'confirmed' },
  ]);

  expect(ctx.sent.map((request) => request.url)).toStrictEqual(['https://barn.test/revoke']);
});

test('it removes a secret whose last value is damaged after the remove, and the one after it', async () => {
  const ctx = await setupTest();
  const shed = await ctx.addServer('shed');
  const barn = await ctx.addServer('barn');

  await ctx.act('keyring.disconnect', { ref: shed });

  const withdrawn = await ctx.host.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('event_id')
      .where('kind', '=', 'secrets.secret-stored')
      .orderBy('seq', 'desc')
      .executeTakeFirstOrThrow(),
  );

  await seedDamagedPayload(ctx.host.store, withdrawn.event_id);

  await ctx.act('keyring.disconnect', { ref: barn });
  await ctx.end();

  const removed = await ctx.readRemoved();
  const list = await ctx.host.host.readPorts((wired) => ctx.keyring.servers.list({ wired }));

  expect({ removed, list }).toStrictEqual({
    removed: [
      { ref: shed, outcome: 'unknown' },
      { ref: barn, outcome: 'confirmed' },
    ],
    list: {
      kept: [],
      removed: [
        { ref: shed, outcome: 'unknown' },
        { ref: barn, outcome: 'confirmed' },
      ],
    },
  });

  expect(ctx.sent.map((request) => request.url)).toStrictEqual(['https://barn.test/revoke']);
});

test('it gives a transport that drops the secret nothing to send, and the secret no text', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  const secret = ctx.keyring.servers.seal(ref);

  // A transport that never heard of sealed secrets passes everything on as it got it.
  const reached: FetchInitWithSecret[] = [];

  const forgetful = (init: FetchInitWithSecret) => {
    reached.push(init);

    return new Request('https://shed.test/mcp/call', { method: 'POST', ...init });
  };

  const request = forgetful({ secret, headers: { 'x-tool': 'shed' } });

  const body = await request.text();

  expect({ headers: [...request.headers], url: request.url, body }).toStrictEqual({
    headers: [['x-tool', 'shed']],
    url: 'https://shed.test/mcp/call',
    body: '',
  });

  const asUnknown: unknown = secret;

  expect(() => forgetful({ headers: { authorization: `Bearer ${String(asUnknown)}` } })).toThrow(
    'a sealed secret',
  );

  expect(() => JSON.stringify({ secret })).toThrow('a sealed secret');
  expect(Bun.inspect(secret)).toBe('[a sealed secret]');
  expect(reached).toHaveLength(1);
});

test('it opens no sealed secret that it did not make, and none after a restart or a removal', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  const old = ctx.keyring.servers.seal(ref);

  await expect(ctx.callWith(createSealedSecret())).rejects.toThrow(
    'nixie did not seal this secret',
  );

  await ctx.restart();

  await expect(ctx.callWith(old)).rejects.toThrow('nixie did not seal this secret');

  const secret = ctx.keyring.servers.seal(ref);

  await ctx.act('keyring.disconnect', { ref });

  await expect(ctx.callWith(secret)).rejects.toThrow(SecretRefusedError);

  expect(ctx.sent).toStrictEqual([]);
});

test('it opens no sealed secret that another secrets service made, nor a copy of one', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  const other = secrets.create({ send: () => Promise.reject(new Error('nothing to send')) });
  const otherKeyring = buildKeyring(withSecrets(ctx.web, other.unsealing).fetch);

  const otherHost = await startTestHost({
    features: [otherKeyring.feature],
    services: [other],
  });

  // The same ref, kept by another service, which has its own value for it.
  const otherRef = await otherHost.host.writePorts((wired) =>
    otherKeyring.servers.put(
      { wired },
      {
        value: 'refresh-elsewhere',
        label: 'shed',
        sites: {
          origins: ['https://shed.test'],
          methods: ['POST'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
      },
    ),
  );

  const real = ctx.keyring.servers.seal(ref);

  const forged: readonly SealedSecret[] = [
    otherKeyring.servers.seal(otherRef),
    Object.freeze({ ...real }),
    Object.create(real),
  ];

  const opened = await Promise.allSettled(forged.map((secret) => ctx.callWith(secret)));

  expect(opened).toStrictEqual([
    { status: 'rejected', reason: new SecretRefusedError('nixie did not seal this secret') },
    { status: 'rejected', reason: new SecretRefusedError('nixie did not seal this secret') },
    { status: 'rejected', reason: new SecretRefusedError('nixie did not seal this secret') },
  ]);

  expect(ctx.sent).toStrictEqual([]);
});

test('it keeps a sealed secret out of an input, a result and an event', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  const secret = ctx.keyring.servers.seal(ref);

  const input = await ctx.act('keyring.disconnect', { ref: secret });
  const loose = await ctx.act('keyring.forget-any', { ref: secret });
  const result = await ctx.act('keyring.leak', { ref, into: 'result' });
  const event = await ctx.act('keyring.leak', { ref, into: 'event' });
  const leaks = await ctx.host.readKindPayloads('keyring.leaked');

  expect({
    kinds: [input.kind, loose.kind, result.kind, event.kind],
    leaks,
    sent: ctx.sent,
  }).toStrictEqual({
    kinds: ['invalid', 'invalid', 'failed', 'failed'],
    leaks: [],
    sent: [],
  });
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

test('it scrubs a secret that a reply repeats from the result an action keeps', async () => {
  const ctx = await setupTest();
  const shed = await ctx.addServer('shed');

  await ctx.addPassword('https://barn.test');

  ctx.replies.set('https://shed.test/mcp/call', () =>
    Promise.resolve(new Response('the barn password is password-for-barn.test')),
  );

  const called = await ctx.act('keyring.call', { ref: shed, site: 'https://shed.test' });

  invariant('actionID' in called && called.actionID !== undefined, 'the call has an action');

  const payloads = await ctx.host.readActionPayloads(called.actionID);

  const settled = JSON.stringify(payloads.settled);

  expect({
    isScrubbed: settled.includes('the barn password is [secret removed]'),
    isLeaked: settled.includes('password-for-barn.test'),
  }).toStrictEqual({ isScrubbed: true, isLeaked: false });
});
