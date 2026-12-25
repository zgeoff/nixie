import { expect, test } from 'bun:test';
import { pickKeptOperations } from './pick-kept-operations.ts';

test('it keeps a tool that is away, with what comes with those that are there', () => {
  const operations = pickKeptOperations(
    [
      {
        name: 'shed_boil',
        operation: 'shed.boil',
        covers: ['shed.stop-boil'],
        broughtBy: null,
        canRun: false,
      },
    ],
    [
      { name: 'shed.boil', source: 'nixie' },
      { name: 'garden.dig', source: 'server' },
      { name: 'mail.arrived', source: 'trigger' },
    ],
  );

  expect(operations).toStrictEqual(['shed.boil', 'garden.dig', 'shed.stop-boil']);
});
