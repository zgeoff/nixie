import { expect, test } from 'bun:test';
import type { ActionID, LogFields } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import type { Guest, NetworkAccess, SandboxRuntime } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { SANDBOX_KINDS } from './constants.ts';
import type { SandboxesService } from './create-sandboxes-service.ts';
import { sandboxes } from './sandboxes.ts';
import { readSandboxRows } from './state/read-sandbox-rows.ts';
import { buildVisitFeature, createFakeProxies, createFakeRuntime } from './test-utils/index.ts';
import type {
  MovingAnswers,
  OpenOptions,
  PersistentOpenOptions,
  PersistentSandboxes,
  SandboxFailure,
} from './types.ts';

interface KindRow {
  readonly network: NetworkAccess;
  readonly hasAnswer?: boolean;
  readonly slots?: number;
  readonly carriesOver?: boolean;
}

// Each kind of sandbox that a feature makes, on the stand-in runtime, as one feature's only kind.
function setupTest() {
  const fake = createFakeRuntime();
  const proxies = createFakeProxies();

  const settings: { image: string; workers: 'running' | 'manual' } = {
    image: 'kind:1',
    workers: 'manual',
  };

  // Each line the service wrote for the person who runs nixie.
  const lines: LogFields[] = [];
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

    return { use: runs, feature: buildVisitFeature({ runs }) };
  };

  const buildPersistent = (row: KindRow) => {
    const desk = sandboxes.persistent({
      ...kindOf(row),
      carryOver: row.carriesOver === true ? carryOver : null,
    });

    return { use: desk, feature: buildVisitFeature({ desk }) };
  };

  type KindsFeature = ReturnType<typeof buildVisitFeature>;

  const startFirst = (feature: KindsFeature, service: SandboxesService) =>
    startTestHost({
      features: [feature],
      services: [service],
      workers: settings.workers,
      log: (event, fields) => {
        lines.push({ event, ...fields });
      },
    });

  const running: {
    host: Awaited<ReturnType<typeof startFirst>> | null;
    service: SandboxesService | null;
    feature: KindsFeature | null;
  } = { host: null, service: null, feature: null };

  const startOn = async (feature: KindsFeature) => {
    const service = sandboxes.create({
      runtime: late.isOn
        ? { reason: 'the host is down', connect: () => late.connect() }
        : fake.runtime,
      guestProxies: proxies.guestProxies,
      scan: () => null,
      onFailure: (failure) => {
        failures.push(failure);
      },
    });

    running.service = service;
    running.feature = feature;

    running.host =
      running.host === null
        ? await startFirst(feature, service)
        : await running.host.restart([feature], [service]);
  };

  const getHost = () => {
    invariant(running.host !== null, 'the test started a host');

    return running.host;
  };

  const visit = async (): Promise<ActionID> => {
    const visited = await getHost().capability().act('kinds.visit', {});

    invariant(visited.kind === 'done', visited.kind);

    return visited.actionID;
  };

  const getService = () => {
    invariant(running.service !== null, 'the test started a host');

    return running.service;
  };

  return {
    fake,
    settings,
    lines,
    readHost: () => getService().readHost(),
    readHealth: () =>
      getService().healthCheck.check(new AbortController().signal, () =>
        Promise.reject(new Error('this check reads no store')),
      ),
    getClock: () => getHost().clock,

    // Moves the clock a second at a time, so each wait that a round starts ends too.
    passTime: async (durationMs: number) => {
      for (let passedMs = 0; passedMs < durationMs; passedMs += 1000) {
        getHost().clock.advance(1000);

        await waitForQuiet();
      }
    },
    startTwo: async (images: readonly [string, string]) => {
      const spec = {
        limits: { vcpus: 1, memoryMiB: 256, diskMiB: 2048 },
        network: 'none' as const,
      };

      const first = sandboxes.disposable({ name: 'first', image: images[0], ...spec });
      const second = sandboxes.disposable({ name: 'second', image: images[1], ...spec });

      await startOn(buildVisitFeature({ first, second }));

      return { first, second };
    },
    startTwoKept: async (
      image: string,
      copies: Readonly<Record<'first' | 'second', () => Promise<void>>>,
    ) => {
      const spec = { image, limits: { vcpus: 1, memoryMiB: 256, diskMiB: 2048 } };
      const first = sandboxes.persistent({ name: 'first', ...spec, carryOver: copies.first });
      const second = sandboxes.persistent({ name: 'second', ...spec, carryOver: copies.second });

      await startOn(buildVisitFeature({ first, second }));

      return { first, second };
    },
    carriedWhile,
    late,
    failures,
    listHeld,
    askHost: () => getHost().runWorker('sandboxes.host'),
    moveFiles: () => getHost().runWorker('sandboxes.carry-over.kinds.box'),
    pause: () => getHost().capability().act('kernel.pause', {}),
    countSlept: async () => {
      const payloads = await getHost().readKindPayloads(SANDBOX_KINDS.slept);

      return payloads.length;
    },
    startDisposable: async (row: KindRow) => {
      const built = buildDisposable(row);

      await startOn(built.feature);

      const action = await visit();

      return {
        open: (options: Pick<OpenOptions, 'signal'> = {}) => built.use.open({ ...options, action }),
      };
    },
    startPersistent: async (row: KindRow) => {
      const built = buildPersistent(row);

      await startOn(built.feature);

      const action = await visit();

      return {
        ...built.use,
        open: <When extends keyof MovingAnswers = 'wait'>(
          key: string,
          options: Pick<PersistentOpenOptions<When>, 'signal' | 'whenMoving'> = {},
        ) => built.use.open<When>(key, { ...options, action }),
      };
    },
    readStartRefusal: async (row: KindRow, lifetime: 'disposable' | 'persistent') => {
      const built = lifetime === 'disposable' ? buildDisposable(row) : buildPersistent(row);
      const runtime = createFakeRuntime(['none']).runtime;

      const service = sandboxes.create({
        runtime,
        guestProxies: proxies.guestProxies,
        scan: () => null,
        onFailure: () => {},
      });

      const [started] = await Promise.allSettled([
        startTestHost({ features: [built.feature], services: [service] }),
      ]);

      return started.status === 'rejected' ? String(started.reason) : null;
    },
    remove: (desk: Pick<PersistentSandboxes, 'remove'>, key: string) => {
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
])('it gives a $name its own sandbox for each use, and destroys it after', async (entry) => {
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
  'it keeps a $name across uses and restarts, and replaces it when its image changes',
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
])('it refuses to start a $name on a runtime that enforces no public network', async (entry) => {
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

test('it moves no files of a kind whose network access a host that comes back lacks', async () => {
  const ctx = setupTest();

  const first = await ctx.startPersistent({ network: 'public', carriesOver: true });
  const box = await first.open('k');

  await box.close();

  ctx.settings.image = 'kind:2';
  ctx.late.isOn = true;
  ctx.late.connect = () => Promise.resolve({ ...ctx.fake.runtime, networks: ['none'] });

  await ctx.startPersistent({ network: 'public', carriesOver: true });
  await ctx.askHost();
  await ctx.moveFiles();

  await waitForQuiet();

  expect(ctx.listHeld()).toStrictEqual(['kind:1 asleep']);
});

test('it moves the files of one kind while a copy of another kind never ends', async () => {
  const ctx = setupTest();
  const carried: string[] = [];

  ctx.settings.workers = 'running';

  const desks = await ctx.startTwoKept('kind:1', {
    first: () => Promise.resolve(),
    second: () => Promise.resolve(),
  });

  for (const desk of [desks.first, desks.second]) {
    const box = await desk.open('k');

    await box.close();
  }

  await ctx.startTwoKept('kind:2', {
    first: () => new Promise(() => {}),
    second: () => {
      carried.push('second');

      return Promise.resolve();
    },
  });

  await waitForQuiet();

  expect(carried).toStrictEqual(['second']);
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

test('it notices within a minute that a host went away, and within 30 s that it is back, with nobody opening a sandbox', async () => {
  const ctx = setupTest();

  ctx.settings.workers = 'running';

  await ctx.startDisposable({ network: 'none' });

  await waitForQuiet();

  const atStart = ctx.readHost();

  // Just after a ping, which is the longest the host can be gone unseen.
  ctx.fake.silence = 'connection refused';

  await ctx.passTime(60_000);

  const gone = ctx.readHost();

  await ctx.passTime(10 * 60_000);

  ctx.fake.silence = null;

  await ctx.passTime(30_000);

  const back = ctx.readHost();

  expect({ atStart, gone, back }).toStrictEqual({
    atStart: { isReady: true, reason: null },
    gone: { isReady: false, reason: 'connection refused' },
    back: { isReady: true, reason: null },
  });
});

test('it asks a host again a second after an open finds it silent', async () => {
  const ctx = setupTest();

  ctx.settings.workers = 'running';

  const runs = await ctx.startDisposable({ network: 'none' });

  await waitForQuiet();

  await ctx.passTime(5000);

  ctx.fake.silence = 'connection refused';

  const [opened] = await Promise.allSettled([runs.open()]);

  const afterOpen = ctx.readHost().isReady;

  ctx.fake.silence = null;

  await waitForQuiet();

  await ctx.passTime(1000);

  expect({ opened: opened.status, afterOpen, later: ctx.readHost().isReady }).toStrictEqual({
    opened: 'rejected',
    afterOpen: false,
    later: true,
  });
});

test.each([
  { answers: 'answers its ping', silence: null, isReady: true },
  { answers: 'answers no ping', silence: 'connection refused', isReady: false },
])('it reads a host whose create takes 120 s and that $answers as ready: $isReady', async (row) => {
  const ctx = setupTest();

  const runs = await ctx.startDisposable({ network: 'none' });

  const asked = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'create') {
      return Promise.resolve();
    }

    asked.resolve();

    return new Promise(() => {});
  };

  const opening = Promise.allSettled([runs.open()]);

  await asked.promise;

  ctx.fake.silence = row.silence;

  ctx.getClock().advance(120_000);

  const [opened] = await opening;

  await waitForQuiet();

  expect({ opened: opened.status, isReady: ctx.readHost().isReady }).toStrictEqual({
    opened: 'rejected',
    isReady: row.isReady,
  });
});

test('it still reads the host as ready after a create that the host refused', async () => {
  const ctx = setupTest();

  const runs = await ctx.startDisposable({ network: 'none' });

  ctx.fake.at = (moment) =>
    moment === 'create' ? Promise.reject(new Error('no memory is left')) : Promise.resolve();

  await Promise.allSettled([runs.open()]);

  expect(ctx.readHost().isReady).toBeTrue();
});

test('it counts a ping with no answer in 5 s as a silent host', async () => {
  const ctx = setupTest();

  await ctx.startDisposable({ network: 'none' });

  ctx.fake.hangsOnPing = true;

  const asking = Promise.allSettled([ctx.askHost()]);

  await waitForQuiet();

  ctx.getClock().advance(5000);

  const [asked] = await asking;

  expect({ asked: asked.status, host: ctx.readHost() }).toStrictEqual({
    asked: 'rejected',
    host: {
      isReady: false,
      reason: 'the sandbox host did not answer within 5 seconds',
    },
  });
});

test('it starts with one image refused, opens a sandbox of another, and is well again once the host takes the first', async () => {
  const ctx = setupTest();

  ctx.fake.refusedImages.add('kind:refused');

  const kinds = await ctx.startTwo(['kind:refused', 'kind:held']);

  await waitForQuiet();

  const refused = await ctx.readHealth();
  const [opened] = await Promise.allSettled([kinds.second.open()]);

  // The host says the same again, which is told once.
  ctx.getClock().advance(60_000);

  await waitForQuiet();

  ctx.fake.refusedImages.clear();
  ctx.getClock().advance(60_000);

  await waitForQuiet();

  const taken = await ctx.readHealth();

  expect({
    refused,
    opened: opened.status,
    taken,
    isReady: ctx.readHost().isReady,
    failures: ctx.failures,
  }).toStrictEqual({
    refused: {
      isReady: false,
      issues: [
        {
          key: 'image:kind:refused',
          text: 'The sandbox host refused the image kind:refused.',
          needsUser: true,
        },
      ],
    },
    opened: 'fulfilled',
    taken: { isReady: true },
    isReady: true,
    failures: [
      {
        doing: 'take-image',
        image: 'kind:refused',
        error: new Error('the host refused kind:refused'),
      },
    ],
  });
});

test('it is not well while the host is silent, and names no error', async () => {
  const ctx = setupTest();

  await ctx.startDisposable({ network: 'none' });

  ctx.fake.silence = 'connection refused at 10.1.2.3';

  await Promise.allSettled([ctx.askHost()]);

  const report = await ctx.readHealth();

  expect(report).toStrictEqual({
    isReady: false,
    issues: [{ key: 'host', text: 'The sandbox host does not answer.', needsUser: false }],
  });
});

test('it is not well from a persistent sandbox that would not open until one opens', async () => {
  const ctx = setupTest();

  const desk = await ctx.startPersistent({ network: 'none' });

  ctx.fake.at = (moment) =>
    moment === 'create' ? Promise.reject(new Error('no memory is left')) : Promise.resolve();

  await Promise.allSettled([desk.open('k')]);

  const failed = await ctx.readHealth();

  ctx.fake.at = () => Promise.resolve();

  await desk.open('k');

  const opened = await ctx.readHealth();

  expect({ failed, opened }).toStrictEqual({
    failed: {
      isReady: false,
      issues: [
        {
          key: 'open:kinds.box',
          text: 'The last open of the sandbox kinds.box failed.',
          needsUser: false,
        },
      ],
    },
    opened: { isReady: true },
  });
});

test('it stays well when the caller of an open gave up', async () => {
  const ctx = setupTest();

  const desk = await ctx.startPersistent({ network: 'none' });

  const caller = new AbortController();

  ctx.fake.at = (moment) => (moment === 'create' ? new Promise(() => {}) : Promise.resolve());

  const opening = Promise.allSettled([desk.open('k', { signal: caller.signal })]);

  await waitForQuiet();

  caller.abort();

  await opening;

  const report = await ctx.readHealth();

  expect(report).toStrictEqual({ isReady: true });
});

test('it writes one line for memory kills in a sandbox since it was last read, and none when the count is the same', async () => {
  const ctx = setupTest();

  const desk = await ctx.startPersistent({ network: 'none' });

  ctx.fake.memoryKills = 0;

  const first = await desk.open('k');

  ctx.fake.memoryKills = 2;

  await first.close();

  const second = await desk.open('k');

  await second.close();

  expect(ctx.lines).toStrictEqual([
    {
      event: 'sandboxes.memory_kill',
      feature: 'sandboxes',
      sandboxID: first.sandboxID,
      kind: 'kinds.box',
      kills: 2,
    },
  ]);
});

test('it writes the memory kills of a disposable sandbox before it goes', async () => {
  const ctx = setupTest();

  const runs = await ctx.startDisposable({ network: 'none' });
  const box = await runs.open();

  ctx.fake.memoryKills = 1;

  await box.close();

  expect(ctx.lines).toStrictEqual([
    {
      event: 'sandboxes.memory_kill',
      feature: 'sandboxes',
      sandboxID: box.sandboxID,
      kind: 'kinds.box',
      kills: 1,
    },
  ]);
});

test('it writes no memory kill of an earlier nixie, whose count it never knew', async () => {
  const ctx = setupTest();

  ctx.fake.memoryKills = 3;

  const first = await ctx.startPersistent({ network: 'none', hasAnswer: true });
  const box = await first.open('k');

  await box.close();

  ctx.lines.length = 0;

  const desk = await ctx.startPersistent({ network: 'none', hasAnswer: true });
  const again = await desk.open('k');

  await waitForQuiet();

  await again.close();

  expect(ctx.lines).toStrictEqual([]);
});

test('it puts a sandbox to sleep after 2 s when its guest never gives the count of memory kills', async () => {
  const ctx = setupTest();

  const desk = await ctx.startPersistent({ network: 'none' });
  const box = await desk.open('k');

  ctx.fake.hangsOnMemoryRead = true;

  const closing = box.close();

  await waitForQuiet();

  const before = ctx.listHeld();

  ctx.getClock().advance(2000);

  await closing;

  expect({ before, after: ctx.listHeld() }).toStrictEqual({
    before: ['kind:1 awake'],
    after: ['kind:1 asleep'],
  });
});

test('it notices within a minute that a host no longer answers at all', async () => {
  const ctx = setupTest();

  ctx.settings.workers = 'running';

  await ctx.startDisposable({ network: 'none' });

  await waitForQuiet();

  ctx.fake.hangsOnPing = true;

  await ctx.passTime(60_000);

  expect(ctx.readHost().isReady).toBeFalse();
});

test('it reads a silent host as ready again once the host refuses a create', async () => {
  const ctx = setupTest();

  const runs = await ctx.startDisposable({ network: 'none' });

  ctx.fake.silence = 'connection refused';

  await Promise.allSettled([ctx.askHost()]);

  const silent = ctx.readHost().isReady;

  ctx.fake.silence = null;
  ctx.fake.at = () => Promise.reject(new Error('no memory is left'));

  await Promise.allSettled([runs.open()]);

  await waitForQuiet();

  expect({ silent, refused: ctx.readHost().isReady }).toStrictEqual({
    silent: false,
    refused: true,
  });
});

test('it gives a host an hour to take an image, and tries again a minute later', async () => {
  const ctx = setupTest();

  ctx.fake.hangsOnImages = true;

  await ctx.startDisposable({ network: 'none' });

  await waitForQuiet();

  ctx.getClock().advance(60 * 60_000 - 1);

  await waitForQuiet();

  const within = await ctx.readHealth();

  ctx.getClock().advance(1);

  await waitForQuiet();

  const over = await ctx.readHealth();

  ctx.fake.hangsOnImages = false;

  ctx.getClock().advance(60_000);

  await waitForQuiet();

  const taken = await ctx.readHealth();

  expect({ within, over, taken }).toStrictEqual({
    within: { isReady: true },
    over: {
      isReady: false,
      issues: [
        {
          key: 'image:kind:1',
          text: 'The sandbox host refused the image kind:1.',
          needsUser: true,
        },
      ],
    },
    taken: { isReady: true },
  });
});

test('it tells of a memory kill that came after a sleep that failed', async () => {
  const ctx = setupTest();

  const desk = await ctx.startPersistent({ network: 'none' });
  const box = await desk.open('k');

  ctx.fake.at = (moment) =>
    moment === 'sleep' ? Promise.reject(new Error('the runtime is busy')) : Promise.resolve();

  await box.close();

  ctx.fake.at = () => Promise.resolve();
  ctx.fake.memoryKills = 1;

  await ctx.remove(desk, 'k');
  await ctx.cleanUp();

  expect(ctx.lines.map((line) => [line['event'], line['kills']])).toStrictEqual([
    ['sandboxes.memory_kill', 1],
  ]);
});

test('it refuses at start a kind with public network when it got no proxies for it', async () => {
  const ctx = setupTest();

  const lane = sandboxes.disposable({
    name: 'lane',
    image: 'kind:1',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 2048 },
    network: 'public',
  });

  const starting = startTestHost({
    features: [buildVisitFeature({ lane })],
    services: [sandboxes.create({ runtime: ctx.fake.runtime, onFailure: () => {} })],
  });

  await expect(starting).rejects.toThrow(/kinds\.lane has public network, .* no guestProxies/u);
});
