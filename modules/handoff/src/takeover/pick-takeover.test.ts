import { expect, test } from 'bun:test';
import { triggerSchema } from '@heynixie/contract';
import { buildTestArmedRow } from '../test-utils/build-test-armed-row';
import { pickTakeover } from './pick-takeover';

test('it takes an armed one-shot reminder due at its slot', () => {
  const armed = buildTestArmedRow({});

  const picked = pickTakeover({
    armed: [armed],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [],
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
    reminders: [],
    definitionHashes: new Map([['reminder:kiln', 'hash-kiln']]),
    versionHashes: new Set(['hash-kiln']),
  });

  expect(picked).toMatchObject({ taken: [{ dueAt: '2027-03-09T00:20:00.000Z' }] });
});

test.each([
  {
    reason: 'recurring',
    armed: buildTestArmedRow({
      trigger: triggerSchema.parse({ schedule: { every: 'day', at: '08:00', zone: 'UTC' } }),
    }),
  },
  { reason: 'not-a-reminder', armed: buildTestArmedRow({ definitionID: 'water-the-tomatoes' }) },
])('it passes over an armed schedule that is $reason', (row) => {
  const picked = pickTakeover({
    armed: [row.armed],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [],
    definitionHashes: new Map([[row.armed.definitionID, 'hash-kiln']]),
    versionHashes: new Set(['hash-kiln']),
  });

  expect(picked).toStrictEqual({
    kind: 'picked',
    taken: [],
    passedOver: [{ definitionID: row.armed.definitionID, reason: row.reason }],
  });
});

test('it refuses a cancelled reminder whose definition is still armed', () => {
  const picked = pickTakeover({
    armed: [buildTestArmedRow({})],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [{ reminderID: 'kiln', hash: null }],
    definitionHashes: new Map([['reminder:kiln', 'hash-kiln']]),
    versionHashes: new Set(['hash-kiln']),
  });

  expect(picked).toMatchObject({ kind: 'refused', code: 'projection-behind' });
});

test('it refuses an armed definition that holds another hash than the newest reminder record', () => {
  const picked = pickTakeover({
    armed: [buildTestArmedRow({})],
    spentIDs: new Set(),
    firedKeys: new Set(),
    reminders: [{ reminderID: 'kiln', hash: 'hash-kiln-2' }],
    definitionHashes: new Map([['reminder:kiln', 'hash-kiln']]),
    versionHashes: new Set(['hash-kiln', 'hash-kiln-2']),
  });

  expect(picked).toMatchObject({ kind: 'refused', code: 'projection-behind' });
});
