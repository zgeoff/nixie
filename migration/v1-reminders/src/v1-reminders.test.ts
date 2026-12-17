import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '@heynixie/core';
import { stageImport } from '@heynixie/core/import';
import { manualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { reminders } from '@heynixie/reminders';
import { scheduling, timers } from '@heynixie/scheduling';
import { openSqliteStore } from '@heynixie/store-sqlite';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildV1ReminderSource } from './test-utils/build-v1-reminder-source';
import { seedV1Source } from './test-utils/seed-v1-source';
import type { V1ReminderSource } from './types';
import { v1Reminders } from './v1-reminders';

function setupTest(data: V1ReminderSource) {
  const folder = mkdtempSync(join(tmpdir(), 'v1-reminders-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const v1Opened = openSqliteStore(join(folder, 'v1.db'));

  invariant(v1Opened.kind === 'opened', 'the v1 copy opens');

  onTestFinished(() => {
    v1Opened.store.close();
  });

  const source = seedV1Source(v1Opened.store, data);
  const dataPath = join(folder, 'nixie.db');
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const deliveredKeys: string[] = [];

  // Only the features an imported reminder needs, with a receiver that records each delivery.
  const buildFeatures = () => {
    const reminding = reminders({
      timers,
      deliver: (_tx, item) => {
        deliveredKeys.push(item.key);

        return { kind: 'accepted', receipt: item.key };
      },
    });

    return [reminding, scheduling({ handlers: { reminders: reminding.onDue } })] as const;
  };

  const actors = {
    ownerID: crypto.randomUUID(),
    assistantID: crypto.randomUUID(),
    systemID: 'system/history',
  };

  return {
    source,
    actors,
    deliveredKeys,
    importer: v1Reminders(),

    // Starts the staged store with the reminders and scheduling features on the given clock.
    startReminders: (clock: ReturnType<typeof manualClock>) =>
      start(async (scope) => ({
        store: await scope.open('store', () => {
          const opened = openSqliteStore(dataPath);

          invariant(opened.kind === 'opened', 'the imported store opens');

          return opened.store;
        }),
        keyRing: openLocalKeyRing(rootKey),
        features: buildFeatures(),
        policy: { 'reminders.forget': () => ({ kind: 'allow' }) },
        clock,
      })),

    // Stages a fresh store the way the general importer does, with a history event for each v1
    // record, then runs check, run and verify.
    importReminders: async () => {
      const opened = openSqliteStore(dataPath);

      invariant(opened.kind === 'opened', 'the target opens');

      onTestFinished(() => {
        opened.store.close();
      });

      const staged = stageImport({
        store: opened.store,
        keyRing: openLocalKeyRing(rootKey),
        features: buildFeatures(),
        clock: systemClock,
      });

      invariant(staged.kind === 'staged', 'the target stages');

      const target: StagedStore = {
        transaction: (work) => staged.transaction(work),
        eventIDOf: (sequence) => `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
        actors,
      };

      staged.transaction((sql, log) => {
        staged.actor(sql, { actorID: actors.ownerID, role: 'owner' });
        staged.actor(sql, { actorID: actors.assistantID, role: 'assistant' });

        importEvents(
          sql,
          log,
          data.records.map((record) => ({
            eventID: target.eventIDOf(record.sequence),
            atMs: record.recorded_at,
            actorID: actors.systemID,
            kind: `history.${record.kind}`,
            subject: { type: 'history', id: String(record.sequence) },
            content: { kind: 'present', payload: { sequence: record.sequence } },
          })),
        );
      });

      const importer = v1Reminders();

      const refusals = await importer.check(source);
      const report = await importer.run(source, target);
      const mismatches = await importer.verify(source, target);

      staged.activate({ sourceFingerprint: 'synthetic', counts: report.counts });
      opened.store.close();

      return { refusals, report, mismatches };
    },
  };
}

test('it delivers an overdue and a future pending reminder once each, and a delivered, skipped or cancelled one never', async () => {
  const ctx = setupTest(
    buildV1ReminderSource(
      [
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'od1',
          name: 'Overdue call',
          note: '',
          at: '2026-12-16T01:00:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'nothing',
        },
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000002',
          shortID: 'fu1',
          name: 'Future walk',
          note: '',
          at: '2026-12-16T05:00:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'nothing',
        },
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000003',
          shortID: 'dl1',
          name: 'Done stretch',
          note: '',
          at: '2026-12-16T00:30:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'fired',
          firedAt: '2026-12-16T00:30:02.000Z',
        },
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000005',
          shortID: 'sk1',
          name: 'Skipped tea',
          note: '',
          at: '2026-12-16T00:45:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'skipped',
        },
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000004',
          shortID: 'cn1',
          name: 'Dropped',
          note: '',
          at: '2026-12-16T03:00:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'cancelled',
        },
      ],
      { headAtMs: Date.parse('2026-12-16T02:00:00.000Z') },
    ),
  );

  const imported = await ctx.importReminders();

  const clock = manualClock(Date.parse('2026-12-16T02:00:00.000Z'));

  const running = await ctx.startReminders(clock);

  invariant(running.kind === 'running', 'the store starts');
  onTestFinished(() => running.stop());

  clock.advance(60_000);

  await running.idle();

  const afterStart = ctx.deliveredKeys.length;

  clock.advance(4 * 60 * 60_000);

  await running.idle();

  clock.advance(60_000);

  await running.idle();

  const delivered = running
    .history({ limit: 1000 })
    .filter((event) => event.kind === 'reminders.delivered' && event.origin === 'native')
    .map((event) => event.subject.id);

  expect({ imported, afterStart, delivered }).toStrictEqual({
    imported: {
      refusals: [],
      report: {
        counts: {
          pending: 2,
          overdue: 1,
          delivered: 1,
          skipped: 1,
          cancelled: 1,
          shortIDsDropped: 5,
        },
        excluded: [
          {
            table: 'trigger_definitions',
            reason: 'a reminder trigger; the imported reminder sets its own timer',
            rows: 5,
          },
          {
            table: 'trigger_keys',
            reason:
              'the fire key of an imported spent reminder; the reminder imports as delivered or cancelled',
            rows: 2,
          },
        ],
      },
      mismatches: [],
    },
    afterStart: 1,
    delivered: ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'],
  });
});

test('it delivers nothing again after a restart', async () => {
  const ctx = setupTest(
    buildV1ReminderSource(
      [
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000011',
          shortID: 'od2',
          name: 'Overdue call',
          note: '',
          at: '2026-12-16T01:00:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'nothing',
        },
      ],
      { headAtMs: Date.parse('2026-12-16T02:00:00.000Z') },
    ),
  );

  await ctx.importReminders();

  const clock = manualClock(Date.parse('2026-12-16T02:00:00.000Z'));

  const first = await ctx.startReminders(clock);

  invariant(first.kind === 'running', 'the store starts');

  clock.advance(60_000);

  await first.idle();
  await first.stop();

  const second = await ctx.startReminders(clock);

  invariant(second.kind === 'running', 'the store restarts');
  onTestFinished(() => second.stop());

  clock.advance(60 * 60_000);

  await second.idle();

  expect(ctx.deliveredKeys).toHaveLength(1);
});

test('it erases the v1 history of an imported reminder when the owner forgets it, and keeps the rest', async () => {
  const ctx = setupTest(
    buildV1ReminderSource(
      [
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000031',
          shortID: 'fg1',
          name: 'Return the ladder',
          note: '',
          at: '2026-12-16T01:00:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'cancelled',
        },
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000032',
          shortID: 'kp1',
          name: 'Book the hall',
          note: '',
          at: '2026-12-16T05:00:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'nothing',
        },
      ],
      { headAtMs: Date.parse('2026-12-16T02:00:00.000Z') },
    ),
  );

  await ctx.importReminders();

  const running = await ctx.startReminders(manualClock(Date.parse('2026-12-16T02:00:00.000Z')));

  invariant(running.kind === 'running', 'the store starts');
  onTestFinished(() => running.stop());

  const forgotten = await running
    .client({ actorID: ctx.actors.ownerID, role: 'owner' }, ['reminders.forget'])
    .call('reminders.forget', { reminderID: 'aaaaaaaa-0000-4000-8000-000000000031' });

  const history = running
    .history({ limit: 1000 })
    .filter((event) => event.kind.startsWith('history.reminder.'))
    .map((event) => ({ kind: event.kind, payload: event.payload.kind }));

  expect({ forgotten, history }).toStrictEqual({
    forgotten: { kind: 'done', value: { kind: 'forgotten' } },
    history: [
      { kind: 'history.reminder.set', payload: 'erased' },
      { kind: 'history.reminder.cancelled', payload: 'erased' },
      { kind: 'history.reminder.set', payload: 'present' },
    ],
  });
});

test('it refuses before any write when v1 has reminder moves it has not finished', async () => {
  const ctx = setupTest(buildV1ReminderSource([], { movesCount: 1 }));

  const refusals = await ctx.importer.check(ctx.source);

  expect(refusals).toStrictEqual([
    { code: 'reminder-moves-pending', detail: expect.stringContaining('Start v1 once') },
  ]);
});

test('it refuses a v1 value that its column type cannot hold before any write', async () => {
  const data = buildV1ReminderSource([
    {
      reminderID: 'aaaaaaaa-0000-4000-8000-000000000021',
      shortID: 'big',
      name: 'Water the ferns',
      note: '',
      at: '2026-12-16T05:00:00.000Z',
      setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  const ctx = setupTest({
    ...data,
    reminders: data.reminders.map((row) =>
      Object.assign(structuredClone(row), { updated_sequence: 2 ** 53 }),
    ),
  });

  const refusals = await ctx.importer.check(ctx.source);

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringContaining('updated_sequence') },
  ]);
});

test('it refuses a v1 source with no reminders table before any write', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'v1-reminders-empty-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const opened = openSqliteStore(join(folder, 'empty.db'));

  invariant(opened.kind === 'opened', 'the empty copy opens');

  onTestFinished(() => {
    opened.store.close();
  });

  const source = {
    head: { recordedAtMs: 0 },
    all: (text: string) => opened.store.transaction((sql) => sql.all(text)),
    get: (text: string) => opened.store.transaction((sql) => sql.get(text)),
    openSealed: () => Promise.resolve({ kind: 'missing' as const }),
  };

  const refusals = await v1Reminders().check(source);

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringContaining('no such table') },
  ]);
});
