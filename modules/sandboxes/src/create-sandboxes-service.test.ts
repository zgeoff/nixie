import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { Service } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { Guest, NetworkAccess, SandboxRuntime } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { SANDBOX_KINDS } from './constants.ts';
import { sandboxes } from './sandboxes.ts';
import { readSandboxRows } from './state/read-sandbox-rows.ts';
import { createFakeRuntime } from './test-utils/index.ts';
import type { DisposableSandboxes, PersistentSandboxes, SandboxFailure } from './types.ts';

interface KindRow {
  readonly network: NetworkAccess;
  readonly hasAnswer?: boolean;
  readonly slots?: number;
  readonly carriesOver?: boolean;
}

// Each kind of sandbox that v1 made, on the stand-in runtime, as one feature's only kind.
function setupTest() {
  const fake = createFakeRuntime();
  const settings = { image: 'kind:1' };
  const failures: SandboxFailure[] = [];

  // Whether nixie starts before the sandbox host answers, and what the host says when asked again.
  const late: { isOn: boolean; connect: () => Promise<SandboxRuntime> } = {
    isOn: false,
    connect: () => Promise.reject(new Error('the host is still down')),
  };

  // The sandboxes the runtime held each time a carry-over ran.
  const carriedWhile: string[][] = [];

  const listHeld = () =>
    [...fake.held.values()].map(
      (sandbox) => `${sandbox.spec.image} ${sandbox.isAwake ? 'awake' : 'asleep'}`,
    );

  const carryOver = async (from: Guest, to: Guest) => {
    carriedWhile.push(listHeld());

    const files = await from.copyOut(['notes']);

    await to.copyIn(files);
  };

  const kindOf = (row: KindRow) => ({
    name: 'box',
    image: settings.image,
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 2048 },
    network: row.network,
    ...(row.hasAnswer === true ? { answer: () => Promise.resolve(new Response('ok')) } : {}),
  });

  const buildDisposable = (row: KindRow) => {
    const runs = sandboxes.disposable({
      ...kindOf(row),
      ...(row.slots === undefined ? {} : { slots: row.slots }),
    });

    const kit = defineFeature<object>()({
      name: 'kinds',
      subjects: {},
      migrations: [],
      uses: { runs },
    });

    return { use: runs, feature: kit.feature({ operations: {} }) };
  };

  const buildPersistent = (row: KindRow) => {
    const desk = sandboxes.persistent({
      ...kindOf(row),
      carryOver: row.carriesOver === true ? carryOver : null,
    });

    const kit = defineFeature<object>()({
      name: 'kinds',
      subjects: {},
      migrations: [],
      uses: { desk },
    });

    return { use: desk, feature: kit.feature({ operations: {} }) };
  };

  type KindsFeature = ReturnType<typeof buildDisposable>['feature'];

  const running: {
    host: Awaited<ReturnType<typeof startTestHost>> | null;
    service: Service | null;
    feature: KindsFeature | null;
  } = { host: null, service: null, feature: null };

  const startOn = async (feature: KindsFeature) => {
    const service = sandboxes.create({
      runtime: late.isOn
        ? { reason: 'the host is down', connect: () => late.connect() }
        : fake.runtime,
      onFailure: (failure) => {
        failures.push(failure);
      },
    });

    running.service = service;
    running.feature = feature;

    running.host =
      running.host === null
        ? await startTestHost({ features: [feature], services: [service] })
        : await running.host.restart([feature], [service]);
  };

  const getHost = () => {
    invariant(running.host !== null, 'the test started a host');

    return running.host;
  };

  return {
    fake,
    settings,
    carriedWhile,
    late,
    failures,
    listHeld,
    askHost: () => getHost().runWorker('sandboxes.host'),
    moveFiles: () => getHost().runWorker('sandboxes.carry-over'),
    pause: () => getHost().capability().act('kernel.pause', {}),
    countSlept: async () => {
      const payloads = await getHost().readKindPayloads(SANDBOX_KINDS.slept);

      return payloads.length;
    },
    startDisposable: async (row: KindRow): Promise<DisposableSandboxes> => {
      const built = buildDisposable(row);

      await startOn(built.feature);

      return built.use;
    },
    startPersistent: async (row: KindRow): Promise<PersistentSandboxes> => {
      const built = buildPersistent(row);

      await startOn(built.feature);

      return built.use;
    },
    readStartRefusal: async (row: KindRow, lifetime: 'disposable' | 'persistent') => {
      const built = lifetime === 'disposable' ? buildDisposable(row) : buildPersistent(row);
      const runtime = createFakeRuntime(['none']).runtime;
      const service = sandboxes.create({ runtime, onFailure: () => {} });

      const [started] = await Promise.allSettled([
        startTestHost({ features: [built.feature], services: [service] }),
      ]);

      return started.status === 'rejected' ? String(started.reason) : null;
    },
    remove: (desk: PersistentSandboxes, key: string) => {
      invariant(running.feature !== null, 'the test started a host');

      return getHost().write(running.feature, (tx) => desk.remove(tx.wired, key));
    },
    cleanUp: () => getHost().runWorker('sandboxes.clean-up'),
    readNotes: async () => {
      const owner = running.service?.owner;

      invariant(owner !== undefined, 'the service has an owner');

      const rows = await getHost().read(owner, (tx) => readSandboxRows(tx));

      return rows.map((row) => `${row.kind} ${row.state}`);
    },
  };
}

test.each<{ name: string; row: KindRow; heldWhileThreeAsked: number }>([
  { name: 'code_run', row: { network: 'none', slots: 2 }, heldWhileThreeAsked: 2 },
  { name: 'render', row: { network: 'none' }, heldWhileThreeAsked: 3 },
  { name: 'activity', row: { network: 'none' }, heldWhileThreeAsked: 3 },
  { name: 'fetch', row: { network: 'public' }, heldWhileThreeAsked: 3 },
])("it gives v1's $name its own sandbox for each use, and destroys it after", async (entry) => {
  const ctx = setupTest();

  const runs = await ctx.startDisposable(entry.row);
  const first = await runs.open();
  const second = await runs.open();

  const third = runs.open();

  // A slot holds the third back, so only the row's count ever arrives.
  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(entry.heldWhileThreeAsked);
  });

  await ctx.readNotes();

  const heldWhileThreeAsked = ctx.fake.held.size;

  await first.close();
  await second.close();

  const opened = await third;

  await opened.close();

  const notes = await ctx.readNotes();

  const afterClose = { held: ctx.listHeld(), notes };
  const made = Promise.withResolvers<void>();
  const asked = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'create') {
      return Promise.resolve();
    }

    asked.resolve();

    return made.promise;
  };

  const stop = new AbortController();

  const late = Promise.allSettled([runs.open({ signal: stop.signal })]);

  await asked.promise;

  stop.abort();

  const [lateOpen] = await late;

  made.resolve();

  await waitFor(async () => {
    const left = await ctx.readNotes();

    expect(left).toStrictEqual([]);
  });

  expect({
    heldWhileThreeAsked,
    afterClose,
    lateOpen: lateOpen.status,
    afterLate: ctx.listHeld(),
  }).toStrictEqual({
    heldWhileThreeAsked: entry.heldWhileThreeAsked,
    afterClose: { held: [], notes: [] },
    lateOpen: 'rejected',
    afterLate: [],
  });
});

test.each<{
  name: string;
  row: KindRow;
  replaced: { notes: string; isNew: boolean };
  carriedWhile: string[][];
}>([
  {
    name: 'conversation',
    row: { network: 'none', hasAnswer: true },
    replaced: { notes: '', isNew: true },
    carriedWhile: [],
  },
  {
    name: 'worker',
    row: { network: 'none', hasAnswer: true },
    replaced: { notes: '', isNew: true },
    carriedWhile: [],
  },
  {
    name: 'computer',
    row: { network: 'public', carriesOver: true },
    replaced: { notes: 'kept', isNew: false },
    carriedWhile: [['kind:1 awake', 'kind:2 awake']],
  },
])(
  "it keeps v1's $name across uses and restarts, and replaces it when its image changes",
  async (entry) => {
    const ctx = setupTest();

    const first = await ctx.startPersistent(entry.row);
    const one = await first.open('k');
    const two = await first.open('k');

    await one.copyIn([{ path: 'notes', content: new TextEncoder().encode('kept') }]);

    const shared = ctx.listHeld();

    await one.close();
    await two.close();

    const afterClose = ctx.listHeld();

    const again = await ctx.startPersistent(entry.row);
    const woken = await again.open('k');
    const [wokenNotes] = await woken.copyOut(['notes']);

    await woken.close();

    ctx.settings.image = 'kind:2';

    const changed = await ctx.startPersistent(entry.row);

    await ctx.moveFiles();

    const replaced = await changed.open('k');
    const [replacedNotes] = await replaced.copyOut(['notes']);

    await replaced.close();

    const afterReplace = ctx.listHeld();

    await ctx.remove(changed, 'k');
    await ctx.cleanUp();

    const decoder = new TextDecoder();

    expect({
      shared,
      afterClose,
      woken: { notes: decoder.decode(wokenNotes?.content), isNew: woken.isNew },
      replaced: { notes: decoder.decode(replacedNotes?.content), isNew: replaced.isNew },
      carriedWhile: ctx.carriedWhile,
      afterReplace,
      afterRemove: ctx.listHeld(),
    }).toStrictEqual({
      shared: ['kind:1 awake'],
      afterClose: ['kind:1 asleep'],
      woken: { notes: 'kept', isNew: false },
      replaced: entry.replaced,
      carriedWhile: entry.carriedWhile,
      afterReplace: ['kind:2 asleep'],
      afterRemove: [],
    });
  },
);

test.each<{ name: string; row: KindRow; lifetime: 'disposable' | 'persistent' }>([
  { name: 'fetch', row: { network: 'public' }, lifetime: 'disposable' },
  { name: 'computer', row: { network: 'public', carriesOver: true }, lifetime: 'persistent' },
])("it refuses to start v1's $name on a runtime that enforces no public network", async (entry) => {
  const ctx = setupTest();

  const refusal = await ctx.readStartRefusal(entry.row, entry.lifetime);

  expect(refusal).toMatch(/needs the network access public/u);
});

test('it starts while the sandbox host is down, refuses each use with the reason, and holds no slot for it', async () => {
  const ctx = setupTest();

  ctx.late.isOn = true;

  const runs = await ctx.startDisposable({ network: 'none', slots: 1 });
  const settled = await Promise.allSettled([runs.open()]);

  await Promise.allSettled([ctx.askHost()]);

  settled.push(...(await Promise.allSettled([runs.open()])));

  await waitFor(async () => {
    const left = await ctx.readNotes();

    expect(left).toStrictEqual([]);
  });

  ctx.late.connect = () => Promise.resolve(ctx.fake.runtime);

  await ctx.askHost();

  const opened = await runs.open();

  expect({
    refused: settled.map((open) => (open.status === 'rejected' ? String(open.reason) : 'opened')),
    failures: ctx.failures.map((failure) => `${failure.doing} ${String(failure.error)}`),
    isNew: opened.isNew,
    held: ctx.listHeld(),
  }).toStrictEqual({
    refused: [
      "RuntimeClosedError: the sandbox host can't be used yet: the host is down",
      "RuntimeClosedError: the sandbox host can't be used yet: the host is still down",
    ],
    failures: [
      "create RuntimeClosedError: the sandbox host can't be used yet: the host is down",
      "create RuntimeClosedError: the sandbox host can't be used yet: the host is still down",
    ],
    isNew: true,
    held: ['kind:1 awake'],
  });
});

test('it asks the sandbox host again while all of nixie is paused', async () => {
  const ctx = setupTest();

  ctx.late.isOn = true;
  ctx.late.connect = () => Promise.resolve(ctx.fake.runtime);

  const runs = await ctx.startDisposable({ network: 'none' });

  await ctx.pause();
  await ctx.askHost();

  const [opened] = await Promise.allSettled([runs.open()]);

  expect(opened.status).toBe('fulfilled');
});

test('it keeps a kind closed on a host that comes back without the network access the kind needs', async () => {
  const ctx = setupTest();

  ctx.late.isOn = true;
  ctx.late.connect = () => Promise.resolve({ ...ctx.fake.runtime, networks: ['none'] });

  const runs = await ctx.startDisposable({ network: 'public' });
  const [asked] = await Promise.allSettled([ctx.askHost()]);
  const [opened] = await Promise.allSettled([runs.open()]);

  expect({
    asked: asked.status === 'rejected' ? String(asked.reason) : 'answered',
    opened: opened.status === 'rejected' ? String(opened.reason) : 'opened',
    held: ctx.listHeld(),
  }).toStrictEqual({
    asked: 'answered',
    opened: expect.stringContaining('kinds.box needs the network access public'),
    held: [],
  });
});

test('it wakes a kept sandbox once the host is back, and notes no sleep for a wake it never asked for', async () => {
  const ctx = setupTest();

  const first = await ctx.startPersistent({ network: 'none' });
  const box = await first.open('k');

  await box.close();

  ctx.late.isOn = true;

  const desk = await ctx.startPersistent({ network: 'none' });
  const [refused] = await Promise.allSettled([desk.open('k')]);
  const sleptWhileDown = await ctx.countSlept();

  ctx.late.connect = () => Promise.resolve(ctx.fake.runtime);

  await ctx.askHost();

  const woken = await desk.open('k');

  expect({
    refused: refused.status,
    failures: ctx.failures.map((failure) => failure.doing),
    sleptWhileDown,
    woken: { sandboxID: woken.sandboxID, isNew: woken.isNew },
  }).toStrictEqual({
    refused: 'rejected',
    failures: ['wake'],
    sleptWhileDown: 1,
    woken: { sandboxID: box.sandboxID, isNew: false },
  });
});

test('it cleans up what an earlier nixie left only once the host is back', async () => {
  const ctx = setupTest();

  const first = await ctx.startPersistent({ network: 'none' });

  await first.open('k');

  ctx.late.isOn = true;

  await ctx.startPersistent({ network: 'none' });

  const nextAtMs = await ctx.cleanUp();

  const whileDown = ctx.listHeld();

  ctx.late.connect = () => Promise.resolve(ctx.fake.runtime);

  await ctx.askHost();
  await ctx.cleanUp();

  expect({ nextAtMs, whileDown, afterwards: ctx.listHeld(), failures: ctx.failures }).toStrictEqual(
    {
      nextAtMs: 30_000,
      whileDown: ['kind:1 awake'],
      afterwards: ['kind:1 asleep'],
      failures: [],
    },
  );
});

test('it refuses the next call of an attempt whose use of a shared sandbox ended, and serves the others', async () => {
  const ctx = setupTest();

  const desk = await ctx.startPersistent({ network: 'none' });

  const attempt = new AbortController();

  const ended = await desk.open('desk-1', { signal: attempt.signal });
  const other = await desk.open('desk-1');

  attempt.abort();

  const [refused] = await Promise.allSettled([ended.exec({ argv: ['pay'] })]);
  const served = await other.exec({ argv: ['ls'] });

  await other.close();

  expect({
    refused: refused.status === 'rejected' ? String(refused.reason) : 'served',
    served: served.code,
  }).toStrictEqual({ refused: 'Error: the use of this sandbox has ended', served: 0 });
});
