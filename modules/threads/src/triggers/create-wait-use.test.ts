import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { ActionOrigin, Actor, Scope, SubjectRef, WiredTx, WriteTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { timers } from '@heynixie/timers';
import { z } from 'zod';
import { THREADS_MIGRATIONS } from '../schema/threads-migrations.ts';
import { buildChores } from '../test-utils/build-chores.ts';
import type { ChoresScope } from '../test-utils/build-chores.ts';
import { buildClock } from '../test-utils/build-clock.ts';
import { buildLetters } from '../test-utils/build-letters.ts';
import type { Letter } from '../test-utils/build-letters.ts';
import { threads } from '../threads.ts';
import type { BrokenWait, Fired, StoppedWait, ThreadsTables } from '../types.ts';

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const letters: Letter[] = [];
  const broken: BrokenWait[] = [];
  const fired: Fired[] = [];
  const stopped: StoppedWait[] = [];

  const script: {
    workOn: (heard: readonly string[]) => 'over' | 'goes-on';
    beforeWork?: () => Promise<void>;
    cutLetters?: () => void;
    cutClock?: () => void;
    cutTell?: () => void;
    checkPond?: () => string | null;
    isPaused?: () => boolean;
    onPicked?: (tx: WriteTx<ChoresScope>) => Promise<void>;
    mayStop?: (by: Pick<ActionOrigin, 'actor' | 'cause'>) => boolean;
  } = { workOn: () => 'over' };

  // The capabilities table, by kind. A row names a trigger only while its feature is installed, as
  // the distribution's table does, since start refuses a row that nothing installs.
  const columns = new Map<string, string[]>([
    ['chores', ['chores.create', 'letters.arrived', 'clock.daily', 'pond.frogs']],
  ]);

  const installed = { hasChores: true, hasLetters: true, isPondStrict: false };

  interface PondScope extends Scope {
    readonly name: 'pond';
    readonly tables: object;
    readonly subjects: never;
  }

  // A fourth source, which only this file knows.
  const buildPond = () => {
    const checkPond = script.checkPond;
    const frogs = threads.messages.type({ value: z.object({ count: z.int() }) });

    const offers = {
      frogs: {
        description: 'Frogs come.',
        match: installed.isPondStrict
          ? z.object({ pond: z.string() })
          : z.object({
              pond: z.string().optional(),
              depth: z.custom<number>((value) => typeof value === 'number').optional(),
              bank: z.string().meta({ id: 'shore' }).optional(),
              beach: z.string().meta({ id: 'shore' }).optional(),
            }),
        whileRunning: 'count',
        message: frogs,
      },
    } as const;

    const kit = defineFeature<object>()({
      name: 'pond',
      subjects: {},
      migrations: [],
      uses: {
        threads: threads.messages.use({ frogs }),
        triggers: threads.triggers.offer<PondScope, typeof offers>({
          offers,
          onWaitStopped: (_tx, wait) => {
            stopped.push(wait);

            return Promise.resolve();
          },
          ...(checkPond === undefined ? {} : { checkWait: () => Promise.resolve(checkPond()) }),
        }),
      },
    });

    return {
      feature: kit.feature({ operations: {} }),
      come: (wired: WiredTx, key: string, isLast?: (waitID: string) => boolean) =>
        kit.uses.triggers.fire(wired, 'frogs', {
          atMs: Date.UTC(2031, 1, 3),
          isMatch: () => true,
          message: { key, value: { count: 3 } },
          ...(isLast === undefined ? {} : { isLast }),
        }),
      mayStop: kit.uses.triggers.mayStop,
    };
  };

  const buildThreads = () =>
    threads.create({
      actorID: assistant.id,
      userID: user.id,
      operationsFor: (kind) =>
        (columns.get(kind) ?? []).filter(
          (name) => installed.hasLetters || !name.startsWith('letters.'),
        ),
      isKindNamed: () => true,
      wakeLimit: { times: 4, tells: 'home' },
    });

  const buildAll = () => withThreads(buildThreads());

  const withThreads = (threadsService: ReturnType<typeof buildThreads>) => ({
    threads: threadsService,
    chores: buildChores({
      workOn: (heard) => script.workOn(heard),
      beforeWork: () => script.beforeWork?.() ?? Promise.resolve(),
      onBroken: (one) => {
        script.cutTell?.();
        broken.push(one);
      },
      isPaused: () => script.isPaused?.() ?? false,
      onPicked: (tx, one) => {
        fired.push(one);

        return script.onPicked?.(tx) ?? Promise.resolve();
      },
      ...(script.mayStop === undefined ? {} : { mayStop: script.mayStop }),
    }),
    letters: buildLetters({
      readLetters: () => letters,
      beforeCommit: () => script.cutLetters?.(),
    }),
    clock: buildClock({ beforeCommit: () => script.cutClock?.() }),
    pond: buildPond(),
    services: [threadsService, timers.create()],
  });

  const current = { parts: buildAll() };

  const listFeatures = () => [
    ...(installed.hasChores ? [current.parts.chores.feature] : []),
    current.parts.clock,
    current.parts.pond.feature,
    ...(installed.hasLetters ? [current.parts.letters] : []),
  ];

  const first = await startTestHost({
    features: listFeatures(),
    services: current.parts.services,
    actors: [user, assistant],
    startMs: Date.UTC(2031, 1, 3),
  });

  const running = { host: first };

  const act = (operation: string, input: unknown) =>
    running.host.capability().actByName(operation, input);

  const inChores = <T>(work: (tx: WriteTx<ChoresScope>) => Promise<T>) =>
    running.host.write(current.parts.chores.feature, work);

  return {
    letters,
    broken,
    fired,
    stopped,
    script,
    columns,
    clock: first.clock,
    act,

    // Acts as the assistant, for the cause given, such as a thread whose run is narrowed.
    actFor: (cause: readonly SubjectRef[], operation: string, input: unknown) =>
      running.host.host
        .capability(assistant, ['chores.create'], { cause })
        .actByName(operation, input),
    create: async (input: object): Promise<string> => {
      const made = await act('chores.create', input);

      if (made.kind !== 'done') {
        throw new Error(`no chore was made: ${JSON.stringify(made)}`);
      }

      return z.object({ choreID: z.string() }).parse(made.value).choreID;
    },

    // Opens a chores thread with a run narrowed to the names given.
    openNarrowed: (threadID: string, operations: readonly string[]) =>
      inChores(async (tx) => {
        const parts = current.parts.chores;

        await parts.work.open(tx.wired, { id: threadID, cause: [] });

        await parts.work.begin(tx.wired, threadID, {
          run: tx.newSubject('chores.run'),
          operations,
        });
      }),
    endThread: (threadID: string) =>
      inChores((tx) => current.parts.chores.work.finish(tx.wired, threadID, { leave: 'ended' })),
    stopCause: (choreID: string) =>
      inChores((tx) => tx.stopCause({ type: 'chores.chore', id: choreID })),
    tellThread: (threadID: string, words: string) =>
      inChores((tx) =>
        current.parts.chores.messages.deliver(tx.wired, threadID, 'text', {
          key: words,
          value: { text: words },

          wake: true,
        }),
      ),
    readChores: () =>
      running.host.read(current.parts.chores.feature, (tx) => current.parts.chores.readChores(tx)),
    readHeard: () =>
      running.host.read(current.parts.chores.feature, (tx) => current.parts.chores.readHeard(tx)),
    readWait: (key: string) =>
      running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.chores.waits.read(tx.wired, key),
      ),
    readWaitState: (id: string) =>
      running.host.read(current.parts.chores.feature, (tx) =>
        tx.readSubjectState({ type: 'threads.wait', id }),
      ),
    readWaitID: async (key: string): Promise<string> => {
      const wait = await running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.chores.waits.read(tx.wired, key),
      );

      return wait?.waitID ?? 'no wait';
    },
    readHeardKeys: () =>
      running.host.store.withReadTransaction((tx) =>
        buildOwner<ThreadsTables>('threads', THREADS_MIGRATIONS)
          .toTables(tx)
          .selectFrom('threads_heard')
          .selectAll()
          .execute(),
      ),
    readWaiting: (threadID: string) =>
      running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.chores.work.readWaiting(tx.wired, threadID),
      ),
    readTriggers: (threadID: string) =>
      running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.threads.readTriggers(tx.wired, threadID),
      ),
    readPicked: () => running.host.readKindPayloads('chores.picked'),
    readCancelled: () => running.host.readKindPayloads('clock.cancelled'),
    readWorkerFailures: () => running.host.readKindPayloads('kernel.worker-failed'),
    firePond: (key: string, isLast?: (waitID: string) => boolean) =>
      running.host.host.writePorts((wired) => current.parts.pond.come(wired, key, isLast)),

    // Whether the pond may let the actor change a wait for one of its triggers.
    readMayStop: (waitID: string, actorID: string) =>
      running.host.read(current.parts.pond.feature, (tx) =>
        current.parts.pond.mayStop(tx.wired, waitID, {
          actor: { id: actorID, label: actorID },
          cause: [],
          mayUse: () => true,
        }),
      ),
    setPondWait: (tx: WriteTx<ChoresScope>, key: string) =>
      current.parts.chores.waits.set(tx.wired, {
        key,
        when: { on: 'pond.frogs', match: { pond: 'east' } },
        cause: [],
      }),
    stopWait: (tx: WriteTx<ChoresScope>, key: string) =>
      current.parts.chores.waits.stop(tx.wired, key),
    runPoll: () => running.host.runWorker('letters.poll'),
    runTimers: () => running.host.runWorker('timers.due-timers'),
    runChores: () => running.host.runWorker('threads.chores-1'),
    runWaits: () => running.host.runWorker('threads.waits'),
    runWorker: (name: string) => running.host.runWorker(name),

    // Moves the clock on, then every source looks once, then the chores step until they rest.
    pass: async (afterMs = 0) => {
      first.clock.advance(afterMs);

      await running.host.runWorker('timers.due-timers');

      if (installed.hasLetters) {
        await running.host.runWorker('letters.poll');
      }

      await running.host.runWorker('threads.chores-1');
    },
    restart: async (next?: Partial<typeof installed>) => {
      Object.assign(installed, next);

      current.parts = buildAll();

      running.host = await running.host.restart(listFeatures(), current.parts.services);
    },
  };
}

test('it runs once for one firing of a letter, cut inside the commit', async () => {
  const ctx = await setupTest();

  await ctx.create({ brief: 'File it.', when: { on: 'letters.arrived', match: {} } });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  ctx.script.cutLetters = () => {
    throw new Error('cut');
  };

  const cut = await ctx
    .runPoll()
    .then(() => 'committed')
    .catch((error: unknown) => (error instanceof Error ? error.message : 'threw'));

  const afterCut = await ctx.readChores();

  delete ctx.script.cutLetters;

  await ctx.restart();
  await ctx.pass();

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();
  const failures = await ctx.readWorkerFailures();

  expect({ cut, afterCut, chores, heard, failures }).toStrictEqual({
    cut: 'cut',
    afterCut: [{ choreID: expect.any(String), state: 'open', runs: 0, running: 0 }],
    chores: [{ choreID: expect.any(String), state: 'open', runs: 1, running: 0 }],
    heard: [['File it.', 'letters.arrived {"sender":"robin","subject":"beans"}']],
    failures: [],
  });
});

test('it runs once for one firing of a letter, cut after the commit', async () => {
  const ctx = await setupTest();

  await ctx.create({ brief: 'File it.', when: { on: 'letters.arrived', match: {} } });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.runPoll();
  await ctx.restart();
  await ctx.pass();

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();

  expect({ chores, heard }).toStrictEqual({
    chores: [{ choreID: expect.any(String), state: 'open', runs: 1, running: 0 }],
    heard: [['File it.', 'letters.arrived {"sender":"robin","subject":"beans"}']],
  });
});

test('it runs once for one firing of a letter, cut before the run kept any work', async () => {
  const ctx = await setupTest();

  const held = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();

  await ctx.create({ brief: 'File it.', when: { on: 'letters.arrived', match: {} } });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.runPoll();

  ctx.script.beforeWork = async () => {
    held.resolve(undefined);

    await release.promise;
  };

  const cut = ctx.runChores();

  await held.promise;

  delete ctx.script.beforeWork;

  await ctx.restart();

  release.resolve(undefined);

  await Promise.allSettled([cut]);
  await ctx.pass();

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();

  expect({ chores, heard }).toStrictEqual({
    chores: [{ choreID: expect.any(String), state: 'open', runs: 1, running: 0 }],
    heard: [['File it.', 'letters.arrived {"sender":"robin","subject":"beans"}']],
  });
});

test('it runs once for one firing of a daily time, cut inside the commit', async () => {
  const ctx = await setupTest();

  await ctx.create({ brief: 'Water.', when: { on: 'clock.daily', match: { at: '09:00' } } });

  ctx.script.cutClock = () => {
    throw new Error('cut');
  };

  await ctx.pass(9.5 * 3_600_000);

  delete ctx.script.cutClock;

  await ctx.restart();
  await ctx.pass(3_600_000);

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();

  expect({ chores, heard }).toStrictEqual({
    chores: [{ choreID: expect.any(String), state: 'open', runs: 1, running: 0 }],
    heard: [['Water.', `clock.rang {"atMs":${String(Date.UTC(2031, 1, 3, 9))}}`]],
  });
});

test('it runs once for one firing of a daily time, cut after the commit', async () => {
  const ctx = await setupTest();

  await ctx.create({ brief: 'Water.', when: { on: 'clock.daily', match: { at: '09:00' } } });

  ctx.clock.advance(9.5 * 3_600_000);

  await ctx.runTimers();
  await ctx.restart();
  await ctx.pass();

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();

  expect({ chores, heard }).toStrictEqual({
    chores: [{ choreID: expect.any(String), state: 'open', runs: 1, running: 0 }],
    heard: [['Water.', `clock.rang {"atMs":${String(Date.UTC(2031, 1, 3, 9))}}`]],
  });
});

test('it runs once for one firing of a daily time, cut before the run kept any work', async () => {
  const ctx = await setupTest();

  const held = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();

  await ctx.create({ brief: 'Water.', when: { on: 'clock.daily', match: { at: '09:00' } } });

  ctx.clock.advance(9.5 * 3_600_000);

  await ctx.runTimers();

  ctx.script.beforeWork = async () => {
    held.resolve(undefined);

    await release.promise;
  };

  const cut = ctx.runChores();

  await held.promise;

  delete ctx.script.beforeWork;

  await ctx.restart();

  release.resolve(undefined);

  await Promise.allSettled([cut]);
  await ctx.pass();

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();

  expect({ chores, heard }).toStrictEqual({
    chores: [{ choreID: expect.any(String), state: 'open', runs: 1, running: 0 }],
    heard: [['Water.', `clock.rang {"atMs":${String(Date.UTC(2031, 1, 3, 9))}}`]],
  });
});

test('it starts a clean one-off for each letter, side by side, and leaves out one that does not fit', async () => {
  const ctx = await setupTest();

  ctx.script.workOn = () => 'goes-on';

  await ctx.create({
    brief: 'File it.',
    when: { on: 'letters.arrived', match: { sender: 'robin' } },
  });

  ctx.letters.push(
    { sender: 'robin', subject: 'beans' },
    { sender: 'wren', subject: 'peas' },
    { sender: 'robin', subject: 'kale' },
  );

  await ctx.pass();

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();

  expect({ chores, heard }).toStrictEqual({
    chores: [{ choreID: expect.any(String), state: 'open', runs: 2, running: 2 }],
    heard: [
      ['File it.', 'letters.arrived {"sender":"robin","subject":"beans"}'],
      ['File it.', 'letters.arrived {"sender":"robin","subject":"kale"}'],
    ],
  });
});

test('it skips a time while the last run works', async () => {
  const ctx = await setupTest();

  ctx.script.workOn = () => 'goes-on';

  await ctx.create({ brief: 'Water.', when: { on: 'clock.daily', match: { at: '09:00' } } });
  await ctx.pass(9.5 * 3_600_000);
  await ctx.pass(86_400_000);

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();

  expect({ chores, heard }).toStrictEqual({
    chores: [{ choreID: expect.any(String), state: 'open', runs: 1, running: 1 }],
    heard: [['Water.', `clock.rang {"atMs":${String(Date.UTC(2031, 1, 3, 9))}}`]],
  });
});

test('it delivers a letter while the last run works, since the letter counts', async () => {
  const ctx = await setupTest();

  ctx.script.workOn = () => 'goes-on';

  await ctx.create({
    brief: 'File it.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
  });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass();

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();

  expect({ chores, heard }).toStrictEqual({
    chores: [{ choreID: expect.any(String), state: 'open', runs: 1, running: 1 }],
    heard: [
      [
        'File it.',
        'letters.arrived {"sender":"robin","subject":"beans"}',
        'letters.arrived {"sender":"wren","subject":"peas"}',
      ],
    ],
  });
});

test('it keeps a wait whose feature is not installed, and goes on once it is back', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
  });

  await ctx.restart({ hasLetters: false });

  const gone = await ctx.readWait(choreID);

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();
  await ctx.restart({ hasLetters: true });
  await ctx.pass();

  const back = await ctx.readWait(choreID);
  const heard = await ctx.readHeard();

  expect({ gone: gone?.canFire, back: back?.canFire, heard }).toStrictEqual({
    gone: false,
    back: true,
    heard: [['File it.', 'letters.arrived {"sender":"robin","subject":"beans"}']],
  });
});

test('it refuses a wait that a narrowing leaves out, and names only what the caller may wait for', async () => {
  const ctx = await setupTest();

  const narrowed = await ctx.act('chores.create', {
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
    actions: ['clock.daily'],
  });

  expect(narrowed).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['when', 'on'],
        message: 'That is nothing you can wait for. Wait for one of clock.daily.',
      },
    ],
  });
});

test('it refuses a wait from a run narrowed to no trigger', async () => {
  const ctx = await setupTest();

  const narrowed = await ctx.act('chores.create', {
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
    actions: ['chores.create'],
  });

  expect(narrowed).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['when', 'on'],
        message: "You can't wait for anything from here.",
      },
    ],
  });
});

test('it holds a wait to the run of the thread that sets it, and names only what that run may wait for', async () => {
  const ctx = await setupTest();

  await ctx.openNarrowed('chores/desk', ['chores.create', 'pond.frogs']);

  const refused = await ctx.actFor(
    [{ type: 'threads.thread', id: 'chores/desk' }],
    'chores.create',
    { brief: 'File it.', when: { on: 'letters.arrived', match: {} } },
  );

  expect(refused).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['when', 'on'],
        message: 'That is nothing you can wait for. Wait for one of pond.frogs.',
      },
    ],
  });
});

test('#readTriggers lists what a narrowed run may wait for, and leaves out the rest of its kind', async () => {
  const ctx = await setupTest();

  await ctx.openNarrowed('chores/desk', ['chores.create', 'letters.arrived']);

  const listed = await ctx.readTriggers('chores/desk');

  expect(listed).toStrictEqual([
    {
      on: 'letters.arrived',
      description: 'A letter arrives.',
      match: {
        type: 'object',
        properties: {
          sender: { type: 'string', description: 'Who it is from. Leave it out for anyone.' },
        },
      },
    },
  ]);
});

test('#readTriggers shows a match that no JSON Schema can show as any value', async () => {
  const ctx = await setupTest();

  await ctx.openNarrowed('chores/pond', ['pond.frogs']);

  const listed = await ctx.readTriggers('chores/pond');

  expect(listed).toStrictEqual([{ on: 'pond.frogs', description: 'Frogs come.', match: {} }]);
});

test('#readTriggers lists nothing for a thread that nixie does not know', async () => {
  const ctx = await setupTest();
  const listed = await ctx.readTriggers('chores/nowhere');

  expect(listed).toStrictEqual([]);
});

test('it stops hearing a trigger once the table takes its row away, between the set and the firing', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
  });

  ctx.columns.set('chores', ['chores.create', 'clock.daily', 'pond.frogs']);
  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  const chores = await ctx.readChores();
  const wait = await ctx.readWait(choreID);

  expect({ runs: chores[0]?.runs, canFire: wait?.canFire }).toStrictEqual({
    runs: 0,
    canFire: false,
  });
});

test('it starts a chore from a source that came after everything that waits', async () => {
  const ctx = await setupTest();

  await ctx.create({ brief: 'Count.', when: { on: 'pond.frogs', match: {} } });
  await ctx.firePond('frogs-1');
  await ctx.runChores();

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([['Count.', 'pond.frogs {"count":3}']]);
});

test('it opens one one-off for a key fired twice', async () => {
  const ctx = await setupTest();

  await ctx.create({ brief: 'Count.', when: { on: 'pond.frogs', match: {} } });
  await ctx.firePond('frogs-1');
  await ctx.firePond('frogs-1');
  await ctx.runChores();

  const chores = await ctx.readChores();

  expect(chores).toStrictEqual([
    { choreID: expect.any(String), state: 'open', runs: 1, running: 0 },
  ]);
});

test('it keeps nothing the waiter picked for a thread that refuses the firing, marks the wait, and lets the source go on', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'File it.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
  });

  await ctx.endThread(`chores/${choreID}`);

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();
  await ctx.pass();

  const picked = await ctx.readPicked();
  const wait = await ctx.readWait(choreID);

  expect({ picked, broken: ctx.broken, wait: wait?.broken }).toStrictEqual({
    picked: [],
    broken: [{ key: choreID, waitID: expect.any(String), reason: 'refused' }],
    wait: 'refused',
  });
});

test('it lets the source and other waits go on when the waiter fails to hear of a refused firing, and tells it again at the next refusal', async () => {
  const ctx = await setupTest();

  const refusingID = await ctx.create({
    brief: 'File it.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
  });

  await ctx.create({ brief: 'Sort it.', when: { on: 'letters.arrived', match: {} } });
  await ctx.endThread(`chores/${refusingID}`);

  ctx.script.cutTell = () => {
    throw new Error('cut');
  };

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  const untold = await ctx.readWait(refusingID);

  delete ctx.script.cutTell;
  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass();

  const heard = await ctx.readHeard();
  const told = await ctx.readWait(refusingID);

  expect({ heard, untold: untold?.broken, told: told?.broken, broken: ctx.broken }).toStrictEqual({
    heard: [
      ['Sort it.', 'letters.arrived {"sender":"robin","subject":"beans"}'],
      ['Sort it.', 'letters.arrived {"sender":"wren","subject":"peas"}'],
    ],
    untold: null,
    told: 'refused',
    broken: [{ key: refusingID, waitID: expect.any(String), reason: 'refused' }],
  });
});

test('it refuses a wrong name or match before anything is kept, with what would do', async () => {
  const ctx = await setupTest();

  const wrongName = await ctx.act('chores.create', {
    brief: 'File it.',
    when: { on: 'mail.came', match: {} },
  });

  const wrongMatch = await ctx.act('chores.create', {
    brief: 'Water.',
    when: { on: 'clock.daily', match: { at: 'nine' } },
  });

  const chores = await ctx.readChores();

  expect({ wrongName, wrongMatch, chores }).toStrictEqual({
    wrongName: {
      kind: 'invalid',
      issues: [
        {
          path: ['when', 'on'],
          message:
            'That is nothing you can wait for. Wait for one of letters.arrived, clock.daily, pond.frogs.',
        },
      ],
    },
    wrongMatch: {
      kind: 'invalid',
      issues: [
        {
          path: ['when', 'match'],
          message: expect.stringContaining("clock.daily can't match that: at Invalid string"),
        },
      ],
    },
    chores: [],
  });
});

test('it refuses a wait in the words of the feature that offers its trigger, and keeps nothing', async () => {
  const ctx = await setupTest();

  ctx.script.checkPond = () => 'The pond is dry. Wait for rain first.';

  await ctx.restart();

  const refused = await ctx.act('chores.create', {
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: { pond: 'east' } },
  });

  const chores = await ctx.readChores();

  expect({ refused, chores }).toStrictEqual({
    refused: {
      kind: 'invalid',
      issues: [{ path: ['when', 'match'], message: 'The pond is dry. Wait for rain first.' }],
    },
    chores: [],
  });
});

test('it refuses a change to a wait in the words of the feature that offers its trigger, and keeps the wait as it was', async () => {
  const ctx = await setupTest();

  const dry = { isDry: false };

  ctx.script.checkPond = () => (dry.isDry ? 'The pond is dry. Wait for rain first.' : null);

  await ctx.restart();

  const choreID = await ctx.create({
    brief: 'Count them.',
    when: { on: 'clock.daily', match: { at: '09:00' } },
  });

  const before = await ctx.readWait(choreID);

  dry.isDry = true;

  const refused = await ctx.act('chores.change', {
    choreID,
    when: { on: 'pond.frogs', match: { pond: 'east' } },
  });

  const after = await ctx.readWait(choreID);
  const cancelled = await ctx.readCancelled();

  expect({ refused, after, cancelled }).toStrictEqual({
    refused: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { reason: 'The pond is dry. Wait for rain first.' },
    },
    after: before,
    cancelled: [],
  });
});

test('it never asks the feature that offers a trigger about a match of the wrong shape', async () => {
  const ctx = await setupTest();

  const asked: string[] = [];

  ctx.script.checkPond = () => {
    asked.push('pond');

    return null;
  };

  await ctx.restart();

  await ctx.act('chores.create', {
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: { pond: 7 } },
  });

  expect(asked).toStrictEqual([]);
});

test('it stops a wait that hears its last firing, tells its waiter that it is the last, and tells its source', async () => {
  const ctx = await setupTest();

  const spentID = await ctx.create({
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: { pond: 'east' } },
  });

  const keptID = await ctx.create({
    brief: 'Count again.',
    when: { on: 'pond.frogs', match: { pond: 'west' } },
  });

  const spentWaitID = await ctx.readWaitID(spentID);
  const kept = await ctx.readWait(keptID);

  await ctx.firePond('dusk', (waitID) => waitID === spentWaitID);

  const chores = await ctx.readChores();
  const after = await ctx.readWait(spentID);
  const still = await ctx.readWait(keptID);

  expect({
    fired: ctx.fired.map((one) => ({ key: one.key, isLast: one.isLast })),
    stopped: ctx.stopped,
    states: Object.fromEntries(chores.map((chore) => [chore.choreID, chore.state])),
    after,
    still,
  }).toStrictEqual({
    fired: [
      { key: spentID, isLast: true },
      { key: keptID, isLast: false },
    ],
    stopped: [{ waitID: spentWaitID, on: 'pond.frogs', match: { pond: 'east' } }],
    states: { [spentID]: 'ended', [keptID]: 'open' },
    after: null,
    still: kept,
  });
});

test('it stops a wait whose waiter let its last firing go by', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: {} },
  });

  ctx.script.isPaused = () => true;

  await ctx.firePond('dusk', () => true);

  const wait = await ctx.readWait(choreID);
  const chores = await ctx.readChores();

  expect({ wait, runs: chores.map((chore) => chore.runs) }).toStrictEqual({
    wait: null,
    runs: [0],
  });
});

test('it keeps the wait its waiter set again while it heard its last firing', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: { pond: 'west' } },
  });

  ctx.script.onPicked = async (tx) => {
    await ctx.setPondWait(tx, choreID);
  };

  await ctx.firePond('dusk', () => true);

  const wait = await ctx.readWait(choreID);

  expect({ wait, stopped: ctx.stopped }).toStrictEqual({
    wait: {
      waitID: expect.any(String),
      on: 'pond.frogs',
      match: { pond: 'east' },
      canFire: true,
      broken: null,
      comesOnce: false,
      nextAtMs: null,
    },
    stopped: [],
  });
});

test('it tells the source once of a wait that its waiter stopped while it heard its last firing', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: {} },
  });

  ctx.script.onPicked = (tx) => ctx.stopWait(tx, choreID);

  await ctx.firePond('dusk', () => true);

  expect(ctx.stopped.map((wait) => wait.on)).toStrictEqual(['pond.frogs']);
});

test('it keeps a wait whose thread refused its last firing, and marks it broken', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Count them.',
    ongoing: true,
    when: { on: 'pond.frogs', match: {} },
  });

  await ctx.endThread(`chores/${choreID}`);
  await ctx.firePond('dusk', () => true);

  const wait = await ctx.readWait(choreID);

  expect({ broken: wait?.broken, stopped: ctx.stopped }).toStrictEqual({
    broken: 'refused',
    stopped: [],
  });
});

test('it marks a wait broken, and tells its waiter, when the table took its row away before its last firing', async () => {
  const ctx = await setupTest();
  const missedID = await ctx.create({ brief: 'Count.', when: { on: 'pond.frogs', match: {} } });
  const keptID = await ctx.create({ brief: 'Count.', when: { on: 'pond.frogs', match: {} } });
  const missed = await ctx.readWaitID(missedID);

  ctx.columns.set('chores', ['chores.create']);

  await ctx.firePond('dusk', (waitID) => waitID === missed);

  ctx.columns.set('chores', ['chores.create', 'pond.frogs']);

  await ctx.runWaits();

  const [last, kept] = [await ctx.readWait(missedID), await ctx.readWait(keptID)];

  expect({ told: ctx.broken, last: last?.broken, kept: kept?.broken }).toStrictEqual({
    told: [{ key: missedID, waitID: missed, reason: 'missed' }],
    last: 'missed',
    kept: null,
  });
});

test('it leaves the wait alone when a linked chore is forgotten during a restart', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
  });

  await ctx.restart({ hasLetters: false });

  const forgotten = await ctx.act('chores.forget', { choreID });

  expect(forgotten).toMatchObject({ kind: 'done', value: { erasedEvents: 1 } });

  await ctx.runWaits();

  const before = [...ctx.broken];

  await ctx.restart({ hasLetters: true });
  await ctx.runWaits();

  const standing = await ctx.readWait(choreID);

  expect(standing).toMatchObject({ on: 'letters.arrived', canFire: true });
  expect(before).toStrictEqual([]);
  expect(ctx.broken).toStrictEqual(before);
});

test('it leaves the wait alone when a linked chore is forgotten', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: { pond: 'east' } },
  });

  const forgotten = await ctx.act('chores.forget', { choreID });

  expect(forgotten).toMatchObject({ kind: 'done', value: { erasedEvents: 1 } });

  await ctx.runWaits();
  await ctx.runWaits();

  const standing = await ctx.readWait(choreID);

  expect(standing).toMatchObject({ match: { pond: 'east' }, canFire: true });
  expect(ctx.broken).toStrictEqual([]);
});

test('it stops the source once and tells the absent waiter once when it returns', async () => {
  const ctx = await setupTest();

  const key = await ctx.create({
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: { pond: 'east' } },
  });

  const waitID = await ctx.readWaitID(key);

  await ctx.restart({ hasChores: false });

  const forgotten = await ctx.act('kernel.forget', {
    subject: { type: 'threads.wait', id: waitID },
  });

  await ctx.runWaits();
  await ctx.restart();
  await ctx.runWaits();

  expect(ctx.stopped).toStrictEqual([{ waitID, on: 'pond.frogs', match: undefined }]);
  expect(ctx.broken).toStrictEqual([]);

  await ctx.restart({ hasChores: true });
  await ctx.runWaits();
  await ctx.restart();
  await ctx.runWaits();

  const state = await ctx.readWaitState(waitID);

  expect({ result: forgotten.kind, state, broken: ctx.broken, stopped: ctx.stopped }).toStrictEqual(
    {
      result: 'done',
      state: 'erased',
      broken: [{ key, waitID, reason: 'forgotten' }],
      stopped: [{ waitID, on: 'pond.frogs', match: undefined }],
    },
  );
});

test('it keeps a forgotten wait erased while its source is away and when the source returns', async () => {
  const ctx = await setupTest();

  const key = await ctx.create({
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
  });

  const waitID = await ctx.readWaitID(key);

  await ctx.restart({ hasLetters: false });

  const forgotten = await ctx.act('kernel.forget', {
    subject: { type: 'threads.wait', id: waitID },
  });

  await ctx.runWaits();

  const away = await ctx.readWaitState(waitID);

  await ctx.restart({ hasLetters: true });
  await ctx.runWaits();
  await ctx.restart();
  await ctx.runWaits();

  const back = await ctx.readWaitState(waitID);

  expect({ result: forgotten.kind, away, back, broken: ctx.broken }).toStrictEqual({
    result: 'done',
    away: 'erased',
    back: 'erased',
    broken: [{ key, waitID, reason: 'forgotten' }],
  });
});

test('it skips the warning when another wait has taken the forgotten one’s place', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: { pond: 'east' } },
  });

  const waitID = await ctx.readWaitID(choreID);

  const forgotten = await ctx.act('kernel.forget', {
    subject: { type: 'threads.wait', id: waitID },
  });

  expect(forgotten).toMatchObject({ kind: 'done', value: { erasedEvents: 1 } });

  const standing = await ctx.readWait(choreID);

  expect(standing).toBeNull();

  await ctx.act('chores.change', { choreID, when: { on: 'clock.daily', match: { at: '18:00' } } });
  await ctx.runWaits();

  const wait = await ctx.readWait(choreID);

  expect(wait?.on).toBe('clock.daily');
  expect(wait?.waitID).not.toBe(waitID);
  expect(ctx.stopped).toStrictEqual([{ waitID, on: 'pond.frogs', match: undefined }]);
  expect(ctx.broken).toStrictEqual([]);
});

test('it tells the source the original match when a wait stops after its chore is forgotten', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: { pond: 'east' } },
  });

  const waitID = await ctx.readWaitID(choreID);
  const forgotten = await ctx.act('chores.forget', { choreID });

  expect(forgotten).toMatchObject({ kind: 'done', value: { erasedEvents: 1 } });

  await ctx.act('chores.stop', { choreID });

  expect(ctx.stopped).toStrictEqual([{ waitID, on: 'pond.frogs', match: { pond: 'east' } }]);
});

test('#mayStop lets only the user change a wait whose waiter says nothing', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: {} },
  });

  const waitID = await ctx.readWaitID(choreID);
  const byUser = await ctx.readMayStop(waitID, 'user');
  const byAssistant = await ctx.readMayStop(waitID, 'assistant');

  expect({ byUser, byAssistant }).toStrictEqual({ byUser: true, byAssistant: false });
});

test('#mayStop asks the waiter who may change its wait', async () => {
  const ctx = await setupTest();

  ctx.script.mayStop = (by) => by.actor.id === 'assistant';

  await ctx.restart();

  const choreID = await ctx.create({
    brief: 'Count them.',
    when: { on: 'pond.frogs', match: {} },
  });

  const waitID = await ctx.readWaitID(choreID);
  const byUser = await ctx.readMayStop(waitID, 'user');
  const byAssistant = await ctx.readMayStop(waitID, 'assistant');

  expect({ byUser, byAssistant }).toStrictEqual({ byUser: false, byAssistant: true });
});

test("#mayStop lets nobody change a wait for another feature's trigger, or one nixie does not know", async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Water.',
    when: { on: 'clock.daily', match: { at: '09:00' } },
  });

  const waitID = await ctx.readWaitID(choreID);
  const other = await ctx.readMayStop(waitID, 'user');
  const unknown = await ctx.readMayStop('no-such-wait', 'user');

  expect({ other, unknown }).toStrictEqual({ other: false, unknown: false });
});

test('it refuses a wrong match for a trigger whose match no JSON Schema can show', async () => {
  const ctx = await setupTest();

  const wrongMatch = await ctx.act('chores.create', {
    brief: 'Count.',
    when: { on: 'pond.frogs', match: { depth: 'deep' } },
  });

  expect(wrongMatch).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['when', 'match'],
        message: expect.stringContaining("pond.frogs can't match that: depth Invalid input"),
      },
    ],
  });
});

test('it refuses a wrong match for a trigger whose match has two fields that share a schema ID', async () => {
  const ctx = await setupTest();

  const wrongMatch = await ctx.act('chores.create', {
    brief: 'Count.',
    when: { on: 'pond.frogs', match: { bank: 3 } },
  });

  expect(wrongMatch).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['when', 'match'],
        message:
          "pond.frogs can't match that: bank Invalid input: expected string, received number.",
      },
    ],
  });
});

test.each([
  [
    'an end less than a minute away',
    { untilMs: Date.UTC(2031, 1, 3, 0, 0, 30) },
    'untilMs',
    'That end is less than a minute away. Set an end at least a minute from now, or leave it out.',
  ],
  [
    'an end that has passed',
    { untilMs: Date.UTC(2031, 1, 2) },
    'untilMs',
    'That end is less than a minute away. Set an end at least a minute from now, or leave it out.',
  ],
  [
    'a window under a minute',
    { windowMs: 10_000 },
    'windowMs',
    'That window is shorter than a minute. Set a window of a minute or more, or leave it out.',
  ],
  [
    'a window longer than the time to the end',
    { windowMs: 10 * 60_000, untilMs: Date.UTC(2031, 1, 3, 0, 5) },
    'windowMs',
    'That window runs past the end. Set a window no longer than the time to the end, or a later end.',
  ],
])(
  'it refuses %s before anything is kept, with what would do',
  async (_case, timing, field, message) => {
    const ctx = await setupTest();

    const refused = await ctx.act('chores.create', {
      brief: 'File it.',
      when: { on: 'letters.arrived', match: {} },
      ...timing,
    });

    const chores = await ctx.readChores();

    expect({ refused, chores }).toStrictEqual({
      refused: { kind: 'invalid', issues: [{ path: [field], message }] },
      chores: [],
    });
  },
);

test('it takes a short end with no window, since no default window runs past it', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
    untilMs: Date.UTC(2031, 1, 3, 0, 2),
  });

  const wait = await ctx.readWait(choreID);

  expect(wait).toStrictEqual({
    waitID: expect.any(String),
    on: 'letters.arrived',
    match: {},
    canFire: true,
    broken: null,
    comesOnce: false,
    nextAtMs: null,
  });
});

test('it hears nothing for a wait whose cause was stopped', async () => {
  const ctx = await setupTest();

  const made = await ctx.actFor([{ type: 'chores.chore', id: 'errand' }], 'chores.create', {
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
  });

  await ctx.stopCause('errand');

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  const chores = await ctx.readChores();

  expect({ made: made.kind, runs: chores.map((chore) => chore.runs) }).toStrictEqual({
    made: 'done',
    runs: [0],
  });
});

test('it leaves a waiting match in place when a linked item is forgotten', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
  });

  const forgotten = await ctx.act('chores.forget', { choreID });

  expect(forgotten).toMatchObject({ kind: 'done', value: { erasedEvents: 1 } });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  const chores = await ctx.readChores();
  const wait = await ctx.readWait(choreID);

  expect({ runs: chores.map((chore) => chore.runs), wait }).toStrictEqual({
    runs: [1],
    wait: expect.objectContaining({ canFire: true }),
  });
});

test('it delivers news inside the window at once and wakes for it once the window passes, then nothing after the end', async () => {
  const ctx = await setupTest();

  await ctx.create({
    brief: 'Read them.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
    windowMs: 2 * 3_600_000,
    untilMs: Date.UTC(2031, 1, 3, 10),
  });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass(3_600_000);

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(3_600_000);

  const inWindow = await ctx.readHeard();

  await ctx.pass(3_600_000);

  const afterWindow = await ctx.readHeard();

  ctx.letters.push({ sender: 'kit', subject: 'kale' });

  await ctx.pass(10 * 3_600_000);

  const afterEnd = await ctx.readHeard();

  expect({ inWindow, afterWindow, afterEnd }).toStrictEqual({
    inWindow: [['Read them.', 'letters.arrived {"sender":"robin","subject":"beans"}']],
    afterWindow: [
      [
        'Read them.',
        'letters.arrived {"sender":"robin","subject":"beans"}',
        'letters.arrived {"sender":"wren","subject":"peas"}',
      ],
    ],
    afterEnd: [
      [
        'Read them.',
        'letters.arrived {"sender":"robin","subject":"beans"}',
        'letters.arrived {"sender":"wren","subject":"peas"}',
      ],
    ],
  });
});

test('it wakes once for two letters of one look, and at once for a third after the window', async () => {
  const ctx = await setupTest();

  await ctx.create({
    brief: 'Read them.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
    windowMs: 15 * 60_000,
  });

  ctx.letters.push({ sender: 'robin', subject: 'beans' }, { sender: 'robin', subject: 'peas' });

  await ctx.pass();

  const afterLook = await ctx.readChores();

  await ctx.pass(16 * 60_000);

  const afterWindow = await ctx.readChores();

  ctx.letters.push({ sender: 'robin', subject: 'kale' });

  await ctx.pass(3 * 60_000);

  const afterThird = await ctx.readChores();
  const heard = await ctx.readHeard();

  expect({
    runs: [afterLook, afterWindow, afterThird].map((chores) => chores[0]?.runs),
    heard,
  }).toStrictEqual({
    runs: [1, 1, 2],
    heard: [
      [
        'Read them.',
        'letters.arrived {"sender":"robin","subject":"beans"}',
        'letters.arrived {"sender":"robin","subject":"peas"}',
        'letters.arrived {"sender":"robin","subject":"kale"}',
      ],
    ],
  });
});

test('it holds a letter of the next look back until the window of the first look ends', async () => {
  const ctx = await setupTest();

  await ctx.create({
    brief: 'Read them.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
    windowMs: 15 * 60_000,
  });

  ctx.letters.push({ sender: 'robin', subject: 'beans' }, { sender: 'robin', subject: 'peas' });

  await ctx.pass();

  ctx.letters.push({ sender: 'robin', subject: 'kale' });

  await ctx.pass(14 * 60_000);

  const inWindow = await ctx.readChores();

  await ctx.pass(60_000);

  const afterWindow = await ctx.readChores();

  expect([inWindow, afterWindow].map((chores) => chores[0]?.runs)).toStrictEqual([1, 2]);
});

test.each([
  ['the held wake', ['threads.chores-1', 'letters.poll', 'threads.chores-1']],
  ['the news', ['letters.poll', 'threads.chores-1']],
])(
  'it wakes no wait twice inside its window when news comes as the window ends, and %s is handled first',
  async (_case, workers) => {
    const ctx = await setupTest();

    await ctx.create({
      brief: 'Read them.',
      ongoing: true,
      when: { on: 'letters.arrived', match: {} },
      windowMs: 3_600_000,
    });

    ctx.letters.push({ sender: 'robin', subject: 'beans' });

    await ctx.pass();

    ctx.letters.push({ sender: 'wren', subject: 'peas' });

    await ctx.pass(10 * 60_000);

    ctx.clock.advance(50 * 60_000);
    ctx.letters.push({ sender: 'kit', subject: 'kale' });

    for (const worker of workers) {
      await ctx.runWorker(worker);
    }

    await ctx.pass(59 * 60_000);

    const chores = await ctx.readChores();

    expect(chores.map((chore) => chore.runs)).toStrictEqual([2]);
  },
);

test('it drops the news a window held, and the heard keys, of a wait whose thread ended and whose waiter stopped it', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Read them.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
    windowMs: 3_600_000,
  });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(10 * 60_000);
  await ctx.endThread(`chores/${choreID}`);
  await ctx.act('chores.stop', { choreID });
  await ctx.pass(60 * 60_000);

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();
  const keys = await ctx.readHeardKeys();
  const waiting = await ctx.readWaiting(`chores/${choreID}`);

  expect({ runs: chores.map((chore) => chore.runs), heard, keys, waiting }).toStrictEqual({
    runs: [1],
    heard: [['Read them.', 'letters.arrived {"sender":"robin","subject":"beans"}']],
    keys: [],
    waiting: 0,
  });
});

test('it drops the news a window held of a stopped wait once its thread ends, and its heard keys', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Read them.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
    windowMs: 3_600_000,
  });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(10 * 60_000);
  await ctx.act('chores.stop', { choreID });
  await ctx.endThread(`chores/${choreID}`);
  await ctx.pass(60 * 60_000);

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();
  const keys = await ctx.readHeardKeys();
  const waiting = await ctx.readWaiting(`chores/${choreID}`);

  expect({ runs: chores.map((chore) => chore.runs), heard, keys, waiting }).toStrictEqual({
    runs: [1],
    heard: [['Read them.', 'letters.arrived {"sender":"robin","subject":"beans"}']],
    keys: [],
    waiting: 0,
  });
});

test('it wakes for delivered news after the original letters are forgotten', async () => {
  const ctx = await setupTest();

  await ctx.create({
    brief: 'Read them.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
    windowMs: 3_600_000,
  });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(10 * 60_000);

  const forgotten = await ctx.act('letters.forget', {});

  expect(forgotten).toMatchObject({ kind: 'done', value: { forgotten: 2 } });

  await ctx.pass(60 * 60_000);

  const chores = await ctx.readChores();
  const heard = await ctx.readHeard();

  expect({ runs: chores.map((chore) => chore.runs), heard }).toStrictEqual({
    runs: [2],
    heard: [
      [
        'Read them.',
        'letters.arrived {"sender":"robin","subject":"beans"}',
        'letters.arrived {"sender":"wren","subject":"peas"}',
      ],
    ],
  });
});

test('it lets a thread that wakes for something else read news held by the window', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Read them.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
    windowMs: 2 * 3_600_000,
  });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass(3_600_000);

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(3_600_000);
  await ctx.tellThread(`chores/${choreID}`, 'any news?');
  await ctx.runChores();

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([
    [
      'Read them.',
      'letters.arrived {"sender":"robin","subject":"beans"}',
      'letters.arrived {"sender":"wren","subject":"peas"}',
      'any news?',
    ],
  ]);
});

test('it keeps the news a window held, and its wake, when the wait stops inside the window', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Read them.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
    windowMs: 2 * 3_600_000,
  });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass(3_600_000);

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(3_600_000);
  await ctx.act('chores.stop', { choreID });
  await ctx.pass(3_600_000);

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([
    [
      'Read them.',
      'letters.arrived {"sender":"robin","subject":"beans"}',
      'letters.arrived {"sender":"wren","subject":"peas"}',
    ],
  ]);
});

test('it tells the old source its wait stopped when the wait asks for another trigger', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Water.',
    when: { on: 'clock.daily', match: { at: '09:00' } },
  });

  const before = await ctx.readWait(choreID);

  await ctx.act('chores.change', { choreID, when: { on: 'pond.frogs', match: {} } });

  const after = await ctx.readWait(choreID);

  await ctx.pass(9.5 * 3_600_000);

  const chores = await ctx.readChores();
  const cancelled = await ctx.readCancelled();

  expect({
    isNewWait: after?.waitID !== before?.waitID,
    on: after?.on,
    runs: chores.map((chore) => chore.runs),
    cancelled,
  }).toStrictEqual({
    isNewWait: true,
    on: 'pond.frogs',
    runs: [0],
    cancelled: [{ kind: 'present', payload: { at: '09:00' } }],
  });
});

test('it keeps the wait and tells its source again when the wait asks the same trigger for something else', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Water.',
    when: { on: 'clock.daily', match: { at: '09:00' } },
  });

  const before = await ctx.readWait(choreID);

  await ctx.act('chores.change', { choreID, when: { on: 'clock.daily', match: { at: '18:00' } } });
  await ctx.pass(9.5 * 3_600_000);

  const atNine = await ctx.readChores();

  await ctx.pass(9 * 3_600_000);

  const after = await ctx.readWait(choreID);
  const heard = await ctx.readHeard();

  expect({
    isSameWait: after?.waitID === before?.waitID,
    atNine: atNine[0]?.runs,
    heard,
  }).toStrictEqual({
    isSameWait: true,
    atNine: 0,
    heard: [['Water.', `clock.rang {"atMs":${String(Date.UTC(2031, 1, 3, 18))}}`]],
  });
});

test('it reads a wait past its end as none, and tells its source 7 days later', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Water.',
    when: { on: 'clock.daily', match: { at: '09:00' } },
    untilMs: Date.UTC(2031, 1, 3, 12),
  });

  await ctx.pass(9.5 * 3_600_000);

  const beforeEnd = await ctx.readWait(choreID);

  ctx.clock.advance(3.5 * 3_600_000);

  const wait = await ctx.readWait(choreID);

  await ctx.pass(86_400_000);

  ctx.clock.advance(7 * 86_400_000);

  await ctx.runWaits();

  const chores = await ctx.readChores();
  const cancelled = await ctx.readCancelled();

  expect({
    beforeEnd: beforeEnd?.canFire,
    wait,
    runs: chores.map((chore) => chore.runs),
    cancelled,
  }).toStrictEqual({
    beforeEnd: true,
    wait: null,
    runs: [1],
    cancelled: [{ kind: 'present', payload: { at: '09:00' } }],
  });
});

test.each([
  ['the firing', 'timers.due-timers', 'threads.waits'],
  ['the end', 'threads.waits', 'timers.due-timers'],
])(
  'it hears a time from before the end that comes late, when %s is handled first',
  async (_case, first, second) => {
    const ctx = await setupTest();

    await ctx.create({
      brief: 'Water.',
      when: { on: 'clock.daily', match: { at: '09:00' } },
      untilMs: Date.UTC(2031, 1, 3, 10),
    });

    ctx.clock.advance(11 * 3_600_000);

    await ctx.runWorker(first);
    await ctx.runWorker(second);
    await ctx.runChores();

    const chores = await ctx.readChores();

    expect(chores.map((chore) => chore.runs)).toStrictEqual([1]);
  },
);

test('it marks a wait broken once, when what it asks no longer fits its trigger', async () => {
  const ctx = await setupTest();
  const choreID = await ctx.create({ brief: 'Count.', when: { on: 'pond.frogs', match: {} } });

  await ctx.restart({ isPondStrict: true });
  await ctx.runWaits();
  await ctx.runWaits();

  const wait = await ctx.readWait(choreID);

  expect({ broken: ctx.broken, wait: wait?.broken }).toStrictEqual({
    broken: [{ key: choreID, waitID: expect.any(String), reason: 'match' }],
    wait: 'match',
  });
});

test('it mends a wait that hears a firing once what it asks fits its trigger again', async () => {
  const ctx = await setupTest();
  const choreID = await ctx.create({ brief: 'Count.', when: { on: 'pond.frogs', match: {} } });

  await ctx.restart({ isPondStrict: true });
  await ctx.runWaits();
  await ctx.restart({ isPondStrict: false });
  await ctx.firePond('frogs');

  const wait = await ctx.readWait(choreID);

  expect(wait?.broken).toBeNull();
});

test('it mends a wait once what it asks fits its trigger again, and tells its waiter when it breaks again', async () => {
  const ctx = await setupTest();
  const choreID = await ctx.create({ brief: 'Count.', when: { on: 'pond.frogs', match: {} } });

  await ctx.restart({ isPondStrict: true });
  await ctx.runWaits();
  await ctx.restart({ isPondStrict: false });
  await ctx.runWaits();

  const mended = await ctx.readWait(choreID);

  await ctx.restart({ isPondStrict: true });
  await ctx.runWaits();

  const again = await ctx.readWait(choreID);

  expect({ mended: mended?.broken, again: again?.broken, broken: ctx.broken }).toStrictEqual({
    mended: null,
    again: 'match',
    broken: [
      { key: choreID, waitID: expect.any(String), reason: 'match' },
      { key: choreID, waitID: expect.any(String), reason: 'match' },
    ],
  });
});

test('it marks a wait that a firing mends and its thread then refuses, and tells its waiter of each break', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'Count.',
    ongoing: true,
    when: { on: 'pond.frogs', match: {} },
  });

  await ctx.restart({ isPondStrict: true });
  await ctx.runWaits();
  await ctx.endThread(`chores/${choreID}`);
  await ctx.restart({ isPondStrict: false });
  await ctx.firePond('frogs');

  const wait = await ctx.readWait(choreID);

  expect({ wait: wait?.broken, broken: ctx.broken }).toStrictEqual({
    wait: 'refused',
    broken: [
      { key: choreID, waitID: expect.any(String), reason: 'match' },
      { key: choreID, waitID: expect.any(String), reason: 'refused' },
    ],
  });
});

test('it marks a wait whose source came back and whose thread refuses the first firing, and tells its waiter of each break', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'File it.',
    ongoing: true,
    when: { on: 'letters.arrived', match: {} },
  });

  await ctx.restart({ hasLetters: false });
  await ctx.runWaits();

  ctx.clock.advance(86_400_000);

  await ctx.runWaits();
  await ctx.endThread(`chores/${choreID}`);
  await ctx.restart({ hasLetters: true });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.runPoll();

  const wait = await ctx.readWait(choreID);

  expect({ wait: wait?.broken, broken: ctx.broken }).toStrictEqual({
    wait: 'refused',
    broken: [
      { key: choreID, waitID: expect.any(String), reason: 'source-gone' },
      { key: choreID, waitID: expect.any(String), reason: 'refused' },
    ],
  });
});

test('it marks a wait each time a firing finds what it asks no longer fits, after a firing mended it', async () => {
  const ctx = await setupTest();
  const choreID = await ctx.create({ brief: 'Count.', when: { on: 'pond.frogs', match: {} } });

  await ctx.restart({ isPondStrict: true });
  await ctx.firePond('frogs-1');
  await ctx.restart({ isPondStrict: false });
  await ctx.firePond('frogs-2');
  await ctx.restart({ isPondStrict: true });
  await ctx.firePond('frogs-3');

  const wait = await ctx.readWait(choreID);

  expect({ wait: wait?.broken, broken: ctx.broken }).toStrictEqual({
    wait: 'match',
    broken: [
      { key: choreID, waitID: expect.any(String), reason: 'match' },
      { key: choreID, waitID: expect.any(String), reason: 'match' },
    ],
  });
});

test('it marks a wait broken once its source has gone for an hour, and mends it once the source is back', async () => {
  const ctx = await setupTest();

  const choreID = await ctx.create({
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
  });

  await ctx.restart({ hasLetters: false });
  await ctx.runWaits();

  ctx.clock.advance(3_600_000);

  await ctx.runWaits();

  const gone = await ctx.readWait(choreID);

  await ctx.restart({ hasLetters: true });
  await ctx.runWaits();

  const back = await ctx.readWait(choreID);

  expect({ told: ctx.broken, gone: gone?.broken, back: back?.broken }).toStrictEqual({
    told: [{ key: choreID, waitID: expect.any(String), reason: 'source-gone' }],
    gone: 'source-gone',
    back: null,
  });
});

test('it refuses to start when a trigger has the name of an operation', async () => {
  const rang = threads.messages.type({ value: z.object({}) });

  const offers = {
    ring: { description: 'It rings.', match: z.object({}), whileRunning: 'count', message: rang },
  } as const;

  interface BellsScope extends Scope {
    readonly name: 'bells';
    readonly tables: object;
    readonly subjects: never;
  }

  const kit = defineFeature<object>()({
    name: 'bells',
    subjects: {},
    migrations: [],
    uses: {
      threads: threads.messages.use({ rang }),
      triggers: threads.triggers.offer<BellsScope, typeof offers>({ offers }),
    },
  });

  const bells = kit.feature({
    operations: {
      'bells.ring': kit.operation({
        description: 'Rings the bells.',
        input: z.object({}),
        output: z.null(),
        impact: () => ({
          changesData: false,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Ring', fields: [] }),
        apply: () => ({ kind: 'done', value: null }),
      }),
    },
  });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const starting = startTestHost({ features: [bells], services: [service] });

  await expect(starting).rejects.toThrow(
    'bells.ring names a trigger and an operation; rename one of them',
  );
});

test('it refuses to start when a trigger delivers a message type its feature never declares', async () => {
  const rang = threads.messages.type({ value: z.object({}) });

  const offers = {
    ring: { description: 'It rings.', match: z.object({}), whileRunning: 'count', message: rang },
  } as const;

  interface BellsScope extends Scope {
    readonly name: 'bells';
    readonly tables: object;
    readonly subjects: never;
  }

  const kit = defineFeature<object>()({
    name: 'bells',
    subjects: {},
    migrations: [],
    uses: { triggers: threads.triggers.offer<BellsScope, typeof offers>({ offers }) },
  });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const starting = startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [service],
  });

  await expect(starting).rejects.toThrow(
    'bells offers bells.ring, whose message type no threads.messages.use() of bells declares',
  );
});

test('it refuses to start when a feature waits and runs no threads', async () => {
  interface BellsScope extends Scope {
    readonly name: 'bells';
    readonly tables: object;
    readonly subjects: never;
  }

  const kit = defineFeature<object>()({
    name: 'bells',
    subjects: {},
    migrations: [],
    uses: { waits: threads.triggers.use<BellsScope>({ onFired: () => Promise.resolve(null) }) },
  });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const starting = startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [service],
  });

  await expect(starting).rejects.toThrow(
    "bells waits for triggers and runs no threads; list a threads.runners.use() beside its waits, since a wait hears by its runner's kind of thread",
  );
});

test('it refuses to start when a feature lists two offers of triggers', async () => {
  const rang = threads.messages.type({ value: z.object({}) });

  const offers = {
    ring: { description: 'It rings.', match: z.object({}), whileRunning: 'count', message: rang },
  } as const;

  interface BellsScope extends Scope {
    readonly name: 'bells';
    readonly tables: object;
    readonly subjects: never;
  }

  const kit = defineFeature<object>()({
    name: 'bells',
    subjects: {},
    migrations: [],
    uses: {
      threads: threads.messages.use({ rang }),
      first: threads.triggers.offer<BellsScope, typeof offers>({ offers }),
      second: threads.triggers.offer<BellsScope, typeof offers>({ offers }),
    },
  });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const starting = startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [service],
  });

  await expect(starting).rejects.toThrow('bells lists two offers of triggers; list one');
});

test('it refuses to start when a feature lists two uses of waits', async () => {
  interface BellsScope extends Scope {
    readonly name: 'bells';
    readonly tables: object;
    readonly subjects: never;
  }

  const kit = defineFeature<object>()({
    name: 'bells',
    subjects: {},
    migrations: [],
    uses: {
      first: threads.triggers.use<BellsScope>({ onFired: () => Promise.resolve(null) }),
      second: threads.triggers.use<BellsScope>({ onFired: () => Promise.resolve(null) }),
    },
  });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const starting = startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [service],
  });

  await expect(starting).rejects.toThrow('bells lists two uses of waits; list one');
});
