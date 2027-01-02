import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { withSecrets } from '../sealed/with-secrets.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildPlainNetwork } from '../test-utils/build-plain-network.ts';
import { openWorkWeb } from '../test-utils/open-work-web.ts';
import type { Sites } from '../types.ts';
import { secrets } from './secrets.ts';

async function setupTest() {
  const origin = 'https://garden.test';

  const sites = {
    origins: [origin],
    methods: ['GET'],
    paths: ['/seeds'],
    placement: { kind: 'header', header: 'x-garden' },
  } as const;

  const grants = new Map<string, Sites>();

  const signals: (AbortSignal | null | undefined)[] = [];
  const sent: string[] = [];

  const network = buildPlainNetwork({
    send: (url, init) => {
      signals.push(init.signal);
      sent.push(url);

      return Promise.resolve(new Response('receipt'));
    },
  });

  const create = () => {
    const service = secrets.create({ alsoKnown: new Set() });

    const kit = defineFeature<object>()({
      name: 'shop',
      subjects: {},
      migrations: [],
      uses: {
        shared: secrets.scoped.use({
          type: 'orders',
          sites,
          bindings: { seeds: sites, orders: { ...sites, paths: ['/orders'] } },
          readGrant: (_wired, _ref, grantID) => Promise.resolve(grants.get(grantID) ?? null),
        }),
        former: secrets.use({ type: 'prior', sites }),
      },
    });

    return {
      service,
      feature: kit.feature({ operations: {} }),
      ...kit.uses,
      web: openWorkWeb(withSecrets(network, service.unsealing), [origin]),
    };
  };

  const first = create();

  const host = await startTestHost({ features: [first.feature], services: [first.service] });

  return {
    ...first,
    host,
    create,
    signals,
    sent,
    grants,
    sites,
    origin,
    keep: () =>
      host.host.writePorts((wired) =>
        first.shared.put({ wired }, { value: 'mint-sprig-rose', label: 'garden' }),
      ),
  };
}

test('it reads the permission again when the sealed credential reaches the network', async () => {
  const ctx = await setupTest();
  const kept = await ctx.keep();

  ctx.grants.set('morning', ctx.sites);

  const secret = ctx.shared.sealFor(kept.ref, 'seeds', 'morning');

  ctx.grants.delete('morning');

  await expect(ctx.web.fetch(`${ctx.origin}/seeds`, { secret })).rejects.toThrow(
    SecretRefusedError,
  );

  expect(ctx.sent).toStrictEqual([]);
});

test('it never combines the sites of two uses of the same key', async () => {
  const ctx = await setupTest();
  const kept = await ctx.keep();

  ctx.grants.set('morning', ctx.sites);

  const secret = ctx.shared.sealFor(kept.ref, 'seeds', 'morning');

  await expect(ctx.web.fetch(`${ctx.origin}/orders`, { secret })).rejects.toThrow(
    SecretRefusedError,
  );

  expect(ctx.sent).toStrictEqual([]);
});

test('it interrupts only the requests made under the withdrawn permission', async () => {
  const ctx = await setupTest();
  const kept = await ctx.keep();

  ctx.grants.set('morning', ctx.sites);
  ctx.grants.set('night', { ...ctx.sites, paths: ['/orders'] });

  const first = await ctx.web.fetch(`${ctx.origin}/seeds`, {
    secret: ctx.shared.sealFor(kept.ref, 'seeds', 'morning'),
  });

  const second = await ctx.web.fetch(`${ctx.origin}/orders`, {
    secret: ctx.shared.sealFor(kept.ref, 'orders', 'night'),
  });

  ctx.shared.cutGrant(kept.ref, 'morning');

  expect(ctx.signals.map((signal) => signal?.aborted)).toStrictEqual([true, false]);

  await first.body?.cancel();
  await second.body?.cancel();
});

test('it keeps the exact transferred reference after restart and denies its old holder', async () => {
  const ctx = await setupTest();

  const old = await ctx.host.host.writePorts((wired) =>
    ctx.former.put({ wired }, { value: 'spade-flower-lamp', label: 'plot', sites: ctx.sites }),
  );

  await ctx.host.host.writePorts((wired) =>
    ctx.service.transfer(wired, { ref: old.ref, from: 'shop/prior/', to: 'shop/orders/' }),
  );

  const next = ctx.create();

  const restarted = await ctx.host.restart([next.feature], [next.service]);

  const listed = await restarted.host.readPorts(async (wired) => {
    const former = await next.former.list({ wired });
    const current = await next.shared.list({ wired });

    return {
      former: former.kept.map((one) => one.ref),
      current: current.kept.map((one) => one.ref),
    };
  });

  expect(listed).toStrictEqual({ former: [], current: [old.ref] });
  expect(() => next.former.seal(old.ref)).toThrow(SecretRefusedError);
});
