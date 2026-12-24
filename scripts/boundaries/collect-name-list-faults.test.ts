import { expect, test } from 'bun:test';
import { collectNameListFaults } from './collect-name-list-faults.ts';

test('it finds no fault in a list that matches the code', () => {
  const faults = collectNameListFaults('modules/shed/public-names.txt', {
    listed: ['@heynixie/shed Rake', '@heynixie/shed Rake.length'],
    expected: ['@heynixie/shed Rake', '@heynixie/shed Rake.length'],
  });

  expect(faults).toStrictEqual([]);
});

test('it names both the old name and the new one when a name changes, with the command to run', () => {
  const faults = collectNameListFaults('modules/shed/public-names.txt', {
    listed: ['@heynixie/shed Rake', '@heynixie/shed Rake.length'],
    expected: ['@heynixie/shed Rake', '@heynixie/shed Rake.reach'],
  });

  expect(faults).toStrictEqual([
    'modules/shed/public-names.txt lacks the public name @heynixie/shed Rake.reach. Run `bun run public-names`, and commit the list',
    'modules/shed/public-names.txt lists @heynixie/shed Rake.length, which is no public name of the package. Run `bun run public-names`, and commit the list',
  ]);
});

test.each([
  { title: 'is out of order', listed: ['@heynixie/shed hose', '@heynixie/shed Rake'] },
  {
    title: 'repeats a name',
    listed: ['@heynixie/shed Rake', '@heynixie/shed Rake', '@heynixie/shed hose'],
  },
])('it refuses a list that $title', (row) => {
  const faults = collectNameListFaults('modules/shed/public-names.txt', {
    listed: row.listed,
    expected: ['@heynixie/shed Rake', '@heynixie/shed hose'],
  });

  expect(faults).toStrictEqual([
    'modules/shed/public-names.txt is out of order or repeats a name. Run `bun run public-names`, and commit the list',
  ]);
});
