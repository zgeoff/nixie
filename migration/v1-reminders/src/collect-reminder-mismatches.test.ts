import { expect, test } from 'bun:test';
import { collectReminderMismatches } from './collect-reminder-mismatches';

test('it finds nothing when a pending reminder has one timer for its occurrence at its due time', () => {
  const reminder = {
    reminderID: 'r-1',
    shortID: 'aa1',
    text: 'Water the ferns',
    setAtMs: 1000,
    setSequence: 1,
    isSetByOwner: true,
    updateSequence: null,
    dueAtMs: 5000,
    occurrence: { kind: 'pending', isOverdue: true },
  } as const;

  const staged = {
    events: new Map([
      [
        'r-1',
        [
          {
            kind: 'reminders.set',
            origin: 'imported',
            payload: {
              reminderID: 'r-1',
              occurrenceID: 'o-1',
              text: 'Water the ferns',
              dueAtMs: 5000,
            },
          },
        ],
      ],
    ]),
    timers: [
      {
        key: 'reminders/o-1',
        topic: 'reminders',
        due_at_ms: 5000,
        next_try_at_ms: 5000,
        state: 'pending',
        payload: '{"reminderID":"r-1","occurrenceID":"o-1"}',
      },
    ],
    stagedReminderIDs: ['r-1'],
  };

  expect(collectReminderMismatches([reminder], staged)).toStrictEqual([]);
});

test.each([
  {
    fault: 'a timer moved to a fresh due time',
    key: 'reminders/o-1',
    dueAtMs: 9000,
    nextTryAtMs: 9000,
    occurrenceID: 'o-1',
  },
  {
    fault: 'a timer that waits past its due time',
    key: 'reminders/o-1',
    dueAtMs: 5000,
    nextTryAtMs: 9000,
    occurrenceID: 'o-1',
  },
  {
    fault: 'a timer under another occurrence key',
    key: 'reminders/o-2',
    dueAtMs: 5000,
    nextTryAtMs: 5000,
    occurrenceID: 'o-1',
  },
  {
    fault: 'a timer that names another occurrence',
    key: 'reminders/o-1',
    dueAtMs: 5000,
    nextTryAtMs: 5000,
    occurrenceID: 'o-2',
  },
])('it reports a pending reminder with $fault', (row) => {
  const reminder = {
    reminderID: 'r-1',
    shortID: 'aa1',
    text: 'Water the ferns',
    setAtMs: 1000,
    setSequence: 1,
    isSetByOwner: true,
    updateSequence: null,
    dueAtMs: 5000,
    occurrence: { kind: 'pending', isOverdue: false },
  } as const;

  const staged = {
    events: new Map([
      [
        'r-1',
        [
          {
            kind: 'reminders.set',
            origin: 'imported',
            payload: {
              reminderID: 'r-1',
              occurrenceID: 'o-1',
              text: 'Water the ferns',
              dueAtMs: 5000,
            },
          },
        ],
      ],
    ]),
    timers: [
      {
        key: row.key,
        topic: 'reminders',
        due_at_ms: row.dueAtMs,
        next_try_at_ms: row.nextTryAtMs,
        state: 'pending',
        payload: JSON.stringify({ reminderID: 'r-1', occurrenceID: row.occurrenceID }),
      },
    ],
    stagedReminderIDs: ['r-1'],
  };

  expect(collectReminderMismatches([reminder], staged)).toStrictEqual([
    {
      what: 'reminder r-1',
      detail:
        'is pending in v1 and needs one pending timer for its occurrence at 1970-01-01T00:00:05.000Z; found 1',
    },
  ]);
});

test('it reports a pending reminder with no timer', () => {
  const reminder = {
    reminderID: 'r-1',
    shortID: 'aa1',
    text: 'Water the ferns',
    setAtMs: 1000,
    setSequence: 1,
    isSetByOwner: true,
    updateSequence: null,
    dueAtMs: 5000,
    occurrence: { kind: 'pending', isOverdue: false },
  } as const;

  const staged = {
    events: new Map([
      [
        'r-1',
        [
          {
            kind: 'reminders.set',
            origin: 'imported',
            payload: {
              reminderID: 'r-1',
              occurrenceID: 'o-1',
              text: 'Water the ferns',
              dueAtMs: 5000,
            },
          },
        ],
      ],
    ]),
    timers: [],
    stagedReminderIDs: ['r-1'],
  };

  expect(collectReminderMismatches([reminder], staged)).toStrictEqual([
    {
      what: 'reminder r-1',
      detail:
        'is pending in v1 and needs one pending timer for its occurrence at 1970-01-01T00:00:05.000Z; found 0',
    },
    { what: 'scheduling_timers', detail: 'holds 0 reminder timers for 1 pending reminders' },
  ]);
});

test('it reports a delivered reminder that still has a timer', () => {
  const reminder = {
    reminderID: 'r-1',
    shortID: 'aa1',
    text: 'Water the ferns',
    setAtMs: 1000,
    setSequence: 1,
    isSetByOwner: true,
    updateSequence: null,
    dueAtMs: 5000,
    occurrence: { kind: 'delivered', deliveredAtMs: 5002, firedSequence: 2 },
  } as const;

  const staged = {
    events: new Map([
      [
        'r-1',
        [
          {
            kind: 'reminders.set',
            origin: 'imported',
            payload: {
              reminderID: 'r-1',
              occurrenceID: 'o-1',
              text: 'Water the ferns',
              dueAtMs: 5000,
            },
          },
          {
            kind: 'reminders.delivered',
            origin: 'imported',
            payload: { occurrenceID: 'o-1', receipt: null, attempt: 1 },
          },
        ],
      ],
    ]),
    timers: [
      {
        key: 'reminders/o-1',
        topic: 'reminders',
        due_at_ms: 5000,
        next_try_at_ms: 5000,
        state: 'pending',
        payload: '{"reminderID":"r-1","occurrenceID":"o-1"}',
      },
    ],
    stagedReminderIDs: ['r-1'],
  };

  expect(collectReminderMismatches([reminder], staged)).toStrictEqual([
    { what: 'reminder r-1', detail: 'is delivered in v1 and must have no timer; found 1' },
    { what: 'scheduling_timers', detail: 'holds 1 reminder timers for 0 pending reminders' },
  ]);
});

test('it reports a delivered ending for another occurrence', () => {
  const reminder = {
    reminderID: 'r-1',
    shortID: 'aa1',
    text: 'Water the ferns',
    setAtMs: 1000,
    setSequence: 1,
    isSetByOwner: true,
    updateSequence: null,
    dueAtMs: 5000,
    occurrence: { kind: 'delivered', deliveredAtMs: 5002, firedSequence: 2 },
  } as const;

  const staged = {
    events: new Map([
      [
        'r-1',
        [
          {
            kind: 'reminders.set',
            origin: 'imported',
            payload: {
              reminderID: 'r-1',
              occurrenceID: 'o-1',
              text: 'Water the ferns',
              dueAtMs: 5000,
            },
          },
          {
            kind: 'reminders.delivered',
            origin: 'imported',
            payload: { occurrenceID: 'o-2', receipt: null, attempt: 1 },
          },
        ],
      ],
    ]),
    timers: [],
    stagedReminderIDs: ['r-1'],
  };

  expect(collectReminderMismatches([reminder], staged)).toStrictEqual([
    { what: 'reminder r-1', detail: 'its reminders.delivered names another occurrence' },
  ]);
});

test('it reports a reminder whose set holds other text than v1', () => {
  const reminder = {
    reminderID: 'r-1',
    shortID: 'aa1',
    text: 'Water the ferns',
    setAtMs: 1000,
    setSequence: 1,
    isSetByOwner: true,
    updateSequence: null,
    dueAtMs: 5000,
    occurrence: {
      kind: 'cancelled',
      cancelledAtMs: 2000,
      cancelSequence: 2,
      isCancelledByOwner: true,
    },
  } as const;

  const staged = {
    events: new Map([
      [
        'r-1',
        [
          {
            kind: 'reminders.set',
            origin: 'imported',
            payload: {
              reminderID: 'r-1',
              occurrenceID: 'o-1',
              text: 'Something else',
              dueAtMs: 5000,
            },
          },
          { kind: 'reminders.cancelled', origin: 'imported', payload: { occurrenceID: 'o-1' } },
        ],
      ],
    ]),
    timers: [],
    stagedReminderIDs: ['r-1'],
  };

  expect(collectReminderMismatches([reminder], staged)).toStrictEqual([
    {
      what: 'reminder r-1',
      detail: 'its reminders.set does not hold the v1 text and original due time',
    },
  ]);
});

test('it reports a staged reminder that v1 does not have and a timer naming no reminder', () => {
  const staged = {
    events: new Map(),
    timers: [
      {
        key: 'reminders/o-9',
        topic: 'reminders',
        due_at_ms: 5000,
        next_try_at_ms: 5000,
        state: 'pending',
        payload: '{',
      },
    ],
    stagedReminderIDs: ['r-9'],
  };

  expect(collectReminderMismatches([], staged)).toStrictEqual([
    { what: 'reminder r-9', detail: 'is staged, and v1 has no such reminder to import' },
    { what: 'timer reminders/o-9', detail: 'has a payload that names no reminder' },
    { what: 'scheduling_timers', detail: 'holds 1 reminder timers for 0 pending reminders' },
  ]);
});
