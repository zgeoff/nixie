import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import type { Actor, SubjectRef, UseLimit, WriteTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import type { TestHostOptions } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { timers } from '@heynixie/timers';
import { sql } from 'kysely';
import { z } from 'zod';
import { buildBench } from '../test-utils/build-bench.ts';
import { buildChores } from '../test-utils/build-chores.ts';
import type { ChoresScope } from '../test-utils/build-chores.ts';
import { buildPost } from '../test-utils/build-post.ts';
import type { PostScope, PostedLetter } from '../test-utils/build-post.ts';
import { buildScripts } from '../test-utils/build-scripts.ts';
import { threads } from '../threads.ts';
import type { TriggerTargets } from './types.ts';

async function setupTest(
  options: Pick<TestHostOptions<[]>, 'workers'> & { readonly targets?: TriggerTargets } = {},
) {
  const kernelPorts = createKernelPorts();
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  const columns = new Map<string, string[]>([
    [
      'chores',
      [
        'post.arrived',
        'post.rang',
        'post.send',
        'post.lost',
        'post.delivered',
        'threads.wait',
        'threads.list-waits',
        'threads.stop-wait',
      ],
    ],
  ]);

  const buildAll = () => ({
    chores: buildChores(),
    post: buildPost(),
    services: [
      threads.create({
        capability: kernelPorts.capability,
        worker: assistant.id,
        isUserMessage: (id) => id === user.id,
        operationsFor: (kind) => columns.get(kind) ?? [],
        isKindNamed: () => true,
        wakeLimit: { times: 9 },
        ...(options.targets === undefined ? {} : { triggerTargets: options.targets }),
      }),
      timers.create(),
    ] as const,
  });

  const built = buildAll();
  const chores = built.chores;
  const post = built.post;
  const scripts = buildScripts(() => Promise.resolve());

  // A runner whose threads have no trigger in their column.
  const bench = buildBench({});

  const host = await startTestHost({
    ports: kernelPorts,
    features: [chores.feature, post.feature, scripts.feature, bench.feature],
    services: built.services,
    actors: [user, assistant],
    ...options,
  });

  const inChores = <T>(work: (tx: WriteTx<ChoresScope>) => Promise<T>) =>
    host.write(chores.feature, work);

  const inPost = <T>(work: (tx: WriteTx<PostScope>) => Promise<T>) =>
    host.write(post.feature, work);

  // Reads tables that several owners keep, which no feature may.
  const readStore = <T>(
    work: (db: Parameters<ReturnType<typeof sql>['execute']>[0]) => Promise<T>,
  ) => host.store.withReadTransaction((tx) => work(buildOwner('test', []).toTables(tx)));

  const act = (operation: string, input: unknown) => host.capability().actByName(operation, input);

  const actIn = (
    cause: readonly SubjectRef[],
    operation: string,
    input: unknown,
    onlyUses: readonly UseLimit[] = [],
  ) =>
    host
      .limitedCapability([operation], onlyUses, { actor: assistant, cause })
      .actByName(operation, input);

  return {
    host,
    act,
    actIn,

    // Acts as a thread that runs nothing.
    actAs: (threadID: string, operation: string, input: unknown, onlyUses?: readonly UseLimit[]) =>
      actIn([{ type: 'threads.thread', id: threadID }], operation, input, onlyUses),
    setWait: async (threadID: string, input: unknown, onlyUses?: readonly UseLimit[]) => {
      const cause = [{ type: 'threads.thread', id: threadID }];

      const set = await actIn(cause, 'threads.wait', input, onlyUses);

      const recent = z.array(z.unknown());
      const value = z.object({ triggerID: z.string(), isNew: z.boolean(), recent });

      return z.object({ value }).parse(set).value;
    },
    open: (threadID: string, cause: readonly SubjectRef[] = []) =>
      inChores((tx) => chores.work.open(tx.wired, { id: threadID, cause })),
    openBench: (threadID: string) =>
      host.write(bench.feature, (tx) => bench.work.open(tx.wired, { id: threadID, cause: [] })),
    begin: (threadID: string) =>
      inChores(async (tx) => {
        const run = tx.newSubject('chores.run');

        await chores.work.begin(tx.wired, threadID, { run });

        return run;
      }),

    createChore: () =>
      inChores(async (tx) => {
        const chore = tx.newSubject('chores.chore');

        await tx.append({ kind: 'chores.created', subject: chore, payload: { brief: 'Sort.' } });

        return chore;
      }),
    forgetChore: (choreID: string) =>
      inChores((tx) => tx.forget({ type: 'chores.chore', id: choreID })),
    finish: (threadID: string) => inChores((tx) => chores.work.finish(tx.wired, threadID)),

    // Starts a script for a thread, and gives the cause of what the script does.
    startScript: (scriptID: string, starterID: string, starterCause: readonly SubjectRef[]) =>
      host.write(scripts.feature, async (tx) => {
        const run = tx.newSubject('scripts.script');

        await scripts.work.open(tx.wired, {
          id: scriptID,
          cause: starterCause,
          startedBy: starterID,
        });

        await scripts.work.begin(tx.wired, scriptID, { run });

        return [{ type: 'threads.thread', id: scriptID }, ...starterCause, run];
      }),
    stopScript: (scriptID: string) =>
      host.write(scripts.feature, (tx) => scripts.work.stop(tx.wired, scriptID)),
    stopRun: (runID: string) => inChores((tx) => tx.stopCause({ type: 'chores.run', id: runID })),
    takeIn: (letter: PostedLetter) => inPost((tx) => post.takeIn(tx, letter)),
    createBox: (box: string) => inPost((tx) => post.createBox(tx, box)),
    forgetBox: (box: string) => inPost((tx) => post.forgetBox(tx, box)),
    forgetLetters: () => inPost((tx) => post.forgetLetters(tx)),
    readMayStop: (waitID: string, isHeld: boolean) =>
      host.read(post.feature, (tx) =>
        post.mayStop(tx.wired, waitID, { actor: assistant, cause: [], mayUse: () => isHeld }),
      ),
    readHeard: async () => {
      await host.runWorker('threads.chores-1');

      return host.read(chores.feature, (tx) => chores.readHeard(tx));
    },
    readUnread: (threadID: string) =>
      host.read(chores.feature, (tx) => chores.work.readWaiting(tx.wired, threadID)),
    runWaits: () => host.runWorker('threads.waits'),
    listWaits: async () => {
      const listed = await act('threads.list-waits', {});

      return listed.kind === 'done' ? listed.value : listed;
    },
    listRows: async () => {
      const read = await readStore((db) => sql`SELECT broken FROM threads_waits`.execute(db));

      return read.rows;
    },
    listKeys: async () => {
      const read = await readStore((db) =>
        sql`SELECT key FROM threads_waits ORDER BY rowid`.execute(db),
      );

      return z
        .array(z.object({ key: z.string() }))
        .parse(read.rows)
        .map((row) => row.key);
    },
    countEvents: async () => {
      const read = await readStore((db) => sql`SELECT seq FROM events_log`.execute(db));

      return read.rows.length;
    },
    listTimers: async () => {
      const read = await readStore((db) => sql`SELECT key FROM timers_repeats`.execute(db));

      const rows = z.array(z.object({ key: z.string() })).parse(read.rows);

      return rows.map((row) => row.key);
    },

    restartWithGrant: async (grant: SubjectRef) => {
      const next = buildAll();

      const service = threads.create({
        capability: kernelPorts.capability,
        worker: assistant.id,
        operationsFor: (kind) => columns.get(kind) ?? [],
        isKindNamed: () => true,
        wakeLimit: { times: 9 },
        triggerTargets: {
          threadSubjectType: 'chores.shared',
          agentSubjectType: 'chores.agent',
          readStepGrant: (id) => (id === assistant.id ? grant : null),
          resolveTarget: () =>
            Promise.resolve({ kind: 'found', target: { kind: 'inbox', inboxID: 'chores/a' } }),
          readHearers: () => Promise.resolve(['chores/a']),
          writeNote: () => Promise.resolve(),
          readInboxPlace: () => Promise.resolve(null),
          readSetterName: () => Promise.resolve('Reed'),
        },
      });

      const restarted = await host.restart(
        [next.chores.feature, next.post.feature],
        [service, timers.create()],
      );

      return {
        stop: (id: string) =>
          restarted.write(next.chores.feature, (tx) => tx.stopCause({ type: 'chores.run', id })),
        list: () => restarted.capability().actByName('threads.list-waits', {}),
      };
    },

    // Starts nixie again without the post, as a release that leaves it out does.
    restartWithoutPost: async () => {
      const next = buildAll();
      const allowed = columns.get('chores') ?? [];

      columns.set(
        'chores',
        allowed.filter((name) => !name.startsWith('post.')),
      );

      const restarted = await host.restart([next.chores.feature], next.services);

      const restartBack = async () => {
        const last = buildAll();

        columns.set('chores', allowed);

        return {
          ...last,
          host: await restarted.restart([last.chores.feature, last.post.feature], last.services),
        };
      };

      return {
        // Starts nixie once more, with the post back.
        restartWithPost: async () => {
          const back = await restartBack();

          await back.host.runWorker('threads.waits');
        },

        // The same, before the first check of the waits.
        restartWithPostUnchecked: async () => {
          const back = await restartBack();

          return {
            act: (operation: string, input: unknown) =>
              back.host.capability().actByName(operation, input),
            takeIn: (letter: PostedLetter) =>
              back.host.write(back.post.feature, (tx) => back.post.takeIn(tx, letter)),
            readHeard: async () => {
              await back.host.runWorker('threads.chores-1');

              return back.host.read(back.chores.feature, (tx) => back.chores.readHeard(tx));
            },
          };
        },
        act: (operation: string, input: unknown) =>
          restarted.capability().actByName(operation, input),
        runWaits: () => restarted.runWorker('threads.waits'),
        finish: (threadID: string) =>
          restarted.write(next.chores.feature, (tx) => next.chores.work.finish(tx.wired, threadID)),
        readHeard: async () => {
          await restarted.runWorker('threads.chores-1');

          return restarted.read(next.chores.feature, (tx) => next.chores.readHeard(tx));
        },
      };
    },

    // Every row of every table, as text, so a test can search the whole store.
    readStoreText: () =>
      readStore(async (db) => {
        const listed = await sql`SELECT name FROM sqlite_schema WHERE type = 'table'`.execute(db);

        const tables = z.array(z.object({ name: z.string() })).parse(listed.rows);
        const parts: string[] = [];

        for (const table of tables) {
          const rows = await sql`SELECT * FROM ${sql.table(table.name)}`.execute(db);

          parts.push(JSON.stringify(rows.rows));
        }

        return parts.join('\n');
      }),
  };
}

test('it wakes a wait of 5 minutes for a letter of minute 3 that a poll finds after 20, and not for one of minute 6', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  await ctx.actAs('chores/a', 'threads.wait', {
    when: { on: 'post.arrived', match: {} },
    until: 300_000,
  });

  ctx.host.clock.advance(600_000);

  await ctx.runWaits();

  ctx.host.clock.advance(600_000);

  await ctx.takeIn({ box: 'red', sender: 'robin', subject: 'beans', takenAtMs: 180_000 });
  await ctx.takeIn({ box: 'red', sender: 'robin', subject: 'peas', takenAtMs: 360_000 });

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([['post.arrived {"sender":"robin","subject":"beans"}']]);
});

test('it hears late news for 7 days after the end, then tells the source that the wait is over', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  await ctx.actAs('chores/a', 'threads.wait', {
    when: { on: 'post.arrived', match: {} },
    until: 300_000,
  });

  ctx.host.clock.advance(604_800_000);

  const nextAtMs = await ctx.runWaits();
  const kept = await ctx.listTimers();

  ctx.host.clock.advance(300_000);

  await ctx.runWaits();
  await ctx.takeIn({ box: 'red', sender: 'robin', subject: 'beans', takenAtMs: 180_000 });

  const heard = await ctx.readHeard();
  const left = await ctx.listTimers();

  expect({ nextAtMs, kept: kept.length, heard, left }).toStrictEqual({
    nextAtMs: 605_100_000,
    kept: 1,
    heard: [],
    left: [],
  });
});

test('it leaves a wait past its end out of the list and what may be stopped', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const set = await ctx.setWait('chores/a', {
    when: { on: 'post.arrived', match: {} },
    until: 300_000,
  });

  ctx.host.clock.advance(300_000);

  const waits = await ctx.listWaits();
  const mayStop = await ctx.readMayStop(set.triggerID, true);
  const stopped = await ctx.act('threads.stop-wait', { triggerID: set.triggerID });

  expect({ waits, mayStop, stopped: stopped.kind }).toStrictEqual({
    waits: [],
    mayStop: false,
    stopped: 'refused',
  });
});

test('it keeps each wait on a forgotten box, however it was set, and keeps their timers', async () => {
  const ctx = await setupTest();

  await ctx.createBox('red');
  await ctx.open('chores/a');

  await ctx.actAs('chores/a', 'threads.wait', {
    when: { on: 'post.arrived', match: { box: 'red' } },
  });

  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'wren', key: 'sent-1' });

  await ctx.actAs('chores/a', 'threads.wait', {
    when: { on: 'post.arrived', match: { box: 'blue' } },
  });

  const before = await ctx.listTimers();
  const forgottenRed = await ctx.forgetBox('red');

  expect(forgottenRed).toStrictEqual({ erasedEvents: 1 });

  await ctx.runWaits();

  const after = await ctx.listTimers();

  expect({ before: before.length, after }).toStrictEqual({ before: 3, after: before });
});

test('it leaves the waits of a thread standing when the run they were set in is stopped', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const run = await ctx.begin('chores/a');

  const cause = [{ type: 'threads.thread', id: 'chores/a' }, run];

  await ctx.actIn(cause, 'threads.wait', { when: { on: 'post.arrived', match: { box: 'red' } } });
  await ctx.actIn(cause, 'post.send', { box: 'blue', to: 'wren', key: 'sent-1' });
  await ctx.stopRun(run.id);
  await ctx.takeIn({ box: 'red', sender: 'robin', subject: 'beans', takenAtMs: 0 });
  await ctx.takeIn({ box: 'blue', sender: 'wren', subject: 'yes', takenAtMs: 0 });

  const unread = await ctx.readUnread('chores/a');

  expect(unread).toBe(2);
});

test('it wakes for each wait that a script set once the script is stopped', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const run = await ctx.begin('chores/a');

  const starter = [{ type: 'threads.thread', id: 'chores/a' }, run];

  const cause = await ctx.startScript('script-1', 'chores/a', starter);

  const when = { on: 'post.arrived', match: { box: 'red' } };

  await ctx.actIn(cause, 'threads.wait', { when });
  await ctx.actIn(cause, 'post.send', { box: 'blue', to: 'wren', key: 'sent-1' });
  await ctx.stopScript('script-1');
  await ctx.takeIn({ box: 'red', sender: 'robin', subject: 'beans', takenAtMs: 0 });
  await ctx.takeIn({ box: 'blue', sender: 'wren', subject: 'yes', takenAtMs: 0 });

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([
    [
      'post.arrived {"sender":"robin","subject":"beans"}',
      'post.arrived {"sender":"wren","subject":"yes"}',
    ],
  ]);
});

test('it hears the reply to a letter that a run held to one box sent, in that box alone, and steps for it once you resume nixie', async () => {
  const ctx = await setupTest();

  const onlyRed = [{ type: 'post.box', in: ['red'] }];

  await ctx.open('chores/a');

  const run = await ctx.begin('chores/a');

  const cause = [{ type: 'threads.thread', id: 'chores/a' }, run];

  for (const box of ['red', 'blue']) {
    await ctx.actIn(cause, 'post.send', { box, to: 'wren', key: `sent-${box}` }, onlyRed);
  }

  await ctx.act('kernel.pause', {});
  await ctx.takeIn({ box: 'blue', sender: 'wren', subject: 'no', takenAtMs: 0 });
  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'yes', takenAtMs: 0 });

  const unread = await ctx.readUnread('chores/a');
  const paused = await ctx.readHeard();

  await ctx.act('kernel.resume', {});

  const resumed = await ctx.readHeard();

  expect({ unread, paused, resumed }).toStrictEqual({
    unread: 1,
    paused: [],
    resumed: [['post.arrived {"sender":"wren","subject":"yes"}']],
  });
});

test('it hears nothing from a box that whoever set the wait may not use', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  await ctx.actAs('chores/a', 'threads.wait', { when: { on: 'post.arrived', match: {} } }, [
    { type: 'post.box', in: ['red'] },
  ]);

  await ctx.takeIn({ box: 'blue', sender: 'wren', subject: 'yes', takenAtMs: 0 });

  const unread = await ctx.readUnread('chores/a');

  expect(unread).toBe(0);
});

test('it goes on hearing late replies until the end that the sender gave, and none once the letter is lost', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'wren', key: 'sent-1' });
  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'kit', key: 'sent-2' });
  await ctx.act('post.delivered', { key: 'sent-1', untilMs: 300_000 });
  await ctx.act('post.lost', { key: 'sent-2' });

  ctx.host.clock.advance(1_200_000);

  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'yes', takenAtMs: 180_000 });
  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'no', takenAtMs: 360_000 });
  await ctx.takeIn({ box: 'red', sender: 'kit', subject: 'yes', takenAtMs: 180_000 });

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([['post.arrived {"sender":"wren","subject":"yes"}']]);
});

test('it hears each reply, and not only the first', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'wren', key: 'sent-1' });
  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'yes', takenAtMs: 0 });
  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'or no', takenAtMs: 0 });

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([
    [
      'post.arrived {"sender":"wren","subject":"yes"}',
      'post.arrived {"sender":"wren","subject":"or no"}',
    ],
  ]);
});

test('it sets no wait for an asker when you ask, or when the thread has ended', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.finish('chores/a');

  const byUser = await ctx.act('post.send', { box: 'red', to: 'wren', key: 'sent-1' });

  const byEnded = await ctx.actAs('chores/a', 'post.send', {
    box: 'red',
    to: 'wren',
    key: 'sent-2',
  });

  expect({ byUser, byEnded }).toMatchObject({
    byUser: { value: { asker: 'no-asker' } },
    byEnded: { value: { asker: 'no-asker' } },
  });
});

test('it keeps the wait for the same match, whatever the order of its fields, with its start and last wake, and changes its end and window', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const first = await ctx.setWait('chores/a', {
    when: { on: 'post.arrived', match: { box: 'red', sender: 'wren' } },
  });

  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'beans', takenAtMs: 0 });

  ctx.host.clock.advance(60_000);

  const second = await ctx.setWait('chores/a', {
    when: { on: 'post.arrived', match: { sender: 'wren', box: 'red' } },
    until: 600_000,
    windowMinutes: 3,
  });

  const waits = await ctx.listWaits();

  expect({
    isSame: first.triggerID === second.triggerID,
    isNew: [first.isNew, second.isNew],
    waits,
  }).toStrictEqual({
    isSame: true,
    isNew: [true, false],
    waits: [
      {
        triggerID: first.triggerID,
        threadID: 'chores/a',
        on: 'post.arrived',
        match: { sender: 'wren', box: 'red' },
        windowMinutes: 3,
        until: 600_000,
        setAtMs: 0,
        lastWakeAtMs: 0,
        canFire: true,
        broken: null,
        note: null,
        agentID: null,
        setBy: 'the assistant',
        waitsFor: null,
        nextAt: null,
      },
    ],
  });
});

test('it makes a new wait for the same match once the first is past its end', async () => {
  const ctx = await setupTest();

  const input = { when: { on: 'post.arrived', match: {} } };

  await ctx.open('chores/a');

  const first = await ctx.setWait('chores/a', { ...input, until: 300_000 });

  ctx.host.clock.advance(360_000);

  const second = await ctx.setWait('chores/a', input);

  expect({
    isNew: second.isNew,
    isSame: first.triggerID === second.triggerID,
  }).toStrictEqual({ isNew: true, isSame: false });
});

test.each([
  ['the usual 15 minutes', {}, 15],
  ['the time to the end when that is shorter', { until: 600_000 }, 10],
  ['what it is given', { until: 3_600_000, windowMinutes: 30 }, 30],
])('it takes %s as the window', async (_case, timing, windowMinutes) => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  await ctx.actAs('chores/a', 'threads.wait', {
    when: { on: 'post.arrived', match: {} },
    ...timing,
  });

  const waits = await ctx.listWaits();

  expect(waits).toMatchObject([{ windowMinutes }]);
});

test.each([
  ['a trigger that nothing offers', { when: { on: 'post.burned', match: {} } }, ['when', 'on']],
  [
    'a match that the trigger does not take',
    { when: { on: 'post.arrived', match: { sender: 4 } } },
    ['when', 'match'],
  ],
  [
    'an end less than a minute away',
    { when: { on: 'post.arrived', match: {} }, until: 59_999 },
    ['until'],
  ],
  [
    'a window longer than the wait',
    { when: { on: 'post.arrived', match: {} }, until: 300_000, windowMinutes: 6 },
    ['windowMinutes'],
  ],
  [
    'a thread that nixie does not know',
    { when: { on: 'post.arrived', match: {} }, threadID: 'chores/z' },
    ['threadID'],
  ],
])('it refuses %s, and names the field', async (_case, input, path) => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const set = await ctx.actAs('chores/a', 'threads.wait', input);

  expect(set).toStrictEqual({
    kind: 'invalid',
    issues: [{ path, message: expect.any(String) }],
  });
});

test('it asks you which thread to wake, since you have none', async () => {
  const ctx = await setupTest();
  const set = await ctx.act('threads.wait', { when: { on: 'post.arrived', match: {} } });

  expect(set).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['threadID'],
        message: 'No thread asks for this trigger, so name the thread to wake.',
      },
    ],
  });
});

test('it wakes another open thread that a wait names, while both may hear the trigger', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.open('chores/b');
  await ctx.openBench('bench/a');

  const input = { when: { on: 'post.arrived', match: {} } };

  const allowed = await ctx.actAs('chores/a', 'threads.wait', { ...input, threadID: 'chores/b' });
  const refused = await ctx.actAs('chores/a', 'threads.wait', { ...input, threadID: 'bench/a' });

  expect({ allowed: allowed.kind, refused: refused.kind }).toStrictEqual({
    allowed: 'done',
    refused: 'invalid',
  });
});

test('it shows up to 20 letters of the last 10 minutes, newest first, and wakes for none of them', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  for (let minute = 0; minute < 30; minute += 1) {
    await ctx.takeIn({
      box: 'red',
      sender: 'wren',
      subject: String(minute),
      takenAtMs: minute < 5 ? minute * 60_000 : 600_000 + minute,
    });
  }

  ctx.host.clock.advance(720_000);

  const set = await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
  const unread = await ctx.readUnread('chores/a');

  expect({ count: set.recent.length, first: set.recent[0], unread }).toStrictEqual({
    count: 20,
    first: { atMs: 600_029, text: 'Letter from wren: 29' },
    unread: 0,
  });
});

test('it shows no letter from a box that whoever set the wait may not use', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.takeIn({ box: 'blue', sender: 'wren', subject: 'beans', takenAtMs: 0 });

  const set = await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } }, [
    { type: 'post.box', in: ['red'] },
  ]);

  expect(set.recent).toStrictEqual([]);
});

test('it keeps a letter it showed from the result of the wait, once the letter is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'beans', takenAtMs: 0 });

  const set = await ctx.actAs('chores/a', 'threads.wait', {
    when: { on: 'post.arrived', match: {} },
  });

  const actionID = z.object({ actionID: z.string() }).parse(set).actionID;

  await ctx.forgetLetters();

  const payloads = await ctx.host.readActionPayloads(actionID);

  expect(payloads.settled).toMatchObject({ kind: 'present' });
});

test('it keeps no part of a match in the clear, in any table', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  await ctx.actAs('chores/a', 'threads.wait', {
    when: { on: 'post.arrived', match: { sender: 'wren@seeds.example' } },
  });

  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'kit', key: 'sent-1' });

  const words = await ctx.readStoreText();

  expect({
    hasWaits: words.includes('post.arrived'),
    hasAddress: words.includes('wren@seeds.example'),
  }).toStrictEqual({ hasWaits: true, hasAddress: false });
});

test('it ends the waits of a thread that ends for good, and keeps those of another', async () => {
  const ctx = await setupTest();

  for (const threadID of ['chores/a', 'chores/b']) {
    await ctx.open(threadID);
    await ctx.actAs(threadID, 'threads.wait', { when: { on: 'post.arrived', match: {} } });
  }

  await ctx.finish('chores/a');

  const waits = await ctx.listWaits();
  const left = await ctx.listTimers();

  expect({ waits, left: left.length }).toMatchObject({
    waits: [{ threadID: 'chores/b' }],
    left: 1,
  });
});

test('it stops a wait that any thread set, and keeps what the wait already delivered', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.open('chores/b');

  const set = await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });

  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'beans', takenAtMs: 0 });

  const stopped = await ctx.actAs('chores/b', 'threads.stop-wait', { triggerID: set.triggerID });

  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'peas', takenAtMs: 0 });

  const heard = await ctx.readHeard();

  expect({ stopped, heard }).toMatchObject({
    stopped: { kind: 'done', value: { stopped: true } },
    heard: [['post.arrived {"sender":"wren","subject":"beans"}']],
  });
});

test.each([[true], [false]])(
  'it lets whoever may stop waits change a wait of a thread: %p',
  async (isHeld) => {
    const ctx = await setupTest();

    await ctx.open('chores/a');

    const set = await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
    const mayStop = await ctx.readMayStop(set.triggerID, isHeld);

    expect(mayStop).toBe(isHeld);
  },
);

test('it tells the thread once when nothing has offered the trigger of its wait for an hour, and keeps the wait', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const set = await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
  const next = await ctx.restartWithoutPost();
  const goneAtMs = await next.runWaits();
  const lookAtMs = await next.runWaits();

  ctx.host.clock.advance(3_600_000);

  await next.runWaits();
  await next.runWaits();

  const heard = await next.readHeard();
  const waits = await ctx.listRows();

  expect({ goneAtMs, lookAtMs, heard, waits }).toStrictEqual({
    goneAtMs: 3_600_000,
    lookAtMs: 3_600_000,
    heard: [
      [
        `threads.wait-broken {"waitID":"${set.triggerID}","on":"post.arrived","reason":"source-gone"}`,
      ],
    ],
    waits: [{ broken: 'source-gone' }],
  });
});

test.each([
  ['just before the wait was set', 59_999, 0],
  ['as the wait was set', 60_000, 1],
  ['just before the end', 359_999, 1],
  ['at the end', 360_000, 0],
])('it counts a letter taken in %s by that time alone', async (_case, takenAtMs, count) => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  ctx.host.clock.advance(60_000);

  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} }, until: 360_000 });

  ctx.host.clock.advance(1_200_000);

  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'beans', takenAtMs });

  const unread = await ctx.readUnread('chores/a');

  expect(unread).toBe(count);
});

test('it wakes the thread that a wait names and no other, and keeps the same wait of two threads apart', async () => {
  const ctx = await setupTest();

  for (const threadID of ['chores/a', 'chores/b', 'chores/c']) {
    await ctx.open(threadID);
  }

  const when = { on: 'post.arrived', match: { sender: 'wren' } };

  await ctx.setWait('chores/a', { when, threadID: 'chores/b' });

  const other = await ctx.setWait('chores/a', { when, threadID: 'chores/c' });

  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'beans', takenAtMs: 0 });

  const asker = await ctx.readUnread('chores/a');
  const named = await ctx.readUnread('chores/b');
  const second = await ctx.readUnread('chores/c');

  expect({ isNew: other.isNew, asker, named, second }).toStrictEqual({
    isNew: true,
    asker: 0,
    named: 1,
    second: 1,
  });
});

test('it delivers a letter that two waits of a thread match once', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: { sender: 'wren' } } });
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: { box: 'red' } } });
  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'beans', takenAtMs: 0 });

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([['post.arrived {"sender":"wren","subject":"beans"}']]);
});

test('it keeps a delivered letter unread after its box is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.createBox('red');
  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'beans', takenAtMs: 0 });

  const forgottenRed = await ctx.forgetBox('red');

  expect(forgottenRed).toStrictEqual({ erasedEvents: 1 });

  const unread = await ctx.readUnread('chores/a');
  const delivered = await ctx.host.readKindPayloads('threads.delivered');

  expect({ unread, delivered }).toMatchObject({ unread: 1, delivered: [{ kind: 'present' }] });
});

test.each([
  ['may have come before the end', 299_999, 1],
  ['came at the end or after', 300_000, 0],
])('it counts a letter with no exact time that %s', async (_case, takenFromMs, count) => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} }, until: 300_000 });

  ctx.host.clock.advance(1_200_000);

  await ctx.takeIn({
    box: 'red',
    sender: 'wren',
    subject: 'beans',
    takenFromMs,
    takenAtMs: 300_999,
  });

  const unread = await ctx.readUnread('chores/a');

  expect(unread).toBe(count);
});

test('it keeps a paused wait and its timer after a linked box goes', async () => {
  const ctx = await setupTest({ workers: 'running' });

  await ctx.createBox('red');
  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: { box: 'red' } } });
  await ctx.act('kernel.pause', {});

  await waitForQuiet();

  const before = await ctx.listTimers();
  const forgottenRed = await ctx.forgetBox('red');

  expect(forgottenRed).toStrictEqual({ erasedEvents: 1 });

  await waitForQuiet();

  const after = await ctx.listTimers();

  expect({ before: before.length, after }).toStrictEqual({ before: 1, after: before });
});

test('it keeps the waits of one thread apart when their limits differ, so neither hears more than it was set with', async () => {
  const ctx = await setupTest();

  const input = { when: { on: 'post.arrived', match: { sender: 'wren' } } };

  await ctx.open('chores/a');

  const first = await ctx.setWait('chores/a', input, [{ type: 'post.box', in: ['red'] }]);
  const second = await ctx.setWait('chores/a', input, [{ type: 'post.box', in: ['blue'] }]);

  await ctx.actAs('chores/a', 'threads.stop-wait', { triggerID: second.triggerID });
  await ctx.takeIn({ box: 'blue', sender: 'wren', subject: 'beans', takenAtMs: 0 });

  const unread = await ctx.readUnread('chores/a');

  expect({ isNew: [first.isNew, second.isNew], unread }).toStrictEqual({
    isNew: [true, true],
    unread: 0,
  });
});

test('it keeps the end that a sender gave the wait for a reply, when the sender asks for it again', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'wren', key: 'sent-1' });
  await ctx.act('post.delivered', { key: 'sent-1', untilMs: 300_000 });
  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'wren', key: 'sent-1' });

  ctx.host.clock.advance(1_200_000);

  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'no', takenAtMs: 360_000 });

  const unread = await ctx.readUnread('chores/a');

  expect(unread).toBe(0);
});

test('it finds the wait that stands for the same limits, whatever their order', async () => {
  const ctx = await setupTest();

  const input = { when: { on: 'post.arrived', match: { sender: 'wren' } } };

  await ctx.open('chores/a');

  const first = await ctx.setWait('chores/a', input, [{ type: 'post.box', in: ['red', 'blue'] }]);
  const second = await ctx.setWait('chores/a', input, [{ type: 'post.box', in: ['blue', 'red'] }]);

  expect({ triggerID: second.triggerID, isNew: second.isNew }).toStrictEqual({
    triggerID: first.triggerID,
    isNew: false,
  });
});

test('it keeps the key of a trigger from one release to the next, so setting it again finds it', async () => {
  const ctx = await setupTest();

  const when = { on: 'post.arrived', match: { sender: 'wren' } };

  await ctx.open('chores/a');
  await ctx.open('chores/b');
  await ctx.setWait('chores/a', { when });
  await ctx.setWait('chores/a', { when }, [{ type: 'post.box', in: ['red', 'blue'] }]);
  await ctx.setWait('chores/a', { when, threadID: 'chores/b', note: 'Water the beans.' });

  const keys = await ctx.listKeys();

  expect(keys).toStrictEqual([
    '69c91aaa2f2b2570dc46a21a6407b008424d8616a5b2ef863d1849fc7bcc5c34',
    'ba75a521132fba24793dfdbbb611dd2b679908538336d9976f847aefdfa4d90d',
    '0e4787d8c3e1a1e339bcb5c7407237e434373b727b82c7a99fe364375f923de0',
  ]);
});

test('it leaves no timer of a wait on a forgotten box, when its source was away as the wait was checked and its thread ended', async () => {
  const ctx = await setupTest();

  await ctx.createBox('red');
  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: { box: 'red' } } });

  const forgottenRed = await ctx.forgetBox('red');

  expect(forgottenRed).toStrictEqual({ erasedEvents: 1 });

  const before = await ctx.listTimers();
  const away = await ctx.restartWithoutPost();

  await away.runWaits();
  await away.finish('chores/a');
  await away.restartWithPost();

  const after = await ctx.listTimers();

  expect({ before: before.length, after }).toStrictEqual({ before: 1, after: [] });
});

test('it tells the source that a wait is over once the source is back, when the 7 days ran out while it was away', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} }, until: 300_000 });

  const before = await ctx.listTimers();
  const away = await ctx.restartWithoutPost();

  ctx.host.clock.advance(605_100_000);

  await away.runWaits();
  await away.restartWithPost();

  const after = await ctx.listTimers();

  expect({ before: before.length, after }).toStrictEqual({ before: 1, after: [] });
});

test('it tells the source that a wait is over once the source is back, when its thread ended while it was away', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });

  const before = await ctx.listTimers();
  const away = await ctx.restartWithoutPost();

  await away.finish('chores/a');
  await away.restartWithPost();

  const after = await ctx.listTimers();

  expect({ before: before.length, after }).toStrictEqual({ before: 1, after: [] });
});

test('it tells the source that a wait is over once the source is back, when the user stopped it while it was away', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const set = await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
  const before = await ctx.listTimers();
  const away = await ctx.restartWithoutPost();

  await away.act('threads.stop-wait', { triggerID: set.triggerID });
  await away.restartWithPost();

  const after = await ctx.listTimers();

  expect({ before: before.length, after }).toStrictEqual({ before: 1, after: [] });
});

test('it leaves a wait that was stopped while its source was away out of the list and what may be stopped, once the source is back', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const set = await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
  const away = await ctx.restartWithoutPost();

  await away.act('threads.stop-wait', { triggerID: set.triggerID });

  const back = await away.restartWithPostUnchecked();
  const listed = await back.act('threads.list-waits', {});
  const again = await back.act('threads.stop-wait', { triggerID: set.triggerID });

  expect({
    waits: listed,
    again: again.kind,
  }).toStrictEqual({
    waits: { kind: 'done', value: [], actionID: expect.any(String), sources: [] },
    again: 'refused',
  });
});

test('it wakes nobody for a wait that was stopped while its source was away, when the source is back and finds earlier news', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const set = await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
  const away = await ctx.restartWithoutPost();

  await away.act('threads.stop-wait', { triggerID: set.triggerID });

  const back = await away.restartWithPostUnchecked();

  await back.takeIn({ box: 'red', sender: 'robin', subject: 'beans', takenAtMs: 180_000 });

  const heard = await back.readHeard();

  expect(heard).toStrictEqual([]);
});

test('it wakes nobody for a wait that went after its 7 days while its source was away, when the source is back and finds earlier news', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} }, until: 300_000 });

  const away = await ctx.restartWithoutPost();

  ctx.host.clock.advance(605_100_000);

  await away.runWaits();

  const back = await away.restartWithPostUnchecked();

  await back.takeIn({ box: 'red', sender: 'robin', subject: 'beans', takenAtMs: 180_000 });

  const heard = await back.readHeard();

  expect(heard).toStrictEqual([]);
});

test('it writes nothing more for a wait that ended while its source is away, and holds up no check of another', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.open('chores/b');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
  await ctx.setWait('chores/b', { when: { on: 'post.arrived', match: {} } });

  const away = await ctx.restartWithoutPost();

  await away.finish('chores/a');
  await away.runWaits();

  const before = await ctx.countEvents();
  const nextAtMs = await away.runWaits();
  const after = await ctx.countEvents();

  expect({ nextAtMs, written: after - before }).toStrictEqual({ nextAtMs: 3_600_000, written: 0 });
});

test('it keeps the wait of a thread once what the thread works for is forgotten', async () => {
  const ctx = await setupTest();
  const chore = await ctx.createChore();

  await ctx.open('chores/a', [chore]);
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });

  const before = await ctx.listWaits();
  const forgotten = await ctx.forgetChore(chore.id);

  expect(forgotten).toStrictEqual({ erasedEvents: 1 });

  await ctx.runWaits();

  const after = await ctx.listWaits();

  expect({ before, after }).toStrictEqual({ before: [expect.anything()], after: before });
});

test('it keeps two notes on the same news as two triggers', async () => {
  const ctx = await setupTest();

  const when = { on: 'post.arrived', match: {} };

  await ctx.open('chores/a');

  const first = await ctx.setWait('chores/a', { when, note: 'Water the beans.' });
  const second = await ctx.setWait('chores/a', { when, note: 'Sand the edges.' });
  const repeated = await ctx.setWait('chores/a', { when, note: 'Water the beans.' });

  expect({
    isSame: [first.triggerID === second.triggerID, first.triggerID === repeated.triggerID],
    isNew: [first.isNew, second.isNew, repeated.isNew],
  }).toStrictEqual({ isSame: [false, true], isNew: [true, true, false] });
});

test('it tells a thread on its own the note once beside the news', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  await ctx.setWait('chores/a', {
    when: { on: 'post.arrived', match: {} },
    note: 'Water the beans.',
  });

  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'beans', takenAtMs: 0 });

  const heard = await ctx.readHeard();

  expect(JSON.stringify(heard).match(/Water the beans\./gu)).toStrictEqual(['Water the beans.']);
  expect(JSON.stringify(heard)).toContain('set by the assistant');
});

test.each([
  ['live', 'step', true],
  ['superseded', 'other', false],
] as const)(
  'it detaches only the %s grant of an earlier standing wait on restart',
  async (_state, current, canFire) => {
    const ctx = await setupTest();

    await ctx.open('chores/a');

    const grant = { type: 'chores.run', id: 'step' };
    const cause = [grant, { type: 'threads.thread', id: 'chores/a' }];

    await ctx.actIn(cause, 'threads.wait', { when: { on: 'post.arrived', match: {} } });

    const next = await ctx.restartWithGrant({ type: 'chores.run', id: current });

    await next.stop(grant.id);

    const listed = await next.list();

    expect(listed.kind === 'done' && listed.value).toStrictEqual([
      expect.objectContaining({ canFire }),
    ]);
  },
);

test('it lists no missed letter to the setter of a thread trigger that may not use its box', async () => {
  const ctx = await setupTest({
    targets: {
      threadSubjectType: 'chores.shared',
      agentSubjectType: 'chores.agent',
      resolveTarget: () =>
        Promise.resolve({ kind: 'found', target: { kind: 'thread', threadID: 'shared-1' } }),
      readHearers: () => Promise.resolve(['chores/a']),
      writeNote: () => Promise.resolve(),
      readInboxPlace: () => Promise.resolve(null),
      readSetterName: () => Promise.resolve('Kit'),
    },
  });

  await ctx.open('chores/a');
  await ctx.takeIn({ box: 'red', sender: 'robin', subject: 'beans', takenAtMs: 0 });
  await ctx.takeIn({ box: 'blue', sender: 'wren', subject: 'peas', takenAtMs: 0 });

  const set = await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } }, [
    { type: 'post.box', in: ['red'] },
  ]);

  expect(set.recent).toStrictEqual([
    expect.objectContaining({ text: expect.stringContaining('beans') }),
  ]);
});
