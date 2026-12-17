import { expect, test } from 'bun:test';
import { isRoutine } from './is-routine.ts';

test.each([
  {
    name: 'an allowed inspection read',
    inspection: true,
    journal: null,
    ruling: 'allow',
    changesData: false,
    routine: true,
  },
  {
    name: 'a read outside inspection',
    inspection: false,
    journal: null,
    ruling: 'allow',
    changesData: false,
    routine: false,
  },
  {
    name: 'a journalled read',
    inspection: true,
    journal: { toolUseID: 'tool-1', operation: 'garden.count', count: 0 },
    ruling: 'allow',
    changesData: false,
    routine: false,
  },
  {
    name: 'a read the policy asks about',
    inspection: true,
    journal: null,
    ruling: 'ask',
    changesData: false,
    routine: false,
  },
  {
    name: 'an inspection that changes data',
    inspection: true,
    journal: null,
    ruling: 'allow',
    changesData: true,
    routine: false,
  },
] as const)('it reads $name as routine: $routine', (row) => {
  const ruling = { kind: row.ruling, reason: { text: 'The beds are open.', credits: [] } };

  const impact = {
    changesData: row.changesData,
    undoable: true,
    destinations: [],
    widensAccess: false,
  };

  const judged = { kind: 'ruled', ruling, atMs: 0, impact } as const;

  expect(isRoutine({ inspection: row.inspection, journal: row.journal }, judged)).toStrictEqual(
    row.routine,
  );
});

test('it reads a failed judgement as not routine', () => {
  const judged = { kind: 'failed', reason: 'no impact' } as const;

  expect(isRoutine({ inspection: true, journal: null }, judged)).toBe(false);
});
