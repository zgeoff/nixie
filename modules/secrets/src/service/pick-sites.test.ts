import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { withSecrets } from '../sealed/with-secrets.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildPlainNetwork } from '../test-utils/build-plain-network.ts';
import { buildTestBrowsers } from '../test-utils/build-test-browsers.ts';
import { openWorkWeb } from '../test-utils/open-work-web.ts';
import type { Binding, Sites } from '../types.ts';
import { secrets } from './secrets.ts';

// A shed whose keys go to the sites they were put with, or to where a release sends them.
async function setupTest() {
  const sent: { readonly url: string; readonly signal: AbortSignal | null | undefined }[] = [];
  const answers = { wait: Promise.resolve() };

  const network = buildPlainNetwork({
    send: async (url, init) => {
      sent.push({ url, signal: init.signal });

      await answers.wait;

      return new Response('');
    },
  });

  const create = (releaseSites?: readonly Sites[]) => {
    const service = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() });

    const kit = defineFeature<object>()({
      name: 'shed',
      subjects: {},
      migrations: [],
      uses: {
        keys: secrets.use({
          type: 'key',
          ...(releaseSites === undefined ? {} : { releaseSites }),
        }),
      },
    });

    return {
      keys: kit.uses.keys,
      service,
      feature: kit.feature({ operations: {} }),
      web: openWorkWeb(withSecrets(network, service.unsealing), [
        'https://seeds.test',
        'https://bulbs.test',
      ]),
    };
  };

  const first = create();

  const host = await startTestHost({ features: [first.feature], services: [first.service] });

  return {
    ...first,
    host,
    sent,
    answers,

    // Starts again, as a new release does with these sites of its own.
    restart: async (releaseSites: readonly Sites[]) => {
      const next = create(releaseSites);

      const restarted = await host.restart([next.feature], [next.service]);

      return { ...next, host: restarted };
    },
  };
}

test('it sends a kept key to a path that a later release adds at its host', async () => {
  const ctx = await setupTest();

  const sites: Binding = {
    origins: ['https://seeds.test'],
    paths: ['/v1'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization' },
  };

  const kept = await ctx.host.host.writePorts((wired) =>
    ctx.keys.put({ wired }, { value: 'token-turnip-1', label: 'seeds', sites }),
  );

  const next = await ctx.restart([{ ...sites, paths: ['/v1', '/v2'] }]);

  await next.web.fetch('https://seeds.test/v2', { secret: next.keys.seal(kept.ref) });

  expect(ctx.sent.map((request) => request.url)).toStrictEqual(['https://seeds.test/v2']);
});

test('it refuses a kept key at a host that a later release names', async () => {
  const ctx = await setupTest();

  const sites: Binding = {
    origins: ['https://seeds.test'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization' },
  };

  const kept = await ctx.host.host.writePorts((wired) =>
    ctx.keys.put({ wired }, { value: 'token-turnip-1', label: 'seeds', sites }),
  );

  const next = await ctx.restart([{ ...sites, origins: ['https://bulbs.test'] }]);

  const reply = await toSettledResult(
    next.web.fetch('https://bulbs.test/v1', { secret: next.keys.seal(kept.ref) }),
  );

  expect({ reply, sent: ctx.sent }).toMatchObject({
    reply: { status: 'rejected', reason: { code: 'OUTSIDE_SITES' } },
    sent: [],
  });
});

test('it keeps a key from the host of another entry in the release', async () => {
  const ctx = await setupTest();

  const sites: Binding = {
    origins: ['https://seeds.test'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization' },
  };

  const kept = await ctx.host.host.writePorts((wired) =>
    ctx.keys.put({ wired }, { value: 'token-turnip-1', label: 'seeds', sites }),
  );

  const next = await ctx.restart([{ ...sites, origins: ['https://bulbs.test'] }, sites]);

  await expect(
    next.web.fetch('https://bulbs.test/v1', { secret: next.keys.seal(kept.ref) }),
  ).rejects.toBeInstanceOf(SecretRefusedError);
});

test('it keeps a key’s own paths when two release entries name its host', async () => {
  const ctx = await setupTest();

  const sites: Binding = {
    origins: ['https://seeds.test'],
    paths: ['/bulbs'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization' },
  };

  const kept = await ctx.host.host.writePorts((wired) =>
    ctx.keys.put({ wired }, { value: 'token-turnip-1', label: 'seeds', sites }),
  );

  const next = await ctx.restart([{ ...sites, paths: ['/seeds'] }, sites]);

  await next.web.fetch('https://seeds.test/bulbs', { secret: next.keys.seal(kept.ref) });

  expect(ctx.sent.map((request) => request.url)).toStrictEqual(['https://seeds.test/bulbs']);
});

test('it lists the sites that a kept key goes by in the release', async () => {
  const ctx = await setupTest();

  const sites: Binding = {
    origins: ['https://seeds.test'],
    paths: ['/v1'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization' },
  };

  await ctx.host.host.writePorts((wired) =>
    ctx.keys.put({ wired }, { value: 'token-turnip-1', label: 'seeds', sites }),
  );

  const next = await ctx.restart([{ ...sites, paths: ['/v2'] }]);
  const list = await next.host.host.readPorts((wired) => next.keys.list({ wired }));

  expect(list).toStrictEqual({
    kept: [
      {
        ref: expect.any(String),
        label: 'seeds',
        sites: { ...sites, paths: ['/v2'] },
        isEnded: false,
        isTooShortToScrub: false,
        fingerprint: expect.any(String),
        keyID: null,
      },
    ],
    removed: [],
  });
});

test('it refuses a put without widened access that moves a key to a wider release entry', async () => {
  const ctx = await setupTest();

  const sites: Binding = {
    origins: ['https://seeds.test', 'https://bulbs.test'],
    paths: ['/v1'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization' },
  };

  const kept = await ctx.host.host.writePorts((wired) =>
    ctx.keys.put({ wired }, { value: 'token-turnip-1', label: 'seeds', sites }),
  );

  const next = await ctx.restart([
    { ...sites, origins: ['https://seeds.test'], paths: ['/v1', '/v2'] },
  ]);

  const put = next.host.host.writePorts((wired) =>
    next.keys.put(
      { wired },
      { ref: kept.ref, sites: { ...sites, origins: ['https://seeds.test'] } },
    ),
  );

  await expect(put).rejects.toBeInstanceOf(SecretRefusedError);
});

test('it lets a request go on through a put that leaves its release sites alone', async () => {
  const ctx = await setupTest();

  const sites: Binding = {
    origins: ['https://seeds.test'],
    paths: ['/v1'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization' },
  };

  const kept = await ctx.host.host.writePorts((wired) =>
    ctx.keys.put({ wired }, { value: 'token-turnip-1', label: 'seeds', sites }),
  );

  const next = await ctx.restart([{ ...sites, paths: ['/v1', '/v2'] }]);

  const gate = Promise.withResolvers<void>();

  ctx.answers.wait = gate.promise;

  const reply = next.web.fetch('https://seeds.test/v2', { secret: next.keys.seal(kept.ref) });

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  await next.host.host.writePorts((wired) => next.keys.put({ wired }, { ref: kept.ref, sites }));

  gate.resolve();

  await reply;

  expect(ctx.sent[0]?.signal?.aborted).toBe(false);
});

test('it fails the start on a release entry that no put would take', async () => {
  const ctx = await setupTest();

  const restarted = ctx.restart([
    { origins: [], methods: ['GET'], placement: { kind: 'header', header: 'authorization' } },
  ]);

  await expect(restarted).rejects.toThrow('name a site the secret may go to');
});
