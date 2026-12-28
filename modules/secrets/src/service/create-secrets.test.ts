import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { defineFeature, done } from '@heynixie/kernel';
import { forgetAndReadTraces, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { withSecrets } from '../sealed/with-secrets.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildKey } from '../test-utils/build-key.ts';
import { buildPlainNetwork } from '../test-utils/build-plain-network.ts';
import { buildPurse } from '../test-utils/build-purse.ts';
import { buildReadResponse } from '../test-utils/build-read-response.ts';
import { createStandInBrowser } from '../test-utils/create-stand-in-browser.ts';
import { openWorkWeb } from '../test-utils/open-work-web.ts';
import { readStoreRows } from '../test-utils/read-store-rows.ts';
import type { Binding } from '../types.ts';
import { secrets } from './secrets.ts';
import type { SecretsService } from './types.ts';

interface SetupOptions {
  readonly workers?: 'running' | 'manual';

  // the host's own secrets; none by default
  readonly alsoKnown?: ReadonlySet<string>;
}

async function setupTest(options: SetupOptions = {}) {
  const noteSchema = z.object({ text: z.string() });
  const receiptSchema = z.object({ paidWith: z.number() });
  const inside = { changesData: true, undoable: false, destinations: [], widensAccess: false };
  const browser = createStandInBrowser();

  browser.goTo('t1', { origin: 'https://shop.test', text: 'Paid with {E4}' });

  const sent: string[] = [];
  const renewed: string[] = [];
  const told: string[] = [];

  const provider = {
    told,
    answer: () => Promise.resolve(new Response('')),
    renewed,
    renewal: () => Response.json({ access_token: 'access-parsnip-1', expires_in: 3600 }),
  };

  const network = buildPlainNetwork({
    send: (url, init) => {
      const text = typeof init.body === 'string' ? init.body : '';

      const form = new URLSearchParams(text);

      if (url === 'https://accounts.test/revoke') {
        told.push(form.get('token') ?? '');

        return provider.answer();
      }

      if (url === 'https://accounts.test/token') {
        renewed.push(form.get('refresh_token') ?? '');

        return Promise.resolve(provider.renewal());
      }

      const auth = new Headers(init.headers).get('authorization') ?? '';

      sent.push(auth);

      return Promise.resolve(new Response(`You sent ${auth}`));
    },
  });

  // A restart keeps the host's options, so the host reaches the service built last.
  const latest: { service: SecretsService | null } = { service: null };

  const getLatest = (): SecretsService => {
    invariant(latest.service !== null, 'a secrets service was built');

    return latest.service;
  };

  const create = () => {
    const service = secrets.create({ alsoKnown: options.alsoKnown ?? new Set() });
    const purse = buildPurse(browser.takeSecrets(service.unsealing));

    latest.service = service;

    const kit = defineFeature<object>()({
      name: 'post',
      subjects: {},
      migrations: [],
      uses: {
        signIn: secrets.use({
          type: 'sign-in',
          sites: {
            origins: ['https://mail.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
          signIn: {
            tokenURL: 'https://accounts.test/token',
            revokeURL: 'https://accounts.test/revoke',
            origins: ['https://accounts.test'],
            clientID: 'nixie-garden',
            clientSecret: {
              read: () => Promise.resolve({ kind: 'present', value: 'client-secret-marrow' }),
            },
          },
        }),
        account: secrets.use({
          type: 'account',
          sites: {
            origins: ['https://mail.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
        }),
        pin: secrets.use({
          type: 'pin',
          sites: {
            origins: ['https://shop.test'],
            methods: [],
            placement: { kind: 'typed', parts: { pin: { hide: 'as-lone-digits' } } },
          },
        }),
      },
    });

    return {
      purse,
      pin: kit.uses.pin,
      account: kit.uses.account,
      signIn: kit.uses.signIn,
      service,
      web: openWorkWeb(withSecrets(network, service.unsealing), ['https://mail.test']),
      features: [
        purse.feature,
        kit.feature({
          operations: {
            'post.note': kit.operation({
              description: 'Keeps a note.',
              input: noteSchema,
              output: noteSchema,
              impact: () => inside,
              describe: () => ({ sentence: 'Keep a note', fields: [] }),
              apply: (_tx, input) => Promise.resolve(done(input)),
            }),
            'post.receipt': kit.operation({
              description: 'Reads the receipt a shop answered with.',
              input: z.object({}),
              output: receiptSchema,
              impact: () => inside,
              describe: () => ({ sentence: 'Read the receipt', fields: [] }),
              prepare: () => Promise.resolve({ paidWith: 4_000_001_234_567_899 }),
              apply: (_tx, _input, receipt) => Promise.resolve(done(receipt)),
            }),
          },
        }),
      ],
    };
  };

  const first = create();

  const host = await startTestHost({
    features: first.features,
    services: [first.service],
    scrubText: (text) => getLatest().scrubText(text),
    scrubPayload: (event) => getLatest().scrubPayload(event),
    network: withSecrets(network, {
      fetch: (...given) => getLatest().unsealing.fetch(...given),
      connect: (...given) => getLatest().unsealing.connect(...given),
    }),
    workers: options.workers ?? 'manual',
  });

  // Sealing draws random bytes, so two stores that hold the same differ in them. The log holds what
  // they open to.
  const readKept = async () => {
    const log = await host.readOpenedLog();
    const tables = await readStoreRows(host.store);

    const store = JSON.stringify(tables, (_key, cell: unknown) =>
      cell instanceof Uint8Array ? 'sealed' : cell,
    );

    return { log: JSON.stringify(log), store };
  };

  return { ...first, host, create, browser, sent, provider, readKept };
}

test('it sends a secret the feature never sees, and scrubs it from the answer', async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.account.put({ wired }, { value: 'token-turnip-1', label: 'post' }),
  );

  const ref = added.ref;

  const reply = await ctx.web.fetch('https://mail.test/inbox', {
    secret: ctx.account.seal(ref),
  });

  const text = await reply.text();

  expect({ text, sent: ctx.sent }).toStrictEqual({
    text: 'You sent Bearer [secret removed]',
    sent: ['Bearer token-turnip-1'],
  });
});

test("it refuses a feature another one's secret, and lists only its own", async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.account.put({ wired }, { value: 'token-turnip-1', label: 'post' }),
  );

  const ref = added.ref;

  const paid = await ctx.host
    .capability()
    .actByName('purse.pay', { card: ref, tab: 't1', total: 4 }, {});

  const listed = await ctx.host.host.readPorts((wired) => ctx.purse.cards.list({ wired }));

  expect(() => ctx.purse.cards.seal(ref)).toThrow(new SecretRefusedError('there is no such card'));

  expect({ listed, paid: paid.kind, typed: ctx.browser.typed }).toStrictEqual({
    listed: { kept: [], removed: [] },
    paid: 'refused',
    typed: [],
  });
});

test('it keeps a card from an action whose record never holds it, then forgets the card', async () => {
  const ctx = await setupTest();

  const you = ctx.host.capability();

  const added = await you.actByName(
    'purse.add',
    { value: '4000001234567899', label: 'the card' },
    {},
  );

  invariant(added.kind === 'done', `the card ended ${JSON.stringify(added)}`);

  const forgot = await you.actByName('purse.forget', added.value, {});
  const again = await you.actByName('purse.forget', added.value, {});
  const listed = await ctx.host.host.readPorts((wired) => ctx.purse.cards.list({ wired }));

  expect({ forgot: forgot.kind, again: again.kind, listed }).toStrictEqual({
    forgot: 'done',
    again: 'refused',
    listed: {
      kept: [],
      removed: [{ ref: expect.stringContaining('purse/card/'), outcome: 'pending' }],
    },
  });
});

test('it leaves a forgotten card name only in earlier activity', async () => {
  const ctx = await setupTest();

  const you = ctx.host.capability();

  const added = await you.actByName(
    'purse.add',
    { value: '4000001234567899', label: 'plum orchard card' },
    {},
  );

  invariant(added.kind === 'done', `the card ended ${JSON.stringify(added)}`);

  await you.actByName('purse.list', {}, {});

  const traces = await forgetAndReadTraces(ctx.host, {
    words: 'plum orchard card',
    forget: () => you.actByName('purse.forget', added.value, {}),
  });

  expect(traces).toStrictEqual({
    before: [
      'log: kernel.action-started',
      'log: secrets.secret-stored',
      'log: kernel.action-settled',
    ],
    after: ['log: kernel.action-started', 'log: kernel.action-settled'],
  });
});

test('it erases a dropped value in the same commit, and keeps the result of the action that brought it in', async () => {
  const ctx = await setupTest();

  const you = ctx.host.capability();

  const added = await you.actByName(
    'purse.add',
    { value: '4000001234567899', label: 'the card' },
    {},
  );

  invariant(added.kind === 'done', `the card ended ${JSON.stringify(added)}`);

  const card = z.object({ card: z.string() }).parse(added.value).card;

  const before = await ctx.readKept();

  const isDropped = await ctx.host.host.writePorts((wired) =>
    ctx.purse.cards.remove({ wired }, card, { old: 'dropped' }),
  );

  const after = await ctx.readKept();

  await ctx.host.runWorker('secrets.remove-secrets');

  const listed = await ctx.host.host.readPorts((wired) => ctx.purse.cards.list({ wired }));
  const result = await you.actByName('kernel.result', { actionID: added.actionID }, {});

  expect({
    isDropped,
    wasInLog: before.log.includes('4000001234567899'),
    isInLog: after.log.includes('4000001234567899'),
    isInStore: after.store.includes('4000001234567899'),
    isInResult: JSON.stringify(result).includes('4000001234567899'),
    listed,
    result,
  }).toMatchObject({
    isDropped: true,
    wasInLog: true,
    isInLog: false,
    isInStore: false,
    isInResult: false,
    listed: { kept: [], removed: [{ ref: card, outcome: 'not-attempted' }] },
    result: { kind: 'done', value: { result: { kind: 'done', value: { card } } } },
  });
});

test.each([
  {
    title: 'drops the replaced sites of a sign-in with no client secret',
    client: {},
    why: 'dropped',
  },
  {
    title: 'forgets the replaced sites of a sign-in that hold a client secret',
    client: { clientSecret: 'client-secret-quince' },
    why: 'forget',
  },
])('it $title', async (row) => {
  const ctx = await setupTest();

  const signIn = {
    tokenURL: 'https://accounts.test/token',
    revokeURL: 'https://accounts.test/revoke',
    origins: ['https://accounts.test'],
    clientID: 'nixie-orchard',
    ...row.client,
  };

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail', signIn }),
  );

  const sites = {
    origins: ['https://mail.test'],
    methods: [],
    placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
  } satisfies Binding;

  await ctx.host.host.writePorts((wired) => ctx.signIn.put({ wired }, { ref: added.ref, sites }));

  const kept = await ctx.host.readKindPayloads('secrets.sites-changed');

  expect(kept).toStrictEqual([
    { kind: 'erased', erasedAtMs: expect.any(Number), why: row.why },
    { kind: 'present', payload: { sites, signIn } },
  ]);
});

test('it erases damaged sites when new ones replace them, because they may hold a client secret', async () => {
  const ctx = await setupTest();

  const signIn = {
    tokenURL: 'https://accounts.test/token',
    revokeURL: 'https://accounts.test/revoke',
    origins: ['https://accounts.test'],
    clientID: 'nixie-orchard',
  };

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail', signIn }),
  );

  const opened = await ctx.host.readOpenedLog();

  const stored = opened.find((event) => event.envelope.kind === 'secrets.sites-changed');

  invariant(stored !== undefined, 'the sites are kept');

  await seedDamagedPayload(ctx.host.store, stored.envelope.eventID);

  const noted = await ctx.host.capability().actByName('post.note', { text: 'Sign in again.' }, {});

  invariant(noted.kind === 'done', `the note ended ${noted.kind}`);

  // Only an action that widens access may change a sign-in.
  const action = { id: noted.actionID, widensAccess: true };

  await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired, action }, { ref: added.ref, signIn }),
  );

  const kept = await ctx.host.readKindPayloads('secrets.sites-changed');

  expect(kept).toStrictEqual([
    { kind: 'erased', erasedAtMs: expect.any(Number), why: 'forget' },
    { kind: 'present', payload: { signIn } },
  ]);
});

test('it never drops a sign-in, which its provider must hear the end of', async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const tried = ctx.host.host.writePorts((wired) =>
    ctx.signIn.remove({ wired }, added.ref, { old: 'dropped' }),
  );

  await expect(tried).rejects.toThrow('a sign-in ends at its provider first');
});

// Both hosts draw the same IDs and keys, so a digest of the card would be the one thing that differs.
test('it keeps no digest of a card in the log or the store, before and after a forget', async () => {
  const ctx = await setupTest();
  const other = await setupTest();

  const keepAndForget = async (card: string, on: typeof ctx) => {
    const you = on.host.capability();

    const added = await you.actByName('purse.add', { value: card, label: 'the card' }, {});

    invariant(added.kind === 'done', `the card ended ${JSON.stringify(added)}`);

    const kept = await on.readKept();

    await you.actByName('purse.forget', added.value, {});
    await on.host.runWorker('secrets.remove-secrets');

    const forgotten = await on.readKept();

    return { kept: { ...kept, log: kept.log.replaceAll(card, '[card]') }, forgotten };
  };

  const traces = await keepAndForget('4000001234567899', ctx);
  const otherTraces = await keepAndForget('5200008765432109', other);

  invariant(traces.kept.log.includes('[card]'), 'the log held the card before the forget');
  invariant(traces.kept.store.includes('"input_digest":"'), 'the store holds the input digests');

  expect(otherTraces).toStrictEqual(traces);
});

test('it scrubs every kept value and client secret as soon as a restart is ready', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts(async (wired) => {
    await ctx.account.put({ wired }, { value: 'token-turnip-1', label: 'post' });

    await ctx.signIn.put(
      { wired },
      {
        value: 'refresh-parsnip-1',
        label: 'mail',
        signIn: {
          tokenURL: 'https://accounts.test/token',
          revokeURL: 'https://accounts.test/revoke',
          origins: ['https://accounts.test'],
          clientID: 'nixie-orchard',
          clientSecret: 'client-secret-quince',
        },
      },
    );

    return ctx.purse.cards.put({ wired }, { value: '4000001234567899', label: 'the card' });
  });

  const next = ctx.create();

  await ctx.host.restart(next.features, [next.service]);

  const scrubbed = next.service.scrubText(
    'token-turnip-1 and 4000 0012 3456 7899 and refresh-parsnip-1 and client-secret-quince',
  );

  expect(scrubbed).toBe(
    '[secret removed] and [secret removed] and [secret removed] and [secret removed]',
  );
});

test('it cuts the secret out of a text with a marker that names the entry', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.account.put(
      { wired },
      { value: 'Zk3-plain-password-77', label: 'library card', shortID: 'acc_7k2d' },
    ),
  );

  const scrubbed = ctx.service.scrubText(
    'typed Zk3-plain-password-77 twice Zk3%2dplain-password-77',
  );

  expect(scrubbed).toBe('typed [account removed: acc_7k2d] twice [account removed: acc_7k2d]');
});

test('it still names the entry in its mark for a new value, a reply and a restart', async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.account.put({ wired }, { value: 'token-turnip-1', label: 'post', shortID: 'acc_7k2d' }),
  );

  const ref = added.ref;

  await ctx.host.host.writePorts((wired) =>
    ctx.account.put({ wired }, { ref, value: 'token-turnip-2' }),
  );

  await ctx.host.host.writePorts((wired) =>
    ctx.pin.put({ wired }, { value: '{"pin":"9306"}', label: 'pin', shortID: 'gat_4m9x' }),
  );

  const reply = await ctx.web.fetch('https://mail.test/inbox', { secret: ctx.account.seal(ref) });
  const text = await reply.text();

  const next = ctx.create();

  await ctx.host.restart(next.features, [next.service]);

  expect([text, next.service.scrubText('token-turnip-2 and PIN 9306.')]).toStrictEqual([
    'You sent Bearer [account removed: acc_7k2d]',
    '[account removed: acc_7k2d] and PIN [pin removed: gat_4m9x].',
  ]);
});

test("it names the entry in the mark of a sign-in's token", async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail', shortID: 'acc_7k2d' }),
  );

  const ref = added.ref;

  const reply = await ctx.web.fetch('https://mail.test/inbox', { secret: ctx.signIn.seal(ref) });
  const text = await reply.text();

  expect(text).toBe('You sent Bearer [sign-in removed: acc_7k2d]');
});

test.each([
  { name: 'a kept value', text: 'q=token-turnip-1', shapes: false, found: { rule: 'kept' } },
  {
    name: 'a kept value that is percent-encoded',
    text: 'q=token%2Dturnip%2D1',
    shapes: true,
    found: { rule: 'kept' },
  },
  {
    name: 'the shape of a public key',
    text: `https://api.test/items?id=ghp_${buildKey('alphanumeric', 36)}`,
    shapes: true,
    found: { rule: 'github-pat' },
  },
  {
    name: 'the shape of a public key when only kept values count',
    text: `https://api.test/items?id=ghp_${buildKey('alphanumeric', 36)}`,
    shapes: false,
    found: null,
  },
  { name: 'plain words', text: 'rows of beans', shapes: true, found: null },
])('it scans a text with $name', async (row) => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.account.put({ wired }, { value: 'token-turnip-1', label: 'post' }),
  );

  expect(ctx.service.scanText(row.text, { shapes: row.shapes })).toStrictEqual(row.found);
});

test('it scrubs a saved part from a result with no page fill open', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.purse.cards.put(
      { wired },
      {
        value: '{"pin":"581"}',
        label: 'pin',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', parts: { pin: { hide: 'as-lone-digits' } } },
        },
      },
    ),
  );

  const next = ctx.create();

  const restarted = await ctx.host.restart(next.features, [next.service]);

  const noted = await restarted
    .capability()
    .actByName('post.note', { text: 'The PIN is 581, order 45812.' }, {});

  invariant(noted.kind === 'done', `the note ended ${noted.kind}`);

  const payloads = await restarted.readActionPayloads(noted.actionID);

  expect(payloads.settled).toStrictEqual({
    kind: 'present',
    payload: {
      result: {
        kind: 'done',
        actionID: noted.actionID,
        sources: [],
        value: { text: 'The PIN is [secret removed], order 45812.' },
      },
    },
  });
});

test("it scrubs a saved part that goes to its feature's sites from a result after a restart", async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.pin.put({ wired }, { value: '{"pin":"9306"}', label: 'pin' }),
  );

  const next = ctx.create();

  const restarted = await ctx.host.restart(next.features, [next.service]);

  const noted = await restarted
    .capability()
    .actByName('post.note', { text: 'The PIN is 9306, order 193067.' }, {});

  invariant(noted.kind === 'done', `the note ended ${noted.kind}`);

  const payloads = await restarted.readActionPayloads(noted.actionID);

  expect(payloads.settled).toStrictEqual({
    kind: 'present',
    payload: {
      result: {
        kind: 'done',
        actionID: noted.actionID,
        sources: [],
        value: { text: 'The PIN is [secret removed], order 193067.' },
      },
    },
  });
});

test('it scrubs a whole value and each of its parts from a result as soon as it is put', async () => {
  const ctx = await setupTest();

  const value = '{"serial":"shed-pass-71","pin":"4821","until":"12/29"}';

  await ctx.host.host.writePorts((wired) =>
    ctx.purse.cards.put(
      { wired },
      {
        value,
        label: 'shed pass',
        sites: {
          approvedByAction: true,
          placement: {
            kind: 'typed',
            parts: {
              serial: { hide: 'as-text' },
              pin: { hide: 'as-lone-digits' },
              until: { hide: 'never' },
            },
          },
        },
      },
    ),
  );

  const text = `Serial shed-pass-71, PIN 4821, until 12/29, order 548219, all of it ${value}.`;
  const scrubbed = ctx.service.scrubText(text);

  expect(scrubbed).toBe(
    'Serial [secret removed], PIN [secret removed], until 12/29, order 548219, all of it [secret removed].',
  );
});

test('it scrubs a part of lone digits from a result as soon as it is put', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.purse.cards.put(
      { wired },
      {
        value: '{"pin":"581"}',
        label: 'pin',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', parts: { pin: { hide: 'as-lone-digits' } } },
        },
      },
    ),
  );

  const noted = await ctx.host
    .capability()
    .actByName('post.note', { text: 'The PIN is 581, order 45812.' }, {});

  invariant(noted.kind === 'done', `the note ended ${noted.kind}`);

  const payloads = await ctx.host.readActionPayloads(noted.actionID);

  expect(payloads.settled).toStrictEqual({
    kind: 'present',
    payload: {
      result: {
        kind: 'done',
        actionID: noted.actionID,
        sources: [],
        value: { text: 'The PIN is [secret removed], order 45812.' },
      },
    },
  });
});

test('it leaves the IDs in a result whole when they hold the digits of a kept part', async () => {
  const ctx = await setupTest();

  const text = 'Opened nte_581k, 7c1e581a-90bd-4f16-8a2c-d35be0f6a1bc.';

  await ctx.host.host.writePorts((wired) =>
    ctx.purse.cards.put(
      { wired },
      {
        value: '{"pin":"581"}',
        label: 'pin',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', parts: { pin: { hide: 'as-lone-digits' } } },
        },
      },
    ),
  );

  const noted = await ctx.host.capability().actByName('post.note', { text }, {});

  expect(noted).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: { text },
    changed: expect.any(String),
  });
});

test("it scrubs a part's new value from a result as soon as it replaces the old", async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.purse.cards.put(
      { wired },
      {
        value: '{"pin":"581"}',
        label: 'pin',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', parts: { pin: { hide: 'as-lone-digits' } } },
        },
      },
    ),
  );

  const ref = added.ref;

  await ctx.host.host.writePorts((wired) =>
    ctx.purse.cards.put({ wired }, { ref, value: '{"pin":"274"}' }),
  );

  const noted = await ctx.host
    .capability()
    .actByName('post.note', { text: 'The PIN is 274, order 52741.' }, {});

  invariant(noted.kind === 'done', `the note ended ${noted.kind}`);

  const payloads = await ctx.host.readActionPayloads(noted.actionID);

  expect(payloads.settled).toStrictEqual({
    kind: 'present',
    payload: {
      result: {
        kind: 'done',
        actionID: noted.actionID,
        sources: [],
        value: { text: 'The PIN is [secret removed], order 52741.' },
      },
    },
  });
});

test('it scrubs a part from a result as soon as a put of new sites gives the kept value parts', async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.account.put({ wired }, { value: '{"pin":"693"}', label: 'pin' }),
  );

  const ref = added.ref;

  const asked = await ctx.host.capability().actByName('post.note', { text: 'leeks' }, {});

  invariant(asked.kind === 'done', `the note ended ${asked.kind}`);

  await ctx.host.host.writePorts((wired) =>
    ctx.account.put(
      { wired, action: { id: asked.actionID, widensAccess: true } },
      {
        ref,
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', parts: { pin: { hide: 'as-lone-digits' } } },
        },
      },
    ),
  );

  const noted = await ctx.host
    .capability()
    .actByName('post.note', { text: 'The PIN is 693, order 46931.' }, {});

  invariant(noted.kind === 'done', `the note ended ${noted.kind}`);

  const payloads = await ctx.host.readActionPayloads(noted.actionID);

  expect(payloads.settled).toStrictEqual({
    kind: 'present',
    payload: {
      result: {
        kind: 'done',
        actionID: noted.actionID,
        sources: [],
        value: { text: 'The PIN is [secret removed], order 46931.' },
      },
    },
  });
});

test('it scrubs a value of digits from a result that holds it as a JSON number', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.purse.cards.put({ wired }, { value: '4000001234567899', label: 'serial' }),
  );

  const read = await ctx.host.capability().actByName('post.receipt', {}, {});

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  const payloads = await ctx.host.readActionPayloads(read.actionID);

  expect({ value: read.value, settled: payloads.settled }).toStrictEqual({
    value: { paidWith: '[secret removed]' },
    settled: {
      kind: 'present',
      payload: {
        result: {
          kind: 'done',
          actionID: read.actionID,
          sources: [],
          value: { paidWith: '[secret removed]' },
        },
      },
    },
  });
});

test("it keeps a value whole that is one of the host's own secrets too, so it still goes out after a restart", async () => {
  const ctx = await setupTest({ alsoKnown: new Set(['token-turnip-1']) });

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.account.put({ wired }, { value: 'token-turnip-1', label: 'post' }),
  );

  const ref = added.ref;
  const next = ctx.create();

  await ctx.host.restart(next.features, [next.service]);
  await next.web.fetch('https://mail.test/inbox', { secret: next.account.seal(ref) });

  expect(ctx.sent).toStrictEqual(['Bearer token-turnip-1']);
});

test("it cuts the host's own secret from a payload's words and names, and leaves a kept value there", async () => {
  const ctx = await setupTest({ alsoKnown: new Set(['shed-token-thyme']) });

  await ctx.host.host.writePorts((wired) =>
    ctx.account.put({ wired }, { value: 'token-turnip-1', label: 'post' }),
  );

  const payload = ctx.service.scrubPayload({
    kind: 'post.kept',
    clear: {},
    payload: { 'shed-token-thyme': 'at shed-token-thyme', note: 'token-turnip-1', count: 3 },
  });

  expect(payload).toStrictEqual({
    '[secret removed]': 'at [secret removed]',
    note: 'token-turnip-1',
    count: 3,
  });
});

test('it lists a short value as too short to scrub, and a longer one as long enough', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts(async (wired) => {
    await ctx.purse.cards.put({ wired }, { value: '4000001234567899', label: 'long' });

    return ctx.purse.cards.put({ wired }, { value: '12/29', label: 'short' });
  });

  const listed = await ctx.host.host.readPorts((wired) => ctx.purse.cards.list({ wired }));

  expect(listed).toStrictEqual({
    kept: [
      {
        ref: expect.stringContaining('purse/card/'),
        label: 'long',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed' },
        },
        isEnded: false,
        isTooShortToScrub: false,
        keyID: null,
        fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
        trouble: null,
      },
      {
        ref: expect.stringContaining('purse/card/'),
        label: 'short',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed' },
        },
        isEnded: false,
        isTooShortToScrub: true,
        keyID: null,
        fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
        trouble: null,
      },
    ],
    removed: [],
  });
});

test('it lists a value with a short part as long enough to scrub', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.purse.cards.put(
      { wired },
      {
        value: '{"pin":"581"}',
        label: 'pin',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', parts: { pin: { hide: 'as-lone-digits' } } },
        },
      },
    ),
  );

  const listed = await ctx.host.host.readPorts((wired) => ctx.purse.cards.list({ wired }));

  expect(listed).toStrictEqual({
    kept: [
      {
        ref: expect.stringContaining('purse/card/'),
        label: 'pin',
        sites: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', parts: { pin: { hide: 'as-lone-digits' } } },
        },
        isEnded: false,
        isTooShortToScrub: false,
        keyID: null,
        fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
        trouble: null,
      },
    ],
    removed: [],
  });
});

test('it refuses two uses of one type in one feature before anything starts', async () => {
  const service = secrets.create({ alsoKnown: new Set() });

  const kit = defineFeature<object>()({
    name: 'twice',
    subjects: {},
    migrations: [],
    uses: {
      first: secrets.use({ type: 'token' }),
      second: secrets.use({ type: 'token' }),
    },
  });

  const starting = startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [service],
  });

  await expect(starting).rejects.toThrow('two uses are named twice/token; give each its own type');
});

test('it tells a provider of a removal once, and erases a sign-in that it never answers for', async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const ref = added.ref;

  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  const reached = Promise.withResolvers<void>();

  ctx.provider.answer = () => {
    reached.resolve();

    return new Promise(() => {});
  };

  const removing = ctx.host.runWorker('secrets.remove-secrets');

  await reached.promise;

  ctx.host.clock.advance(30_000);

  await removing;

  await ctx.host.runWorker('secrets.remove-secrets');

  const list = await ctx.host.host.readPorts((wired) => ctx.signIn.list({ wired }));
  const again = await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  expect({ list, told: ctx.provider.told, again }).toStrictEqual({
    list: { kept: [], removed: [{ ref, outcome: 'unknown' }] },
    told: ['refresh-parsnip-1'],
    again: false,
  });
});

test('it sends no request with the live token of a sign-in once you forget its stored secret', async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const ref = added.ref;

  await ctx.web.fetch('https://mail.test/inbox', { secret: ctx.signIn.seal(ref) });

  const events = await ctx.host.readOpenedLog();

  const kept = events.find((event) => event.envelope.kind === 'secrets.secret-stored');

  invariant(kept !== undefined, 'the log holds the sign-in');

  await ctx.host.capability().act('kernel.forget', { subject: kept.envelope.subject });

  const later = ctx.web.fetch('https://mail.test/inbox', { secret: ctx.signIn.seal(ref) });

  await expect(later).rejects.toThrow('no secret to send');

  expect({
    sent: ctx.sent,
    renewed: ctx.provider.renewed,
    told: ctx.provider.told,
  }).toStrictEqual({
    sent: ['Bearer access-parsnip-1'],
    renewed: ['refresh-parsnip-1'],
    told: [],
  });
});

test.each([
  { status: 400, outcome: 'refused' },
  { status: 503, outcome: 'unknown' },
])('it records a removal as $outcome when the revoke endpoint answers $status', async (row) => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const ref = added.ref;

  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  ctx.provider.answer = () =>
    Promise.resolve(Response.json({ error: 'invalid_token' }, { status: row.status }));

  await ctx.host.runWorker('secrets.remove-secrets');

  const list = await ctx.host.host.readPorts((wired) => ctx.signIn.list({ wired }));

  expect(list).toMatchObject({ kept: [], removed: [{ ref, outcome: row.outcome }] });
});

test('it tells a provider of a removal as the removal commits, before the next round is due', async () => {
  const ctx = await setupTest({ workers: 'running' });

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const ref = added.ref;

  await waitForQuiet();

  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  await waitForQuiet();

  const list = await ctx.host.host.readPorts((wired) => ctx.signIn.list({ wired }));

  expect({ list, told: ctx.provider.told }).toStrictEqual({
    list: { kept: [], removed: [{ ref, outcome: 'confirmed' }] },
    told: ['refresh-parsnip-1'],
  });
});

test.each([
  { title: 'stopped', end: 'restart' },
  { title: 'crashed', end: 'crash' },
] as const)(
  'it goes on removing a sign-in after nixie $title while the provider was told',
  async (row) => {
    const ctx = await setupTest();

    const added = await ctx.host.host.writePorts((wired) =>
      ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
    );

    const ref = added.ref;

    await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

    const reached = Promise.withResolvers<void>();

    ctx.provider.answer = () => {
      reached.resolve();

      return new Promise(() => {});
    };

    void ctx.host.runWorker('secrets.remove-secrets');

    await reached.promise;

    const next = ctx.create();

    const restarted = await ctx.host[row.end](next.features, [next.service]);

    ctx.provider.answer = () => Promise.resolve(new Response(''));

    await restarted.runWorker('secrets.remove-secrets');

    const list = await restarted.host.readPorts((wired) => next.signIn.list({ wired }));
    const removals = await restarted.readKindPayloads('secrets.removed');

    expect({ list, removals: removals.length, told: ctx.provider.told }).toStrictEqual({
      list: { kept: [], removed: [{ ref, outcome: 'confirmed' }] },
      removals: 1,
      told: ['refresh-parsnip-1', 'refresh-parsnip-1'],
    });
  },
);

test('it writes no end of a removal when nixie stops while the provider is told', async () => {
  const ctx = await setupTest({ workers: 'running' });

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const ref = added.ref;

  await waitForQuiet();

  const reached = Promise.withResolvers<void>();

  ctx.provider.answer = () => {
    reached.resolve();

    return new Promise(() => {});
  };

  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  await reached.promise;

  await ctx.host.host.stop({ graceMs: 0 });

  const removals = await ctx.host.readKindPayloads('secrets.removed');

  expect(removals).toStrictEqual([]);
});

test('it tells the provider once when nixie crashed after a remove committed and before it told anyone', async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const ref = added.ref;

  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  const next = ctx.create();

  const restarted = await ctx.host.crash(next.features, [next.service]);

  await restarted.runWorker('secrets.remove-secrets');

  const list = await restarted.host.readPorts((wired) => next.signIn.list({ wired }));

  expect({ list, told: ctx.provider.told }).toStrictEqual({
    list: { kept: [], removed: [{ ref, outcome: 'confirmed' }] },
    told: ['refresh-parsnip-1'],
  });
});

test('it tells the provider again, writes one removal and keeps no value when nixie crashed before it wrote the answer', async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const ref = added.ref;

  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  const next = ctx.create();
  const crashed = Promise.withResolvers<typeof ctx.host>();

  ctx.provider.answer = () =>
    Promise.resolve(
      buildReadResponse('{}', () => {
        crashed.resolve(ctx.host.crash(next.features, [next.service]));
      }),
    );

  void ctx.host.runWorker('secrets.remove-secrets');

  const restarted = await crashed.promise;
  const before = await restarted.host.readPorts((wired) => next.signIn.list({ wired }));

  ctx.provider.answer = () => Promise.resolve(new Response(''));

  await restarted.runWorker('secrets.remove-secrets');

  const after = await restarted.host.readPorts((wired) => next.signIn.list({ wired }));
  const removals = await restarted.readKindPayloads('secrets.removed');
  const values = await restarted.readKindPayloads('secrets.secret-stored');

  expect({
    before,
    after,
    removals: removals.length,
    values: values.map((value) => value.kind),
    told: ctx.provider.told,
  }).toStrictEqual({
    before: { kept: [], removed: [{ ref, outcome: 'pending' }] },
    after: { kept: [], removed: [{ ref, outcome: 'confirmed' }] },
    removals: 1,
    values: ['erased', 'erased'],
    told: ['refresh-parsnip-1', 'refresh-parsnip-1'],
  });
});

test('it leaves a sign-in that nobody uses alone for 7 days after it was put', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const putAtMs = ctx.host.clock.now();

  ctx.host.clock.advance(604_800_000 - 1);

  const nextAtMs = await ctx.host.runWorker('secrets.renew-sign-ins');

  expect({ nextAtMs, renewed: ctx.provider.renewed }).toStrictEqual({
    nextAtMs: putAtMs + 604_800_000,
    renewed: [],
  });
});

test.each(['restart', 'crash'] as const)(
  'it renews a sign-in that nobody uses every 7 days, by the time it kept across a %s',
  async (end) => {
    const ctx = await setupTest();

    await ctx.host.host.writePorts((wired) =>
      ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
    );

    ctx.host.clock.advance(604_800_000);

    await ctx.host.runWorker('secrets.renew-sign-ins');

    const renewedAtMs = ctx.host.clock.now();
    const next = ctx.create();

    const restarted = await ctx.host[end](next.features, [next.service]);

    restarted.clock.advance(604_800_000 - 60_000);

    const early = await restarted.runWorker('secrets.renew-sign-ins');

    const renewedEarly = [...ctx.provider.renewed];

    restarted.clock.advance(60_000);

    await restarted.runWorker('secrets.renew-sign-ins');

    expect({ early, renewedEarly, renewed: ctx.provider.renewed }).toStrictEqual({
      early: renewedAtMs + 604_800_000,
      renewedEarly: ['refresh-parsnip-1'],
      renewed: ['refresh-parsnip-1', 'refresh-parsnip-1'],
    });
  },
);

test('it renews a sign-in 7 days after the provider gave it a new refresh token', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  ctx.provider.renewal = () =>
    Response.json({ access_token: 'access-parsnip-2', refresh_token: 'refresh-parsnip-2' });

  ctx.host.clock.advance(604_800_000);

  await ctx.host.runWorker('secrets.renew-sign-ins');

  const rotatedAtMs = ctx.host.clock.now();

  ctx.host.clock.advance(604_800_000 - 1);

  const nextAtMs = await ctx.host.runWorker('secrets.renew-sign-ins');

  expect({ nextAtMs, renewed: ctx.provider.renewed }).toStrictEqual({
    nextAtMs: rotatedAtMs + 604_800_000,
    renewed: ['refresh-parsnip-1'],
  });
});

test('it renews an idle sign-in and tells a provider of a removal while nixie is paused', async () => {
  const ctx = await setupTest();

  const kept = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const removed = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-2', label: 'old mail' }),
  );

  await ctx.host.capability().actByName('kernel.pause', {});
  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, removed.ref));

  ctx.host.clock.advance(604_800_000);

  await ctx.host.runWorker('secrets.remove-secrets');
  await ctx.host.runWorker('secrets.renew-sign-ins');

  const list = await ctx.host.host.readPorts((wired) => ctx.signIn.list({ wired }));

  expect({
    kept: list.kept.map((each) => each.ref),
    removed: list.removed,
    told: ctx.provider.told,
    renewed: ctx.provider.renewed,
  }).toStrictEqual({
    kept: [kept.ref],
    removed: [{ ref: removed.ref, outcome: 'confirmed' }],
    told: ['refresh-parsnip-2'],
    renewed: ['refresh-parsnip-1'],
  });
});

test('it keeps a removal for the resume while nixie runs on a restored copy', async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  await ctx.host.writeRestored({ copyID: 'copy-1', takenAtMs: 0 });
  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, added.ref));
  await ctx.host.runWorker('secrets.remove-secrets');

  const list = await ctx.host.host.readPorts((wired) => ctx.signIn.list({ wired }));

  expect({ removed: list.removed, told: ctx.provider.told }).toStrictEqual({
    removed: [{ ref: added.ref, outcome: 'pending' }],
    told: [],
  });
});

test('it never renews a sign-in that was removed', async () => {
  const ctx = await setupTest();

  const added = await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  const ref = added.ref;

  await ctx.host.host.writePorts((wired) => ctx.signIn.remove({ wired }, ref));

  ctx.host.clock.advance(604_800_000);

  const nextAtMs = await ctx.host.runWorker('secrets.renew-sign-ins');

  expect({ nextAtMs, renewed: ctx.provider.renewed }).toStrictEqual({
    nextAtMs: null,
    renewed: [],
  });
});

test.each([429, 503])(
  'it keeps a sign-in whose provider answers %i to a renewal, and tries again 30 seconds later',
  async (status) => {
    const ctx = await setupTest();

    await ctx.host.host.writePorts((wired) =>
      ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
    );

    ctx.provider.renewal = () => Response.json({ error: 'invalid_grant' }, { status });

    ctx.host.clock.advance(604_800_000);

    const nextAtMs = await ctx.host.runWorker('secrets.renew-sign-ins');
    const list = await ctx.host.host.readPorts((wired) => ctx.signIn.list({ wired }));

    expect({
      retryInMs: (nextAtMs ?? 0) - ctx.host.clock.now(),
      isEnded: list.kept.map((kept) => kept.isEnded),
      renewed: ctx.provider.renewed,
    }).toStrictEqual({ retryInMs: 30_000, isEnded: [false], renewed: ['refresh-parsnip-1'] });
  },
);

test('it stops renewing a sign-in that the provider ended', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.signIn.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail' }),
  );

  ctx.provider.renewal = () => Response.json({ error: 'invalid_grant' }, { status: 400 });

  ctx.host.clock.advance(604_800_000);

  await ctx.host.runWorker('secrets.renew-sign-ins');

  const nextAtMs = await ctx.host.runWorker('secrets.renew-sign-ins');
  const list = await ctx.host.host.readPorts((wired) => ctx.signIn.list({ wired }));

  expect({
    nextAtMs,
    isEnded: list.kept.map((kept) => kept.isEnded),
    renewed: ctx.provider.renewed,
  }).toStrictEqual({ nextAtMs: null, isEnded: [true], renewed: ['refresh-parsnip-1'] });
});

test('it tells a provider of no other removal once nixie begins to stop, and tells it after the next start', async () => {
  const ctx = await setupTest({ workers: 'running' });

  await waitForQuiet();

  const reached = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<Response>();

  ctx.provider.answer = () => {
    reached.resolve();

    return answer.promise;
  };

  await ctx.host.host.writePorts(async (wired) => {
    for (const value of ['refresh-parsnip-1', 'refresh-parsnip-2']) {
      const added = await ctx.signIn.put({ wired }, { value, label: 'mail' });

      const ref = added.ref;

      await ctx.signIn.remove({ wired }, ref);
    }
  });

  await reached.promise;

  const stopping = ctx.host.host.stop({ graceMs: 30_000 });

  answer.resolve(new Response(''));

  await stopping;

  const toldAtStop = [...ctx.provider.told];
  const next = ctx.create();

  await ctx.host.restart(next.features, [next.service]);

  await waitForQuiet();

  expect({ atStop: toldAtStop, afterStart: ctx.provider.told }).toStrictEqual({
    atStop: ['refresh-parsnip-1'],
    afterStart: ['refresh-parsnip-1', 'refresh-parsnip-2'],
  });
});
