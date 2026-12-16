import { expect, test } from 'bun:test';
import { triggerSchema } from '@heynixie/contract';
import { buildTestArmedRow } from '../test-utils/build-test-armed-row';
import { pickTakeover } from './pick-takeover';

test('it takes an armed one-shot reminder due at its slot', () => {
  const picked = pickTakeover({
    armed: [buildTestArmedRow({})],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [{ reminderID: 'kiln', hash: 'hash-kiln', at: '2027-03-09T00:05:00.000Z' }],
    definitionHashes: new Map([['reminder:kiln', 'hash-kiln']]),
    versionHashes: new Set(['hash-kiln']),
  });

  expect(picked).toStrictEqual({
    kind: 'picked',
    taken: [
      {
        key: 'reminder:kiln|2027-03-09T00:05:00.000Z',
        definitionID: 'reminder:kiln',
        reminderHash: 'hash-kiln',
        dueAt: '2027-03-09T00:05:00.000Z',
      },
    ],
    passedOver: [],
  });
});

test('it takes a snoozed one-shot at the time the snooze holds it until', () => {
  const armed = buildTestArmedRow({
    hold: {
      slot: Date.parse('2027-03-09T00:05:00.000Z'),
      until: Date.parse('2027-03-09T00:20:00.000Z'),
    },
  });

  const picked = pickTakeover({
    armed: [armed],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [{ reminderID: 'kiln', hash: 'hash-kiln', at: '2027-03-09T00:05:00.000Z' }],
    definitionHashes: new Map([['reminder:kiln', 'hash-kiln']]),
    versionHashes: new Set(['hash-kiln']),
  });

  expect(picked).toStrictEqual({
    kind: 'picked',
    taken: [
      {
        key: 'reminder:kiln|2027-03-09T00:05:00.000Z',
        definitionID: 'reminder:kiln',
        reminderHash: 'hash-kiln',
        dueAt: '2027-03-09T00:20:00.000Z',
      },
    ],
    passedOver: [],
  });
});

test('it passes over an armed one-shot that v1 spent and the log shows fired', () => {
  const picked = pickTakeover({
    armed: [buildTestArmedRow({})],
    spentIDs: new Set(['reminder:kiln']),
    firedKeys: new Set(['reminder:kiln|2027-03-09T00:05:00.000Z']),
    reminders: [{ reminderID: 'kiln', hash: 'hash-kiln', at: '2027-03-09T00:05:00.000Z' }],
    definitionHashes: new Map([['reminder:kiln', 'hash-kiln']]),
    versionHashes: new Set(['hash-kiln']),
  });

  expect(picked).toStrictEqual({
    kind: 'picked',
    taken: [],
    passedOver: [{ definitionID: 'reminder:kiln', reason: 'spent' }],
  });
});

test('it passes over a recurring reminder', () => {
  const armed = buildTestArmedRow({
    trigger: triggerSchema.parse({ schedule: { every: 'day', at: '08:00', zone: 'UTC' } }),
  });

  const picked = pickTakeover({
    armed: [armed],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [{ reminderID: 'kiln', hash: 'hash-kiln', at: null }],
    definitionHashes: new Map([['reminder:kiln', 'hash-kiln']]),
    versionHashes: new Set(['hash-kiln']),
  });

  expect(picked).toStrictEqual({
    kind: 'picked',
    taken: [],
    passedOver: [{ definitionID: 'reminder:kiln', reason: 'recurring' }],
  });
});

test('it passes over an armed schedule that is not a reminder', () => {
  const picked = pickTakeover({
    armed: [buildTestArmedRow({ definitionID: 'water-the-tomatoes' })],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [],
    definitionHashes: new Map([['water-the-tomatoes', 'hash-kiln']]),
    versionHashes: new Set(),
  });

  expect(picked).toStrictEqual({
    kind: 'picked',
    taken: [],
    passedOver: [{ definitionID: 'water-the-tomatoes', reason: 'not-a-reminder' }],
  });
});

test('it accepts a fired one-shot whose definition v1 retired', () => {
  const picked = pickTakeover({
    armed: [],
    spentIDs: new Set(),
    firedKeys: new Set(['reminder:kiln|2027-03-09T00:05:00.000Z']),
    reminders: [{ reminderID: 'kiln', hash: 'hash-kiln', at: '2027-03-09T00:05:00.000Z' }],
    definitionHashes: new Map([['reminder:kiln', null]]),
    versionHashes: new Set(['hash-kiln']),
  });

  expect(picked).toStrictEqual({ kind: 'picked', taken: [], passedOver: [] });
});

test.each([
  {
    name: 'a cancelled reminder whose definition is still armed',
    reminder: { reminderID: 'kiln', hash: null, at: null },
    spentIDs: [],
    firedKeys: [],
  },
  {
    name: 'an armed definition with another hash than the newest record',
    reminder: { reminderID: 'kiln', hash: 'hash-kiln-2', at: '2027-03-09T00:05:00.000Z' },
    spentIDs: [],
    firedKeys: [],
  },
  {
    name: 'an armed definition at another slot than the newest record',
    reminder: { reminderID: 'kiln', hash: 'hash-kiln', at: '2027-03-09T00:04:00.000Z' },
    spentIDs: [],
    firedKeys: [],
  },
  {
    name: 'a key that v1 holds as spent with no firing in the log',
    reminder: { reminderID: 'kiln', hash: 'hash-kiln', at: '2027-03-09T00:05:00.000Z' },
    spentIDs: ['reminder:kiln'],
    firedKeys: [],
  },
  {
    name: 'a fired key whose definition is still armed and unspent',
    reminder: { reminderID: 'kiln', hash: 'hash-kiln', at: '2027-03-09T00:05:00.000Z' },
    spentIDs: [],
    firedKeys: ['reminder:kiln|2027-03-09T00:05:00.000Z'],
  },
])('it refuses $name as projection-behind', (row) => {
  const picked = pickTakeover({
    armed: [buildTestArmedRow({})],
    spentIDs: new Set(row.spentIDs),
    firedKeys: new Set(row.firedKeys),
    reminders: [row.reminder],
    definitionHashes: new Map([['reminder:kiln', 'hash-kiln']]),
    versionHashes: new Set(['hash-kiln', 'hash-kiln-2']),
  });

  expect(picked).toStrictEqual({
    kind: 'refused',
    code: 'projection-behind',
    reason: expect.any(String),
  });
});

test('it refuses an armed reminder that the log never set', () => {
  const picked = pickTakeover({
    armed: [buildTestArmedRow({})],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [],
    definitionHashes: new Map([['reminder:kiln', 'hash-kiln']]),
    versionHashes: new Set(['hash-kiln']),
  });

  expect(picked).toStrictEqual({
    kind: 'refused',
    code: 'projection-behind',
    reason: expect.any(String),
  });
});

test('it refuses a live one-shot whose definition was retired without a firing', () => {
  const picked = pickTakeover({
    armed: [],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [{ reminderID: 'kiln', hash: 'hash-kiln', at: '2027-03-09T00:05:00.000Z' }],
    definitionHashes: new Map([['reminder:kiln', null]]),
    versionHashes: new Set(['hash-kiln']),
  });

  expect(picked).toStrictEqual({
    kind: 'refused',
    code: 'projection-behind',
    reason: expect.any(String),
  });
});

test('it refuses an armed reminder whose version is missing', () => {
  const picked = pickTakeover({
    armed: [buildTestArmedRow({})],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [{ reminderID: 'kiln', hash: 'hash-kiln', at: '2027-03-09T00:05:00.000Z' }],
    definitionHashes: new Map([['reminder:kiln', 'hash-kiln']]),
    versionHashes: new Set(),
  });

  expect(picked).toStrictEqual({
    kind: 'refused',
    code: 'content-missing',
    reason: expect.any(String),
  });
});
