import { expect, test } from 'bun:test';
import { REMINDER_SUBJECT_TYPE } from '@heynixie/reminders';
import { timerSubjectType } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { buildReminderEvents } from './build-reminder-events.ts';
import type { StagedReminders } from './collect-reminder-mismatches.ts';
import { collectReminderMismatches } from './collect-reminder-mismatches.ts';
import type { ImportedReminder } from './types.ts';

function setupTest(occurrence: ImportedReminder['occurrence']) {
  const identity = {
    actors: { ownerID: 'owner-1', assistantID: 'assistant-1', systemID: 'system/history' },
    eventIDOf: (sequence: number) => `history-${sequence}`,
  };

  const reminder: ImportedReminder = {
    reminderID: '00000000-0000-4000-8000-000000000001',
    shortID: 'aa1',
    content: { name: 'Ferns', note: 'Water the ferns', when: { at: 5000 } },
    setAtMs: 1000,
    setSequence: 1,
    setBy: 'assistant',
    updateSequence: null,
    sourceSequences: [1],
    occurrence,
  };

  const built = buildReminderEvents(reminder, { ...identity, newID: () => 'event-1' });

  const toStaged = (record: (typeof built)[number], shortID: string | null) => ({
    eventID: record.eventID,
    kind: record.kind,
    atMs: record.atMs,
    actorID: record.actorID,
    subject: record.subject,
    shortID,
    references: record.references ?? [],
    origin: 'imported',
    payload: record.content.kind === 'present' ? record.content.payload : null,
  });

  const staged: StagedReminders = {
    events: new Map([
      [
        '00000000-0000-4000-8000-000000000001',
        built
          .filter((record) => record.subject.type === REMINDER_SUBJECT_TYPE)
          .map((record) => toStaged(record, 'aa1')),
      ],
    ]),
    timerEvents: new Map([
      [
        'reminders/00000000-0000-4000-8000-000000000001',
        built
          .filter((record) => record.subject.type === timerSubjectType)
          .map((record) => toStaged(record, null)),
      ],
    ]),
    repeatEvents: new Map(),
    subjects: built.map((record) => ({ kind: record.kind, subject: record.subject })),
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
    },
  },
] as const)('it finds nothing when a $occurrence.kind reminder is staged as v1 says', (row) => {
  const ctx = setupTest(row.occurrence);

  expect(ctx.collect(ctx.staged)).toStrictEqual([]);
});

test.each(['timers.unknown', 'reminders.set'])(
  'it reports %s in place of a timer event that the import writes',
  (kind) => {
    const ctx = setupTest({ kind: 'pending', isOverdue: true });

    const [event] =
      ctx.staged.timerEvents.get('reminders/00000000-0000-4000-8000-000000000001') ?? [];

    invariant(event, 'a pending reminder has its timer');

    const timerEvents = new Map([
      ['reminders/00000000-0000-4000-8000-000000000001', [{ ...event, kind }]],
    ]);

    expect(ctx.collect({ ...ctx.staged, timerEvents })).toStrictEqual([
      {
        what: 'reminder 00000000-0000-4000-8000-000000000001',
        detail: 'its timers.set differs from v1 in kind',
      },
    ]);
  },
);

test('it reports a timer event that the timers feature can not read', () => {
  const ctx = setupTest({ kind: 'pending', isOverdue: true });

  const [event] =
    ctx.staged.timerEvents.get('reminders/00000000-0000-4000-8000-000000000001') ?? [];

  invariant(event, 'a pending reminder has its timer');

  const payload = { ...event.payload, topic: 7 };

  const timerEvents = new Map([
    ['reminders/00000000-0000-4000-8000-000000000001', [{ ...event, payload }]],
  ]);

  expect(ctx.collect({ ...ctx.staged, timerEvents })).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: 'its timers.set differs from v1 in payload',
    },
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: "the timers feature can't read it: timers.set has no usable topic",
    },
  ]);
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
    fault: 'a delivery that holds something',
    field: 'payload',
    edit: { payload: { receipt: 'wrong' } },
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

test('it reports a reminders.set with another note', () => {
  const ctx = setupTest({ kind: 'pending', isOverdue: false });
  const [set] = ctx.staged.events.get('00000000-0000-4000-8000-000000000001') ?? [];

  invariant(
    set?.payload !== undefined && set.payload !== null,
    'the arrangement stages a reminders.set',
  );

  const payload = Object.assign(structuredClone(set.payload), { note: 'Water the moss' });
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

test('it reports a reminders.set under another short ID', () => {
  const ctx = setupTest({ kind: 'pending', isOverdue: false });
  const [set] = ctx.staged.events.get('00000000-0000-4000-8000-000000000001') ?? [];

  invariant(set !== undefined, 'the arrangement stages a reminders.set');

  const staged = {
    ...ctx.staged,
    events: new Map([['00000000-0000-4000-8000-000000000001', [{ ...set, shortID: 'r1234' }]]]),
  };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: 'its reminders.set differs from v1 in shortID',
    },
  ]);
});

test('it reports a pending reminder whose timer has no timers.set event', () => {
  const ctx = setupTest({ kind: 'pending', isOverdue: false });
  const staged = { ...ctx.staged, timerEvents: new Map() };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: 'has 0 timer events [], expected 1 [timers.set]',
    },
  ]);
});

test.each([
  {
    fault: 'a timer moved to a fresh due time',
    field: 'payload',
    edit: {
      payload: {
        key: 'reminders/00000000-0000-4000-8000-000000000001',
        topic: 'reminders',
        dueAtMs: 9000,
        payload: {},
      },
    },
  },
  {
    fault: 'a timer that serves no reminder',
    field: 'references',
    edit: { references: [] },
  },
])('it reports a pending reminder with $fault', (row) => {
  const ctx = setupTest({ kind: 'pending', isOverdue: false });

  const [timerSet] =
    ctx.staged.timerEvents.get('reminders/00000000-0000-4000-8000-000000000001') ?? [];

  invariant(timerSet !== undefined, 'the arrangement stages a timers.set');

  const staged = {
    ...ctx.staged,
    timerEvents: new Map([
      [
        'reminders/00000000-0000-4000-8000-000000000001',
        [Object.assign(structuredClone(timerSet), row.edit)],
      ],
    ]),
  };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: `its timers.set differs from v1 in ${row.field}`,
    },
  ]);
});

test('it reports a delivered reminder that still has a timer', () => {
  const pending = setupTest({ kind: 'pending', isOverdue: false });
  const ctx = setupTest({ kind: 'delivered', deliveredAtMs: 5002, firedSequence: 2 });
  const staged = { ...ctx.staged, timerEvents: pending.staged.timerEvents };

  expect(ctx.collect(staged)).toStrictEqual([
    {
      what: 'reminder 00000000-0000-4000-8000-000000000001',
      detail: 'has 1 timer events [timers.set], expected 0 []',
    },
  ]);
});

test.each([
  {
    stray: 'about a reminder v1 does not have',
    kind: 'reminders.cancelled',
    subject: { type: 'reminders.reminder', id: '00000000-0000-4000-8000-000000000009' },
  },
  {
    stray: 'about another kind of subject',
    kind: 'reminders.cancelled',
    subject: { type: 'notebook.note', id: 'n-1' },
  },
  {
    stray: 'about a timer no imported reminder set',
    kind: 'timers.set',
    subject: { type: 'timers.timer', id: 'reminders/o-9' },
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
