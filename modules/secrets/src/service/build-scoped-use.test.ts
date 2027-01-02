import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { withSecrets } from '../sealed/with-secrets.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildPlainNetwork } from '../test-utils/build-plain-network.ts';
import { buildTestBrowsers } from '../test-utils/build-test-browsers.ts';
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
    const service = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() });

    const kit = defineFeature<object>()({
      name: 'shop',
      subjects: {},
      migrations: [],
      uses: {
        shared: secrets.scoped.use({
          type: 'orders',
          sites,
          bindings: {
            seeds: sites,
            orders: { ...sites, paths: ['/orders'] },
            uploads: { ...sites, paths: ['/files'], methods: ['POST', 'DELETE'] },
          },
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

    // Moves a key to the scoped holder, as an earlier release recorded it, and restarts.
    restartMoved: async (ref: string) => {
      const owner = first.service.owner;

      invariant(owner !== undefined, 'the secrets service keeps its own records');

      await host.write(owner, (tx) =>
        tx.append({
          kind: 'secrets.transferred',
          subject: tx.newSubject('secrets.secret'),
          clear: { ref, from: 'shop/prior/', to: 'shop/orders/' },
        }),
      );

      const next = create();

      const restarted = await host.restart([next.feature], [next.service]);

      return { ...next, host: restarted };
    },
  };
}

test('it limits cleanup after revocation to the one file, one delete and the original credential', async () => {
  const ctx = await setupTest();
  const kept = await ctx.keep();

  const sites = { ...ctx.sites, paths: ['/files'], methods: ['POST', 'DELETE'] } as const;

  const upload = async () => {
    ctx.grants.set('files', sites);

    const pending = ctx.shared.prepareUpload(kept.ref, 'uploads', 'files');

    await ctx.web.fetch(`${ctx.origin}/files`, { secret: pending.secret, method: 'POST' });

    const url = `${ctx.origin}/files/one`;
    const secret = pending.sealRemoval(url);

    ctx.grants.delete('files');
    ctx.shared.cutGrant(kept.ref, 'files');

    return { pending, secret, url };
  };

  const first = await upload();

  const secret = first.secret;
  const url = first.url;

  expect(() => first.pending.sealRemoval(url)).toThrow(SecretRefusedError);

  await expect(ctx.web.fetch(url, { secret, method: 'POST' })).rejects.toThrow(SecretRefusedError);

  await expect(ctx.web.fetch(`${url}/two`, { secret, method: 'DELETE' })).rejects.toThrow(
    SecretRefusedError,
  );

  await ctx.web.fetch(url, { secret, method: 'DELETE' });

  await expect(ctx.web.fetch(url, { secret, method: 'DELETE' })).rejects.toThrow(
    SecretRefusedError,
  );

  const second = await upload();

  await ctx.host.host.writePorts((wired) =>
    ctx.shared.put({ wired }, { ref: kept.ref, value: 'peach-wren-bamboo' }),
  );

  await expect(ctx.web.fetch(url, { secret: second.secret, method: 'DELETE' })).rejects.toThrow(
    SecretRefusedError,
  );

  expect(ctx.sent).toStrictEqual([`${ctx.origin}/files`, url, `${ctx.origin}/files`]);
});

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

test('it sends a moved key only under a grant of its new holder', async () => {
  const ctx = await setupTest();

  const old = await ctx.host.host.writePorts((wired) =>
    ctx.former.put({ wired }, { value: 'maple-acorn-mist', label: 'green' }),
  );

  const next = await ctx.restartMoved(old.ref);

  await expect(
    next.web.fetch(`${ctx.origin}/seeds`, {
      secret: next.shared.sealFor(old.ref, 'seeds', 'new'),
    }),
  ).rejects.toBeInstanceOf(SecretRefusedError);

  ctx.grants.set('new', ctx.sites);

  const reply = await next.web.fetch(`${ctx.origin}/seeds`, {
    secret: next.shared.sealFor(old.ref, 'seeds', 'new'),
  });

  expect(reply.status).toBe(200);

  await reply.body?.cancel();
});

test('it lists a moved key under its new holder after a restart and denies its old one', async () => {
  const ctx = await setupTest();

  const old = await ctx.host.host.writePorts((wired) =>
    ctx.former.put({ wired }, { value: 'spade-flower-lamp', label: 'plot', sites: ctx.sites }),
  );

  const next = await ctx.restartMoved(old.ref);

  const listed = await next.host.host.readPorts(async (wired) => {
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
