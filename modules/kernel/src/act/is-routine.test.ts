import { expect, test } from 'bun:test';
import { isRoutine } from './is-routine.ts';

test.each([
  {
    name: 'an allowed inspection read',
    inspection: true,
    journalled: false,
    ruling: 'allow',
    changesData: false,
    routine: true,
  },
  {
    name: 'a read outside inspection',
    inspection: false,
    journalled: false,
    ruling: 'allow',
    changesData: false,
    routine: false,
  },
  {
    name: 'a journalled read',
    inspection: true,
    journalled: true,
    ruling: 'allow',
    changesData: false,
    routine: false,
  },
  {
    name: 'a read the policy asks about',
    inspection: true,
    journalled: false,
    ruling: 'ask',
    changesData: false,
    routine: false,
  },
  {
    name: 'an inspection that changes data',
    inspection: true,
    journalled: false,
    ruling: 'allow',
    changesData: true,
    routine: false,
  },
] as const)('it reads $name as routine: $routine', (row) => {
  const journal = row.journalled
    ? { toolUseID: 'tool-1', operation: 'garden.count', count: 0 }
    : null;

  const ruling = { kind: row.ruling, reason: { text: 'The beds are open.', credits: [] } };
  const judged = { kind: 'ruled', ruling, atMs: 0, changesData: row.changesData } as const;

  expect(isRoutine({ inspection: row.inspection, journal }, judged)).toBe(row.routine);
});

test('it reads a failed judgement as not routine', () => {
  const judged = { kind: 'failed', reason: 'no impact' } as const;

  expect(isRoutine({ inspection: true, journal: null }, judged)).toBe(false);
});
