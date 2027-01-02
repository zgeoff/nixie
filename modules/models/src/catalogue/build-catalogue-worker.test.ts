import { expect, test } from 'bun:test';
import { allowAll } from '@heynixie/kernel';
import type { Policy } from '@heynixie/kernel';
import { createTestPassNetwork, startTestHost } from '@heynixie/kernel/test-utils';
import type { Sites } from '@heynixie/secrets';
import { secrets, withSecrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { createModels } from '../create-models.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';

async function setupTest(hasExecutor = true, policy: Policy = allowAll) {
  const outside = createTestPassNetwork();

  outside.answers.set('https://nursery.test', () => new Response('received'));

  const installed: { sites?: Sites; fetch: boolean } = { fetch: false };

  const sites = {
    origins: ['https://nursery.test'],
    placement: { kind: 'header', header: 'x-nursery' },
    methods: ['GET'],
  } as const;

  const log: unknown[] = [];

  const current = {
    list: (): Promise<readonly unknown[] | { status: number }> =>
      Promise.resolve([{ model: 'seedling' }]),
  };

  const create = () => {
    const active = installed.sites ?? sites;

    const models = createModels({
      providers: [],
      media: {
        hasExecutor: () => hasExecutor,
        products: [
          {
            id: 'garden',
            name: 'Garden',
            connect: { kind: 'paste', sites: active, asks: 'Paste a key.' },
            purposes: [
              {
                id: 'pictures',
                origin: 'https://nursery.test',
                sites: active,
                disclosure: 'Draw a flower.',
                catalogue: {
                  list: async (context) => {
                    if (installed.fetch) {
                      await context.network.fetch('https://nursery.test/models', {
                        secret: context.secret,
                        signal: context.signal,
                      });
                    }

                    return current.list();
                  },
                  validate: (rows) => (rows.length === 0 ? null : JSON.stringify(rows)),
                },
              },
            ],
          },
        ],
      },
    });

    return {
      feature: models.withInspection(EMPTY_MODEL_INSPECTION),
      service: secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() }),
    };
  };

  const first = create();
  let activeService = first.service;

  const network = withSecrets(
    { ...outside.network, localOrigins: new Set() },
    {
      fetch: (...args) => activeService.unsealing.fetch(...args),
      connect: (...args) => activeService.unsealing.connect(...args),
    },
  );

  let host = await startTestHost({
    network,
    policy,
    features: [first.feature],
    services: [first.service],
    workers: 'manual',
    log: (event, fields) => {
      log.push({ event, fields });
    },
  });

  const connect = async (label: string) => {
    const result = await host
      .capability()
      .act('models.connect', { provider: 'garden', label, key: 'spruce-flower-key' });

    invariant(result.kind === 'done');

    const connectionID = result.value.connectionID;

    await host.capability().act('models.allow', { connectionID, purpose: 'pictures' });

    return connectionID;
  };

  return {
    current,
    connect,
    log,
    installed,
    sites,
    outside,
    readRefused: async () => {
      const status = await host.capability().act('kernel.status', {});

      invariant(status.kind === 'done');

      return status.value.refusedPlaces;
    },
    refresh: () => host.runWorker('models.catalogues'),
    restart: async () => {
      const next = create();

      activeService = next.service;

      host = await host.restart([next.feature], [next.service]);
    },
    revoke: (connectionID: string) =>
      host.capability().act('models.revoke', { connectionID, purpose: 'pictures' }),
    rotate: (connectionID: string) =>
      host.capability().act('models.replace', {
        connectionID,
        key: 'leaf-day-thistle',
        expectedRevision: 1,
        sameAccount: true,
      }),
    read: async () => {
      const read = await host.capability().act('models.read', {});

      invariant(read.kind === 'done');

      return read.value.connections.map((account) => account.catalogues);
    },
  };
}

test('it rejects an offered use without its executor before starting any worker', async () => {
  await expect(setupTest(false)).rejects.toThrow('no executor');
});

test('it retains only the stale catalogue of an authorised account across a restart and a failed refresh', async () => {
  const ctx = await setupTest();

  await ctx.connect('East');

  const west = await ctx.connect('West');

  await ctx.refresh();
  await ctx.restart();
  await ctx.revoke(west);

  ctx.current.list = () => Promise.resolve({ status: 403 });

  await ctx.refresh();

  const read = await ctx.read();

  expect(read).toStrictEqual([[{ purpose: 'pictures', models: ['seedling'], isStale: true }], []]);

  expect(ctx.log).toContainEqual(
    expect.objectContaining({
      event: 'models.catalogue_failed',
      fields: expect.objectContaining({ status: 403 }),
    }),
  );
});

test('it discards a discovery response for a replaced credential', async () => {
  const ctx = await setupTest();
  const account = await ctx.connect('Lake');

  const started = Promise.withResolvers<void>();
  const result = Promise.withResolvers<unknown[]>();

  ctx.current.list = () => {
    started.resolve();

    return result.promise;
  };

  const refresh = ctx.refresh();

  await started.promise;

  await ctx.rotate(account);

  result.resolve([{ model: 'fern' }]);

  await refresh;

  const read = await ctx.read();

  expect(read).toStrictEqual([[]]);
});

test('it accepts a later models path on the approved host with the original key placement', async () => {
  const ctx = await setupTest();

  ctx.installed.fetch = true;
  ctx.installed.sites = { ...ctx.sites, paths: ['/draw'], methods: ['POST'] };

  await ctx.restart();
  await ctx.connect('Morning');

  ctx.installed.sites = { ...ctx.sites, paths: ['/models', '/draw'], methods: ['GET', 'POST'] };

  await ctx.restart();
  await ctx.refresh();

  const catalogues = await ctx.read();

  expect(catalogues).toStrictEqual([
    [{ purpose: 'pictures', isStale: false, models: ['seedling'] }],
  ]);

  expect(ctx.outside.requests).toStrictEqual(['https://nursery.test/models']);
});

test('it logs a refused models address and sends nothing', async () => {
  const ctx = await setupTest();

  ctx.installed.fetch = true;
  ctx.installed.sites = { ...ctx.sites, paths: ['/draw'] };

  await ctx.restart();
  await ctx.connect('Greenhouse');
  await ctx.refresh();

  expect(ctx.log).toContainEqual(
    expect.objectContaining({
      event: 'models.catalogue_failed',
      fields: expect.objectContaining({ code: 'OUTSIDE_SITES' }),
    }),
  );

  expect(ctx.outside.requests).toStrictEqual([]);
});

test('it enforces a catalogue denial on one account while refreshing another at the same site', async () => {
  const checks: unknown[] = [];
  let blocked = '';

  const ctx = await setupTest(true, (_wired, input) => {
    if (input.check.kind !== 'reach') {
      return allowAll();
    }

    checks.push(input.input);

    const refused = input.impact.uses?.some(
      (use) => use.type === 'models.connection' && use.id === blocked,
    );

    return refused === true
      ? Promise.resolve({
          kind: 'deny',
          reason: { text: 'Keep the first catalogue offline', credits: [] },
        })
      : allowAll();
  });

  ctx.installed.fetch = true;

  blocked = await ctx.connect('Orchid');

  const allowed = await ctx.connect('Violet');

  await ctx.refresh();

  expect(ctx.outside.requests).toStrictEqual(['https://nursery.test/models']);
  expect(checks).toContainEqual({ connectionID: blocked, provider: 'garden', purpose: 'pictures' });
  expect(checks).toContainEqual({ connectionID: allowed, provider: 'garden', purpose: 'pictures' });

  const read = await ctx.read();

  expect(read).toStrictEqual([
    [{ purpose: 'pictures', isStale: true, models: [] }],
    [{ purpose: 'pictures', isStale: false, models: ['seedling'] }],
  ]);
});

test('it clears a refused catalogue as soon as its permission ends', async () => {
  const ctx = await setupTest(true, (_wired, input) =>
    input.check.kind === 'reach'
      ? Promise.resolve({ kind: 'deny', reason: { text: 'Stay offline', credits: [] } })
      : allowAll(),
  );

  const connectionID = await ctx.connect('Hawthorn');

  await ctx.refresh();

  const before = await ctx.readRefused();

  expect(before).toHaveLength(1);

  await ctx.revoke(connectionID);

  const after = await ctx.readRefused();

  expect(after).toBeEmpty();
});
