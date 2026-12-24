import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildV1ReminderSource } from '../test-utils/build-v1-reminder-source.ts';
import { buildV1RepeatSource } from '../test-utils/build-v1-repeat-source.ts';
import type { V1ReminderSource } from '../types.ts';
import { collectReminderPlan } from './collect-reminder-plan.ts';

test('it imports an armed one-time reminder as pending at its original due time', () => {
  const source = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000001',
      shortID: 'aa1',
      name: 'Water the ferns',
      note: '',
      at: '2027-01-02T09:00:00.000Z',
      setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 })).toStrictEqual({
    reminders: [
      {
        reminderID: '00000000-0000-4000-8000-000000000001',
        shortID: 'aa1',
        content: {
          name: 'Water the ferns',
          note: 'Water the ferns',
          when: { at: Date.parse('2027-01-02T09:00:00.000Z') },
        },
        setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
        setSequence: 1,
        setBy: 'assistant',
        updateSequence: null,
        occurrence: { kind: 'pending', isOverdue: false },
        sourceSequences: [1],
      },
    ],
    refusals: [],
    excluded: [
      {
        table: 'trigger_definitions',
        reason: 'a reminder trigger; the imported reminder sets its own timer',
        rows: 1,
      },
    ],
  });
});

test('it keeps the original due time of a reminder that was overdue when v1 stopped', () => {
  const source = buildV1ReminderSource(
    [
      {
        reminderID: '00000000-0000-4000-8000-000000000002',
        shortID: 'aa2',
        name: 'Call the vet',
        note: '',
        at: '2026-12-16T08:00:00+01:00',
        setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
        after: 'nothing',
      },
    ],
    { headAtMs: Date.parse('2026-12-16T12:00:00.000Z') },
  );

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 }).reminders).toStrictEqual([
    expect.objectContaining({
      content: {
        name: 'Call the vet',
        note: 'Call the vet',
        when: { at: Date.parse('2026-12-16T07:00:00.000Z') },
      },
      occurrence: { kind: 'pending', isOverdue: true },
    }),
  ]);
});

test('it imports a fired one-time reminder as delivered at its v1 fire time', () => {
  const source = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000003',
      shortID: 'aa3',
      name: 'Stretch',
      note: 'Ten minutes',
      at: '2026-12-16T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'fired',
      firedAt: '2026-12-16T06:00:04.000Z',
    },
  ]);

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 })).toStrictEqual({
    reminders: [
      expect.objectContaining({
        content: {
          name: 'Stretch',
          note: 'Ten minutes',
          when: { at: Date.parse('2026-12-16T06:00:00.000Z') },
        },
        occurrence: {
          kind: 'delivered',
          deliveredAtMs: Date.parse('2026-12-16T06:00:04.000Z'),
          firedSequence: 2,
        },
        sourceSequences: [1, 2],
      }),
    ],
    refusals: [],
    excluded: [
      {
        table: 'trigger_definitions',
        reason: 'a reminder trigger; the imported reminder sets its own timer',
        rows: 1,
      },
      {
        table: 'trigger_keys',
        reason:
          'the fire key of an imported spent reminder; the reminder imports as delivered or cancelled',
        rows: 1,
      },
    ],
  });
});

test.each([
  [
    'skipped',
    { kind: 'skipped', skippedAtMs: Date.parse('2026-12-16T06:30:00.000Z'), skippedSequence: 2 },
  ],
  [
    'cancelled',
    {
      kind: 'cancelled',
      cancelledAtMs: Date.parse('2026-12-15T00:00:01.000Z'),
      cancelSequence: 2,
    },
  ],
] as const)('it imports a %s one-time reminder as spent', (after, occurrence) => {
  const source = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000004',
      shortID: 'aa4',
      name: 'Bins out',
      note: '',
      at: '2026-12-16T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after,
      firedAt: '2026-12-16T06:30:00.000Z',
    },
  ]);

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 }).reminders).toStrictEqual([
    expect.objectContaining({ occurrence }),
  ]);
});

test('it refuses a reminder whose row says active while v1 holds its fire key', () => {
  const fired = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000005',
      shortID: 'aa5',
      name: 'Bins out',
      note: '',
      at: '2026-12-16T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'fired',
    },
  ]);

  const [row] = fired.reminders;

  invariant(row !== undefined, 'the builder writes a reminders row');

  const source = { ...fired, reminders: [{ ...row, state: 'active', fired_at: null }] };

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 }).refusals).toStrictEqual([
    { code: 'reminder-state-inconsistent', detail: expect.stringContaining('aa5') },
  ]);
});

test('it refuses a reminder whose row says fired while v1 holds no fire key', () => {
  const fired = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000006',
      shortID: 'aa6',
      name: 'Bins out',
      note: '',
      at: '2026-12-16T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'fired',
    },
  ]);

  expect(
    collectReminderPlan({ ...fired, sourceKeys: [] }, { ownerZone: 'UTC', nowMs: 0 }).refusals,
  ).toStrictEqual([
    { code: 'reminder-state-inconsistent', detail: expect.stringContaining('aa6') },
  ]);
});

test('it refuses an active reminder whose trigger v1 no longer arms', () => {
  const pending = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000007',
      shortID: 'aa7',
      name: 'Bins out',
      note: '',
      at: '2027-01-01T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  const [definition] = pending.definitions;

  invariant(definition !== undefined, 'the builder writes a trigger definition');

  const source = { ...pending, definitions: [{ ...definition, definition_hash: null }] };

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 }).refusals).toStrictEqual([
    { code: 'reminder-state-inconsistent', detail: expect.stringContaining('not armed') },
  ]);
});

test('it refuses a reminder.set record that has no reminders row', () => {
  const pending = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000008',
      shortID: 'aa8',
      name: 'Bins out',
      note: '',
      at: '2027-01-01T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  expect(
    collectReminderPlan({ ...pending, reminders: [] }, { ownerZone: 'UTC', nowMs: 0 }).refusals,
  ).toStrictEqual([
    { code: 'reminder-state-inconsistent', detail: expect.stringContaining('no reminders row') },
    {
      code: 'reminder-state-inconsistent',
      detail: 'trigger definition reminder:00000000-0000-4000-8000-000000000008 names no reminder.',
    },
  ]);
});

test('it refuses a reminder whose row lags its newest reminder.updated record', () => {
  const pending = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000009',
      shortID: 'aa9',
      name: 'Bins out',
      note: '',
      at: '2027-01-01T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  const updated = {
    sequence: 2,
    recorded_at: Date.parse('2026-12-15T01:00:00.000Z'),
    kind: 'reminder.updated',
    content_source: null,
    payload: JSON.stringify({
      reminderID: '00000000-0000-4000-8000-000000000009',
      shortID: 'aa9',
      hash: 'hash-new',
      trigger: { at: '2027-01-02T06:00:00.000Z' },
    }),
  };

  expect(
    collectReminderPlan(
      { ...pending, records: [...pending.records, updated] },
      { ownerZone: 'UTC', nowMs: 0 },
    ).refusals,
  ).toStrictEqual([
    {
      code: 'reminder-state-inconsistent',
      detail: expect.stringContaining('newest record (sequence 2)'),
    },
  ]);
});

test('it imports the version and due time of the newest reminder.updated record', () => {
  const pending = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000010',
      shortID: 'ab1',
      name: 'Bins out',
      note: '',
      at: '2027-01-01T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  const trigger = JSON.stringify({ at: '2027-01-02T06:00:00.000Z' });

  const hash = new Bun.CryptoHasher('sha256')
    .update(
      JSON.stringify({
        name: 'Bins out early',
        note: '',
        trigger: { at: '2027-01-02T06:00:00.000Z' },
      }),
    )
    .digest('hex');

  const [row] = pending.reminders;
  const [definition] = pending.definitions;

  invariant(
    row !== undefined && definition !== undefined,
    'the builder writes a row and a definition',
  );

  const source = {
    ...pending,
    records: [
      ...pending.records,
      {
        sequence: 2,
        recorded_at: 5,
        kind: 'reminder.updated',
        content_source: null,
        payload: JSON.stringify({
          reminderID: '00000000-0000-4000-8000-000000000010',
          shortID: 'ab1',
          hash,
          trigger: { at: '2027-01-02T06:00:00.000Z' },
        }),
      },
    ],
    reminders: [{ ...row, reminder_hash: hash, trigger, updated_sequence: 2 }],
    versions: [{ reminder_hash: hash, name: 'Bins out early', note: '', trigger }],
    definitions: [{ ...definition, definition_hash: hash, trigger }],
  };

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 }).reminders).toStrictEqual([
    expect.objectContaining({
      content: {
        name: 'Bins out early',
        note: 'Bins out early',
        when: { at: Date.parse('2027-01-02T06:00:00.000Z') },
      },
      updateSequence: 2,
      sourceSequences: [1, 2],
    }),
  ]);
});

test('it carries a repeating reminder over with its schedule, its last 3 times and the last time v1 handled', () => {
  const source = buildV1RepeatSource([
    {
      reminderID: '00000000-0000-4000-8000-0000000000d1',
      shortID: 'rp1',
      name: 'Ferns',
      note: 'Water the ferns',
      schedule: {
        repeat: { frequency: 'daily', at: ['09:00'] },
        zone: 'owner',
        catchUp: 'once',
      },
      setAtMs: Date.parse('2026-12-10T00:00:00.000Z'),
      firedAt: [
        '2026-12-10T09:00:01.000Z',
        '2026-12-11T09:00:01.000Z',
        '2026-12-12T09:00:01.000Z',
        '2026-12-13T09:00:01.000Z',
      ],
      after: '2026-12-13T09:00:00.000Z',
      hold: { slot: '2026-12-14T09:00:00.000Z', until: '2026-12-14T15:00:00.000Z' },
    },
  ]);

  const plan = collectReminderPlan(source, {
    ownerZone: 'UTC',
    nowMs: Date.parse('2026-12-14T10:00:00.000Z'),
  });

  expect(plan).toStrictEqual({
    reminders: [
      {
        reminderID: '00000000-0000-4000-8000-0000000000d1',
        shortID: 'rp1',
        content: {
          name: 'Ferns',
          note: 'Water the ferns',
          when: {
            schedule: {
              repeat: { frequency: 'daily', at: ['09:00'] },
              zone: 'owner',
              catchUp: 'once',
            },
          },
        },
        setAtMs: Date.parse('2026-12-10T00:00:00.000Z'),
        setSequence: 1,
        setBy: 'assistant',
        updateSequence: null,
        sourceSequences: [1, 2, 3, 4, 5, 6],
        occurrence: {
          kind: 'repeating',
          afterMs: Date.parse('2026-12-13T09:00:00.000Z'),
          hold: {
            slotMs: Date.parse('2026-12-14T09:00:00.000Z'),
            untilMs: Date.parse('2026-12-14T15:00:00.000Z'),
          },
          fires: [
            { atMs: Date.parse('2026-12-11T09:00:01.000Z'), sequence: 3 },
            { atMs: Date.parse('2026-12-12T09:00:01.000Z'), sequence: 4 },
            { atMs: Date.parse('2026-12-13T09:00:01.000Z'), sequence: 5 },
          ],
        },
      },
    ],
    refusals: [],
    excluded: [
      {
        table: 'trigger_definitions',
        reason: 'a reminder trigger; the imported reminder sets its own timer',
        rows: 1,
      },
      {
        table: 'trigger_keys',
        reason:
          'the fire key of an imported repeating reminder, which goes on from the last time v1 handled',
        rows: 4,
      },
    ],
  });
});

test('it drops a hold on a time that v1 has handled since', () => {
  const source = buildV1RepeatSource([
    {
      reminderID: '00000000-0000-4000-8000-0000000000d2',
      shortID: 'rp2',
      name: 'Ferns',
      note: 'Water the ferns',
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
      setAtMs: Date.parse('2026-12-10T00:00:00.000Z'),
      firedAt: [],
      after: '2026-12-13T09:00:00.000Z',
      hold: { slot: '2026-12-13T09:00:00.000Z', until: '2026-12-13T15:00:00.000Z' },
    },
  ]);

  const plan = collectReminderPlan(source, {
    ownerZone: 'UTC',
    nowMs: Date.parse('2026-12-20T00:00:00.000Z'),
  });

  expect(plan.reminders.map((reminder) => reminder.occurrence)).toStrictEqual([
    { kind: 'repeating', afterMs: Date.parse('2026-12-13T09:00:00.000Z'), hold: null, fires: [] },
  ]);
});

test('it refuses a repeating reminder whose snooze ended after v1 stopped, and says to let it come', () => {
  const source = buildV1RepeatSource([
    {
      reminderID: '00000000-0000-4000-8000-0000000000d3',
      shortID: 'rp3',
      name: 'Ferns',
      note: 'Water the ferns',
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
      setAtMs: Date.parse('2026-12-10T00:00:00.000Z'),
      firedAt: [],
      after: '2026-12-13T09:00:00.000Z',
      hold: { slot: '2026-12-14T09:00:00.000Z', until: '2026-12-14T15:00:00.000Z' },
    },
  ]);

  const plan = collectReminderPlan(source, {
    ownerZone: 'UTC',
    nowMs: Date.parse('2026-12-14T15:00:00.000Z'),
  });

  expect(plan.refusals).toStrictEqual([
    {
      code: 'reminder-snooze-ended',
      detail:
        'reminder rp3 (00000000-0000-4000-8000-0000000000d3) was snoozed until 2026-12-14T15:00:00.000Z, which passed after v1 stopped. Start v1 and let the reminder come, then stop v1, take a new fingerprint and import again.',
    },
  ]);
});

test.each([
  {
    name: 'a schedule that v2 cannot say',
    code: 'reminder-schedule-unsupported',
    schedule: {
      every: 'day',
      window: { from: '09:00', until: '11:00' },
      zone: 'owner',
      catchUp: 'once',
    },
    edit: (source: V1ReminderSource) => source,
  },
  {
    name: 'a trigger v1 no longer arms',
    code: 'reminder-state-inconsistent',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
    edit: (source: V1ReminderSource) => ({
      ...source,
      definitions: source.definitions.map((row) => ({ ...row, definition_hash: null })),
    }),
  },
  {
    name: 'a row that lags its newest record',
    code: 'reminder-state-inconsistent',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
    edit: (source: V1ReminderSource) => ({
      ...source,
      reminders: source.reminders.map((row) => ({ ...row, updated_sequence: 1 })),
    }),
  },
  {
    name: 'no text left in v1',
    code: 'reminder-text-missing',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
    edit: (source: V1ReminderSource) => ({ ...source, versions: [] }),
  },
])('it refuses a repeating reminder with $name', (row) => {
  const source = row.edit(
    buildV1RepeatSource([
      {
        reminderID: '00000000-0000-4000-8000-0000000000d4',
        shortID: 'rp4',
        name: 'Ferns',
        note: 'Water the ferns',
        schedule: row.schedule,
        setAtMs: Date.parse('2026-12-10T00:00:00.000Z'),
        firedAt: ['2026-12-10T09:00:01.000Z'],
        after: '2026-12-10T09:00:00.000Z',
        hold: null,
      },
    ]),
  );

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 }).refusals).toStrictEqual([
    { code: row.code, detail: expect.stringContaining('rp4') },
  ]);
});

test('it leaves out a repeating reminder that v1 cancelled', () => {
  const base = buildV1RepeatSource([
    {
      reminderID: '00000000-0000-4000-8000-0000000000d5',
      shortID: 'rp5',
      name: 'Ferns',
      note: 'Water the ferns',
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
      setAtMs: Date.parse('2026-12-10T00:00:00.000Z'),
      firedAt: [],
      after: '2026-12-10T00:00:00.000Z',
      hold: null,
    },
  ]);

  const source = {
    ...base,
    reminders: base.reminders.map((row) => Object.assign(row, { state: 'cancelled' })),
  };

  const plan = collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 });

  expect({
    reminders: plan.reminders,
    refusals: plan.refusals,
    left: plan.excluded.filter((entry) => entry.table === 'reminders'),
  }).toStrictEqual({
    reminders: [],
    refusals: [],
    left: [
      {
        table: 'reminders',
        reason: 'an ended repeating reminder; its records stay in imported history',
        rows: 1,
      },
    ],
  });
});

test('it takes a reminder that repeated and then was made to come once as pending', () => {
  const repeated = buildV1RepeatSource([
    {
      reminderID: '00000000-0000-4000-8000-0000000000d6',
      shortID: 'rp6',
      name: 'Ferns',
      note: 'Water the ferns',
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
      setAtMs: Date.parse('2026-12-10T00:00:00.000Z'),
      firedAt: ['2026-12-10T09:00:01.000Z'],
      after: '2026-12-10T09:00:00.000Z',
      hold: null,
    },
  ]);

  const trigger = { at: '2027-01-02T09:00:00.000Z' };

  const hash = new Bun.CryptoHasher('sha256')
    .update(JSON.stringify({ name: 'Ferns', note: 'Water the ferns', trigger }))
    .digest('hex');

  const stored = JSON.stringify(trigger);

  const source = {
    ...repeated,
    records: [
      ...repeated.records,
      {
        sequence: 3,
        recorded_at: Date.parse('2026-12-11T00:00:00.000Z'),
        kind: 'reminder.updated',
        content_source: null,
        payload: JSON.stringify({
          reminderID: '00000000-0000-4000-8000-0000000000d6',
          shortID: 'rp6',
          hash,
          trigger,
        }),
      },
    ],
    versions: [
      ...repeated.versions,
      { reminder_hash: hash, name: 'Ferns', note: 'Water the ferns', trigger: stored },
    ],
    reminders: repeated.reminders.map((row) =>
      Object.assign(row, { reminder_hash: hash, trigger: stored, updated_sequence: 3 }),
    ),
    definitions: repeated.definitions.map((row) =>
      Object.assign(row, { definition_hash: hash, trigger: stored }),
    ),
  };

  const plan = collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 });

  expect({
    refusals: plan.refusals,
    when: plan.reminders.map((reminder) => reminder.content.when),
    occurrences: plan.reminders.map((reminder) => reminder.occurrence.kind),
  }).toStrictEqual({
    refusals: [],
    when: [{ at: Date.parse('2027-01-02T09:00:00.000Z') }],
    occurrences: ['pending'],
  });
});

test('it refuses a reminder whose v1 origin names no setter, before any guess at who set it', () => {
  const source = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-0000000000f1',
      shortID: 'og1',
      name: 'Water the ferns',
      note: '',
      at: '2027-01-02T09:00:00.000Z',
      setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  const [row] = source.reminders;

  invariant(row !== undefined, 'the source holds the reminder row');

  const unknownOrigin = { ...source, reminders: [{ ...row, origin: 'garden' }] };

  expect(collectReminderPlan(unknownOrigin, { ownerZone: 'UTC', nowMs: 0 })).toMatchObject({
    reminders: [],
    refusals: [
      { code: 'reminder-state-inconsistent', detail: expect.stringContaining('"garden"') },
    ],
  });
});

test('it refuses a pending reminder whose text v1 no longer stores', () => {
  const pending = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000011',
      shortID: 'ab2',
      name: 'Bins out',
      note: '',
      at: '2027-01-01T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  expect(
    collectReminderPlan({ ...pending, versions: [] }, { ownerZone: 'UTC', nowMs: 0 }).refusals,
  ).toStrictEqual([{ code: 'reminder-text-missing', detail: expect.stringContaining('ab2') }]);
});

test('it refuses reminder moves that v1 has not finished', () => {
  expect(
    collectReminderPlan(buildV1ReminderSource([], { movesCount: 2 }), {
      ownerZone: 'UTC',
      nowMs: 0,
    }).refusals,
  ).toStrictEqual([
    { code: 'reminder-moves-pending', detail: expect.stringContaining('Start v1 once') },
  ]);
});

test('it refuses an armed conversation wake, counts a withdrawn one, other keys and cursors, and leaves every task trigger and task key to the tasks importer', () => {
  const source = buildV1ReminderSource([], {
    definitions: [
      {
        definition_id: 'weekly-review',
        source_id: 'schedule',
        definition_hash: 'h1',
        target: 'conversation',
        trigger: '{}',
        after: 0,
        hold_slot: null,
        hold_until: null,
      },
      {
        definition_id: 'old-review',
        source_id: 'schedule',
        definition_hash: null,
        target: 'conversation',
        trigger: '{}',
        after: 0,
        hold_slot: null,
        hold_until: null,
      },
      {
        definition_id: 'nightly-sweep',
        source_id: 'schedule',
        definition_hash: 'h2',
        target: 'task',
        trigger: '{}',
        after: 0,
        hold_slot: null,
        hold_until: null,
      },
      {
        definition_id: 'old-digest',
        source_id: 'schedule',
        definition_hash: null,
        target: 'task',
        trigger: '{}',
        after: 0,
        hold_slot: null,
        hold_until: null,
      },
    ],
    sourceKeys: [
      { source_key: 'schedule\nold-digest|2026-01-01T09:00', sequence: 1 },
      { source_key: 'mail\nmsg-1', sequence: 2 },
      { source_key: 'schedule\nreminder:gone|2026-01-01T09:00:00.000Z', sequence: 3 },
      { source_key: 'schedule\nretired-job|2026-01-01T09:00', sequence: 4 },
    ],
    sourcesCount: 1,
  });

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 })).toStrictEqual({
    reminders: [],
    refusals: [{ code: 'trigger-unsupported', detail: expect.stringContaining('weekly-review') }],
    excluded: [
      {
        table: 'trigger_definitions',
        reason: 'a withdrawn conversation wake that can never fire',
        rows: 1,
      },
      {
        table: 'trigger_keys',
        reason:
          'the fire key of a mail trigger, or of a trigger v1 no longer holds; its records stay in imported history',
        rows: 2,
      },
      {
        table: 'trigger_keys',
        reason: 'the fire key of a left-out reminder; its records stay in imported history',
        rows: 1,
      },
      {
        table: 'trigger_sources',
        reason: 'a source cursor that v2 scheduling does not use',
        rows: 1,
      },
    ],
  });
});

test('it refuses a record whose payload lacks the fields v1 writes', () => {
  const source = buildV1ReminderSource([], {
    records: [
      {
        sequence: 1,
        recorded_at: 1,
        kind: 'trigger.fired',
        content_source: null,
        payload: '{"definitionID":"reminder:x"}',
      },
    ],
  });

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 }).refusals).toStrictEqual([
    {
      code: 'reminder-state-inconsistent',
      detail: 'record 1 (trigger.fired) lacks its trigger fields',
    },
  ]);
});

test('it refuses a one-time reminder whose instant does not parse', () => {
  const pending = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000012',
      shortID: 'ab3',
      name: 'Bins out',
      note: '',
      at: 'next tuesday',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  expect(collectReminderPlan(pending, { ownerZone: 'UTC', nowMs: 0 }).refusals).toStrictEqual([
    {
      code: 'reminder-state-inconsistent',
      detail: expect.stringContaining('neither a one-time instant'),
    },
  ]);
});

test('it refuses a pending reminder whose name and note are blank', () => {
  const pending = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000013',
      shortID: 'ab4',
      name: '  ',
      note: '',
      at: '2027-01-01T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  expect(collectReminderPlan(pending, { ownerZone: 'UTC', nowMs: 0 }).refusals).toStrictEqual([
    { code: 'reminder-text-blank', detail: expect.stringContaining('ab4') },
  ]);
});

test('it leaves out a cancelled reminder whose name and note are blank', () => {
  const cancelled = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000014',
      shortID: 'ab5',
      name: '  ',
      note: ' ',
      at: '2027-01-01T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'cancelled',
    },
  ]);

  expect(collectReminderPlan(cancelled, { ownerZone: 'UTC', nowMs: 0 })).toStrictEqual({
    reminders: [],
    refusals: [],
    excluded: [
      {
        table: 'reminders',
        reason: 'a spent reminder with a blank name and note; its records stay in imported history',
        rows: 1,
      },
      {
        table: 'reminder_versions',
        reason: 'an earlier or left-out version; its record stays in imported history',
        rows: 1,
      },
      {
        table: 'trigger_definitions',
        reason: 'a reminder trigger; the imported reminder sets its own timer',
        rows: 1,
      },
    ],
  });
});

test.each([
  {
    fault: 'a hold on its slot',
    after: 'nothing',
    code: 'reminder-held',
    edit: (source: V1ReminderSource) => ({
      ...source,
      definitions: source.definitions.map((row) =>
        Object.assign(structuredClone(row), {
          hold_slot: Date.parse('2027-01-01T06:00:00.000Z'),
          hold_until: Date.parse('2027-01-01T08:00:00.000Z'),
        }),
      ),
    }),
  },
  {
    fault: 'a trigger armed by another source',
    after: 'nothing',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      definitions: source.definitions.map((row) =>
        Object.assign(structuredClone(row), { source_id: 'mail' }),
      ),
    }),
  },
  {
    fault: 'a version whose trigger differs from its row',
    after: 'nothing',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      versions: source.versions.map((row) =>
        Object.assign(structuredClone(row), { trigger: '{}' }),
      ),
    }),
  },
  {
    fault: 'a last update that is not its newest record',
    after: 'nothing',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      reminders: source.reminders.map((row) =>
        Object.assign(structuredClone(row), { updated_sequence: 9 }),
      ),
    }),
  },
  {
    fault: 'a fire of another definition hash',
    after: 'fired',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      records: source.records.map((record) =>
        record.kind === 'trigger.fired'
          ? Object.assign(structuredClone(record), {
              payload: record.payload.replace(
                /"definitionHash":"\w+"/u,
                '"definitionHash":"other"',
              ),
            })
          : record,
      ),
    }),
  },
  {
    fault: 'a fire from another source',
    after: 'fired',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      records: source.records.map((record) =>
        record.kind === 'trigger.fired'
          ? Object.assign(structuredClone(record), {
              payload: record.payload.replace('"source":"schedule"', '"source":"mail"'),
            })
          : record,
      ),
    }),
  },
  {
    fault: 'a fire of another slot',
    after: 'fired',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      records: source.records.map((record) =>
        record.kind === 'trigger.fired'
          ? Object.assign(structuredClone(record), {
              payload: record.payload.replace(
                '"scheduledFor":"2027-01-01T06:00:00.000Z"',
                '"scheduledFor":"2027-01-02T06:00:00.000Z"',
              ),
            })
          : record,
      ),
    }),
  },
  {
    fault: 'a trigger still armed after it fired',
    after: 'fired',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      definitions: source.definitions.map((row) =>
        Object.assign(structuredClone(row), {
          definition_hash: source.reminders.at(0)?.reminder_hash ?? null,
        }),
      ),
    }),
  },
  {
    fault: 'a fire key written by another record',
    after: 'fired',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      sourceKeys: source.sourceKeys.map((row) =>
        Object.assign(structuredClone(row), { sequence: 1 }),
      ),
    }),
  },
  {
    fault: 'a skip time that differs from its row',
    after: 'skipped',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      reminders: source.reminders.map((row) =>
        Object.assign(structuredClone(row), { fired_at: 1 }),
      ),
    }),
  },
  {
    fault: 'a trigger still armed after it was cancelled',
    after: 'cancelled',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      definitions: source.definitions.map((row) =>
        Object.assign(structuredClone(row), {
          definition_hash: source.reminders.at(0)?.reminder_hash ?? null,
        }),
      ),
    }),
  },
  {
    fault: 'a fire key after it was cancelled',
    after: 'cancelled',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      sourceKeys: [
        {
          source_key:
            'schedule\nreminder:00000000-0000-4000-8000-000000000020|2027-01-01T06:00:00.000Z',
          sequence: 2,
        },
      ],
    }),
  },
  {
    fault: 'a fire key for another slot',
    after: 'nothing',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      sourceKeys: [
        {
          source_key:
            'schedule\nreminder:00000000-0000-4000-8000-000000000020|2027-01-02T06:00:00.000Z',
          sequence: 2,
        },
      ],
    }),
  },
  {
    fault: 'no trigger definition row',
    after: 'fired',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({ ...source, definitions: [] }),
  },
  {
    fault: 'a version name changed under its original hash',
    after: 'nothing',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      versions: source.versions.map((row) =>
        Object.assign(structuredClone(row), { name: 'Feed the dog' }),
      ),
    }),
  },
  {
    fault: 'a cancel recorded before its set',
    after: 'cancelled',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      records: source.records.map((record) =>
        Object.assign(structuredClone(record), { sequence: 3 - record.sequence }),
      ),
      reminders: source.reminders.map((row) =>
        Object.assign(structuredClone(row), { set_sequence: 2, updated_sequence: 2 }),
      ),
    }),
  },
  {
    fault: 'a second cancel after a cancel, set, cancel order',
    after: 'cancelled',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      records: [
        ...source.records
          .filter((record) => record.kind === 'reminder.cancelled')
          .map((record) => Object.assign(structuredClone(record), { sequence: 0 })),
        ...source.records,
      ],
    }),
  },
  {
    fault: 'a second reminder.set before its set',
    after: 'nothing',
    code: 'reminder-state-inconsistent',
    edit: (source: V1ReminderSource) => ({
      ...source,
      records: [
        ...source.records
          .filter((record) => record.kind === 'reminder.set')
          .map((record) => Object.assign(structuredClone(record), { sequence: 0 })),
        ...source.records,
      ],
    }),
  },
] as const)('it refuses a $after reminder with $fault', (row) => {
  const source = row.edit(
    buildV1ReminderSource([
      {
        reminderID: '00000000-0000-4000-8000-000000000020',
        shortID: 'ac1',
        name: 'Feed the cat',
        note: '',
        at: '2027-01-01T06:00:00.000Z',
        setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
        after: row.after,
      },
    ]),
  );

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 }).refusals).toStrictEqual([
    { code: row.code, detail: expect.stringContaining('ac1') },
  ]);
});

test('it refuses a one-time reminder due at or before the epoch', () => {
  const source = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000021',
      shortID: 'ac2',
      name: 'Feed the cat',
      note: '',
      at: '1970-01-01T00:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 }).refusals).toStrictEqual([
    { code: 'reminder-state-inconsistent', detail: expect.stringContaining('ac2') },
  ]);
});

test.each([
  {
    fault: 'a due date that is not on the calendar',
    reminderID: '00000000-0000-4000-8000-000000000022',
    at: '2030-02-30T00:00:00Z',
  },
  {
    fault: 'a due time with no offset',
    reminderID: '00000000-0000-4000-8000-000000000023',
    at: '2030-02-03T00:00:00',
  },
  { fault: 'an empty reminder ID', reminderID: '', at: '2030-02-03T00:00:00Z' },
  { fault: 'a reminder ID that is not a v1 UUID', reminderID: 'ferns', at: '2030-02-03T00:00:00Z' },
  {
    fault: 'a reminder ID in capitals',
    reminderID: '00000000-0000-4000-8000-00000000002A',
    at: '2030-02-03T00:00:00Z',
  },
  {
    fault: 'a reminder ID with a path after the UUID',
    reminderID: '00000000-0000-4000-8000-000000000024/../timer',
    at: '2030-02-03T00:00:00Z',
  },
])('it refuses a pending reminder with $fault', (row) => {
  const source = buildV1ReminderSource([
    {
      reminderID: row.reminderID,
      shortID: 'ac3',
      name: 'Feed the cat',
      note: '',
      at: row.at,
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'nothing',
    },
  ]);

  expect(collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 })).toStrictEqual({
    reminders: [],
    refusals: [{ code: 'reminder-state-inconsistent', detail: expect.stringContaining('ac3') }],
    excluded: expect.any(Array),
  });
});
