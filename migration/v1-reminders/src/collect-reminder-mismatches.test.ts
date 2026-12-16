import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildReminderEvents } from './build-reminder-events';
import type { StagedReminders } from './collect-reminder-mismatches';
import { collectReminderMismatches } from './collect-reminder-mismatches';
import type { ImportedReminder } from './types';

function setupTest(occurrence: ImportedReminder['occurrence']) {
  const identity = {
    actors: { ownerID: 'owner-1', assistantID: 'assistant-1', systemID: 'system/history' },
    eventIDOf: (sequence: number) => `history-${sequence}`,
  };

  const reminder: ImportedReminder = {
    reminderID: '00000000-0000-4000-8000-000000000001',
    shortID: 'aa1',
    text: 'Water the ferns',
    setAtMs: 1000,
    setSequence: 1,
    isSetByOwner: true,
    updateSequence: null,
    dueAtMs: 5000,
    sourceSequences: [1],
    occurrence,
  };

  const built = buildReminderEvents(reminder, { ...identity, newID: () => 'o-1' });

  const toStaged = (record: (typeof built.records)[number]) => ({
    eventID: record.eventID,
    kind: record.kind,
    atMs: record.atMs,
    actorID: record.actorID,
    subject: record.subject,
    references: record.references ?? [],
    origin: 'imported',
    payload: record.content.kind === 'present' ? record.content.payload : null,
  });

  const staged: StagedReminders = {
    events: new Map([
      [
        '00000000-0000-4000-8000-000000000001',
        built.records
          .filter((record) => record.subject.type === 'reminder')
          .map((record) => toStaged(record)),
      ],
    ]),
    timerEvents: new Map([
      [
        'reminders/o-1',
        built.records
          .filter((record) => record.subject.type === 'timer')
          .map((record) => toStaged(record)),
      ],
    ]),
    timers: built.records
      .filter((record) => record.subject.type === 'timer')
      .map((record) => ({
        key: record.subject.id,
        topic: 'reminders',
        set_event_id: record.eventID,
        due_at_ms: 5000,
        next_try_at_ms: 5000,
        state: 'pending',
      })),
    subjects: built.records.map((record) => ({ kind: record.kind, subject: record.subject })),
    items: [
      {
        reminder_id: '00000000-0000-4000-8000-000000000001',
        occurrence_id: 'o-1',
        owner_id: 'owner-1',
        due_at_ms: 5000,
        state: {
          pending: 'scheduled',
          delivered: 'delivered',
          skipped: 'cancelled',
          cancelled: 'cancelled',
        }[occurrence.kind],
      },
    ],
  };

  return {
    staged,
    collect: (stagedReminders: StagedReminders) =>
      collectReminderMismatches([reminder], stagedReminders, identity),
  };
}

test.each([
  { occurrence: { kind: 'pending', isOverdue: true } },
  { occurrence: { kind: 'delivered', deliveredAtMs: 5002, firedSequence: 2 } },
  { occurrence: { kind: 'skipped', skippedAtMs: 5002, skippedSequence: 2 } },
  {
    occurrence: {
      kind: 'cancelled',
      cancelledAtMs: 2000,
      cancelSequence: 2,
      isCancelledByOwner: false,
    },
  },
] as const)('it finds nothing when a $occurrence.kind reminder is staged as v1 says', (row) => {
  const ctx = setupTest(row.occurrence);

  expect(ctx.collect(ctx.staged)).toStrictEqual([]);
});

test.each([
  {
    fault: 'a delivery at another time',
    field: 'atMs',
    edit: { atMs: 0 },
  },
  {
    fault: 'a delivery by another actor',
    field: 'actorID',
    edit: { actorID: 'wrong' },
  },
  {
    fault: 'a delivery with another receipt and attempt',
    field: 'payload',
    edit: { payload: { occurrenceID: 'o-1', receipt: 'wrong', attempt: 99 } },
  },
  {
    fault: 'a delivery with no cause',
    field: 'references',
    edit: { references: [] },
  },
])('it reports $fault', (row) => {
  const ctx = setupTest({ kind: 'delivered', deliveredAtMs: 5002, firedSequence: 2 });
  const [set, delivered] = ctx.staged.events.get('00000000-0000-4000-8000-000000000001') ?? [];

  invariant(set !== undefined && delivered !== undefined, 'the arrangement stages two events');

  const changed = Object.assign(structuredClone(delivered), row.edit);

  const staged = {
    ...ctx.staged,
    events: new Map([['00000000-0000-4000-8000-000000000001', [set, changed]]]),
  };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: `its reminders.delivered differs from v1 in ${row.field}`,
    },
  ]);
});

test('it reports a reminders.set for another owner', () => {
  const ctx = setupTest({ kind: 'pending', isOverdue: false });
  const [set] = ctx.staged.events.get('00000000-0000-4000-8000-000000000001') ?? [];

  invariant(
    set?.payload !== undefined && set.payload !== null,
    'the arrangement stages a reminders.set',
  );

  const payload = Object.assign(structuredClone(set.payload), { ownerID: 'wrong-owner' });
  const changed = Object.assign(structuredClone(set), { payload });

  const staged = {
    ...ctx.staged,
    events: new Map([['00000000-0000-4000-8000-000000000001', [changed]]]),
  };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: 'its reminders.set differs from v1 in payload',
    },
  ]);
});

test.each([
  { fault: 'another owner', field: 'owner', edit: { owner_id: 'wrong-owner' } },
  { fault: 'another occurrence', field: 'occurrence', edit: { occurrence_id: 'o-2' } },
  { fault: 'a delivered state', field: 'state', edit: { state: 'delivered' } },
])('it reports a reminders projection row with $fault', (row) => {
  const ctx = setupTest({ kind: 'pending', isOverdue: false });

  const staged = {
    ...ctx.staged,
    items: ctx.staged.items.map((item) => Object.assign(structuredClone(item), row.edit)),
  };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: `its reminders projection row differs from v1 in ${row.field}`,
    },
  ]);
});

test('it reports a pending reminder whose timer has no scheduling.set event', () => {
  const ctx = setupTest({ kind: 'pending', isOverdue: false });
  const staged = { ...ctx.staged, timerEvents: new Map() };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: 'has 0 timer events [], expected 1 [scheduling.set]',
    },
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail:
        'is pending in v1 and needs one pending timer for its occurrence at 1970-01-01T00:00:05.000Z; found 1',
    },
  ]);
});

test.each([
  {
    fault: 'a timer moved to a fresh due time',
    found: 1,
    edit: { due_at_ms: 9000, next_try_at_ms: 9000 },
  },
  { fault: 'a timer that waits past its due time', found: 1, edit: { next_try_at_ms: 9000 } },
  { fault: 'a timer under another occurrence key', found: 0, edit: { key: 'reminders/o-2' } },
  { fault: 'a timer folded from another event', found: 1, edit: { set_event_id: 'another-event' } },
])('it reports a pending reminder with $fault', (row) => {
  const ctx = setupTest({ kind: 'pending', isOverdue: false });

  const staged = {
    ...ctx.staged,
    timers: ctx.staged.timers.map((timer) => Object.assign(structuredClone(timer), row.edit)),
  };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: `is pending in v1 and needs one pending timer for its occurrence at 1970-01-01T00:00:05.000Z; found ${row.found}`,
    },
  ]);
});

test('it reports a delivered reminder that still has a timer', () => {
  const ctx = setupTest({ kind: 'delivered', deliveredAtMs: 5002, firedSequence: 2 });

  const staged = {
    ...ctx.staged,
    timers: [
      {
        key: 'reminders/o-1',
        topic: 'reminders',
        due_at_ms: 5000,
        next_try_at_ms: 5000,
        state: 'pending',
        set_event_id: 'another-event',
      },
    ],
  };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: 'is delivered in v1 and must have no timer; found 1',
    },
    { what: 'scheduling_timers', detail: 'holds 1 reminder timers for 0 pending reminders' },
  ]);
});

test('it reports a staged reminder and timer that v1 does not have', () => {
  const ctx = setupTest({
    kind: 'cancelled',
    cancelledAtMs: 2000,
    cancelSequence: 2,
    isCancelledByOwner: true,
  });

  const staged = {
    ...ctx.staged,
    items: [
      ...ctx.staged.items,
      {
        reminder_id: '00000000-0000-4000-8000-000000000009',
        occurrence_id: 'o-9',
        owner_id: 'owner-1',
        due_at_ms: 5000,
        state: 'scheduled',
      },
    ],
    timers: [
      {
        key: 'reminders/o-9',
        topic: 'reminders',
        due_at_ms: 5000,
        next_try_at_ms: 5000,
        state: 'pending',
        set_event_id: 'another-event',
      },
    ],
  };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000009',
      detail: 'is staged, and v1 has no such reminder to import',
    },
    { what: 'scheduling_timers', detail: 'holds 1 reminder timers for 0 pending reminders' },
  ]);
});

test.each([
  {
    stray: 'about a reminder v1 does not have',
    kind: 'reminders.cancelled',
    subject: { type: 'reminder', id: '00000000-0000-4000-8000-000000000009' },
  },
  {
    stray: 'about another kind of subject',
    kind: 'reminders.cancelled',
    subject: { type: 'note', id: 'n-1' },
  },
  {
    stray: 'about a timer no imported reminder set',
    kind: 'scheduling.set',
    subject: { type: 'timer', id: 'reminders/o-9' },
  },
])('it reports a staged event $stray', (row) => {
  const ctx = setupTest({ kind: 'pending', isOverdue: false });

  const staged = {
    ...ctx.staged,
    subjects: [...ctx.staged.subjects, { kind: row.kind, subject: row.subject }],
  };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: `event ${row.kind}`,
      detail: `is about ${row.subject.type} ${row.subject.id}, which belongs to no imported reminder`,
    },
  ]);
});
