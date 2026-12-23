import { expect, test } from 'bun:test';
import { isRoutine } from './is-routine.ts';

test.each([
  {
    name: 'an allowed inspection read',
    inspection: true,
    once: null,
    ruling: 'allow',
    changesData: false,
    isLook: false,
    routine: true,
  },
  {
    name: 'a read outside inspection',
    inspection: false,
    once: null,
    ruling: 'allow',
    changesData: false,
    isLook: false,
    routine: false,
  },
  {
    name: 'a read under a key',
    inspection: true,
    once: 'thread-1/call-1',
    ruling: 'allow',
    changesData: false,
    isLook: false,
    routine: false,
  },
  {
    name: 'a read the policy asks about',
    inspection: true,
    once: null,
    ruling: 'ask',
    changesData: false,
    isLook: false,
    routine: false,
  },
  {
    name: 'an inspection that changes data',
    inspection: true,
    once: null,
    ruling: 'allow',
    changesData: true,
    isLook: false,
    routine: false,
  },
  {
    name: 'an inspection whose only change records the look',
    inspection: true,
    once: null,
    ruling: 'allow',
    changesData: true,
    isLook: true,
    routine: true,
  },
  {
    name: 'a look outside inspection',
    inspection: false,
    once: null,
    ruling: 'allow',
    changesData: true,
    isLook: true,
    routine: false,
  },
] as const)('it reads $name as routine: $routine', (row) => {
  const ruling = { kind: row.ruling, reason: { text: 'The beds are open.', credits: [] } };

  const impact = {
    changesData: row.changesData,
    undoable: true,
    destinations: [],
    contacts: [],
    widensAccess: false,
  };

  const judged = {
    kind: 'ruled',
    ruling,
    isFault: false,
    atMs: 0,
    impact,
    namesNoPlace: true,
    cardContacts: { fields: [], contacts: [], reads: [] },
  } as const;

  expect(
    isRoutine({ inspection: row.inspection, once: row.once }, judged, row.isLook),
  ).toStrictEqual(row.routine);
});

test('it reads a failed judgement as not routine', () => {
  const judged = { kind: 'failed', reason: 'no impact', reads: [] } as const;

  expect(isRoutine({ inspection: true, once: null }, judged, false)).toBe(false);
});
