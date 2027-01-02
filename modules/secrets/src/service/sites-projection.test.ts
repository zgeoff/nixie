import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { defineFeature } from '@heynixie/kernel';
import type { Feature, Service } from '@heynixie/kernel';
import { createTestIDs, manualClock, startInstalledHost } from '@heynixie/kernel/test-utils';
import type { Store } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { withSecrets } from '../sealed/with-secrets.ts';
import { secretsFor } from '../stored/secrets-for.ts';
import { buildPlainNetwork } from '../test-utils/build-plain-network.ts';
import { buildTestBrowsers } from '../test-utils/build-test-browsers.ts';
import { openWorkWeb } from '../test-utils/open-work-web.ts';
import type { Binding } from '../types.ts';
import type { KeptSignIn } from './attach-use.ts';
import { writeOwnSites } from './own-sites.ts';
import { secrets } from './secrets.ts';
import { SITES_KINDS, SITES_MIGRATION, SITES_PROJECTION } from './sites-projection.ts';
import type { ServiceTables } from './sites-projection.ts';

// One store that a nixie of the release before writes, and the nixie of now opens.
async function setupTest() {
  const store = await createTestStore([]);

  // The test's end closes the store, so a host that stops leaves it open for the next.
  const kept: Store = { ...store, close: () => Promise.resolve() };

  const opening = {
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 5)),
    clock: manualClock(0),
    ids: createTestIDs(),
    roles: { owner: 'Owner' },
  };

  const sites: Binding = {
    origins: ['https://mail.test'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
  };

  const signIn: KeptSignIn = {
    tokenURL: 'https://accounts.test/token',
    origins: ['https://accounts.test'],
    clientID: 'nixie-garden',
  };

  // What that release kept of a secret: its value, and where it may go.
  const stored = secretsFor<ServiceTables>()({
    owner: 'secrets',
    type: 'secret',
    scrub: createSecretScrub(),
  });

  const older = defineFeature<ServiceTables>()({
    name: 'secrets',
    subjects: { secret: { shortIDPrefix: 'sec', forget: 'plain' } },
    migrations: [...stored.migrations, SITES_MIGRATION],
  });

  const olderService: Service = {
    key: 'secrets',
    owner: older.feature({
      operations: {},
      projections: [
        older.projection({
          ...stored.projection,
          version: 2,
          reset: () => Promise.resolve(),
          apply: () => Promise.resolve(),
        }),
        older.projection({
          ...SITES_PROJECTION,
          version: 1,
          kinds: [SITES_KINDS.changed, SITES_KINDS.removed],
          reset: () => Promise.resolve(),
        }),
      ],
    }),
    start: () => ({}),
  };

  const putOlder = older.port(async (tx, value: string) => {
    const head = await stored.create(tx, value, { label: 'mail', prefix: 'mail/account/' });

    if (value.startsWith('refresh-')) {
      await writeOwnSites(tx, head.ref, { sites, signIn }, { kind: 'default' });
    }

    return head.ref;
  });

  const sent: string[] = [];

  const network = buildPlainNetwork({
    send: (url, init) => {
      sent.push(`${url} ${new Headers(init.headers).get('authorization') ?? ''}`.trim());

      return Promise.resolve(Response.json({ access_token: 'access-turnip-1', expires_in: 3600 }));
    },
  });

  const secretsService = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() });
  const guarded = withSecrets(network, secretsService.unsealing);

  const kit = defineFeature<object>()({
    name: 'mail',
    subjects: {},
    migrations: [],
    uses: { account: secrets.use({ type: 'account', sites }) },
  });

  const bare = defineFeature<object>()({ name: 'mail', subjects: {}, migrations: [] });

  const start = async (service: Service, feature: Feature, isNew: boolean) => {
    const started = await startInstalledHost(kept, {
      ...opening,
      isNew,
      features: [feature],
      services: [service],
      network: guarded,
    });

    invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

    const stop = () => started.host.stop({ graceMs: 0 });

    onTestFinished(async () => {
      await stop();
    });

    return { host: started.host, stop };
  };

  return {
    sent,
    putOlder,
    account: kit.uses.account,
    web: openWorkWeb(guarded, ['https://mail.test']),
    startOlder: () => start(olderService, bare.feature({ operations: {} }), true),
    startNow: () => start(secretsService, kit.feature({ operations: {} }), false),
  };
}

test('it opens a store that the release before saved, and its secrets still go out', async () => {
  const ctx = await setupTest();
  const older = await ctx.startOlder();
  const key = await older.host.writePorts((wired) => ctx.putOlder(wired, 'key-parsnip-1'));
  const signIn = await older.host.writePorts((wired) => ctx.putOlder(wired, 'refresh-leek-1'));

  await older.stop();
  await ctx.startNow();
  await ctx.web.fetch('https://mail.test/key', { secret: ctx.account.seal(key) });
  await ctx.web.fetch('https://mail.test/sign-in', { secret: ctx.account.seal(signIn) });

  expect(ctx.sent).toStrictEqual([
    'https://mail.test/key Bearer key-parsnip-1',
    'https://accounts.test/token',
    'https://mail.test/sign-in Bearer access-turnip-1',
  ]);
});
