import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { Actor, Scope, SubjectRef, WiredTx, WriteTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { timers } from '@heynixie/timers';
import { z } from 'zod';
import { UNTOLD_UNTIL_MS } from '../constants.ts';
import { THREADS_MIGRATIONS } from '../schema/threads-migrations.ts';
import { buildChores } from '../test-utils/build-chores.ts';
import type { ChoresScope } from '../test-utils/build-chores.ts';
import { buildClock } from '../test-utils/build-clock.ts';
import { buildLetters } from '../test-utils/build-letters.ts';
import type { Letter } from '../test-utils/build-letters.ts';
import { threads } from '../threads.ts';
import type { StoppedWait, ThreadsTables, When } from '../types.ts';

interface PondScope extends Scope {
  readonly name: 'pond';
  readonly tables: object;
  readonly subjects: never;
}

interface WaitTiming {
  readonly until?: number;
  readonly windowMinutes?: number;
}

async function setupTest() {
  const waitList = z.array(
    z.object({
      triggerID: z.string(),
      on: z.string(),
      match: z.unknown(),
      canFire: z.boolean(),
      broken: z.string().nullable(),
    }),
  );

  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const letters: Letter[] = [];
  const stopped: StoppedWait[] = [];

  // What each step of a thread heard, in the order the steps ran.
  const steps: (readonly string[])[] = [];

  const script: {
    onStep?: () => Promise<void>;
    cutLetters?: () => void;
    cutClock?: () => void;
    checkPond?: () => string | null;
  } = {};

  const columns = new Map<string, string[]>([
    ['chores', ['threads.wait', 'letters.arrived', 'clock.daily', 'pond.frogs']],
  ]);

  const installed = { hasLetters: true, isPondStrict: false };

  // A third source, which only this file knows.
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

  const buildAll = () => {
    const service = threads.create({
      actorID: assistant.id,
      userID: user.id,

      // Start refuses a row that nothing installs, so a row names a trigger only while its feature is.
      operationsFor: (kind) =>
        (columns.get(kind) ?? []).filter(
          (name) => installed.hasLetters || !name.startsWith('letters.'),
        ),
      isKindNamed: () => true,
      wakeLimit: { times: 9 },
    });

    return {
      service,
      chores: buildChores({
        onStep: async (heard) => {
          await script.onStep?.();

          steps.push(heard);
        },
      }),
      letters: buildLetters({
        readLetters: () => letters,
        beforeCommit: () => script.cutLetters?.(),
      }),
      clock: buildClock({ beforeCommit: () => script.cutClock?.() }),
      pond: buildPond(),
      services: [service, timers.create()],
    };
  };

  const current = { parts: buildAll() };

  const listFeatures = () => [
    current.parts.chores.feature,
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

  // Asks for a wait as the thread, which something else of the cause given may have begun.
  const askWait = (
    threadID: string,
    when: When,
    timing: WaitTiming = {},
    cause: readonly SubjectRef[] = [],
  ) =>
    running.host.host
      .capability(assistant, ['threads.wait'], {
        cause: [...cause, { type: 'threads.thread', id: threadID }],
      })
      .actByName('threads.wait', { when, ...timing });

  const listWaits = async () => {
    const listed = await act('threads.list-waits', {});

    return z.object({ value: waitList }).parse(listed).value;
  };

  return {
    letters,
    stopped,
    steps,
    script,
    columns,
    clock: first.clock,
    act,
    askWait,
    listWaits,
    open: (threadID: string) =>
      inChores((tx) => current.parts.chores.work.open(tx.wired, { id: threadID, cause: [] })),
    setWait: async (
      threadID: string,
      when: When,
      timing: WaitTiming = {},
      cause: readonly SubjectRef[] = [],
    ): Promise<string> => {
      const set = await askWait(threadID, when, timing, cause);

      return z.object({ value: z.object({ triggerID: z.string() }) }).parse(set).value.triggerID;
    },
    readWait: async (waitID: string) => {
      const waits = await listWaits();

      const wait = waits.find((one) => one.triggerID === waitID);

      return wait === undefined ? null : { canFire: wait.canFire, broken: wait.broken };
    },

    // Narrows the thread as the run of an older store did.
    writeNarrowedRun: (threadID: string, operations: readonly string[]) =>
      running.host.write(current.parts.service.owner, (tx) =>
        tx.append({
          kind: 'threads.run-began',
          subject: { type: 'threads.thread', id: threadID },
          clear: {
            run: { type: 'chores.run', id: 'run-1' },
            operations: [...operations],
            onlyUses: [],
          },
        }),
      ),

    // Keeps a wait as an older store did for a feature that waited itself, and that no thread hears.
    writeFeatureWait: (when: When, untilMs: number | null = null) =>
      running.host.write(current.parts.service.owner, async (tx) => {
        const subject = tx.newSubject('threads.wait');

        await tx.append({
          kind: 'threads.wait-set',
          subject,
          clear: {
            owner: 'waiter',
            feature: 'chores',
            key: subject.id,
            threadID: null,
            on: when.on,
            kind: 'chores',
            operations: null,
            ceiling: null,
            onlyUses: [],
            cause: [],
            sinceMs: tx.nowMs,
            untilMs,
            windowMs: 0,
          },
          payload: { match: z.json().parse(when.match) },
        });

        return subject.id;
      }),
    finish: (threadID: string) =>
      inChores((tx) => current.parts.chores.work.finish(tx.wired, threadID)),
    stopCause: (cause: SubjectRef) =>
      inChores((tx) => tx.stopCause({ type: 'chores.chore', id: cause.id })),
    tell: (threadID: string, words: string) =>
      inChores((tx) =>
        current.parts.chores.messages.deliver(tx.wired, threadID, 'text', {
          key: words,
          value: { text: words },

          wake: true,
        }),
      ),
    readHeard: () =>
      running.host.read(current.parts.chores.feature, (tx) => current.parts.chores.readHeard(tx)),

    // What a thread hears of a wait of its own that broke.
    formatBroken: (waitID: string, on: string, reason: string) =>
      `threads.wait-broken ${JSON.stringify({ waitID, on, reason })}`,
    readWaitState: (id: string) =>
      running.host.read(current.parts.chores.feature, (tx) =>
        tx.readSubjectState({ type: 'threads.wait', id }),
      ),
    listStored: () =>
      running.host.store.withReadTransaction(async (tx) => {
        const db = buildOwner<ThreadsTables>('threads', THREADS_MIGRATIONS).toTables(tx);

        const waits = await db.selectFrom('threads_waits').select('wait_id').execute();
        const keys = await db.selectFrom('threads_heard').select('key_digest').execute();

        return { waits: waits.map((row) => row.wait_id), heardKeys: keys.length };
      }),
    readWaiting: (threadID: string) =>
      running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.chores.work.readWaiting(tx.wired, threadID),
      ),
    readTriggers: (threadID: string) =>
      running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.service.readTriggers(tx.wired, threadID),
      ),
    readCancelled: () => running.host.readKindPayloads('clock.cancelled'),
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
    runPoll: () => running.host.runWorker('letters.poll'),
    runChores: () => running.host.runWorker('threads.chores-1'),
    runWaits: () => running.host.runWorker('threads.waits'),
    runWorker: (name: string) => running.host.runWorker(name),

    // Moves the clock on, then every source looks once, then the threads step until they rest.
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

test('it delivers a letter once, when the commit that fired it was cut', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  ctx.script.cutLetters = () => {
    throw new Error('cut');
  };

  await expect(ctx.runPoll()).rejects.toThrow('cut');

  await ctx.runChores();

  const afterCut = await ctx.readHeard();

  delete ctx.script.cutLetters;

  await ctx.restart();
  await ctx.pass();

  const heard = await ctx.readHeard();

  expect({ afterCut, heard }).toStrictEqual({
    afterCut: [],
    heard: [['letters.arrived {"sender":"robin","subject":"beans"}']],
  });
});

test('it delivers a daily time once, when the commit that fired it was cut', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'clock.daily', match: { at: '09:00' } });

  ctx.script.cutClock = () => {
    throw new Error('cut');
  };

  await ctx.pass(9.5 * 3_600_000);

  const afterCut = await ctx.readHeard();

  delete ctx.script.cutClock;

  await ctx.restart();
  await ctx.pass(3_600_000);

  const heard = await ctx.readHeard();

  expect({ afterCut, heard }).toStrictEqual({
    afterCut: [],
    heard: [[`clock.rang {"atMs":${String(Date.UTC(2031, 1, 3, 9))}}`]],
  });
});

test('it hears a letter once, when the step that read it was cut before it kept anything', async () => {
  const ctx = await setupTest();

  const held = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.runPoll();

  ctx.script.onStep = async () => {
    held.resolve(undefined);

    await release.promise;
  };

  const cut = ctx.runChores();

  await held.promise;

  delete ctx.script.onStep;

  await ctx.restart();

  release.resolve(undefined);

  await Promise.allSettled([cut]);
  await ctx.pass();

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([['letters.arrived {"sender":"robin","subject":"beans"}']]);
});

test('it leaves out a letter that the wait does not ask for', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'letters.arrived', match: { sender: 'robin' } });

  ctx.letters.push({ sender: 'robin', subject: 'beans' }, { sender: 'wren', subject: 'peas' });

  await ctx.pass();

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([['letters.arrived {"sender":"robin","subject":"beans"}']]);
});

test('it keeps a wait whose source is not installed, and goes on once it is back', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} });

  await ctx.restart({ hasLetters: false });

  const gone = await ctx.readWait(waitID);

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();
  await ctx.restart({ hasLetters: true });
  await ctx.pass();

  const back = await ctx.readWait(waitID);
  const heard = await ctx.readHeard();

  expect({ gone, back, heard }).toStrictEqual({
    gone: { canFire: false, broken: null },
    back: { canFire: true, broken: null },
    heard: [['letters.arrived {"sender":"robin","subject":"beans"}']],
  });
});

test('it holds a wait to what an older store narrowed the run of its thread to, and names only that', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.writeNarrowedRun('chores/a', ['threads.wait', 'pond.frogs']);

  const refused = await ctx.askWait('chores/a', { on: 'letters.arrived', match: {} });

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

test('it refuses a wait from a run that an older store narrowed to no trigger', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.writeNarrowedRun('chores/a', ['threads.wait']);

  const refused = await ctx.askWait('chores/a', { on: 'letters.arrived', match: {} });

  expect(refused).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: ['when', 'on'], message: "You can't wait for anything from here." }],
  });
});

test('#readTriggers lists what a thread may wait for, and leaves out what its run was not given', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.writeNarrowedRun('chores/a', ['threads.wait', 'letters.arrived']);

  const listed = await ctx.readTriggers('chores/a');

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

  ctx.columns.set('chores', ['pond.frogs']);

  await ctx.open('chores/a');

  const listed = await ctx.readTriggers('chores/a');

  expect(listed).toStrictEqual([{ on: 'pond.frogs', description: 'Frogs come.', match: {} }]);
});

test('#readTriggers lists nothing for a thread that nixie does not know', async () => {
  const ctx = await setupTest();
  const listed = await ctx.readTriggers('chores/nowhere');

  expect(listed).toStrictEqual([]);
});

test('it stops hearing a trigger once the table takes its row away, between the set and the firing', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} });

  ctx.columns.set('chores', ['threads.wait', 'clock.daily', 'pond.frogs']);
  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  const wait = await ctx.readWait(waitID);

  expect({ steps: ctx.steps, wait }).toStrictEqual({
    steps: [],
    wait: { canFire: false, broken: null },
  });
});

test('it delivers a key fired twice once', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'pond.frogs', match: {} });
  await ctx.firePond('frogs-1');
  await ctx.firePond('frogs-1');
  await ctx.runChores();

  expect(ctx.steps).toStrictEqual([['pond.frogs {"count":3}']]);
});

test('it hears nothing for a wait whose cause was stopped', async () => {
  const ctx = await setupTest();

  const errand = { type: 'chores.chore', id: 'errand' };

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'pond.frogs', match: {} }, {}, [errand]);
  await ctx.stopCause(errand);
  await ctx.firePond('frogs-1');
  await ctx.runChores();

  expect(ctx.steps).toStrictEqual([]);
});

test('it refuses a wait in the words of the feature that offers its trigger, and keeps nothing', async () => {
  const ctx = await setupTest();

  ctx.script.checkPond = () => 'The pond is dry. Wait for rain first.';

  await ctx.restart();
  await ctx.open('chores/a');

  const refused = await ctx.askWait('chores/a', { on: 'pond.frogs', match: { pond: 'east' } });
  const stored = await ctx.listStored();

  expect({ refused, waits: stored.waits }).toStrictEqual({
    refused: {
      kind: 'invalid',
      issues: [{ path: ['when', 'match'], message: 'The pond is dry. Wait for rain first.' }],
    },
    waits: [],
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
  await ctx.open('chores/a');
  await ctx.askWait('chores/a', { on: 'pond.frogs', match: { pond: 7 } });

  expect(asked).toStrictEqual([]);
});

test.each([
  [
    'a field that no JSON Schema can show',
    { depth: 'deep' },
    expect.stringContaining("pond.frogs can't match that: depth Invalid input"),
  ],
  [
    'a field that shares its schema ID with another',
    { bank: 3 },
    "pond.frogs can't match that: bank Invalid input: expected string, received number.",
  ],
])('it refuses a wrong match for %s', async (_case, match, message) => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const refused = await ctx.askWait('chores/a', { on: 'pond.frogs', match });

  expect(refused).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: ['when', 'match'], message }],
  });
});

test('it stops a wait that hears its last firing, and tells its source', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const spentID = await ctx.setWait('chores/a', { on: 'pond.frogs', match: { pond: 'east' } });
  const keptID = await ctx.setWait('chores/a', { on: 'pond.frogs', match: { pond: 'west' } });

  await ctx.firePond('dusk', (waitID) => waitID === spentID);
  await ctx.runChores();

  const waits = await ctx.listWaits();

  expect({
    steps: ctx.steps,
    stopped: ctx.stopped,
    waits: waits.map((wait) => wait.triggerID),
  }).toStrictEqual({
    steps: [['pond.frogs {"count":3}']],
    stopped: [{ waitID: spentID, on: 'pond.frogs', match: { pond: 'east' } }],
    waits: [keptID],
  });
});

test('it marks a wait broken, and tells its thread, when the table took its row away before its last firing', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const missedID = await ctx.setWait('chores/a', { on: 'pond.frogs', match: { pond: 'east' } });
  const keptID = await ctx.setWait('chores/a', { on: 'pond.frogs', match: { pond: 'west' } });

  ctx.columns.set('chores', ['threads.wait']);

  await ctx.firePond('dusk', (waitID) => waitID === missedID);

  ctx.columns.set('chores', ['threads.wait', 'pond.frogs']);

  await ctx.runWaits();
  await ctx.runChores();

  const missed = await ctx.readWait(missedID);
  const kept = await ctx.readWait(keptID);

  expect({ steps: ctx.steps, missed, kept }).toStrictEqual({
    steps: [[ctx.formatBroken(missedID, 'pond.frogs', 'missed')]],
    missed: { canFire: false, broken: 'missed' },
    kept: { canFire: true, broken: null },
  });
});

test('it tells the source once of a wait that was forgotten, with no match, and erases it', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'pond.frogs', match: { pond: 'east' } });

  await ctx.act('kernel.forget', { subject: { type: 'threads.wait', id: waitID } });

  const listed = await ctx.listWaits();

  await ctx.runWaits();
  await ctx.restart();
  await ctx.runWaits();

  const state = await ctx.readWaitState(waitID);
  const stored = await ctx.listStored();

  expect({ listed, state, waits: stored.waits, stopped: ctx.stopped }).toStrictEqual({
    listed: [],
    state: 'erased',
    waits: [],
    stopped: [{ waitID, on: 'pond.frogs', match: undefined }],
  });
});

test('it keeps a forgotten wait erased while its source is away, and ends it when the source returns', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} });

  await ctx.restart({ hasLetters: false });
  await ctx.act('kernel.forget', { subject: { type: 'threads.wait', id: waitID } });
  await ctx.runWaits();

  const away = await ctx.readWaitState(waitID);

  await ctx.restart({ hasLetters: true });
  await ctx.runWaits();

  const back = await ctx.readWaitState(waitID);
  const stored = await ctx.listStored();

  expect({ away, back, waits: stored.waits }).toStrictEqual({
    away: 'erased',
    back: 'erased',
    waits: [],
  });
});

test("#mayStop lets nobody change a wait for another feature's trigger, or one nixie does not know", async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'clock.daily', match: { at: '09:00' } });
  const other = await ctx.readMayStop(waitID, 'user');
  const unknown = await ctx.readMayStop('no-such-wait', 'user');

  expect({ other, unknown }).toStrictEqual({ other: false, unknown: false });
});

test('it delivers news inside the window at once and wakes for it once the window passes, then nothing after the end', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  await ctx.setWait(
    'chores/a',
    { on: 'letters.arrived', match: {} },
    { windowMinutes: 120, until: Date.UTC(2031, 1, 3, 10) },
  );

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass(3_600_000);

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(3_600_000);

  const inWindow = [...ctx.steps];

  const waiting = await ctx.readWaiting('chores/a');

  await ctx.pass(3_600_000);

  const afterWindow = [...ctx.steps];

  ctx.letters.push({ sender: 'kit', subject: 'kale' });

  await ctx.pass(10 * 3_600_000);

  expect({ inWindow, waiting, afterWindow, afterEnd: ctx.steps }).toStrictEqual({
    inWindow: [['letters.arrived {"sender":"robin","subject":"beans"}']],
    waiting: 1,
    afterWindow: [
      ['letters.arrived {"sender":"robin","subject":"beans"}'],
      ['letters.arrived {"sender":"wren","subject":"peas"}'],
    ],
    afterEnd: [
      ['letters.arrived {"sender":"robin","subject":"beans"}'],
      ['letters.arrived {"sender":"wren","subject":"peas"}'],
    ],
  });
});

test('it wakes once for two letters of one look, and at once for a third after the window', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} }, { windowMinutes: 15 });

  ctx.letters.push({ sender: 'robin', subject: 'beans' }, { sender: 'robin', subject: 'peas' });

  await ctx.pass();
  await ctx.pass(16 * 60_000);

  const afterWindow = [...ctx.steps];

  ctx.letters.push({ sender: 'robin', subject: 'kale' });

  await ctx.pass(3 * 60_000);

  const look = [
    'letters.arrived {"sender":"robin","subject":"beans"}',
    'letters.arrived {"sender":"robin","subject":"peas"}',
  ];

  expect({ afterWindow, afterThird: ctx.steps }).toStrictEqual({
    afterWindow: [look],
    afterThird: [look, ['letters.arrived {"sender":"robin","subject":"kale"}']],
  });
});

test('it holds a letter of the next look back until the window of the first look ends', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} }, { windowMinutes: 15 });

  ctx.letters.push({ sender: 'robin', subject: 'beans' }, { sender: 'robin', subject: 'peas' });

  await ctx.pass();

  ctx.letters.push({ sender: 'robin', subject: 'kale' });

  await ctx.pass(14 * 60_000);

  const inWindow = ctx.steps.length;

  await ctx.pass(60_000);

  expect({ inWindow, afterWindow: ctx.steps.length }).toStrictEqual({
    inWindow: 1,
    afterWindow: 2,
  });
});

test.each([
  ['the held wake', ['threads.chores-1', 'letters.poll', 'threads.chores-1']],
  ['the news', ['letters.poll', 'threads.chores-1']],
])(
  'it wakes no wait twice inside its window when news comes as the window ends, and %s is handled first',
  async (_case, workers) => {
    const ctx = await setupTest();

    await ctx.open('chores/a');
    await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} }, { windowMinutes: 60 });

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

    expect(ctx.steps).toHaveLength(2);
  },
);

test('it drops the news a window held, and the heard keys, of a wait whose thread ended', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} }, { windowMinutes: 60 });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(10 * 60_000);
  await ctx.finish('chores/a');
  await ctx.pass(60 * 60_000);

  const stored = await ctx.listStored();
  const waiting = await ctx.readWaiting('chores/a');

  expect({ steps: ctx.steps, stored, waiting }).toStrictEqual({
    steps: [['letters.arrived {"sender":"robin","subject":"beans"}']],
    stored: { waits: [], heardKeys: 0 },
    waiting: 0,
  });
});

test('it wakes for delivered news after the original letters are forgotten', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} }, { windowMinutes: 60 });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass();

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(10 * 60_000);
  await ctx.act('letters.forget', {});
  await ctx.pass(60 * 60_000);

  expect(ctx.steps).toStrictEqual([
    ['letters.arrived {"sender":"robin","subject":"beans"}'],
    ['letters.arrived {"sender":"wren","subject":"peas"}'],
  ]);
});

test('it lets a thread that wakes for something else read news held by the window', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} }, { windowMinutes: 120 });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass(3_600_000);

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(3_600_000);
  await ctx.tell('chores/a', 'any news?');
  await ctx.runChores();

  expect(ctx.steps).toStrictEqual([
    ['letters.arrived {"sender":"robin","subject":"beans"}'],
    ['letters.arrived {"sender":"wren","subject":"peas"}', 'any news?'],
  ]);
});

test('it keeps the news a window held, and its wake, when the wait stops inside the window', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait(
    'chores/a',
    { on: 'letters.arrived', match: {} },
    { windowMinutes: 120 },
  );

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass(3_600_000);

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(3_600_000);
  await ctx.act('threads.stop-wait', { triggerID: waitID });
  await ctx.pass(3_600_000);

  expect(ctx.steps).toStrictEqual([
    ['letters.arrived {"sender":"robin","subject":"beans"}'],
    ['letters.arrived {"sender":"wren","subject":"peas"}'],
  ]);
});

test('it reads a wait past its end as none, and tells its source 7 days later', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait(
    'chores/a',
    { on: 'clock.daily', match: { at: '09:00' } },
    { until: Date.UTC(2031, 1, 3, 12) },
  );

  await ctx.pass(9.5 * 3_600_000);

  const beforeEnd = await ctx.readWait(waitID);

  ctx.clock.advance(3.5 * 3_600_000);

  const wait = await ctx.readWait(waitID);

  await ctx.pass(86_400_000);

  ctx.clock.advance(7 * 86_400_000);

  await ctx.runWaits();

  const cancelled = await ctx.readCancelled();

  expect({ beforeEnd, wait, steps: ctx.steps.length, cancelled }).toStrictEqual({
    beforeEnd: { canFire: true, broken: null },
    wait: null,
    steps: 1,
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

    await ctx.open('chores/a');

    await ctx.setWait(
      'chores/a',
      { on: 'clock.daily', match: { at: '09:00' } },
      { until: Date.UTC(2031, 1, 3, 10) },
    );

    ctx.clock.advance(11 * 3_600_000);

    await ctx.runWorker(first);
    await ctx.runWorker(second);
    await ctx.runChores();

    expect(ctx.steps).toHaveLength(1);
  },
);

test('it marks a wait broken once, when what it asks no longer fits its trigger, and tells its thread', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'pond.frogs', match: {} });

  await ctx.restart({ isPondStrict: true });
  await ctx.runWaits();
  await ctx.runWaits();
  await ctx.runChores();

  const wait = await ctx.readWait(waitID);

  expect({ steps: ctx.steps, wait }).toStrictEqual({
    steps: [[ctx.formatBroken(waitID, 'pond.frogs', 'match')]],
    wait: { canFire: false, broken: 'match' },
  });
});

test('it mends a wait that hears a firing once what it asks fits its trigger again', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'pond.frogs', match: {} });

  await ctx.restart({ isPondStrict: true });
  await ctx.runWaits();
  await ctx.restart({ isPondStrict: false });
  await ctx.firePond('frogs');

  const wait = await ctx.readWait(waitID);

  expect(wait).toStrictEqual({ canFire: true, broken: null });
});

test('it mends a wait once what it asks fits its trigger again, and tells its thread when it breaks again', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'pond.frogs', match: {} });

  await ctx.restart({ isPondStrict: true });
  await ctx.runWaits();
  await ctx.restart({ isPondStrict: false });
  await ctx.runWaits();

  const mended = await ctx.readWait(waitID);

  await ctx.restart({ isPondStrict: true });
  await ctx.runWaits();
  await ctx.runChores();

  const again = await ctx.readWait(waitID);

  const told = ctx.formatBroken(waitID, 'pond.frogs', 'match');

  expect({ mended, again, steps: ctx.steps }).toStrictEqual({
    mended: { canFire: true, broken: null },
    again: { canFire: false, broken: 'match' },
    steps: [[told, told]],
  });
});

test('it marks a wait each time a firing finds what it asks no longer fits, after a firing mended it', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'pond.frogs', match: {} });

  await ctx.restart({ isPondStrict: true });
  await ctx.firePond('frogs-1');
  await ctx.restart({ isPondStrict: false });
  await ctx.firePond('frogs-2');
  await ctx.restart({ isPondStrict: true });
  await ctx.firePond('frogs-3');
  await ctx.runChores();

  const wait = await ctx.readWait(waitID);

  const told = ctx.formatBroken(waitID, 'pond.frogs', 'match');

  expect({ wait, steps: ctx.steps }).toStrictEqual({
    wait: { canFire: false, broken: 'match' },
    steps: [[told, 'pond.frogs {"count":3}', told]],
  });
});

test('it marks a wait broken once its source has gone for an hour, and mends it once the source is back', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'letters.arrived', match: {} });

  await ctx.restart({ hasLetters: false });
  await ctx.runWaits();

  ctx.clock.advance(3_600_000);

  await ctx.runWaits();

  const gone = await ctx.readWait(waitID);

  await ctx.restart({ hasLetters: true });
  await ctx.runWaits();

  const back = await ctx.readWait(waitID);

  expect({ gone, back }).toStrictEqual({
    gone: { canFire: false, broken: 'source-gone' },
    back: { canFire: true, broken: null },
  });
});

test("it wakes nobody for a feature's own wait from an older store, and hears the rest", async () => {
  const ctx = await setupTest();
  const oldID = await ctx.writeFeatureWait({ on: 'pond.frogs', match: {} });

  await ctx.open('chores/a');

  const waitID = await ctx.setWait('chores/a', { on: 'pond.frogs', match: {} });

  await ctx.firePond('dusk', (id) => id === oldID);
  await ctx.runWaits();
  await ctx.runChores();

  const waits = await ctx.listWaits();
  const stop = await ctx.act('threads.stop-wait', { triggerID: oldID });

  expect({
    steps: ctx.steps,
    waits: waits.map((wait) => wait.triggerID),
    stop: stop.kind,
  }).toStrictEqual({
    steps: [['pond.frogs {"count":3}']],
    waits: [waitID],
    stop: 'refused',
  });
});

test("it checks a feature's own wait from an older store whose source went and whose match no longer fits", async () => {
  const ctx = await setupTest();
  const letterID = await ctx.writeFeatureWait({ on: 'letters.arrived', match: {} });
  const pondID = await ctx.writeFeatureWait({ on: 'pond.frogs', match: {} });

  await ctx.restart({ hasLetters: false, isPondStrict: true });
  await ctx.runWaits();

  ctx.clock.advance(3_600_000);

  await ctx.runWaits();

  const stored = await ctx.listStored();

  expect({ steps: ctx.steps, waits: stored.waits.toSorted() }).toStrictEqual({
    steps: [],
    waits: [letterID, pondID].toSorted(),
  });
});

test("#mayStop lets only the user change a feature's own wait from an older store", async () => {
  const ctx = await setupTest();
  const waitID = await ctx.writeFeatureWait({ on: 'pond.frogs', match: {} });
  const byUser = await ctx.readMayStop(waitID, 'user');
  const byAssistant = await ctx.readMayStop(waitID, 'assistant');

  expect({ byUser, byAssistant }).toStrictEqual({ byUser: true, byAssistant: false });
});

test("it ends a feature's own wait from an older store that was forgotten, and tells its source once", async () => {
  const ctx = await setupTest();
  const waitID = await ctx.writeFeatureWait({ on: 'pond.frogs', match: { pond: 'east' } });

  await ctx.act('kernel.forget', { subject: { type: 'threads.wait', id: waitID } });
  await ctx.runWaits();
  await ctx.runWaits();

  const state = await ctx.readWaitState(waitID);
  const stored = await ctx.listStored();

  expect({ state, waits: stored.waits, stopped: ctx.stopped }).toStrictEqual({
    state: 'erased',
    waits: [],
    stopped: [{ waitID, on: 'pond.frogs', match: undefined }],
  });
});

test('it cleans up a forgotten wait whose source an older release told already, and tells nobody again', async () => {
  const ctx = await setupTest();
  const waitID = await ctx.writeFeatureWait({ on: 'pond.frogs', match: {} }, UNTOLD_UNTIL_MS);

  await ctx.act('kernel.forget', { subject: { type: 'threads.wait', id: waitID } });
  await ctx.runWaits();

  const state = await ctx.readWaitState(waitID);
  const stored = await ctx.listStored();

  expect({ state, waits: stored.waits, stopped: ctx.stopped }).toStrictEqual({
    state: 'erased',
    waits: [],
    stopped: [],
  });
});
