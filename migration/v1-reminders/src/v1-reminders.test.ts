import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { buildV1ReminderContents } from './test-utils/build-v1-reminder-contents.ts';
import { buildV1ReminderSource } from './test-utils/build-v1-reminder-source.ts';
import { createStagedStore } from './test-utils/create-staged-store.ts';
import type { V1ReminderSource } from './types.ts';
import { v1Reminders } from './v1-reminders.ts';

async function setupTest() {
  const staged = await createStagedStore();

  const importer = v1Reminders();
  const opened: { close: () => void }[] = [];

  onTestFinished(() => {
    for (const source of opened) {
      source.close();
    }
  });

  const openSource = (data: V1ReminderSource) => {
    const created = createV1TestSource(buildV1ReminderContents(data));

    opened.push(created);

    return created.source;
  };

  return {
    ...staged,
    importer,
    openSource,

    // A v1 copy with none of the reminder tables.
    openEmptySource: () => {
      const created = createV1TestSource({ records: [], extraSQL: [] });

      opened.push(created);

      return created.source;
    },

    // Stages a history event for each v1 record with the references the importer asks for, the way
    // the general importer does, then runs check, run and verify.
    importReminders: async (data: V1ReminderSource) => {
      const source = openSource(data);

      invariant(importer.historyReferences !== undefined, 'the importer names its history copies');

      const references = await importer.historyReferences(source);

      const history = await staged.importRecords(
        data.records.map((record) => ({
          eventID: staged.target.eventIDOf(record.sequence),
          seq: record.sequence,
          atMs: record.recorded_at,
          actorID: staged.target.actors.systemID,
          kind: `history.${record.kind}`,
          subject: { type: 'history.record', id: String(record.sequence) },
          references: references.get(record.sequence) ?? [],
          content: { kind: 'present', payload: { sequence: record.sequence } },
        })),
      );

      invariant(history.kind === 'imported', () => `history imports: ${JSON.stringify(history)}`);

      const refusals = await importer.check(source);
      const report = await importer.run(source, staged.target);
      const mismatches = await importer.verify(source, staged.target);

      return { source, refusals, report, mismatches };
    },
  };
}

test('it imports a pending, overdue, delivered, skipped and cancelled reminder, and verify finds nothing', async () => {
  const ctx = await setupTest();

  const imported = await ctx.importReminders(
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

  expect({
    refusals: imported.refusals,
    report: imported.report,
    mismatches: imported.mismatches,
  }).toStrictEqual({
    refusals: [],
    report: {
      counts: { pending: 2, overdue: 1, delivered: 1, skipped: 1, cancelled: 1 },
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
      accounted: {
        reminders: { kind: 'rows', imported: 5, skipped: 0, pending: 0, unrepresentable: 0 },
        reminder_versions: {
          kind: 'rows',
          imported: 5,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
        reminder_moves: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
        trigger_definitions: {
          kind: 'rows',
          imported: 0,
          skipped: 5,
          pending: 0,
          unrepresentable: 0,
        },
        trigger_keys: { kind: 'rows', imported: 0, skipped: 2, pending: 0, unrepresentable: 0 },
        trigger_sources: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      },
    },
    mismatches: [],
  });
});

test('it lists a v1 version that no imported reminder uses as skipped, so the reconciliation finds every row', async () => {
  const ctx = await setupTest();

  const base = buildV1ReminderSource([
    {
      reminderID: 'aaaaaaaa-0000-4000-8000-000000000011',
      shortID: 'ed1',
      name: 'Water the ferns',
      note: '',
      at: '2026-12-16T05:00:00.000Z',
      setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  const imported = await ctx.importReminders({
    ...base,
    versions: [
      ...base.versions,
      { reminder_hash: 'an-earlier-version', name: 'Water the fern', note: '', trigger: '{}' },
    ],
  });

  expect({
    versions: imported.report.accounted['reminder_versions'],
    excluded: imported.report.excluded.filter((entry) => entry.table === 'reminder_versions'),
  }).toStrictEqual({
    versions: { kind: 'rows', imported: 1, skipped: 1, pending: 0, unrepresentable: 0 },
    excluded: [
      {
        table: 'reminder_versions',
        reason: 'an earlier or left-out version; its record stays in imported history',
        rows: 1,
      },
    ],
  });
});

test('it folds into one pending timer at the original due time for each pending reminder and none for a spent one', async () => {
  const ctx = await setupTest();

  await ctx.importReminders(
    buildV1ReminderSource(
      [
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000051',
          shortID: 'od5',
          name: 'Overdue call',
          note: '',
          at: '2026-12-16T01:00:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'nothing',
        },
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000052',
          shortID: 'fu5',
          name: 'Future walk',
          note: '',
          at: '2026-12-16T05:00:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'nothing',
        },
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000053',
          shortID: 'dl5',
          name: 'Done stretch',
          note: '',
          at: '2026-12-16T00:30:00.000Z',
          setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
          after: 'fired',
          firedAt: '2026-12-16T00:30:02.000Z',
        },
        {
          reminderID: 'aaaaaaaa-0000-4000-8000-000000000054',
          shortID: 'cn5',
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

  await ctx.syncProjections();

  const rows = { timers: await ctx.readTimerRows(), reminders: await ctx.readReminderRows() };

  expect(rows).toStrictEqual({
    timers: [
      {
        topic: 'reminders',
        due_at_ms: Date.parse('2026-12-16T01:00:00.000Z'),
        next_try_at_ms: Date.parse('2026-12-16T01:00:00.000Z'),
        state: 'pending',
      },
      {
        topic: 'reminders',
        due_at_ms: Date.parse('2026-12-16T05:00:00.000Z'),
        next_try_at_ms: Date.parse('2026-12-16T05:00:00.000Z'),
        state: 'pending',
      },
    ],
    reminders: [
      {
        reminder_id: 'aaaaaaaa-0000-4000-8000-000000000051',
        owner_id: ctx.target.actors.assistantID,
        due_at_ms: Date.parse('2026-12-16T01:00:00.000Z'),
        state: 'scheduled',
      },
      {
        reminder_id: 'aaaaaaaa-0000-4000-8000-000000000052',
        owner_id: ctx.target.actors.assistantID,
        due_at_ms: Date.parse('2026-12-16T05:00:00.000Z'),
        state: 'scheduled',
      },
      {
        reminder_id: 'aaaaaaaa-0000-4000-8000-000000000053',
        owner_id: ctx.target.actors.assistantID,
        due_at_ms: Date.parse('2026-12-16T00:30:00.000Z'),
        state: 'delivered',
      },
      {
        reminder_id: 'aaaaaaaa-0000-4000-8000-000000000054',
        owner_id: ctx.target.actors.assistantID,
        due_at_ms: Date.parse('2026-12-16T03:00:00.000Z'),
        state: 'cancelled',
      },
    ],
  });
});

test('it names the assistant as setter of a reminder v1 set in the conversation and the system for one v1 moved in at start-up, and gives both to the assistant', async () => {
  const ctx = await setupTest();

  await ctx.importReminders(
    buildV1ReminderSource([
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000061',
        shortID: 'ch6',
        name: 'Sweep the chimney',
        note: '',
        at: '2026-12-20T09:00:00.000Z',
        setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
        after: 'nothing',
      },
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000062',
        shortID: 'mv6',
        name: 'Renew the permit',
        note: '',
        at: '2026-12-21T09:00:00.000Z',
        setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
        after: 'nothing',
        origin: 'migration',
      },
    ]),
  );

  await ctx.syncProjections();

  const events = await ctx.readEvents();
  const rows = await ctx.readReminderRows();

  expect({
    setters: events.filter((event) => event.kind === 'reminders.set').map((event) => event.actorID),
    owners: rows.map((row) => ({ reminderID: row.reminder_id, ownerID: row.owner_id })),
  }).toStrictEqual({
    setters: [ctx.target.actors.assistantID, ctx.target.actors.systemID],
    owners: [
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000061',
        ownerID: ctx.target.actors.assistantID,
      },
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000062',
        ownerID: ctx.target.actors.assistantID,
      },
    ],
  });
});

test('it keeps the v1 short ID, so the reminder resolves by it', async () => {
  const ctx = await setupTest();

  await ctx.importReminders(
    buildV1ReminderSource([
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000041',
        shortID: 'k7q2m9x4ab',
        name: 'Book the hall',
        note: '',
        at: '2026-12-16T05:00:00.000Z',
        setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
        after: 'nothing',
      },
    ]),
  );

  const resolved = await ctx.resolveShortID('k7q2m9x4ab');

  expect(resolved).toStrictEqual({
    type: 'reminders.reminder',
    id: 'aaaaaaaa-0000-4000-8000-000000000041',
  });
});

test('it erases the v1 history of an imported reminder when the reminder is forgotten, and keeps the rest', async () => {
  const ctx = await setupTest();

  await ctx.importReminders(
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

  await ctx.erase({ type: 'reminders.reminder', id: 'aaaaaaaa-0000-4000-8000-000000000031' });

  const events = await ctx.readEvents();

  const history = events
    .filter((event) => event.kind.startsWith('history.'))
    .map((event) => ({ kind: event.kind, payload: event.payload.kind }));

  expect(history).toStrictEqual([
    { kind: 'history.reminder.set', payload: 'erased' },
    { kind: 'history.reminder.cancelled', payload: 'erased' },
    { kind: 'history.reminder.set', payload: 'present' },
  ]);
});

test.each([
  {
    stray: 'a reminders event about a reminder v1 does not have',
    kind: 'reminders.cancelled',
    subject: { type: 'reminders.reminder', id: 'aaaaaaaa-0000-4000-8000-000000000099' },
    payload: { occurrenceID: 'o-99' },
  },
  {
    stray: 'a timer under the reminders topic that no imported reminder set',
    kind: 'scheduling.set',
    subject: { type: 'scheduling.timer', id: 'reminders/o-99' },
    payload: { key: 'reminders/o-99', topic: 'reminders', dueAtMs: 0, payload: {} },
  },
])('it reports $stray in the staged store', async (row) => {
  const ctx = await setupTest();

  await ctx.importRecords([
    {
      eventID: ctx.ids.uuid(),
      atMs: Date.parse('2026-12-16T00:00:00.000Z'),
      actorID: ctx.target.actors.systemID,
      kind: row.kind,
      subject: row.subject,
      content: { kind: 'present', payload: row.payload },
    },
  ]);

  const imported = await ctx.importReminders(buildV1ReminderSource([]));

  expect(imported.mismatches).toStrictEqual([
    {
      what: `event ${row.kind}`,
      detail: `is about ${row.subject.type} ${row.subject.id}, which belongs to no imported reminder`,
    },
  ]);
});

test('it refuses before any write when v1 has reminder moves it has not finished', async () => {
  const ctx = await setupTest();

  const source = ctx.openSource(buildV1ReminderSource([], { movesCount: 1 }));

  const refusals = await ctx.importer.check(source);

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

  const ctx = await setupTest();

  const source = ctx.openSource({
    ...data,
    reminders: data.reminders.map((row) =>
      Object.assign(structuredClone(row), { updated_sequence: 2 ** 53 }),
    ),
  });

  const refusals = await ctx.importer.check(source);

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringContaining('updated_sequence') },
  ]);
});

test('it refuses a v1 source with no reminders table before any write', async () => {
  const ctx = await setupTest();

  const source = ctx.openEmptySource();

  const refusals = await ctx.importer.check(source);

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringContaining('no such table') },
  ]);
});
