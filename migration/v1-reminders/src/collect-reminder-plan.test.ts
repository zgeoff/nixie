import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { collectReminderPlan } from './collect-reminder-plan.ts';
import { buildV1ReminderSource } from './test-utils/build-v1-reminder-source.ts';
import type { V1ReminderSource } from './types.ts';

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

  expect(collectReminderPlan(source)).toStrictEqual({
    reminders: [
      {
        reminderID: '00000000-0000-4000-8000-000000000001',
        shortID: 'aa1',
        text: 'Water the ferns',
        setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
        setSequence: 1,
        setBy: 'assistant',
        updateSequence: null,
        dueAtMs: Date.parse('2027-01-02T09:00:00.000Z'),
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

  expect(collectReminderPlan(source).reminders).toStrictEqual([
    expect.objectContaining({
      dueAtMs: Date.parse('2026-12-16T07:00:00.000Z'),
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

  expect(collectReminderPlan(source)).toStrictEqual({
    reminders: [
      expect.objectContaining({
        text: 'Stretch\n\nTen minutes',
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

  expect(collectReminderPlan(source).reminders).toStrictEqual([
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

  expect(collectReminderPlan(source).refusals).toStrictEqual([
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

  expect(collectReminderPlan({ ...fired, sourceKeys: [] }).refusals).toStrictEqual([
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

  expect(collectReminderPlan(source).refusals).toStrictEqual([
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

  expect(collectReminderPlan({ ...pending, reminders: [] }).refusals).toStrictEqual([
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
    collectReminderPlan({ ...pending, records: [...pending.records, updated] }).refusals,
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

  expect(collectReminderPlan(source).reminders).toStrictEqual([
    expect.objectContaining({
      text: 'Bins out early',
      updateSequence: 2,
      dueAtMs: Date.parse('2027-01-02T06:00:00.000Z'),
      sourceSequences: [1, 2],
    }),
  ]);
});

test('it refuses an active repeating reminder and leaves out a cancelled one', () => {
  const trigger = JSON.stringify({
    schedule: { catchUp: 'once', repeat: { at: ['09:00'], frequency: 'daily' }, zone: 'owner' },
  });

  const base = buildV1ReminderSource([]);

  const row = (id: string, state: string, sequence: number) => ({
    reminder_id: id,
    short_id: `s-${id}`,
    reminder_hash: `hash-${id}`,
    trigger,
    state,
    origin: 'conversation',
    set_sequence: sequence,
    fired_at: null,
    updated_sequence: sequence,
  });

  const triggerValue: unknown = JSON.parse(trigger);

  const set = (id: string, sequence: number) => ({
    sequence,
    recorded_at: 1,
    kind: 'reminder.set',
    content_source: null,
    payload: JSON.stringify({
      reminderID: id,
      shortID: `s-${id}`,
      hash: `hash-${id}`,
      trigger: triggerValue,
      origin: 'conversation',
    }),
  });

  const source = {
    ...base,
    reminders: [
      row('00000000-0000-4000-8000-0000000000d1', 'active', 1),
      row('00000000-0000-4000-8000-0000000000e1', 'cancelled', 2),
    ],
    records: [
      set('00000000-0000-4000-8000-0000000000d1', 1),
      set('00000000-0000-4000-8000-0000000000e1', 2),
    ],
  };

  expect(collectReminderPlan(source)).toStrictEqual({
    reminders: [],
    refusals: [
      { code: 'reminder-recurring-unsupported', detail: expect.stringContaining('0000000000d1') },
    ],
    excluded: [
      {
        table: 'reminders',
        reason: 'an ended repeating reminder; its records stay in imported history',
        rows: 1,
      },
    ],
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

  expect(collectReminderPlan(unknownOrigin)).toMatchObject({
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

  expect(collectReminderPlan({ ...pending, versions: [] }).refusals).toStrictEqual([
    { code: 'reminder-text-missing', detail: expect.stringContaining('ab2') },
  ]);
});

test('it refuses reminder moves that v1 has not finished', () => {
  expect(collectReminderPlan(buildV1ReminderSource([], { movesCount: 2 })).refusals).toStrictEqual([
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
        hold_slot: null,
        hold_until: null,
      },
      {
        definition_id: 'old-review',
        source_id: 'schedule',
        definition_hash: null,
        target: 'conversation',
        trigger: '{}',
        hold_slot: null,
        hold_until: null,
      },
      {
        definition_id: 'nightly-sweep',
        source_id: 'schedule',
        definition_hash: 'h2',
        target: 'task',
        trigger: '{}',
        hold_slot: null,
        hold_until: null,
      },
      {
        definition_id: 'old-digest',
        source_id: 'schedule',
        definition_hash: null,
        target: 'task',
        trigger: '{}',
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

  expect(collectReminderPlan(source)).toStrictEqual({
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

  expect(collectReminderPlan(source).refusals).toStrictEqual([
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

  expect(collectReminderPlan(pending).refusals).toStrictEqual([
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

  expect(collectReminderPlan(pending).refusals).toStrictEqual([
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

  expect(collectReminderPlan(cancelled)).toStrictEqual({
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

  expect(collectReminderPlan(source).refusals).toStrictEqual([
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

  expect(collectReminderPlan(source).refusals).toStrictEqual([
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

  expect(collectReminderPlan(source)).toStrictEqual({
    reminders: [],
    refusals: [{ code: 'reminder-state-inconsistent', detail: expect.stringContaining('ac3') }],
    excluded: expect.any(Array),
  });
});
