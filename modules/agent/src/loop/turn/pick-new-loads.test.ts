import { expect, test } from 'bun:test';
import { pickNewLoads } from './pick-new-loads.ts';

test('it keeps the first form of each tool that the request does not hold', () => {
  const rake = { name: 'shed_rake', description: 'Rakes.', inputSchema: {} };
  const dig = { name: 'garden_dig', description: 'Digs.', inputSchema: {} };

  expect(
    pickNewLoads([rake, dig, { ...rake, description: 'Rakes well.' }], new Set(['garden_dig'])),
  ).toStrictEqual([rake]);
});
