import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { ActionID, AttemptContext, Contact } from '@heynixie/kernel';
import { createTestPassNetwork, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { GUEST_PROXY_PORT, GUEST_TUNNEL_PORT } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { sandboxes } from '../sandboxes.ts';
import { createFakeProxies, createFakeRuntime } from '../test-utils/index.ts';
import type { GuestRequest } from '../types.ts';

type Visit = (context: Pick<AttemptContext, 'network' | 'signal'>) => Promise<void>;

async function setupTest() {
  const fake = createFakeRuntime();
  const proxies = createFakeProxies();
  const net = createTestPassNetwork();
  const lines: unknown[] = [];
  const spec = { image: 'tab:1', limits: { vcpus: 1, memoryMiB: 256, diskMiB: 2048 } };

  // What each visit does in its attempt, by the name the test gives it.
  const visits = new Map<string, Visit>();
  const places = new Map<string, readonly Contact[] | 'any'>();

  // A guest's request goes out through whoever opened its sandbox.
  const pages = sandboxes.disposable({
    name: 'page',
    ...spec,
    answer: (_key, request, opened) => {
      const site = new URL(request.url).searchParams.get('site') ?? '';

      return opened === null
        ? Promise.resolve(new Response('no network'))
        : opened.network.fetch(`https://${site}/`);
    },
  });

  const desktop = sandboxes.persistent({
    name: 'desktop',
    ...spec,
    network: 'public',
    tunnelAccount: 'browser',
    idleMs: 60_000,
    carryOver: null,
  });

  const lane = sandboxes.disposable({ name: 'lane', ...spec, network: 'public' });

  const kit = defineFeature<object>()({
    name: 'web',
    subjects: {},
    migrations: [],
    uses: { pages, desktop, lane },
  });

  const input = z.object({ name: z.string() });

  const impact = (asked: z.infer<typeof input>) => ({
    changesData: true,
    undoable: false,
    widensAccess: false,
    destinations: [],
    contacts: places.get(asked.name) ?? [],
    uses: [],
    price: 0,
  });

  const visit = kit.operation({
    description: 'Visits a site.',
    input,
    output: z.null(),
    impact,
    describe: (asked) => ({ sentence: `Visit ${asked.name}.`, fields: [] }),
    apply: (tx, asked) => tx.send(asked),
    send: {
      intent: input,
      retry: { kind: 'never' },
      waitMs: 0,
      timeLimitMs: 90_000,
      attempt: async (asked, context) => {
        await visits.get(asked.name)?.(context);

        return null;
      },
      record: () => Promise.resolve(done(null)),
    },
  });

  const view = kit.operation({
    description: 'Watches a site.',
    input,
    output: z.null(),
    impact,
    describe: (asked) => ({ sentence: `Watch ${asked.name}.`, fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const other = defineFeature<object>()({ name: 'maps', subjects: {}, migrations: [] });

  const look = other.operation({
    description: 'Looks at a map.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: 'any',
    }),
    describe: () => ({ sentence: 'Look at a map.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const feature = kit.feature({ operations: { 'web.visit': visit, 'web.view': view } });

  const testHost = await startTestHost({
    features: [feature, other.feature({ operations: { 'maps.look': look } })],
    services: [
      sandboxes.create({
        runtime: fake.runtime,
        guestProxies: proxies.guestProxies,
        scan: (request) => {
          if (request.body === 'broken') {
            throw new Error('the scanner broke');
          }

          return request.body.includes('marrowfat') ? { rule: 'kept' } : null;
        },
        onFailure: () => {},
      }),
    ],
    network: net.network,
    workers: 'running',
    log: (event, fields) => {
      if (event === 'sandboxes.request_refused') {
        lines.push(fields);
      }
    },
  });

  const you = testHost.capability();

  return {
    ...testHost,
    fake,
    net,
    proxies,
    lines,
    you,
    uses: { pages, desktop, lane },

    // What an opening says when nothing that may contact any site stands behind it.
    refusal: /opens only for a send attempt, or a finished action/u,

    // Starts a send whose attempt runs the visit, and returns without waiting for it.
    startVisit: async (name: string, contacts: readonly Contact[] | 'any', run: Visit) => {
      visits.set(name, run);
      places.set(name, contacts);

      await you.act('web.visit', { name });
    },
    view: async (contacts: readonly Contact[] | 'any'): Promise<ActionID> => {
      places.set('view', contacts);

      const viewed = await you.act('web.view', { name: 'view' });

      invariant(viewed.kind === 'done', viewed.kind);

      return viewed.actionID;
    },

    // What the guest of the sandbox gets when it asks for the site.
    askFrom: async (sandboxID: string, site: string) => {
      const answer = fake.held.get(sandboxID)?.answer ?? null;

      invariant(answer !== null, 'the sandbox has an answer');

      const reply = await answer(new Request(`http://guest.test/?site=${site}`));

      return reply.status;
    },
    removeDesktop: () => testHost.write(feature, (tx) => desktop.remove(tx.wired, 'main')),

    // The guest ports the awake sandboxes leave by, with whether a tunnel may open there.
    listWaysOut: () =>
      [...fake.held.values()].flatMap((box) =>
        box.forwards.map((forward) => ({
          guestPort: forward.guestPort,
          canTunnel: proxies.open.get(forward.hostPort)?.canTunnel ?? 'closed',
        })),
      ),
  };
}

test('it sends the request of a page under the pass of the attempt that opened it, and no other', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();
  const opened: string[] = [];

  const open: Visit = async (context) => {
    await using page = await ctx.uses.pages.open({ attempt: context });

    opened.push(page.sandboxID);

    await gate.promise;
  };

  await ctx.startVisit('north', ['https://north.example'], open);

  await waitFor(() => {
    expect(opened).toHaveLength(1);
  });

  await ctx.startVisit('south', ['https://south.example'], open);

  await waitFor(() => {
    expect(opened).toHaveLength(2);
  });

  const [north = '', south = ''] = opened;

  const answers = [
    await ctx.askFrom(north, 'north.example'),
    await ctx.askFrom(north, 'south.example'),
    await ctx.askFrom(south, 'south.example'),
    await ctx.askFrom(south, 'north.example'),
  ];

  gate.resolve();

  await waitForQuiet();

  expect({ answers, requests: ctx.net.requests, held: ctx.fake.held.size }).toStrictEqual({
    answers: [200, 500, 200, 500],
    requests: ['https://north.example/', 'https://south.example/'],
    held: 0,
  });
});

test('it refuses a desktop to an attempt past its time limit, while another attempt uses it', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();
  const used: Record<string, { sandboxID: string; exec: () => Promise<unknown> }> = {};

  const openAs =
    (name: string): Visit =>
    async (context) => {
      const box = await ctx.uses.desktop.open('main', { attempt: context });

      used[name] = { sandboxID: box.sandboxID, exec: () => box.exec({ argv: ['true'] }) };

      await gate.promise;
    };

  await ctx.startVisit('early', 'any', openAs('early'));

  await waitFor(() => {
    expect(used).toHaveProperty('early');
  });

  ctx.clock.advance(60_000);

  await ctx.startVisit('late', 'any', openAs('late'));

  await waitFor(() => {
    expect(used).toHaveProperty('late');
  });

  // 90 seconds since the first began, and 30 since the second.
  ctx.clock.advance(30_000);

  await waitForQuiet();

  const [early, late] = await Promise.allSettled([used['early']?.exec(), used['late']?.exec()]);

  gate.resolve();

  await waitForQuiet();

  expect({
    isShared: used['early']?.sandboxID === used['late']?.sandboxID,
    early: early.status,
    late: late.status,
  }).toStrictEqual({ isShared: true, early: 'rejected', late: 'fulfilled' });
});

test('it opens a public kind for an attempt that may contact any site, and for no attempt of one site', async () => {
  const ctx = await setupTest();

  const outcomes: Record<string, string> = {};

  const tryAs =
    (name: string): Visit =>
    async (context) => {
      const [opened] = await Promise.allSettled([ctx.uses.lane.open({ attempt: context })]);

      outcomes[name] = opened.status === 'fulfilled' ? 'opened' : String(opened.reason);
    };

  await ctx.startVisit('any', 'any', tryAs('any'));
  await ctx.startVisit('one', ['https://north.example'], tryAs('one'));

  await waitFor(() => {
    expect(outcomes).toStrictEqual({
      any: 'opened',
      one: expect.stringMatching(/^SendRefusedError: .* opens only for a send attempt/u),
    });
  });
});

test('it opens a public kind for a finished action of its feature that may contact any site', async () => {
  const ctx = await setupTest();
  const action = await ctx.view('any');

  await using box = await ctx.uses.desktop.open('main', { action });

  expect(box.isNew).toBe(true);
});

test('it opens no public kind for an action that names one site', async () => {
  const ctx = await setupTest();
  const action = await ctx.view(['https://north.example']);

  await expect(ctx.uses.desktop.open('main', { action })).rejects.toThrow(ctx.refusal);
});

test('it opens no public kind for an action that was forgotten', async () => {
  const ctx = await setupTest();
  const action = await ctx.view('any');

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: action } });

  await expect(ctx.uses.desktop.open('main', { action })).rejects.toThrow(ctx.refusal);
});

test('it opens no public kind for an action of another feature', async () => {
  const ctx = await setupTest();
  const looked = await ctx.you.act('maps.look', {});

  invariant(looked.kind === 'done', looked.kind);

  const opening = ctx.uses.desktop.open('main', { action: looked.actionID });

  await expect(opening).rejects.toThrow(ctx.refusal);
});

test('it opens no public kind for a step, or for nothing', async () => {
  const ctx = await setupTest();

  const step = {
    network: {
      fetch: () => Promise.reject(new Error('the step reaches nothing')),
      connect: () => Promise.reject(new Error('the step reaches nothing')),
    },
    stopped: new AbortController().signal,
  };

  await expect(ctx.uses.lane.open({ step })).rejects.toThrow(ctx.refusal);
  await expect(ctx.uses.lane.open()).rejects.toThrow(ctx.refusal);
});

test('it answers a guest through the step that opened its sandbox, which closes as the step stops', async () => {
  const ctx = await setupTest();

  const asked: string[] = [];

  const stop = new AbortController();

  const step = {
    network: {
      fetch: (url: string) => {
        asked.push(url);

        return Promise.resolve(new Response('fine'));
      },
      connect: () => Promise.reject(new Error('no socket')),
    },
    stopped: stop.signal,
  };

  const page = await ctx.uses.pages.open({ step });
  const status = await ctx.askFrom(page.sandboxID, 'north.example');

  stop.abort();

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(0);
  });

  expect({ status, asked }).toStrictEqual({ status: 200, asked: ['https://north.example/'] });
});

test('it gives a public sandbox a proxy for each account while it is awake, also between two acts', async () => {
  const ctx = await setupTest();
  const action = await ctx.view('any');
  const box = await ctx.uses.desktop.open('main', { action });

  const whileOpen = ctx.listWaysOut();

  await box.close();

  const whileIdle = ctx.listWaysOut();

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.proxies.open.size).toBe(0);
  });

  await ctx.uses.desktop.open('main', { action });

  const ways = [
    { guestPort: GUEST_PROXY_PORT, canTunnel: false },
    { guestPort: GUEST_TUNNEL_PORT, canTunnel: true },
  ];

  expect({ whileOpen, whileIdle, whileAgain: ctx.listWaysOut() }).toStrictEqual({
    whileOpen: ways,
    whileIdle: ways,
    whileAgain: ways,
  });
});

test('it gives a public kind that names no tunnelling account one proxy, which opens no tunnel', async () => {
  const ctx = await setupTest();
  const action = await ctx.view('any');

  await ctx.uses.lane.open({ action });

  expect(ctx.listWaysOut()).toStrictEqual([{ guestPort: GUEST_PROXY_PORT, canTunnel: false }]);
});

test('it ends the proxies of a sandbox that is removed, and of one that never woke', async () => {
  const ctx = await setupTest();
  const action = await ctx.view('any');
  const box = await ctx.uses.desktop.open('main', { action });

  await ctx.removeDesktop();
  await box.close();

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(0);
  });

  const afterRemoval = ctx.proxies.open.size;

  ctx.fake.at = (moment) =>
    moment === 'create' ? Promise.reject(new Error('the host is full')) : Promise.resolve();

  await Promise.allSettled([ctx.uses.lane.open({ action })]);

  expect({ afterRemoval, afterFailure: ctx.proxies.open.size }).toStrictEqual({
    afterRemoval: 0,
    afterFailure: 0,
  });
});

test('it cuts off a guest whose attempt ends while its create still waits', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => (moment === 'create' ? gate.promise : Promise.resolve());

  const wait = new AbortController();

  await ctx.startVisit('north', 'any', async (context) => {
    await ctx.uses.lane.open({ attempt: context, signal: wait.signal });
  });

  await waitFor(() => {
    expect(ctx.proxies.open.size).toBe(1);
  });

  wait.abort();

  await waitFor(() => {
    expect(ctx.proxies.open.size).toBe(0);
  });

  const takenWhileMade = ctx.proxies.taken.size;

  gate.resolve();

  await waitFor(() => {
    expect(ctx.proxies.taken.size).toBe(0);
  });

  expect(takenWhileMade).toBe(1);
});

test('it lets no other program have the port of a proxy before the sandbox is gone', async () => {
  const ctx = await setupTest();
  const action = await ctx.view('any');
  const box = await ctx.uses.lane.open({ action });

  const gate = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => (moment === 'destroy' ? gate.promise : Promise.resolve());

  const closing = box.close();

  await waitFor(() => {
    expect(ctx.proxies.open.size).toBe(0);
  });

  const whileItGoes = ctx.proxies.taken.size;

  gate.resolve();

  await closing;

  expect({ whileItGoes, after: ctx.proxies.taken.size }).toStrictEqual({
    whileItGoes: 1,
    after: 0,
  });
});

test('it refuses a call on an opening that was closed, while another has the sandbox open', async () => {
  const ctx = await setupTest();
  const action = await ctx.view('any');
  const first = await ctx.uses.desktop.open('main', { action });
  const second = await ctx.uses.desktop.open('main', { action });

  await first.close();

  await expect(first.copyOut(['notes'])).rejects.toThrowWithMessage(
    Error,
    'the use of this sandbox has ended',
  );

  const files = await second.copyOut(['notes']);

  expect(files).toStrictEqual([{ path: 'notes', content: new Uint8Array() }]);
});

test('it logs a scan that failed', async () => {
  const ctx = await setupTest();
  const action = await ctx.view('any');

  await ctx.uses.lane.open({ action });

  const [proxy] = ctx.proxies.open.values();

  invariant(proxy !== undefined, 'the sandbox has a proxy');

  const request = { url: 'http://north.example/', headers: '', body: 'broken', isPage: false };

  expect(() => proxy.scan(request)).toThrow('the scanner broke');
  expect(ctx.lines).toStrictEqual([{ feature: 'sandboxes', rule: 'scan-failed' }]);
});

test('it logs a request that the scan refused by its rule alone', async () => {
  const ctx = await setupTest();
  const action = await ctx.view('any');

  await ctx.uses.lane.open({ action });

  const [proxy] = ctx.proxies.open.values();

  const request: GuestRequest = {
    url: 'http://north.example/',
    headers: '',
    body: 'marrowfat',
    isPage: false,
  };

  const found = proxy?.scan(request);

  proxy?.scan({ ...request, body: 'peas' });

  expect({ found, lines: ctx.lines }).toStrictEqual({
    found: { rule: 'kept' },
    lines: [{ feature: 'sandboxes', rule: 'kept' }],
  });
});
