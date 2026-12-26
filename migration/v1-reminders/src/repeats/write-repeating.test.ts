import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLocalKeyRing } from '@heynixie/events';
import { createReminders } from '@heynixie/reminders';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { runImport } from '@heynixie/v1-import';
import {
  createKernelTestTarget,
  createV1Source,
  openTargetStore,
} from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { buildV1ReminderContents } from '../test-utils/build-v1-reminder-contents.ts';
import { buildV1RepeatSource } from '../test-utils/build-v1-repeat-source.ts';
import type { MockRepeat } from '../test-utils/build-v1-repeat-source.ts';
import { v1Reminders } from '../v1-reminders.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-repeats-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const carried: { afterMs: number | null } = { afterMs: null };

  const kernel = createKernelTestTarget({
    build: (actors) => ({
      features: [
        createReminders({
          threadID: 'home',
          readZone: () => Promise.resolve('UTC'),
          minGapMinutes: 15,
          readCarriedAfterMs: () => carried.afterMs,
        }).feature,
      ],
      services: [
        timers.create({ readZone: () => Promise.resolve('UTC') }),
        threads.create({
          actorID: actors.assistant.id,
          userID: actors.owner.id,
          operationsFor: () => [],
          isKindNamed: () => true,
          wakeLimit: { times: 4, tells: 'home' },
        }),
      ],
    }),
  });

  const targetPath = join(folder, 'v2', 'nixie.db');
  const targetKeyFile = join(folder, 'root.key');

  mkdirSync(join(folder, 'v2'));
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  return {
    importRepeat: async (repeat: Omit<MockRepeat, 'reminderID' | 'shortID' | 'name' | 'note'>) => {
      const contents = buildV1ReminderContents(
        buildV1RepeatSource(
          [
            {
              ...repeat,
              reminderID: 'aaaaaaaa-0000-4000-8000-000000000001',
              shortID: 'rp1',
              name: 'Ferns',
              note: 'Water the ferns',
            },
          ],

          // The source holds 5 records of its own.
          5,
        ),
      );

      const files = await createV1Source(folder, {
        deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
        withErasure: true,
        extraRecords: contents.records,
        extraSQL: contents.extraSQL,
      });

      return runImport(
        { ...files, targetPath, targetKeyFile },
        [
          v1Reminders({
            ownerZone: 'UTC',

            // the kernel target's clock, at 17:46 on 17 March 2030 in UTC
            readNowMs: () => 1_900_000_000_000,
            carryAfterMs: (afterMs) => {
              carried.afterMs = afterMs;
            },
          }),
        ],
        kernel.target,
      );
    },

    // The reminders that the imported store lists once it has started.
    listImported: async () => {
      const opened = await openTargetStore(targetPath);

      invariant(opened.kind === 'opened', 'the imported store opens');

      const started = await kernel.startImported(
        opened.store,
        openLocalKeyRing(new Uint8Array(32).fill(3)),
      );

      invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);
      onTestFinished(() => started.host.stop({ graceMs: 0 }));

      const owner = started.host.actors.get('owner');

      invariant(owner !== undefined, 'the owner actor is kept');

      const listed = await started.host
        .capability(owner, ['reminders.list'])
        .act('reminders.list', {});

      invariant(listed.kind === 'done', 'the user can list reminders');

      return listed.value.reminders;
    },
  };
}

test('it brings a daily reminder over whose next time v1 skipped, and it next comes the day after', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importRepeat({
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
    setAtMs: Date.parse('2030-03-14T00:00:00.000Z'),
    firedAt: [
      '2030-03-14T09:00:01.000Z',
      '2030-03-15T09:00:01.000Z',
      '2030-03-16T09:00:01.000Z',
      '2030-03-17T09:00:01.000Z',
    ],

    // A skip marks the time it drops, which is still to come, as handled.
    after: '2030-03-18T09:00:00.000Z',
    hold: null,
  });

  const listed = await ctx.listImported();

  expect({ kind: outcome.kind, listed }).toStrictEqual<unknown>({
    kind: 'imported',
    listed: [
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000001',
        name: 'Ferns',
        note: 'Water the ferns',
        timing: 'every day at 09:00 (UTC)',
        state: 'scheduled',
        nextAtMs: Date.parse('2030-03-19T09:00:00.000Z'),
        cameAtMs: [
          Date.parse('2030-03-15T09:00:01.000Z'),
          Date.parse('2030-03-16T09:00:01.000Z'),
          Date.parse('2030-03-17T09:00:01.000Z'),
        ],
      },
    ],
  });
});

test('it lists a reminder that comes every 30 minutes with no start date', async () => {
  const ctx = setupTest();

  await ctx.importRepeat({
    schedule: {
      repeat: { frequency: 'minutely', interval: 30, starts: '1970-01-01' },
      zone: 'owner',
      catchUp: 'once',
    },
    setAtMs: Date.parse('2030-03-14T00:00:00.000Z'),
    firedAt: [],
    after: '2030-03-17T09:00:00.000Z',
    hold: null,
  });

  const listed = await ctx.listImported();

  expect(listed.map((reminder) => reminder.timing)).toStrictEqual(['every 30 minutes (UTC)']);
});

test.each([
  {
    name: 'a time that passed after v1 stopped as still to come',
    after: '2030-03-16T09:00:00.000Z',
    hold: null,
    next: '2030-03-17T09:00:00.000Z',
  },
  {
    name: 'the time that a snooze moved',
    after: '2030-03-17T09:00:00.000Z',
    hold: { slot: '2030-03-18T09:00:00.000Z', until: '2030-03-18T15:00:00.000Z' },
    next: '2030-03-18T15:00:00.000Z',
  },
  {
    name: 'a snooze that ended after v1 stopped as a time just after the import',
    after: '2030-03-16T09:00:00.000Z',
    hold: { slot: '2030-03-17T09:00:00.000Z', until: '2030-03-17T15:00:00.000Z' },
    next: '2030-03-17T17:47:40.000Z',
  },
])('it brings over $name', async (row) => {
  const ctx = setupTest();

  const outcome = await ctx.importRepeat({
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
    setAtMs: Date.parse('2030-03-14T00:00:00.000Z'),
    firedAt: [],
    after: row.after,
    hold: row.hold,
  });

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const listed = await ctx.listImported();

  expect({
    next: listed.map((reminder) => reminder.nextAtMs),
    applied: outcome.manifest.conversions['reminders']?.applied,
  }).toStrictEqual({
    next: [Date.parse(row.next)],
    applied: [
      {
        what: 'v1 reminder rp1',
        detail: `goes on from ${row.after}, the last time v1 handled`,
      },
    ],
  });
});

test('it drops an ended snooze when the time after it has passed too, and says so', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importRepeat({
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
    setAtMs: Date.parse('2030-03-14T00:00:00.000Z'),
    firedAt: [],
    after: '2030-03-15T09:00:00.000Z',
    hold: { slot: '2030-03-16T09:00:00.000Z', until: '2030-03-16T15:00:00.000Z' },
  });

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const listed = await ctx.listImported();

  expect({
    next: listed.map((reminder) => reminder.nextAtMs),
    applied: outcome.manifest.conversions['reminders']?.applied,
  }).toStrictEqual({
    next: [Date.parse('2030-03-16T09:00:00.000Z')],
    applied: [
      {
        what: 'v1 reminder rp1',
        detail:
          'goes on from 2030-03-15T09:00:00.000Z, the last time v1 handled, without its snooze, because the time after the snoozed one has passed too',
      },
    ],
  });
});

test('it refuses the whole import for a schedule that comes too often, and says how to go on', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importRepeat({
    schedule: {
      repeat: { frequency: 'minutely', interval: 5, starts: '2030-03-14' },
      zone: 'owner',
      catchUp: 'once',
    },
    setAtMs: Date.parse('2030-03-14T00:00:00.000Z'),
    firedAt: [],
    after: '2030-03-17T09:00:00.000Z',
    hold: null,
  });

  invariant(outcome.kind === 'refused', 'the import refuses');

  expect(outcome.refusals).toStrictEqual([
    {
      code: 'reminder-not-set',
      detail: expect.stringMatching(
        /^reminders: v1 reminder rp1 can't go on in v2: .*at least 15 minutes apart.*Change it or cancel it in v1/u,
      ),
    },
  ]);
});

test('it goes on with the old minute schedule at the same times, which v1 counted from 1970', async () => {
  const ctx = setupTest();

  await ctx.importRepeat({
    schedule: { every: { minutes: 30 }, zone: 'owner', catchUp: 'once' },
    setAtMs: Date.parse('2030-03-14T00:00:00.000Z'),
    firedAt: [],
    after: '2030-03-17T17:30:00.000Z',
    hold: null,
  });

  const listed = await ctx.listImported();

  expect(listed.map((reminder) => reminder.nextAtMs)).toStrictEqual([
    Date.parse('2030-03-17T18:00:00.000Z'),
  ]);
});

test('it refuses the import when the time that v1 snoozed is not the next one in v2', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importRepeat({
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
    setAtMs: Date.parse('2030-03-14T00:00:00.000Z'),
    firedAt: [],
    after: '2030-03-17T09:00:00.000Z',
    hold: { slot: '2030-03-18T10:00:00.000Z', until: '2030-03-18T15:00:00.000Z' },
  });

  invariant(outcome.kind === 'refused', 'the import refuses');

  expect(outcome.refusals).toStrictEqual([
    {
      code: 'reminder-not-set',
      detail:
        "reminders: v1 reminder rp1 can't go on in v2: v1 snoozed its time at 2030-03-18T10:00:00.000Z, which isn't its next in v2. Change it or cancel it in v1, then stop v1, take a new fingerprint and import again.",
    },
  ]);
});
