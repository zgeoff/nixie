import { expect, test } from 'bun:test';
import type { Manifest } from '@heynixie/backup-set';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { startBackupsHost } from './test-utils/start-backups-host.ts';
import type { BackupsHostOptions } from './test-utils/start-backups-host.ts';

async function setupTest(options: BackupsHostOptions = {}) {
  const host = await startBackupsHost(options);

  return {
    ...host,

    // A whole set in the folder that nixie has no record of.
    putSet: (set: number, lineID: string) => {
      const manifest: Manifest = {
        format: 1,
        set,
        why: 'schedule',
        hasFilesFolder: true,
        lacksFiles: false,
        stagedAtMs: host.startMs,
        copyID: `copy-${String(set)}`,
        logSeq: 1000,
        lines: [{ lineID, fromSeq: 0 }],
        copies: [],
      };

      host.staging.sets.set(set, { manifest, receipt: null });
    },
    readWhy: () => [...host.staging.sets.values()].map((found) => found.manifest?.why),
    readChecks: async () => {
      const checks = await host.readKind('backups.checked');

      return checks.flatMap((check) => (check.kind === 'present' ? [check.payload] : []));
    },
  };
}

test('it numbers a set above the floor after a restore of an older copy', async () => {
  const ctx = await setupTest();

  await ctx.staging.writeFloor(41);
  await ctx.round();

  expect(ctx.staging.readShared().sets).toStrictEqual([42]);
});

test('it finishes a withdrawal interrupted after an older release raised the floor', async () => {
  const ctx = await setupTest();

  ctx.putSet(41, ctx.store.lineID);

  await ctx.round();
  await ctx.staging.writeFloor(41);
  await ctx.restart();
  await ctx.round();

  expect({
    withdrawn: await ctx.readKind('backups.withdrawn'),
    shared: ctx.staging.readShared(),
    read: await ctx.read(),
  }).toMatchObject({
    withdrawn: [{ kind: 'present', payload: { set: 41 } }],
    shared: { sets: [42], floor: 41, askedAtMs: null },
    read: { waiting: { set: 42, stagedAtMs: ctx.startMs } },
  });
});

test('it records a receipt even when an older release raised the floor over the set', async () => {
  const ctx = await setupTest();

  ctx.putSet(41, ctx.store.lineID);

  await ctx.round();
  await ctx.staging.writeFloor(42);

  ctx.publish(41);

  await ctx.restart();
  await ctx.round();

  expect({
    received: await ctx.readKind('backups.received'),
    withdrawn: await ctx.readKind('backups.withdrawn'),
    shared: ctx.staging.readShared(),
  }).toStrictEqual({
    received: [{ kind: 'present', payload: { set: 41, outcome: 'published', failure: null } }],
    withdrawn: [],
    shared: { sets: [], floor: 42, askedAtMs: ctx.startMs },
  });
});

test('it drops a set that another line of history staged', async () => {
  const ctx = await setupTest();

  ctx.putSet(41, 'the-replaced-store');

  await ctx.round();

  // The floor covers it, so a job that looks meanwhile publishes nothing of it.
  expect(ctx.staging.readShared()).toStrictEqual({ sets: [42], floor: 41, askedAtMs: null });
});

test('it stages a scheduled set at once while no set waits', async () => {
  const ctx = await setupTest();

  await ctx.round();

  const read = await ctx.read();

  expect(read).toStrictEqual({
    state: 'on',
    lastReceivedAtMs: null,
    waiting: { set: 1, stagedAtMs: ctx.startMs },
    failure: null,
    lastCheck: null,
    notice: null,
  });
});

test.each([true, false])(
  'it says in the manifest whether files that nixie keeps are missing: %j',
  async (lacksFiles) => {
    const ctx = await setupTest();

    ctx.folder.lacksFiles = lacksFiles;

    await ctx.round();

    expect(ctx.staging.sets.get(1)?.manifest).toMatchObject({
      format: 1,
      stagedFiles: [],
      hasFilesFolder: true,
      lacksFiles,
    });
  },
);

test('it stages no second set while one waits, however long the job is down', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.advanceHours(30);

  await ctx.round();

  expect(ctx.staging.readShared().sets).toStrictEqual([1]);
});

test('it stages the next set an interval after the last, once the job took that one', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.publish(1);

  await ctx.round();

  const early = ctx.staging.readShared().sets;

  ctx.advanceHours(1);

  await ctx.round();

  expect({ early, due: ctx.staging.readShared().sets }).toStrictEqual({ early: [], due: [2] });
});

test('it keeps the scheduled set and its floor when a record is forgotten', async () => {
  const ctx = await setupTest({ workers: 'running' });

  await waitForQuiet();

  await ctx.forgetNote();

  await waitForQuiet();

  expect({ shared: ctx.staging.readShared(), why: ctx.readWhy() }).toStrictEqual({
    shared: { sets: [1], floor: 0, askedAtMs: null },
    why: ['schedule'],
  });
});

test('it accepts the receipt of an in-flight copy after a forget', async () => {
  const ctx = await setupTest();

  await ctx.round();
  await ctx.forgetNote();

  ctx.staging.setIsJobRunning(true);

  await ctx.round();

  const during = ctx.staging.readShared().sets;

  ctx.publish(1);
  ctx.staging.setIsJobRunning(false);

  await ctx.round();

  const received = await ctx.readKind('backups.received');

  expect({ during, received, after: ctx.staging.readShared().sets }).toStrictEqual({
    during: [1],
    received: [{ kind: 'present', payload: { set: 1, outcome: 'published', failure: null } }],
    after: [],
  });
});

test('it stages a new set when the one that waited is gone from the folder', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.staging.sets.clear();
  ctx.advanceHours(1);

  await ctx.round();

  expect(ctx.staging.readShared().sets).toStrictEqual([2]);
});

test('it drops a set in an older format, and stages a new one', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.staging.sets.set(1, { manifest: null, receipt: null });
  ctx.advanceHours(1);

  await ctx.round();

  expect(ctx.staging.readShared().sets).toStrictEqual([2]);
});

test('it records a set whose start crashed after the marker, with the receipt that came meanwhile', async () => {
  const ctx = await setupTest();

  ctx.putSet(7, 'own');
  ctx.publish(7);

  await ctx.round();

  const read = await ctx.read();

  expect({ shared: ctx.staging.readShared().sets, read }).toStrictEqual({
    shared: [],
    read: {
      state: 'on',
      lastReceivedAtMs: ctx.startMs,
      waiting: null,
      failure: null,
      lastCheck: null,
      notice: null,
    },
  });
});

test('it makes one set for two asks before the copy', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.publish(1);

  await ctx.round();

  const answers = [await ctx.stage(), await ctx.stage()].map((answer) =>
    answer.kind === 'done' ? answer.value : answer,
  );

  await ctx.round();

  const asked = await ctx.readKind('backups.asked');

  expect({ answers, asks: asked.length, why: ctx.readWhy() }).toStrictEqual({
    answers: [{ kind: 'asked' }, { kind: 'asked' }],
    asks: 1,
    why: ['asked'],
  });
});

test('it makes the set that was asked for before a restart', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.publish(1);

  await ctx.round();
  await ctx.stage();
  await ctx.restart();
  await ctx.round();

  expect(ctx.readWhy()).toStrictEqual(['asked']);
});

test('it stages at once when a set is asked for', async () => {
  const ctx = await setupTest({ workers: 'running' });

  await waitForQuiet();

  ctx.publish(1);
  ctx.advanceHours(0.5);

  await waitForQuiet();

  await ctx.stage();

  await waitForQuiet();

  expect(ctx.readWhy()).toStrictEqual(['asked']);
});

test('it refuses with the sequence while a set is staged', async () => {
  const ctx = await setupTest();

  await ctx.round();

  const answer = await ctx.stage();

  expect(answer).toMatchObject({
    kind: 'refused',
    refusal: { code: 'set-waits', set: 1 },
  });
});

test('#recordReceipts lets an ask through right after the job sent the set that waited', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.publish(1);

  await ctx.recordReceipts();

  const answer = await ctx.stage();

  await ctx.round();

  const received = await ctx.readKind('backups.received');

  expect(answer).toMatchObject({ kind: 'done', value: { kind: 'asked' } });

  expect({
    received,
    logged: ctx.logged.filter((line) => Array.isArray(line) && line[0] === 'backups.received'),
    sets: ctx.staging.readShared().sets,
    why: ctx.readWhy(),
  }).toStrictEqual({
    received: [{ kind: 'present', payload: { set: 1, outcome: 'published', failure: null } }],
    logged: [['backups.received', { set: 1, outcome: 'published' }]],
    sets: [2],
    why: ['asked'],
  });
});

test('#recordReceipts records the receipt once when a forget precedes the next round', async () => {
  const ctx = await setupTest();

  await ctx.round();
  await ctx.forgetNote();

  ctx.publish(1);

  await ctx.recordReceipts();
  await ctx.round();

  expect({
    received: await ctx.readKind('backups.received'),
    withdrawn: await ctx.readKind('backups.withdrawn'),
  }).toStrictEqual({
    received: [{ kind: 'present', payload: { set: 1, outcome: 'published', failure: null } }],
    withdrawn: [],
  });
});

test('#recordReceipts lets the ask go on when the folder cannot be read', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.staging.setFailure(new Error('the disk is gone'));

  await ctx.recordReceipts();

  const answer = await ctx.stage();

  expect(answer).toMatchObject({ kind: 'refused', refusal: { code: 'set-waits', set: 1 } });
});

test('#recordReceipts records nothing for a set that the job has not answered for', async () => {
  const ctx = await setupTest();

  await ctx.round();
  await ctx.recordReceipts();

  const answer = await ctx.stage();

  expect(answer).toMatchObject({ kind: 'refused', refusal: { code: 'set-waits', set: 1 } });
});

test('it shows no card for a backup that a waiting set would refuse', async () => {
  const ctx = await setupTest({ asksForBackup: true });

  await ctx.round();

  const answer = await ctx.stage();

  expect(answer).toMatchObject({
    kind: 'refused',
    refusal: { code: 'set-waits', set: 1 },
  });
});

test('it refuses an approved backup once a set waits', async () => {
  const ctx = await setupTest({ asksForBackup: true });
  const asked = await ctx.stage();

  invariant(asked.kind === 'asked', 'the policy asks about a backup');

  await ctx.round();

  const answer = await ctx.approve(asked.actionID);
  const asks = await ctx.readKind('backups.asked');

  expect(answer).toMatchObject({
    kind: 'done',
    value: { result: { kind: 'refused', refusal: { code: 'set-waits', set: 1 } } },
  });

  expect(asks).toStrictEqual([]);
});

test('it stages nothing after a restore until the resume, then what is due', async () => {
  const ctx = await setupTest();

  await ctx.writeRestored('older-copy');
  await ctx.forgetNote();
  await ctx.round();

  const answer = await ctx.stage();

  const held = ctx.staging.readShared().sets;

  await ctx.resume();
  await ctx.round();

  expect({ held, resumed: ctx.readWhy() }).toStrictEqual({ held: [], resumed: ['schedule'] });
  expect(answer).toMatchObject({ kind: 'refused', refusal: { code: 'restore-waits' } });
});

test('it stages a scheduled set while a pause of yours holds', async () => {
  const ctx = await setupTest({ workers: 'running' });

  await waitForQuiet();

  ctx.publish(1);

  await ctx.pause();

  ctx.advanceHours(1);

  await waitForQuiet();

  expect(ctx.staging.readShared().sets).toStrictEqual([2]);
});

test('it stages nothing with backups off, and says so', async () => {
  const ctx = await setupTest({ isOff: true, workers: 'running' });

  await ctx.forgetNote();

  await waitForQuiet();

  const answer = await ctx.stage();

  expect({
    sets: ctx.staging.readShared().sets,
    read: await ctx.read(),
    health: await ctx.readHealth(),
    waiting: await ctx.readWaiting(),
  }).toStrictEqual({
    sets: [],
    read: { state: 'off' },
    health: { isReady: true, note: 'Off: this nixie keeps no backups.' },
    waiting: { items: [], nextAtMs: null },
  });

  expect(answer).toMatchObject({ kind: 'refused', refusal: { code: 'off' } });
});

test.each([
  ['is malformed', 'gate', "the backup job's receipt is malformed"],
  [
    'names another set',
    '{"format":1,"set":9,"outcome":"published","publish":3}',
    "the backup job's receipt names set 9",
  ],
  ['says why it failed', '{"format":1,"set":1,"outcome":"failed","failure":"no room"}', 'no room'],
])('it counts a set as failed when its receipt %s', async (_name, receipt, failure) => {
  const ctx = await setupTest();

  await ctx.round();

  const staged = ctx.staging.sets.get(1);

  ctx.staging.sets.set(1, { manifest: staged?.manifest ?? null, receipt });

  await ctx.round();

  const read = await ctx.read();

  expect(read).toMatchObject({ lastReceivedAtMs: null, waiting: null, failure });
});

test('it keeps the publication schedule after Forget and still stages a requested copy', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.publish(1);

  await ctx.round();
  await ctx.forgetNote();
  await ctx.round();

  const before = ctx.staging.readShared().sets;

  await ctx.stage();
  await ctx.round();

  expect({ before, why: ctx.readWhy() }).toStrictEqual({ before: [], why: ['asked'] });
});

test('it reports the newest failure and tries again an interval later', async () => {
  const ctx = await setupTest();

  await ctx.forgetNote();
  await ctx.round();

  ctx.fail(1, 'no room');

  await ctx.round();

  const failed = await ctx.read();

  const early = ctx.staging.readShared().sets;

  ctx.advanceHours(1);

  await ctx.round();

  expect({ failed, early, next: ctx.staging.readShared().sets }).toMatchObject({
    failed: { failure: 'no room' },
    early: [],
    next: [2],
  });
});

test('it keeps the staged set when the folder cannot be read', async () => {
  const ctx = await setupTest();
  const first = await ctx.read();

  await ctx.round();

  ctx.staging.setFailure(new Error('the receipt is a folder'));

  await expect(ctx.round()).rejects.toThrow('the receipt is a folder');

  const broken = await ctx.read();

  expect([first, broken]).toMatchObject([{ waiting: null }, { waiting: { set: 1 } }]);
});

test('it checks the newest pair once a set is published, and again 30 days after it opened', async () => {
  const ctx = await setupTest();

  await ctx.round();

  const before = ctx.staging.readShared().askedAtMs;

  ctx.publish(1);

  await ctx.round();

  const asked = ctx.staging.readShared().askedAtMs;

  ctx.staging.answerFetch({ kind: 'pair', folder: '/fetched', fileNames: [] });

  await ctx.round();

  const checked = await ctx.read();

  ctx.advanceHours(30 * 24 - 1);

  await ctx.round();

  const early = ctx.staging.readShared().askedAtMs;

  ctx.advanceHours(1);

  await ctx.round();

  expect({
    before,
    asked,
    checked,
    early,
    again: ctx.staging.readShared().askedAtMs,
  }).toMatchObject({
    before: null,
    asked: ctx.startMs,
    checked: { lastCheck: { outcome: 'opens', atMs: ctx.startMs } },
    early: null,
    again: ctx.startMs + 30 * 24 * 3_600_000,
  });
});

test('it detects a missing snapshot file even while held after restore, and stages nothing', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.publish(1);

  await ctx.recordReceipts();
  await ctx.writeRestored('older-copy');

  ctx.pair.opened = { kind: 'opens', keptFiles: ['kettle'] };

  await ctx.round();

  const asked = ctx.staging.readShared();

  ctx.staging.answerFetch({ kind: 'pair', folder: '/fetched', fileNames: [] });

  await ctx.round();

  expect({ asked, checks: await ctx.readChecks(), after: ctx.staging.readShared() }).toStrictEqual({
    asked: { sets: [], floor: 0, askedAtMs: ctx.startMs },
    checks: [{ outcome: 'broken', reason: '1 of 1 kept files are missing' }],
    after: { sets: [], floor: 0, askedAtMs: null },
  });
});

test.each([
  ['does not open', { kind: 'broken', reason: 'no mark' }, 'no mark'],
  [
    'lacks a file',
    { kind: 'opens', keptFiles: ['kettle', 'spade'] },
    '1 of 2 kept files are missing',
  ],
] as const)('it counts a pair that %s as broken, and checks again a day later', async (...row) => {
  const ctx = await setupTest();

  ctx.pair.opened = row[1];

  await ctx.round();

  ctx.publish(1);

  await ctx.round();

  ctx.staging.answerFetch({ kind: 'pair', folder: '/fetched', fileNames: ['kettle'] });

  await ctx.round();

  const health = await ctx.readHealth();
  const waiting = await ctx.readWaiting();

  ctx.advanceHours(24);

  await ctx.round();

  expect({
    checks: await ctx.readChecks(),
    health,
    waiting: waiting.items.length,
    asked: ctx.staging.readShared().askedAtMs,
  }).toStrictEqual({
    checks: [{ outcome: 'broken', reason: row[2] }],
    health: {
      isReady: false,
      reason: "the newest backup doesn't open. Last good backup: 3 Mar 2031, 22:00.",
    },
    waiting: 1,
    asked: ctx.startMs + 24 * 3_600_000,
  });
});

test('it records a failed check when the job answers nothing for a day, also over a restart', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.publish(1);

  await ctx.round();
  await ctx.restart();

  ctx.advanceHours(24);

  await ctx.round();

  const early = await ctx.readChecks();

  ctx.advanceHours(1);

  await ctx.round();

  expect({ early, checks: await ctx.readChecks() }).toStrictEqual({
    early: [],
    checks: [{ outcome: 'no-answer', reason: 'the backup job did not answer in time' }],
  });
});

test('it reports backups ready within twice the interval of a restart, after an upload older than that', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.publish(1);

  await ctx.round();

  ctx.advanceHours(50);

  await ctx.restart();
  await ctx.round();

  ctx.advanceHours(2);

  const within = await ctx.readHealth();

  ctx.advanceHours(0.1);

  expect({ within, after: await ctx.readHealth() }).toStrictEqual({
    within: { isReady: true, note: 'Last good backup: 3 Mar 2031, 22:00.' },
    after: {
      isReady: false,
      reason: 'no backup was received for two intervals. Last good backup: 3 Mar 2031, 22:00.',
    },
  });
});

test('it says that it has not looked before its first round, then that no backup reached storage', async () => {
  const ctx = await setupTest();

  const before = ctx.readHasLooked();

  await ctx.round();

  expect({ before, after: ctx.readHasLooked(), health: await ctx.readHealth() }).toStrictEqual({
    before: false,
    after: true,
    health: { isReady: true, note: 'No backup has reached storage yet.' },
  });
});

test('it needs no look while backups are off', async () => {
  const ctx = await setupTest({ isOff: true });

  expect(ctx.readHasLooked()).toBeTrue();
});

test('it gives a notice of a backup that nobody took for an interval, until storage takes one', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.advanceHours(1);

  const late = await ctx.read();

  ctx.publish(1);

  await ctx.round();

  const taken = await ctx.read();

  expect([late, taken]).toMatchObject([
    { notice: { cause: 'late', sinceMs: ctx.startMs + 3_600_000 } },
    { notice: null },
  ]);
});

test('it calls no backup late while a restored nixie waits for the resume', async () => {
  const ctx = await setupTest();

  await ctx.round();
  await ctx.writeRestored('older-copy');

  ctx.advanceHours(1);

  const held = await ctx.read();

  await ctx.resume();

  const resumed = await ctx.read();

  expect([held, resumed]).toMatchObject([{ notice: null }, { notice: { cause: 'late' } }]);
});

test('it calls no withdrawn backup late once a restored nixie is resumed', async () => {
  const ctx = await setupTest();

  await ctx.round();
  await ctx.writeRestored('older-copy');

  // The restore clears the folder, so the worker withdraws the set that the copy has on record.
  ctx.staging.sets.clear();
  ctx.advanceHours(1);

  await ctx.round();
  await ctx.resume();

  const read = await ctx.read();

  expect(read).toMatchObject({ waiting: null, notice: null });
});

test('it keeps the original deadline for a late backup across a forget', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.advanceHours(0.5);

  await ctx.forgetNote();
  await ctx.round();

  const early = await ctx.read();

  ctx.advanceHours(0.5);

  const late = await ctx.read();

  expect([early, late]).toMatchObject([
    { waiting: { set: 1 }, notice: null },
    { waiting: { set: 1 }, notice: { cause: 'late', sinceMs: ctx.startMs + 3_600_000 } },
  ]);
});

test('it gives a notice of a failed backup, also while the next one waits', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.fail(1, 'no room');

  await ctx.round();

  ctx.advanceHours(1);

  await ctx.round();

  const read = await ctx.read();

  expect(read).toMatchObject({
    waiting: { set: 2 },
    notice: { cause: 'failed', sinceMs: ctx.startMs },
  });
});

test('it raises one notice for a failed receipt, however many sets fail after it', async () => {
  const ctx = await setupTest();

  await ctx.round();

  ctx.fail(1, 'no room');

  await ctx.round();

  const first = await ctx.readWaiting();

  ctx.advanceHours(1);

  await ctx.round();

  ctx.fail(2, 'no room');

  await ctx.round();

  const second = await ctx.readWaiting();

  ctx.advanceHours(1);

  await ctx.round();

  ctx.publish(3);

  await ctx.round();

  const fixed = await ctx.readWaiting();

  expect(first).toStrictEqual({
    items: [
      {
        subject: { type: 'backups.set', id: expect.any(String) },
        sinceMs: ctx.startMs,
        level: 'alert',
      },
    ],
    nextAtMs: null,
  });

  expect(second).toStrictEqual(first);
  expect(fixed.items).toStrictEqual([]);
});

test('it raises one notice for an hour with no receipt, even when a record was forgotten', async () => {
  const ctx = await setupTest();

  await ctx.round();

  const waits = await ctx.readWaiting();

  ctx.advanceHours(0.5);

  await ctx.forgetNote();
  await ctx.round();

  ctx.advanceHours(0.5);

  const late = await ctx.readWaiting();

  expect({ waits, late }).toStrictEqual({
    waits: { items: [], nextAtMs: ctx.startMs + 3_600_000 },
    late: {
      items: [
        {
          subject: { type: 'backups.set', id: expect.any(String) },
          sinceMs: ctx.startMs + 3_600_000,
          level: 'alert',
        },
      ],
      nextAtMs: null,
    },
  });
});
