import { expect, test } from 'bun:test';
import { pickGivenOperations } from './pick-given-operations.ts';

function setupTest() {
  return {
    tools: [
      {
        name: 'shed_boil',
        operation: 'shed.boil',
        covers: ['shed.stop-boil'],
        broughtBy: null,
        canRun: true,
      },
      {
        name: 'pond_drain',
        operation: 'pond.drain',
        covers: ['pond.stop-drain'],
        broughtBy: null,
        canRun: false,
      },
      { name: 'shed_sweep', operation: 'shed.sweep', broughtBy: null, canRun: true },
    ],
  };
}

test.each([
  { given: ['shed.boil'], operations: ['shed.boil', 'shed.stop-boil'] },
  { given: ['shed'], operations: ['shed.boil', 'shed.sweep', 'shed.stop-boil'] },
  { given: ['shed.sweep'], operations: ['shed.sweep'] },
  { given: ['pond.drain'], operations: [] },
])('it gives a task that holds $given the operations $operations', (row) => {
  const ctx = setupTest();
  const operations = pickGivenOperations(ctx.tools, { names: row.given, without: [] });

  expect(operations).toStrictEqual(row.operations);
});

test('it leaves out what a task with no list lacks by another setting', () => {
  const ctx = setupTest();
  const operations = pickGivenOperations(ctx.tools, { names: null, without: ['shed.boil'] });

  expect(operations).toStrictEqual(['shed.sweep']);
});
