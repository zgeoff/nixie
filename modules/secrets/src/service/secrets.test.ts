import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/test-utils';
import type { ImportRecord } from '@heynixie/events/test-utils';
import { createInstallation, createKernelPorts, defineFeature } from '@heynixie/kernel';
import type { ImportInto } from '@heynixie/kernel/test-utils';
import {
  buildTestPlan,
  capabilityAllExcept,
  createTestIDs,
  manualClock,
  startInstalledHost,
} from '@heynixie/kernel/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { withSecrets } from '../sealed/with-secrets.ts';
import { secrets } from '../service/secrets.ts';
import { buildPlainNetwork } from '../test-utils/build-plain-network.ts';
import { openWorkWeb } from '../test-utils/open-work-web.ts';

async function setupTest() {
  const store = await createTestStore([]);

  const ids = createTestIDs();

  const opening = {
    keyRing: openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32))),
    clock: manualClock(5000),
    ids,
    roles: { owner: 'Owner' },
  };

  const sent: { readonly url: string; readonly auth: string }[] = [];

  const network = buildPlainNetwork({
    send: (url, init) => {
      sent.push({ url, auth: new Headers(init.headers).get('authorization') ?? '' });

      const reply =
        url === 'https://accounts.test/token'
          ? Response.json({ access_token: 'access-parsnip-1', expires_in: 3600 })
          : new Response('');

      return Promise.resolve(reply);
    },
  });

  const alsoKnown = new Set<string>();

  const ports = createKernelPorts();

  const create = () => {
    const service = secrets.create({ alsoKnown });

    const kit = defineFeature<object>()({
      name: 'mail',
      subjects: {},
      migrations: [],
      uses: { account: secrets.use({ type: 'account', isRevealable: true }) },
    });

    return { service, account: kit.uses.account, feature: kit.feature({ operations: {} }) };
  };

  return {
    sent,
    ids,
    install: async (records: readonly ImportRecord[]) => {
      const first = create();

      const bring = (into: ImportInto<'owner'>) =>
        into.write(async (tx, log) => {
          const result = await importEvents(tx, log, records);

          invariant(result.kind === 'imported', () => JSON.stringify(result));
        });

      const created = await createInstallation(
        { ...store, close: () => Promise.resolve() },
        {
          ...opening,
          build: () => ({
            plan: buildTestPlan({ features: [first.feature], services: [first.service] }),
            imports: [bring],
          }),
        },
      );

      invariant(created.kind === 'created', created.kind);
    },
    open: async () => {
      const built = create();

      const plan = {
        features: [built.feature],
        services: [built.service],
        scrubText: built.service.scrubText,
        network: withSecrets(network, built.service.unsealing),
        ports,
      };

      const started = await startInstalledHost(store, { ...opening, ...plan });

      invariant(started.kind === 'started', started.kind);

      onTestFinished(async () => {
        await started.host.stop({ graceMs: 0 });
      });

      const owner = started.host.actors.get('owner');

      invariant(owner !== undefined, 'the installation has an owner');

      return {
        account: built.account,
        service: built.service,
        host: started.host,
        you: capabilityAllExcept(started.host, plan, owner, []),
        web: openWorkWeb(withSecrets(network, built.service.unsealing), [
          'https://mail.test',
          'https://evil.test',
          'https://accounts.test',
        ]),
      };
    },
  };
}

test('it sends an imported password to its site and nowhere else', async () => {
  const ctx = await setupTest();

  const ref = `mail/account/${ctx.ids.uuid()}`;

  await ctx.install([
    {
      eventID: ctx.ids.uuid(),
      atMs: 1000,
      actorID: 'earlier-owner',
      kind: 'secrets.secret-stored',
      subject: { type: 'secrets.secret', id: ctx.ids.uuid() },
      clear: { secret: { ref, version: 1, change: 'created' } },
      content: {
        kind: 'present',
        payload: { value: 'water-the-beans', label: 'Home mail', shortID: 'acc_7k2d' },
      },
    },
    {
      eventID: ctx.ids.uuid(),
      atMs: 1000,
      actorID: 'earlier-owner',
      kind: 'secrets.sites-changed',
      subject: { type: 'secrets.secret', id: ctx.ids.uuid() },
      clear: { ref },
      content: {
        kind: 'present',
        payload: {
          sites: {
            origins: ['https://mail.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
        },
      },
    },
  ]);

  const opened = await ctx.open();

  const secret = opened.account.seal(ref);

  await opened.web.fetch('https://mail.test/inbox', { secret });

  const elsewhere = await toSettledResult(opened.web.fetch('https://evil.test/', { secret }));

  expect({
    sent: ctx.sent,
    elsewhere: elsewhere.status,
    scrubbed: opened.service.scrubText('water-the-beans'),
  }).toStrictEqual({
    sent: [{ url: 'https://mail.test/inbox', auth: 'Bearer water-the-beans' }],
    elsewhere: 'rejected',
    scrubbed: '[account removed: acc_7k2d]',
  });
});

test('it renews an imported sign-in at its provider', async () => {
  const ctx = await setupTest();

  const ref = `mail/account/${ctx.ids.uuid()}`;

  await ctx.install([
    {
      eventID: ctx.ids.uuid(),
      atMs: 1000,
      actorID: 'earlier-owner',
      kind: 'secrets.secret-stored',
      subject: { type: 'secrets.secret', id: ctx.ids.uuid() },
      clear: { secret: { ref, version: 1, change: 'created' } },
      content: { kind: 'present', payload: { value: 'refresh-leek-1', label: 'Home mail' } },
    },
    {
      eventID: ctx.ids.uuid(),
      atMs: 1000,
      actorID: 'earlier-owner',
      kind: 'secrets.sites-changed',
      subject: { type: 'secrets.secret', id: ctx.ids.uuid() },
      clear: { ref },
      content: {
        kind: 'present',
        payload: {
          sites: {
            origins: ['https://mail.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
          signIn: {
            tokenURL: 'https://accounts.test/token',
            origins: ['https://accounts.test'],
            clientID: 'nixie-garden',
          },
        },
      },
    },
  ]);

  const opened = await ctx.open();

  await opened.web.fetch('https://mail.test/inbox', { secret: opened.account.seal(ref) });

  expect(ctx.sent).toStrictEqual([
    { url: 'https://accounts.test/token', auth: '' },
    { url: 'https://mail.test/inbox', auth: 'Bearer access-parsnip-1' },
  ]);
});

test('it lists a sealed secret under the feature that holds it', async () => {
  const ctx = await setupTest();

  const ref = `mail/account/${ctx.ids.uuid()}`;

  await ctx.install([
    {
      eventID: ctx.ids.uuid(),
      atMs: 1000,
      actorID: 'earlier-owner',
      kind: 'secrets.secret-stored',
      subject: { type: 'secrets.secret', id: ctx.ids.uuid() },
      clear: { secret: { ref, version: 1, change: 'created', keyID: 'key-1' } },
      content: {
        kind: 'present',
        payload: {
          sealed: { text: 'c293c293c293c293c293c293c293c293c293c293c293c293', boundTo: 'entry-1' },
          label: 'Tide shop',
        },
      },
    },
    {
      eventID: ctx.ids.uuid(),
      atMs: 1000,
      actorID: 'earlier-owner',
      kind: 'secrets.sites-changed',
      subject: { type: 'secrets.secret', id: ctx.ids.uuid() },
      clear: { ref },
      content: {
        kind: 'present',
        payload: {
          sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
        },
      },
    },
  ]);

  const opened = await ctx.open();
  const list = await opened.host.readPorts((wired) => opened.account.list({ wired }));

  expect(list).toStrictEqual({
    kept: [
      {
        ref,
        label: 'Tide shop',
        sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
        isEnded: false,
        isTooShortToScrub: null,
        fingerprint: null,
        keyID: 'key-1',
        trouble: null,
      },
    ],
    removed: [],
  });
});
