import { expect, test } from 'bun:test';
import type { Actor, SubjectRef, UseLimit, WriteTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import type { TestHostOptions } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { timers } from '@heynixie/timers';
import { sql } from 'kysely';
import { z } from 'zod';
import { buildChores } from '../test-utils/build-chores.ts';
import type { ChoresScope } from '../test-utils/build-chores.ts';
import { buildPost } from '../test-utils/build-post.ts';
import type { PostScope, PostedLetter } from '../test-utils/build-post.ts';
import { buildScripts } from '../test-utils/build-scripts.ts';
import { threads } from '../threads.ts';
import type { BrokenWait } from '../types.ts';

async function setupTest(options: Pick<TestHostOptions<[]>, 'workers'> = {}) {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const script: { workOn: () => 'over' | 'goes-on' } = { workOn: () => 'over' };

  const columns = new Map<string, string[]>([
    [
      'chores',
      [
        'chores.create',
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

  const broken: BrokenWait[] = [];

  const buildAll = () => ({
    chores: buildChores({
      workOn: () => script.workOn(),
      onBroken: (wait) => {
        broken.push(wait);
      },
    }),
    post: buildPost(),
    services: [
      threads.create({
        actorID: assistant.id,
        userID: user.id,
        operationsFor: (kind) => columns.get(kind) ?? [],
        isKindNamed: () => true,
        wakeLimit: { times: 9, tells: 'home' },
      }),
      timers.create(),
    ] as const,
  });

  const built = buildAll();
  const chores = built.chores;
  const post = built.post;
  const scripts = buildScripts(() => Promise.resolve());

  const host = await startTestHost({
    features: [chores.feature, post.feature, scripts.feature],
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
    host.host
      .capability(assistant, ['chores.create', 'post.send', 'threads.wait', 'threads.stop-wait'], {
        cause,
      })
      .narrowByName([operation], [], onlyUses)
      .actByName(operation, input);

  return {
    host,
    broken,
    readChoreWait: (key: string) =>
      host.read(chores.feature, (tx) => chores.waits.read(tx.wired, key)),
    script,
    columns,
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
    open: (threadID: string) =>
      inChores((tx) => chores.work.open(tx.wired, { id: threadID, cause: [] })),
    begin: (threadID: string, operations: readonly string[], onlyUses: readonly UseLimit[] = []) =>
      inChores(async (tx) => {
        const run = tx.newSubject('chores.run');

        await chores.work.begin(tx.wired, threadID, { run, operations, onlyUses });

        return run;
      }),
    finish: (threadID: string, leave: 'open' | 'ended') =>
      inChores((tx) => chores.work.finish(tx.wired, threadID, { leave })),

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
      host.write(scripts.feature, (tx) =>
        scripts.work.stop(tx.wired, scriptID, { leave: 'ended' }),
      ),
    stopRun: (runID: string) => inChores((tx) => tx.stopCause({ type: 'chores.run', id: runID })),
    countWaits: (threadID: string) =>
      host.read(chores.feature, (tx) => chores.work.countWaits(tx.wired, threadID)),
    stopEndlessWaits: (threadID: string) =>
      inChores((tx) => chores.work.stopEndlessWaits(tx.wired, threadID)),
    takeIn: (letter: PostedLetter) => inPost((tx) => post.takeIn(tx, letter)),
    ring: (times: number) =>
      host.host.writePorts((wired) => post.ring(wired, times, host.clock.now())),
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
    countEvents: async () => {
      const read = await readStore((db) => sql`SELECT seq FROM events_log`.execute(db));

      return read.rows.length;
    },
    listTimers: async () => {
      const read = await readStore((db) => sql`SELECT key FROM timers_repeats`.execute(db));

      const rows = z.array(z.object({ key: z.string() })).parse(read.rows);

      return rows.map((row) => row.key);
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
            countWaits: (threadID: string) =>
              back.host.read(back.chores.feature, (tx) =>
                back.chores.work.countWaits(tx.wired, threadID),
              ),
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
          restarted.write(next.chores.feature, (tx) =>
            next.chores.work.finish(tx.wired, threadID, { leave: 'ended' }),
          ),
        countWaits: (threadID: string) =>
          restarted.read(next.chores.feature, (tx) =>
            next.chores.work.countWaits(tx.wired, threadID),
          ),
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

test('it wakes a feature that waits for late news from before the end too', async () => {
  const ctx = await setupTest();

  await ctx.act('chores.create', {
    brief: 'File it.',
    when: { on: 'post.arrived', match: {} },
    untilMs: 300_000,
  });

  ctx.host.clock.advance(1_200_000);

  await ctx.runWaits();
  await ctx.takeIn({ box: 'red', sender: 'robin', subject: 'beans', takenAtMs: 180_000 });

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([['File it.', 'post.arrived {"sender":"robin","subject":"beans"}']]);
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

test('it leaves a wait past its end out of the list, the count and what may be stopped', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const set = await ctx.setWait('chores/a', {
    when: { on: 'post.arrived', match: {} },
    until: 300_000,
  });

  ctx.host.clock.advance(300_000);

  const waits = await ctx.listWaits();
  const count = await ctx.countWaits('chores/a');
  const mayStop = await ctx.readMayStop(set.triggerID, true);
  const stopped = await ctx.act('threads.stop-wait', { triggerID: set.triggerID });

  expect({ waits, count, mayStop, stopped: stopped.kind }).toStrictEqual({
    waits: [],
    count: 0,
    mayStop: false,
    stopped: 'refused',
  });
});

test('it keeps the replacement wait if two boxes go before the worker checks', async () => {
  const ctx = await setupTest();

  const made = await ctx.act('chores.create', {
    brief: 'File it.',
    when: { on: 'post.arrived', match: { box: 'red' } },
  });

  const parsed = z.object({ value: z.object({ choreID: z.string() }) }).parse(made);
  const choreID = parsed.value.choreID;

  await ctx.forgetBox('red');

  const changed = await ctx.act('chores.change', {
    choreID,
    when: { on: 'post.arrived', match: { box: 'blue' } },
  });

  const replacement = await ctx.readChoreWait(choreID);

  expect(replacement?.waitID).toBeString();

  await ctx.forgetBox('blue');
  await ctx.runWaits();
  await ctx.runWaits();

  expect(changed.kind).toBe('done');
  expect(ctx.broken).toStrictEqual([]);
});

test('it keeps each wait on a forgotten box, however it was set, and leaves none of their timers', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  await ctx.actAs('chores/a', 'threads.wait', {
    when: { on: 'post.arrived', match: { box: 'red' } },
  });

  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'wren', key: 'sent-1' });

  await ctx.act('chores.create', {
    brief: 'File it.',
    when: { on: 'post.arrived', match: { box: 'red' } },
  });

  await ctx.actAs('chores/a', 'threads.wait', {
    when: { on: 'post.arrived', match: { box: 'blue' } },
  });

  const before = await ctx.listTimers();

  await ctx.forgetBox('red');

  const count = await ctx.countWaits('chores/a');

  await ctx.runWaits();

  const after = await ctx.listTimers();

  expect({ before: before.length, count, after: after.length }).toStrictEqual({
    before: 4,
    count: 3,
    after: 4,
  });
});

test('it leaves the waits of a thread standing when the run they were set in is stopped', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const run = await ctx.begin('chores/a', ['threads.wait', 'post.send', 'post.arrived']);

  const cause = [{ type: 'threads.thread', id: 'chores/a' }, run];

  await ctx.actIn(cause, 'threads.wait', { when: { on: 'post.arrived', match: { box: 'red' } } });
  await ctx.actIn(cause, 'post.send', { box: 'blue', to: 'wren', key: 'sent-1' });
  await ctx.finish('chores/a', 'open');
  await ctx.stopRun(run.id);

  const count = await ctx.countWaits('chores/a');

  expect(count).toBe(2);
});

test('it wakes for each wait that a script set once the script is stopped', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const run = await ctx.begin('chores/a', [
    'chores.create',
    'threads.wait',
    'post.send',
    'post.arrived',
  ]);

  const starter = [{ type: 'threads.thread', id: 'chores/a' }, run];

  const cause = await ctx.startScript('script-1', 'chores/a', starter);

  const when = { on: 'post.arrived', match: { box: 'red' } };

  await ctx.actIn(cause, 'chores.create', { brief: 'File it.', when });
  await ctx.actIn(cause, 'threads.wait', { when });
  await ctx.actIn(cause, 'post.send', { box: 'blue', to: 'wren', key: 'sent-1' });
  await ctx.stopScript('script-1');
  await ctx.takeIn({ box: 'red', sender: 'robin', subject: 'beans', takenAtMs: 0 });
  await ctx.takeIn({ box: 'blue', sender: 'wren', subject: 'yes', takenAtMs: 0 });

  const heard = await ctx.readHeard();

  expect(heard).toIncludeSameMembers([
    ['File it.', 'post.arrived {"sender":"robin","subject":"beans"}'],
    [
      'post.arrived {"sender":"robin","subject":"beans"}',
      'post.arrived {"sender":"wren","subject":"yes"}',
    ],
  ]);
});

test("it hears nothing for a feature's own wait that a script set once the run that started the script is stopped", async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const run = await ctx.begin('chores/a', ['chores.create', 'threads.wait', 'post.arrived']);

  const starter = [{ type: 'threads.thread', id: 'chores/a' }, run];

  const cause = await ctx.startScript('script-1', 'chores/a', starter);

  const when = { on: 'post.arrived', match: { box: 'red' } };

  await ctx.actIn(cause, 'chores.create', { brief: 'File it.', when });
  await ctx.actIn(cause, 'threads.wait', { when });
  await ctx.finish('chores/a', 'open');
  await ctx.stopRun(run.id);
  await ctx.takeIn({ box: 'red', sender: 'robin', subject: 'beans', takenAtMs: 0 });

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([['post.arrived {"sender":"robin","subject":"beans"}']]);
});

test('it hears the reply to a letter that a narrow run sent, in its own box alone, and steps for it once you resume nixie', async () => {
  const ctx = await setupTest();

  const onlyRed = [{ type: 'post.box', in: ['red'] }];

  await ctx.open('chores/a');

  const run = await ctx.begin('chores/a', ['post.send'], onlyRed);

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

test('it counts the wait for a reply until the first one, and still wakes for the second', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'wren', key: 'sent-1' });
  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'kit', key: 'sent-2' });

  const before = await ctx.countWaits('chores/a');

  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'yes', takenAtMs: 0 });

  const after = await ctx.countWaits('chores/a');

  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'or no', takenAtMs: 0 });

  const heard = await ctx.readHeard();

  expect({ before, after, heard }).toStrictEqual({
    before: 2,
    after: 1,
    heard: [
      [
        'post.arrived {"sender":"wren","subject":"yes"}',
        'post.arrived {"sender":"wren","subject":"or no"}',
      ],
    ],
  });
});

test('it goes on counting a wait that a thread set itself, after a letter came for it', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'yes', takenAtMs: 0 });

  const count = await ctx.countWaits('chores/a');

  expect(count).toBe(1);
});

test('it stops the waits of one thread that have no end, and tells their source', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.open('chores/b');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: { box: 'red' } } });
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: { box: 'blue' } } });

  const ending = await ctx.setWait('chores/a', {
    when: { on: 'post.arrived', match: { box: 'green' } },
    until: 300_000,
  });

  const other = await ctx.setWait('chores/b', { when: { on: 'post.arrived', match: {} } });
  const stopped = await ctx.stopEndlessWaits('chores/a');
  const timerKeys = await ctx.listTimers();

  expect({ stopped, timerKeys: timerKeys.toSorted() }).toStrictEqual({
    stopped: 2,
    timerKeys: [`post/${ending.triggerID}`, `post/${other.triggerID}`].toSorted(),
  });
});

test('it leaves the wait for a reply whose letter is still on its way, which has no end yet', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.actAs('chores/a', 'post.send', { box: 'red', to: 'wren', key: 'sent-1' });

  const stopped = await ctx.stopEndlessWaits('chores/a');
  const count = await ctx.countWaits('chores/a');

  expect({ stopped, count }).toStrictEqual({ stopped: 0, count: 1 });
});

test('it sets no wait for an asker when you ask, or when the thread has ended', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.finish('chores/a', 'ended');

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
      },
    ],
  });
});

test('it sets no wait on another thread for a trigger that the thread which asks had to go without until it ended', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.open('chores/b');
  await ctx.begin('chores/a', ['threads.wait']);
  await ctx.finish('chores/a', 'ended');

  const set = await ctx.actAs('chores/a', 'threads.wait', {
    when: { on: 'post.arrived', match: {} },
    threadID: 'chores/b',
  });

  expect(set).toMatchObject({ kind: 'invalid' });
});

test('it holds a script to what its starter had when the script starts after the starter ended', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.begin('chores/a', ['threads.wait']);
  await ctx.finish('chores/a', 'ended');

  const cause = await ctx.startScript('script-1', 'chores/a', []);
  const set = await ctx.actIn(cause, 'threads.wait', { when: { on: 'post.arrived', match: {} } });

  expect(set).toMatchObject({ kind: 'invalid' });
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
  await ctx.begin('chores/b', ['threads.wait']);

  const input = { when: { on: 'post.arrived', match: {} } };

  const allowed = await ctx.actAs('chores/a', 'threads.wait', { ...input, threadID: 'chores/a' });
  const narrowed = await ctx.actAs('chores/a', 'threads.wait', { ...input, threadID: 'chores/b' });

  expect({ allowed: allowed.kind, narrowed: narrowed.kind }).toStrictEqual({
    allowed: 'done',
    narrowed: 'invalid',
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

  await ctx.act('chores.create', {
    brief: 'File it.',
    when: { on: 'post.arrived', match: { sender: 'wren@seeds.example' } },
  });

  const words = await ctx.readStoreText();

  expect({
    hasWaits: words.includes('post.arrived'),
    hasAddress: words.includes('wren@seeds.example'),
  }).toStrictEqual({ hasWaits: true, hasAddress: false });
});

test('it ends the waits of a thread that ends for good, and keeps those of one left open', async () => {
  const ctx = await setupTest();

  for (const threadID of ['chores/a', 'chores/b']) {
    await ctx.open(threadID);
    await ctx.actAs(threadID, 'threads.wait', { when: { on: 'post.arrived', match: {} } });
    await ctx.begin(threadID, []);
  }

  await ctx.finish('chores/a', 'ended');
  await ctx.finish('chores/b', 'open');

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

test('it neither lists nor stops a wait that a feature set for itself', async () => {
  const ctx = await setupTest();

  await ctx.act('chores.create', { brief: 'File it.', when: { on: 'post.arrived', match: {} } });

  const [waitID = ''] = await ctx.listTimers();
  const waits = await ctx.listWaits();

  const stopped = await ctx.act('threads.stop-wait', {
    triggerID: waitID.slice('post/'.length),
  });

  expect({ waits, stopped: stopped.kind }).toStrictEqual({ waits: [], stopped: 'refused' });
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

test('it counts no wait whose trigger the table withholds', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.actAs('chores/a', 'threads.wait', { when: { on: 'post.arrived', match: {} } });
  await ctx.actAs('chores/a', 'threads.wait', { when: { on: 'post.rang', match: {} } });

  ctx.columns.set('chores', ['post.arrived', 'threads.wait']);

  const count = await ctx.countWaits('chores/a');

  expect(count).toBe(1);
});

test('it keeps a firing for a busy waiter, and writes nothing of it until the waiter is free', async () => {
  const ctx = await setupTest();

  ctx.script.workOn = () => 'goes-on';

  await ctx.act('chores.create', { brief: 'Count.', when: { on: 'post.rang', match: {} } });

  const first = await ctx.ring(1);
  const busy = await ctx.ring(2);
  const pickedWhileBusy = await ctx.host.readKindPayloads('chores.picked');

  ctx.script.workOn = () => 'over';

  await ctx.host.runWorker('threads.chores-1');

  const again = await ctx.ring(2);
  const picked = await ctx.host.readKindPayloads('chores.picked');

  expect({
    kinds: [first.kind, busy.kind, again.kind],
    picked: [pickedWhileBusy.length, picked.length],
  }).toStrictEqual({ kinds: ['fired', 'busy', 'fired'], picked: [1, 2] });
});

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

  const count = await next.countWaits('chores/a');
  const heard = await next.readHeard();
  const waits = await ctx.listRows();

  expect({ goneAtMs, lookAtMs, count, heard, waits }).toStrictEqual({
    goneAtMs: 3_600_000,
    lookAtMs: 3_600_000,
    count: 0,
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

test('it keeps what a wait delivered from a box that is forgotten, and wakes nothing for it', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
  await ctx.takeIn({ box: 'red', sender: 'wren', subject: 'beans', takenAtMs: 0 });
  await ctx.forgetBox('red');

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

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: { box: 'red' } } });
  await ctx.act('kernel.pause', {});

  await waitForQuiet();

  const before = await ctx.listTimers();

  await ctx.forgetBox('red');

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

test('it leaves no timer of a forgotten wait, when its source was away as the wait was checked and its thread ended', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');
  await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: { box: 'red' } } });
  await ctx.forgetBox('red');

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

test('it leaves a wait that was stopped while its source was away out of the list, the count and what may be stopped, once the source is back', async () => {
  const ctx = await setupTest();

  await ctx.open('chores/a');

  const set = await ctx.setWait('chores/a', { when: { on: 'post.arrived', match: {} } });
  const away = await ctx.restartWithoutPost();

  await away.act('threads.stop-wait', { triggerID: set.triggerID });

  const back = await away.restartWithPostUnchecked();
  const listed = await back.act('threads.list-waits', {});
  const count = await back.countWaits('chores/a');
  const again = await back.act('threads.stop-wait', { triggerID: set.triggerID });

  expect({
    waits: listed,
    count,
    again: again.kind,
  }).toStrictEqual({
    waits: { kind: 'done', value: [], actionID: expect.any(String), sources: [] },
    count: 0,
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

  const made = await ctx.act('chores.create', {
    brief: 'Sort the letters.',
    ongoing: true,
    when: { on: 'post.rang', match: {} },
  });

  const choreID = z.object({ value: z.object({ choreID: z.string() }) }).parse(made).value.choreID;

  await ctx.setWait(`chores/${choreID}`, { when: { on: 'post.arrived', match: {} } });

  const before = await ctx.listWaits();

  await ctx.act('chores.forget', { choreID });
  await ctx.runWaits();

  const after = await ctx.listWaits();

  expect({ before, after }).toStrictEqual({ before: [expect.anything()], after: before });
});
